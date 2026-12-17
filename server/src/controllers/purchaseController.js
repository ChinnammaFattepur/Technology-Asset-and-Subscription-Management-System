import PurchaseRequest from '../models/PurchaseRequest.js';
import ApprovalHistory from '../models/ApprovalHistory.js';
import {createInAppNotifications} from '../utils/notify.js';
import {andFilters,userDepartmentName} from '../utils/recordScope.js';
import {
  buildApprovalChain,
  escapeRegex,
  generateRequestId,
  getApprovalConfig,
  PURCHASE_PRIORITIES,
  PURCHASE_STATUSES,
  runWithOptionalTransaction,
  validatePurchasePayload
} from '../utils/purchaseWorkflow.js';

async function purchaseScope(user){
  if(user.role==='Employee')return {requestedBy:user._id};
  if(user.role==='Manager')return {department:await userDepartmentName(user)};
  return {};
}
async function canViewRequest(reqUser,purchase){
  if(['Super Admin','MD / Executive Viewer'].includes(reqUser.role)) return true;
  if(reqUser.role==='Manager')return purchase.department===await userDepartmentName(reqUser);
  return String(purchase.requestedBy?._id||purchase.requestedBy)===String(reqUser._id);
}
async function managerCanAccess(reqUser,purchase){
  return reqUser.role!=='Manager'||purchase.department===await userDepartmentName(reqUser);
}

export async function getPurchaseSummary(req,res,next){
  try{
    const baseFilter=await purchaseScope(req.user);

    const [
      totalRequests,
      pendingApproval,
      approvedRequests,
      rejectedRequests,
      completedPurchases,
      valueAgg,
      departments
    ]=await Promise.all([
      PurchaseRequest.countDocuments(baseFilter),
      PurchaseRequest.countDocuments({...baseFilter,status:{$in:['Submitted','Pending Approval']}}),
      PurchaseRequest.countDocuments({...baseFilter,status:'Approved'}),
      PurchaseRequest.countDocuments({...baseFilter,status:'Rejected'}),
      PurchaseRequest.countDocuments({...baseFilter,status:'Completed'}),
      PurchaseRequest.aggregate([
        {$match:{...baseFilter,status:{$nin:['Rejected','Cancelled']}}},
        {$group:{_id:null,total:{$sum:'$estimatedAmount'}}}
      ]),
      PurchaseRequest.distinct('department',baseFilter)
    ]);

    res.json({
      totalPurchaseRequests:totalRequests,
      pendingApproval,
      approvedRequests,
      rejectedRequests,
      totalPurchaseValue:valueAgg[0]?.total||0,
      completedPurchases,
      filters:{
        departments:departments.filter(Boolean).sort((a,b)=>a.localeCompare(b))
      }
    });
  }catch(e){next(e)}
}

export async function listPurchases(req,res,next){
  try{
    const {
      search,
      department,
      status,
      priority,
      startDate,
      endDate,
      view,
      sort='date_desc',
      page=1,
      limit=12
    }=req.query;

    const q={};

    if(view==='orders'){
      q.status={$in:['Approved','Processing','Completed']};
    }else if(status==='Pending Approval'){
      q.status={$in:['Submitted','Pending Approval']};
    }else if(status&&PURCHASE_STATUSES.includes(status)){
      q.status=status;
    }

    if(department&&String(department).trim()){
      q.department=String(department).trim();
    }

    if(priority&&PURCHASE_PRIORITIES.includes(priority)){
      q.priority=priority;
    }

    if(startDate||endDate){
      const dateFilter={};
      if(startDate){
        const s=new Date(startDate);
        if(Number.isNaN(s.getTime())) return res.status(400).json({message:'Invalid start date'});
        s.setHours(0,0,0,0);
        dateFilter.$gte=s;
      }
      if(endDate){
        const e=new Date(endDate);
        if(Number.isNaN(e.getTime())) return res.status(400).json({message:'Invalid end date'});
        e.setHours(23,59,59,999);
        dateFilter.$lte=e;
      }
      if(dateFilter.$gte&&dateFilter.$lte&&dateFilter.$lte<dateFilter.$gte){
        return res.status(400).json({message:'End date cannot be earlier than start date'});
      }
      q.requestDate=dateFilter;
    }

    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      q.$or=[
        {requestId:{$regex:pattern,$options:'i'}},
        {title:{$regex:pattern,$options:'i'}},
        {requestedByName:{$regex:pattern,$options:'i'}},
        {provider:{$regex:pattern,$options:'i'}},
        {itemName:{$regex:pattern,$options:'i'}}
      ];
    }

    const sortMap={
      date_desc:{requestDate:-1,createdAt:-1},
      date_asc:{requestDate:1,createdAt:1},
      amount_desc:{estimatedAmount:-1,requestDate:-1},
      amount_asc:{estimatedAmount:1,requestDate:-1}
    };

    const safeLimit=Math.min(Math.max(Number(limit)||12,1),100);
    const safePage=Math.max(Number(page)||1,1);

    const scope=await purchaseScope(req.user);
    const filter=andFilters(scope,q);
    const [items,total]=await Promise.all([
      PurchaseRequest.find(filter)
        .populate('requestedBy','name email role department')
        .sort(sortMap[sort]||sortMap.date_desc)
        .skip((safePage-1)*safeLimit)
        .limit(safeLimit),
      PurchaseRequest.countDocuments(filter)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}

export async function getPurchaseById(req,res,next){
  try{
    const request=await PurchaseRequest.findById(req.params.id)
      .populate('requestedBy','name email role department');
    if(!request) return res.status(404).json({message:'Purchase request not found'});
    if(!await canViewRequest(req.user,request)){
      return res.status(403).json({message:'You do not have permission to view this purchase request'});
    }
    const history=await ApprovalHistory.find({purchaseRequest:request._id}).sort({decidedAt:1});
    res.json({request,history});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid purchase request ID'});
    next(e);
  }
}

export async function createPurchase(req,res,next){
  try{
    const {payload,errors}=validatePurchasePayload(req.body,{isUpdate:false});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }
    if(['Manager','Employee'].includes(req.user.role))payload.department=await userDepartmentName(req.user);

    const submitNow=Boolean(req.body.submitNow);

    const created=await runWithOptionalTransaction(async session=>{
      const config=await getApprovalConfig(session);
      const requestId=await generateRequestId(session);
      const now=new Date();

      let status='Draft';
      let approvalChain=[];
      let currentApproverRole=null;
      let approvalLevel=0;
      let totalApprovalLevels=0;
      let submittedAt=null;
      let dueBy=null;

      if(submitNow){
        approvalChain=buildApprovalChain({
          estimatedAmount:payload.estimatedAmount,
          priority:payload.priority,
          requesterRole:req.user.role,
          config
        });
        status='Pending Approval';
        currentApproverRole=approvalChain[0]?.role||null;
        approvalLevel=1;
        totalApprovalLevels=approvalChain.length;
        submittedAt=now;
        dueBy=new Date(now.getTime()+Number(config.overdueDays||3)*86400000);
      }

      const [doc]=await PurchaseRequest.create([{
        ...payload,
        requestId,
        requestedBy:req.user._id,
        requestedByName:req.user.name,
        requestDate:now,
        status,
        approvalChain,
        approvalStageIndex:0,
        approvalLevel,
        totalApprovalLevels,
        currentApproverRole,
        submittedAt,
        dueBy
      }],session?{session}:{});

      if(submitNow){
        await ApprovalHistory.create([{
          purchaseRequest:doc._id,
          requestId:doc.requestId,
          approverId:req.user._id,
          approverName:req.user.name,
          approverRole:req.user.role,
          decision:'Submitted',
          comments:req.body.submissionComment?String(req.body.submissionComment).trim():'Submitted for approval',
          approvalLevel:0,
          stageRole:currentApproverRole||''
        }],session?{session}:{});

        await createInAppNotifications({
          userIds:[req.user._id],
          title:`Purchase Request Submitted: ${doc.requestId}`,
          message:`Your purchase request "${doc.title}" (â‚¹${doc.estimatedAmount.toLocaleString('en-IN')}) has been submitted for approval.`,
          type:'info'
        },session);

        if(currentApproverRole){
          await createInAppNotifications({
            roles:[currentApproverRole],
            excludeUserId:req.user._id,
            title:`Approval Assigned: ${doc.requestId}`,
            message:`${req.user.name} submitted "${doc.title}" (â‚¹${doc.estimatedAmount.toLocaleString('en-IN')}) for ${currentApproverRole} review.`,
            type:'approval'
          },session);
        }
      }

      return doc;
    });

    res.status(201).json(created);
  }catch(e){
    if(e.name==='ValidationError'||e.name==='CastError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function updatePurchase(req,res,next){
  try{
    if(req.user.role==='MD / Executive Viewer')return res.status(403).json({message:'Executive viewers have read-only access.'});
    const existing=await PurchaseRequest.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Purchase request not found'});

    const isOwner=String(existing.requestedBy)===String(req.user._id);
    if(!isOwner&&req.user.role!=='Super Admin'){
      return res.status(403).json({message:'Only the requester or Super Admin can edit this purchase request'});
    }
    if(!await managerCanAccess(req.user,existing))return res.status(403).json({message:'You do not have access to this department request.'});

    if(!['Draft','Changes Requested'].includes(existing.status)){
      return res.status(400).json({message:`Requests with status "${existing.status}" cannot be edited.`});
    }

    const {payload,errors}=validatePurchasePayload(req.body,{isUpdate:true,existing});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }

    const updated=await PurchaseRequest.findByIdAndUpdate(
      existing._id,
      payload,
      {returnDocument:'after',runValidators:true}
    ).populate('requestedBy','name email role department');

    res.json(updated);
  }catch(e){
    if(e.name==='ValidationError'||e.name==='CastError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function deletePurchase(req,res,next){
  try{
    if(req.user.role==='MD / Executive Viewer')return res.status(403).json({message:'Executive viewers have read-only access.'});
    const existing=await PurchaseRequest.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Purchase request not found'});

    const isOwner=String(existing.requestedBy)===String(req.user._id);
    if(!isOwner&&req.user.role!=='Super Admin'){
      return res.status(403).json({message:'You do not have permission to delete this draft'});
    }
    if(!await managerCanAccess(req.user,existing))return res.status(403).json({message:'You do not have access to this department request.'});

    if(existing.status!=='Draft'){
      return res.status(400).json({message:'Only Draft requests can be deleted. Use Cancel for submitted requests.'});
    }

    await PurchaseRequest.findByIdAndDelete(existing._id);
    res.json({message:'Draft purchase request deleted'});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid purchase request ID'});
    next(e);
  }
}

export async function submitPurchase(req,res,next){
  try{
    if(req.user.role==='MD / Executive Viewer')return res.status(403).json({message:'Executive viewers have read-only access.'});
    const existing=await PurchaseRequest.findById(req.params.id).populate('requestedBy','role');
    if(!existing) return res.status(404).json({message:'Purchase request not found'});

    const requesterId=existing.requestedBy?._id||existing.requestedBy;
    const isOwner=String(requesterId)===String(req.user._id);
    if(!isOwner&&req.user.role!=='Super Admin'){
      return res.status(403).json({message:'Only the requester can submit this purchase request'});
    }
    if(!await managerCanAccess(req.user,existing))return res.status(403).json({message:'You do not have access to this department request.'});

    if(existing.status!=='Draft'){
      return res.status(400).json({message:`Only Draft requests can be submitted. Current status: ${existing.status}.`});
    }

    const updated=await runWithOptionalTransaction(async session=>{
      const config=await getApprovalConfig(session);
      const chain=buildApprovalChain({
        estimatedAmount:existing.estimatedAmount,
        priority:existing.priority,
        requesterRole:existing.requestedBy?.role||req.user.role,
        config
      });
      const now=new Date();
      const firstRole=chain[0]?.role||null;
      const dueBy=new Date(now.getTime()+Number(config.overdueDays||3)*86400000);

      const doc=await PurchaseRequest.findOneAndUpdate(
        {_id:existing._id,status:'Draft'},
        {
          status:'Pending Approval',
          approvalChain:chain,
          approvalStageIndex:0,
          approvalLevel:1,
          totalApprovalLevels:chain.length,
          currentApproverRole:firstRole,
          submittedAt:now,
          requestDate:now,
          dueBy
        },
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!doc) throw new Error('Purchase request state changed concurrently');

      await ApprovalHistory.create([{
        purchaseRequest:doc._id,
        requestId:doc.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Submitted',
        comments:req.body?.comments?String(req.body.comments).trim():'Submitted for approval',
        approvalLevel:0,
        stageRole:firstRole||''
      }],session?{session}:{});

      await createInAppNotifications({
        userIds:[requesterId],
        title:`Purchase Request Submitted: ${doc.requestId}`,
        message:`Your purchase request "${doc.title}" (â‚¹${doc.estimatedAmount.toLocaleString('en-IN')}) has been submitted for approval.`,
        type:'info'
      },session);

      if(firstRole){
        await createInAppNotifications({
          roles:[firstRole],
          excludeUserId:requesterId,
          title:`Approval Assigned: ${doc.requestId}`,
          message:`${doc.requestedByName} submitted "${doc.title}" (â‚¹${doc.estimatedAmount.toLocaleString('en-IN')}) for ${firstRole} approval.`,
          type:'approval'
        },session);
      }

      return doc;
    });

    res.json(updated);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid purchase request ID'});
    next(e);
  }
}

export async function cancelPurchase(req,res,next){
  try{
    if(req.user.role==='MD / Executive Viewer')return res.status(403).json({message:'Executive viewers have read-only access.'});
    const existing=await PurchaseRequest.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Purchase request not found'});

    const isOwner=String(existing.requestedBy)===String(req.user._id);
    if(!isOwner&&req.user.role!=='Super Admin'){
      return res.status(403).json({message:'Only the requester or Super Admin can cancel this request'});
    }
    if(!await managerCanAccess(req.user,existing))return res.status(403).json({message:'You do not have access to this department request.'});

    if(!['Draft','Submitted','Pending Approval','Changes Requested'].includes(existing.status)){
      return res.status(400).json({message:`Cannot cancel a request in "${existing.status}" status.`});
    }

    const updated=await runWithOptionalTransaction(async session=>{
      const doc=await PurchaseRequest.findByIdAndUpdate(
        existing._id,
        {status:'Cancelled',currentApproverRole:null},
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      await ApprovalHistory.create([{
        purchaseRequest:doc._id,
        requestId:doc.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Cancelled',
        comments:req.body?.comments?String(req.body.comments).trim():'Request cancelled',
        approvalLevel:doc.approvalLevel||0,
        stageRole:req.user.role
      }],session?{session}:{});

      return doc;
    });

    res.json(updated);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid purchase request ID'});
    next(e);
  }
}

export async function fulfillPurchase(req,res,next){
  try{
    const existing=await PurchaseRequest.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Purchase request not found'});
    if(!await managerCanAccess(req.user,existing))return res.status(403).json({message:'You do not have access to this department request.'});

    const targetStatus=req.body?.status;
    const allowedNext={
      Approved:'Processing',
      Processing:'Completed'
    };

    if(allowedNext[existing.status]!==targetStatus){
      return res.status(400).json({
        message:`Invalid transition from "${existing.status}" to "${targetStatus||'unknown'}".`
      });
    }

    const updated=await runWithOptionalTransaction(async session=>{
      const updateFields={status:targetStatus};
      if(targetStatus==='Completed') updateFields.completedAt=new Date();

      const doc=await PurchaseRequest.findOneAndUpdate(
        {_id:existing._id,status:existing.status},
        updateFields,
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!doc) throw new Error('Purchase request state changed concurrently');

      await ApprovalHistory.create([{
        purchaseRequest:doc._id,
        requestId:doc.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:targetStatus,
        comments:req.body?.comments?String(req.body.comments).trim():`Moved to ${targetStatus}`,
        approvalLevel:doc.totalApprovalLevels||0,
        stageRole:req.user.role
      }],session?{session}:{});

      if(targetStatus==='Completed'){
        await createInAppNotifications({
          userIds:[doc.requestedBy?._id||doc.requestedBy],
          title:`Purchase Completed: ${doc.requestId}`,
          message:`Your purchase "${doc.title}" has been completed.`,
          type:'success'
        },session);
      }

      return doc;
    });

    res.json(updated);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid purchase request ID'});
    next(e);
  }
}
