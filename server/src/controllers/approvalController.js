import PurchaseRequest from '../models/PurchaseRequest.js';
import ApprovalHistory from '../models/ApprovalHistory.js';
import ApprovalConfiguration from '../models/ApprovalConfiguration.js';
import {createInAppNotifications} from '../utils/notify.js';
import {andFilters,userDepartmentName} from '../utils/recordScope.js';
import {
  buildApprovalChain,
  escapeRegex,
  getApprovalConfig,
  PURCHASE_PRIORITIES,
  runWithOptionalTransaction
} from '../utils/purchaseWorkflow.js';

function assertApproverEligibility(reqUser,purchase,config,managerDepartment){
  if(!['Manager','Super Admin'].includes(reqUser.role)){
    return 'You are not authorized to perform approval actions.';
  }
  if(purchase.status!=='Pending Approval'){
    return `Request cannot be acted on in "${purchase.status}" status.`;
  }
  if(reqUser.role==='Manager'&&purchase.department!==managerDepartment)return 'You do not have access to this department approval.';
  if(String(purchase.requestedBy?._id||purchase.requestedBy)===String(reqUser._id)&&!config.allowSelfApproval){
    return 'You cannot approve or reject your own purchase request.';
  }
  const currentStage=purchase.approvalChain?.[purchase.approvalStageIndex];
  if(!currentStage||currentStage.status!=='Pending'){
    return 'This approval stage has already been processed.';
  }
  if(currentStage.role!==reqUser.role){
    return `This stage requires ${currentStage.role} approval.`;
  }
  return null;
}

function currentPendingStageQuery(role){
  return {
    $expr:{$and:[
      {$gte:['$approvalStageIndex',0]},
      {$eq:[{$arrayElemAt:['$approvalChain.role','$approvalStageIndex']},role]},
      {$eq:[{$arrayElemAt:['$approvalChain.status','$approvalStageIndex']},'Pending']}
    ]}
  };
}

export async function getApprovalSummary(req,res,next){
  try{
    const now=new Date();
    const baseFilter=req.user.role==='Employee'?{requestedBy:req.user._id}:req.user.role==='Manager'?{department:await userDepartmentName(req.user)}:{};
    const config=await getApprovalConfig();

    const myApprovalQuery={
      status:'Pending Approval',
      ...currentPendingStageQuery(req.user.role)
    };
    if(!config.allowSelfApproval){
      myApprovalQuery.requestedBy={$ne:req.user._id};
    }

    const [
      totalPendingApprovals,
      awaitingMyApproval,
      approved,
      rejected,
      overdueApprovals,
      departments
    ]=await Promise.all([
      PurchaseRequest.countDocuments({...baseFilter,status:'Pending Approval'}),
      ['Manager','Super Admin'].includes(req.user.role)
        ?PurchaseRequest.countDocuments(andFilters(baseFilter,myApprovalQuery))
        :Promise.resolve(0),
      PurchaseRequest.countDocuments({...baseFilter,status:{$in:['Approved','Processing','Completed']}}),
      PurchaseRequest.countDocuments({...baseFilter,status:'Rejected'}),
      PurchaseRequest.countDocuments({
        ...baseFilter,
        status:'Pending Approval',
        dueBy:{$lt:now}
      }),
      PurchaseRequest.distinct('department',baseFilter)
    ]);

    res.json({
      totalPendingApprovals,
      awaitingMyApproval,
      approved,
      rejected,
      overdueApprovals,
      filters:{
        departments:departments.filter(Boolean).sort((a,b)=>a.localeCompare(b))
      }
    });
  }catch(e){next(e)}
}

export async function listApprovals(req,res,next){
  try{
    const {
      filter='my_approvals',
      search,
      department,
      priority,
      page=1,
      limit=12
    }=req.query;

    const q={status:{$ne:'Draft'}};
    const scope=req.user.role==='Employee'?{requestedBy:req.user._id}:req.user.role==='Manager'?{department:await userDepartmentName(req.user)}:{};

    if(filter==='pending'){
      q.status='Pending Approval';
      if(req.user.role==='Manager') Object.assign(q,currentPendingStageQuery(req.user.role));
    }else if(filter==='overdue'){
      q.status='Pending Approval';
      q.dueBy={$lt:new Date()};
      if(req.user.role==='Manager') Object.assign(q,currentPendingStageQuery(req.user.role));
    }else if(filter==='approved'){
      q.status={$in:['Approved','Processing','Completed']};
    }else if(filter==='rejected'){
      q.status='Rejected';
    }else if(filter==='changes_requested'){
      q.status='Changes Requested';
    }else if(filter==='my_approvals'){
      if(['Manager','Super Admin'].includes(req.user.role)){
        const config=await getApprovalConfig();
        q.status='Pending Approval';
        if(req.user.role==='Manager'){
          Object.assign(q,currentPendingStageQuery(req.user.role));
        }
        if(!config.allowSelfApproval){
          q.requestedBy={$ne:req.user._id};
        }
      }else{
        q.status='Pending Approval';
      }
    }

    if(department&&String(department).trim()){
      q.department=String(department).trim();
    }
    if(priority&&PURCHASE_PRIORITIES.includes(priority)){
      q.priority=priority;
    }

    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      q.$or=[
        {requestId:{$regex:pattern,$options:'i'}},
        {title:{$regex:pattern,$options:'i'}},
        {requestedByName:{$regex:pattern,$options:'i'}},
        {provider:{$regex:pattern,$options:'i'}}
      ];
    }

    const safeLimit=Math.min(Math.max(Number(limit)||12,1),100);
    const safePage=Math.max(Number(page)||1,1);

    const filterQuery=andFilters(scope,q);
    const [items,total]=await Promise.all([
      PurchaseRequest.find(filterQuery)
        .populate('requestedBy','name email role department')
        .sort({submittedAt:-1,createdAt:-1})
        .skip((safePage-1)*safeLimit)
        .limit(safeLimit),
      PurchaseRequest.countDocuments(filterQuery)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}

export async function getApprovalDetail(req,res,next){
  try{
    const request=await PurchaseRequest.findById(req.params.id)
      .populate('requestedBy','name email role department');
    if(!request) return res.status(404).json({message:'Purchase request not found'});

    if(req.user.role==='Employee'&&String(request.requestedBy?._id||request.requestedBy)!==String(req.user._id)){
      return res.status(403).json({message:'You do not have permission to view this approval'});
    }
    if(req.user.role==='Manager'&&request.department!==await userDepartmentName(req.user))return res.status(403).json({message:'You do not have access to this department approval.'});

    const [history,config]=await Promise.all([
      ApprovalHistory.find({purchaseRequest:request._id}).sort({decidedAt:1}),
      getApprovalConfig()
    ]);

    res.json({request,history,config});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid request ID'});
    next(e);
  }
}

export async function approveRequest(req,res,next){
  try{
    const managerDepartment=req.user.role==='Manager'?await userDepartmentName(req.user):null;
    const result=await runWithOptionalTransaction(async session=>{
      const [purchase,config]=await Promise.all([
        PurchaseRequest.findById(req.params.id).session(session||null),
        getApprovalConfig(session)
      ]);
      if(!purchase) return {status:404,body:{message:'Purchase request not found'}};

      const denial=assertApproverEligibility(req.user,purchase,config,managerDepartment);
      if(denial) return {status:403,body:{message:denial}};

      const stageIdx=purchase.approvalStageIndex;
      const now=new Date();
      const updatedChain=purchase.approvalChain.map((s,idx)=>
        idx===stageIdx
          ?{
              ...s.toObject(),
              status:'Approved',
              decidedBy:req.user._id,
              decidedByName:req.user.name,
              decidedAt:now
            }
          :s.toObject()
      );

      const hasNextStage=stageIdx+1<updatedChain.length;
      const nextStage=hasNextStage?updatedChain[stageIdx+1]:null;

      const updateFields=hasNextStage
        ?{
            approvalChain:updatedChain,
            approvalStageIndex:stageIdx+1,
            approvalLevel:nextStage.level,
            currentApproverRole:nextStage.role,
            status:'Pending Approval',
            dueBy:new Date(now.getTime()+Number(config.overdueDays||3)*86400000)
          }
        :{
            approvalChain:updatedChain,
            currentApproverRole:null,
            status:'Approved',
            approvedAt:now
          };

      const updated=await PurchaseRequest.findOneAndUpdate(
        {
          _id:purchase._id,
          status:'Pending Approval',
          approvalStageIndex:stageIdx
        },
        updateFields,
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!updated){
        return {status:409,body:{message:'Duplicate or concurrent approval action prevented.'}};
      }

      await ApprovalHistory.create([{
        purchaseRequest:updated._id,
        requestId:updated.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Approved',
        comments:req.body?.comments?String(req.body.comments).trim():'Approved',
        approvalLevel:stageIdx+1,
        stageRole:req.user.role,
        decidedAt:now
      }],session?{session}:{});

      if(hasNextStage&&nextStage){
        await createInAppNotifications({
          roles:[nextStage.role],
          excludeUserId:updated.requestedBy?._id||updated.requestedBy,
          title:`Approval Assigned: ${updated.requestId}`,
          message:`${req.user.name} approved Level ${stageIdx+1}. "${updated.title}" now awaits ${nextStage.role} final approval.`,
          type:'approval'
        },session);
        await createInAppNotifications({
          userIds:[updated.requestedBy?._id||updated.requestedBy],
          title:`Stage ${stageIdx+1} Approved: ${updated.requestId}`,
          message:`${req.user.name} approved Level ${stageIdx+1} of "${updated.title}". Moved to ${nextStage.role} review.`,
          type:'info'
        },session);
      }else{
        await createInAppNotifications({
          userIds:[updated.requestedBy?._id||updated.requestedBy],
          title:`Purchase Approved: ${updated.requestId}`,
          message:`Your purchase request "${updated.title}" has received final approval from ${req.user.name}.`,
          type:'success'
        },session);
      }

      return {status:200,body:updated};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid request ID'});
    next(e);
  }
}

export async function rejectRequest(req,res,next){
  try{
    const managerDepartment=req.user.role==='Manager'?await userDepartmentName(req.user):null;
    const comments=typeof req.body?.comments==='string'?req.body.comments.trim():'';
    if(comments.length<3){
      return res.status(400).json({message:'Rejection comments (at least 3 characters) are required.'});
    }

    const result=await runWithOptionalTransaction(async session=>{
      const [purchase,config]=await Promise.all([
        PurchaseRequest.findById(req.params.id).session(session||null),
        getApprovalConfig(session)
      ]);
      if(!purchase) return {status:404,body:{message:'Purchase request not found'}};

      const denial=assertApproverEligibility(req.user,purchase,config,managerDepartment);
      if(denial) return {status:403,body:{message:denial}};

      const stageIdx=purchase.approvalStageIndex;
      const now=new Date();
      const updatedChain=purchase.approvalChain.map((s,idx)=>
        idx===stageIdx
          ?{
              ...s.toObject(),
              status:'Rejected',
              decidedBy:req.user._id,
              decidedByName:req.user.name,
              decidedAt:now
            }
          :s.toObject()
      );

      const updated=await PurchaseRequest.findOneAndUpdate(
        {_id:purchase._id,status:'Pending Approval',approvalStageIndex:stageIdx},
        {
          approvalChain:updatedChain,
          currentApproverRole:null,
          status:'Rejected'
        },
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!updated){
        return {status:409,body:{message:'Request was already processed concurrently.'}};
      }

      await ApprovalHistory.create([{
        purchaseRequest:updated._id,
        requestId:updated.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Rejected',
        comments,
        approvalLevel:stageIdx+1,
        stageRole:req.user.role,
        decidedAt:now
      }],session?{session}:{});

      await createInAppNotifications({
        userIds:[updated.requestedBy?._id||updated.requestedBy],
        title:`Purchase Rejected: ${updated.requestId}`,
        message:`"${updated.title}" was rejected by ${req.user.name}: ${comments}`,
        type:'danger'
      },session);

      return {status:200,body:updated};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid request ID'});
    next(e);
  }
}

export async function requestChanges(req,res,next){
  try{
    const managerDepartment=req.user.role==='Manager'?await userDepartmentName(req.user):null;
    const comments=typeof req.body?.comments==='string'?req.body.comments.trim():'';
    if(comments.length<3){
      return res.status(400).json({message:'Comments (at least 3 characters) are required when requesting changes.'});
    }

    const result=await runWithOptionalTransaction(async session=>{
      const [purchase,config]=await Promise.all([
        PurchaseRequest.findById(req.params.id).session(session||null),
        getApprovalConfig(session)
      ]);
      if(!purchase) return {status:404,body:{message:'Purchase request not found'}};

      const denial=assertApproverEligibility(req.user,purchase,config,managerDepartment);
      if(denial) return {status:403,body:{message:denial}};

      const stageIdx=purchase.approvalStageIndex;
      const now=new Date();
      const updatedChain=purchase.approvalChain.map((s,idx)=>
        idx===stageIdx
          ?{
              ...s.toObject(),
              status:'Changes Requested',
              decidedBy:req.user._id,
              decidedByName:req.user.name,
              decidedAt:now
            }
          :s.toObject()
      );

      const updated=await PurchaseRequest.findOneAndUpdate(
        {_id:purchase._id,status:'Pending Approval',approvalStageIndex:stageIdx},
        {
          approvalChain:updatedChain,
          currentApproverRole:null,
          status:'Changes Requested'
        },
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!updated){
        return {status:409,body:{message:'Request was already processed concurrently.'}};
      }

      await ApprovalHistory.create([{
        purchaseRequest:updated._id,
        requestId:updated.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Changes Requested',
        comments,
        approvalLevel:stageIdx+1,
        stageRole:req.user.role,
        decidedAt:now
      }],session?{session}:{});

      await createInAppNotifications({
        userIds:[updated.requestedBy?._id||updated.requestedBy],
        title:`Changes Requested: ${updated.requestId}`,
        message:`${req.user.name} requested changes on "${updated.title}": ${comments}`,
        type:'warning'
      },session);

      return {status:200,body:updated};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid request ID'});
    next(e);
  }
}

export async function resubmitRequest(req,res,next){
  try{
    const result=await runWithOptionalTransaction(async session=>{
      const purchase=await PurchaseRequest.findById(req.params.id)
        .populate('requestedBy','role')
        .session(session||null);
      if(!purchase) return {status:404,body:{message:'Purchase request not found'}};

      const requesterId=purchase.requestedBy?._id||purchase.requestedBy;
      const isOwner=String(requesterId)===String(req.user._id);
      if(!isOwner&&req.user.role!=='Super Admin'){
        return {status:403,body:{message:'Only the requester can resubmit this purchase request.'}};
      }
      if(req.user.role==='Manager'&&purchase.department!==await userDepartmentName(req.user))return {status:403,body:{message:'You do not have access to this department request.'}};

      if(purchase.status!=='Changes Requested'){
        return {status:400,body:{message:`Only requests with "Changes Requested" status can be resubmitted.`}};
      }

      const config=await getApprovalConfig(session);
      const chain=buildApprovalChain({
        estimatedAmount:purchase.estimatedAmount,
        priority:purchase.priority,
        requesterRole:purchase.requestedBy?.role||req.user.role,
        config
      });
      const now=new Date();
      const firstRole=chain[0]?.role||null;
      const dueBy=new Date(now.getTime()+Number(config.overdueDays||3)*86400000);

      const updated=await PurchaseRequest.findOneAndUpdate(
        {_id:purchase._id,status:'Changes Requested'},
        {
          status:'Pending Approval',
          approvalChain:chain,
          approvalStageIndex:0,
          approvalLevel:1,
          totalApprovalLevels:chain.length,
          currentApproverRole:firstRole,
          submittedAt:now,
          dueBy
        },
        {returnDocument:'after',session:session||undefined}
      ).populate('requestedBy','name email role department');

      if(!updated){
        return {status:409,body:{message:'Purchase request state changed concurrently.'}};
      }

      await ApprovalHistory.create([{
        purchaseRequest:updated._id,
        requestId:updated.requestId,
        approverId:req.user._id,
        approverName:req.user.name,
        approverRole:req.user.role,
        decision:'Resubmitted',
        comments:req.body?.comments?String(req.body.comments).trim():'Resubmitted after requested changes',
        approvalLevel:0,
        stageRole:firstRole||'',
        decidedAt:now
      }],session?{session}:{});

      if(firstRole){
        await createInAppNotifications({
          roles:[firstRole],
          excludeUserId:requesterId,
          title:`Request Resubmitted: ${updated.requestId}`,
          message:`${updated.requestedByName} resubmitted "${updated.title}" for ${firstRole} approval.`,
          type:'approval'
        },session);
      }

      return {status:200,body:updated};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid request ID'});
    next(e);
  }
}

export async function getConfig(req,res,next){
  try{
    const config=await getApprovalConfig();
    res.json(config);
  }catch(e){next(e)}
}

export async function updateConfig(req,res,next){
  try{
    const singleLevelMaxAmount=Number(req.body?.singleLevelMaxAmount);
    const overdueDays=Number(req.body?.overdueDays);
    if(!Number.isFinite(singleLevelMaxAmount)||singleLevelMaxAmount<0){
      return res.status(400).json({message:'Single-level approval threshold must be 0 or greater.'});
    }
    if(!Number.isFinite(overdueDays)||overdueDays<1||overdueDays>60){
      return res.status(400).json({message:'Overdue days must be between 1 and 60.'});
    }

    const updated=await ApprovalConfiguration.findOneAndUpdate(
      {key:'default'},
      {
        singleLevelMaxAmount,
        urgentRequiresFinalAdmin:Boolean(req.body?.urgentRequiresFinalAdmin),
        allowSelfApproval:Boolean(req.body?.allowSelfApproval),
        overdueDays:Math.round(overdueDays)
      },
      {returnDocument:'after',upsert:true,runValidators:true}
    );

    res.json(updated);
  }catch(e){next(e)}
}
