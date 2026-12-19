import Payment from '../models/Payment.js';
import Invoice from '../models/Invoice.js';
import PaymentTransaction from '../models/PaymentTransaction.js';
import Service from '../models/Service.js';
import PurchaseRequest from '../models/PurchaseRequest.js';
import Provider from '../models/Provider.js';
import Department from '../models/Department.js';
import {createInAppNotifications} from '../utils/notify.js';
import {
  buildDateRangeFilter,
  escapeRegex,
  generateSequentialCode,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  roundCurrency,
  runWithOptionalTransaction,
  validateInvoicePayload,
  validatePaymentPayload
} from '../utils/paymentHelpers.js';

async function getScopedFilter(reqUser){
  if(reqUser.role==='Manager'){
    const dept=reqUser.department?.name||(reqUser.department?await Department.findById(reqUser.department).select('name').lean():null);
    return {department:dept?.name||'Unassigned'};
  }
  if(reqUser.role!=='Employee') return {};
  const ownedPurchases=await PurchaseRequest.find({requestedBy:reqUser._id}).select('_id');
  const purchaseIds=ownedPurchases.map(p=>p._id);
  return {
    $or:[
      {recordedBy:reqUser._id},
      ...(purchaseIds.length?[{relatedPurchase:{$in:purchaseIds}}]:[])
    ]
  };
}
async function userDepartment(reqUser){
  if(reqUser.department?.name)return reqUser.department.name;
  const department=reqUser.department?await Department.findById(reqUser.department).select('name').lean():null;
  return department?.name||'Unassigned';
}

async function getScopedInvoiceFilter(reqUser){
  if(reqUser.role==='Manager'){
    const dept=reqUser.department?.name||(reqUser.department?await Department.findById(reqUser.department).select('name').lean():null);
    return {department:dept?.name||'Unassigned'};
  }
  if(reqUser.role!=='Employee') return {};
  const ownedPurchases=await PurchaseRequest.find({requestedBy:reqUser._id}).select('_id');
  const purchaseIds=ownedPurchases.map(p=>p._id);
  return {
    $or:[
      {createdBy:reqUser._id},
      ...(purchaseIds.length?[{relatedPurchase:{$in:purchaseIds}}]:[])
    ]
  };
}

function canViewPayment(reqUser,payment,ownedPurchaseIds=[]){
  if(['Super Admin','Manager','MD / Executive Viewer'].includes(reqUser.role)) return true;
  if(String(payment.recordedBy?._id||payment.recordedBy)===String(reqUser._id)) return true;
  if(payment.relatedPurchase&&ownedPurchaseIds.some(id=>String(id)===String(payment.relatedPurchase?._id||payment.relatedPurchase))){
    return true;
  }
  return false;
}

function canViewInvoice(reqUser,invoice,ownedPurchaseIds=[]){
  if(['Super Admin','Manager','MD / Executive Viewer'].includes(reqUser.role)) return true;
  if(String(invoice.createdBy?._id||invoice.createdBy)===String(reqUser._id)) return true;
  if(invoice.relatedPurchase&&ownedPurchaseIds.some(id=>String(id)===String(invoice.relatedPurchase?._id||invoice.relatedPurchase))){
    return true;
  }
  return false;
}

function computeStartOfToday(){
  const now=new Date();
  return new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,0,0);
}

export async function getPaymentLookups(req,res,next){
  try{
    const purchaseQuery={status:{$in:['Approved','Processing','Completed']}};
    if(req.user.role==='Employee') purchaseQuery.requestedBy=req.user._id;
    const scopedPayments=await getScopedFilter(req.user);
    const scopedInvoices=await getScopedInvoiceFilter(req.user);
    if(req.user.role==='Manager'){
      purchaseQuery.department=scopedPayments.department;
    }
    const serviceScope={status:{$ne:'Cancelled'}};
    if(req.user.role==='Manager')serviceScope.department=scopedPayments.department;
    if(req.user.role==='Employee')serviceScope.owner=req.user._id;

    const invoiceQuery={...scopedInvoices,status:{$nin:['Paid','Cancelled']},outstandingBalance:{$gt:0}};

    const [services,purchases,invoices,serviceProviders]=await Promise.all([
      Service.find(serviceScope).select('name provider department amount billingCycle').sort({name:1}).limit(200),
      PurchaseRequest.find(purchaseQuery).select('requestId title provider department itemName quantity unitPrice estimatedAmount').sort({createdAt:-1}).limit(200),
      Invoice.find(invoiceQuery).select('invoiceNumber provider department totalAmount amountPaid outstandingBalance dueDate relatedService relatedServiceName relatedPurchase relatedPurchaseCode').sort({dueDate:1}).limit(200),
      Service.distinct('provider',serviceScope)
    ]);

    const providerSet=new Set([
      ...serviceProviders,
      ...purchases.map(p=>p.provider),
      ...invoices.map(i=>i.provider)
    ].filter(Boolean));
    const providerQuery={active:true};
    if(['Manager','Employee'].includes(req.user.role))providerQuery.name={$in:[...providerSet]};
    const providersDocs=await Provider.find(providerQuery).select('name email phone category').sort({name:1}).limit(200).lean();
    providersDocs.forEach(provider=>providerSet.add(provider.name));

    res.json({
      services,
      purchases,
      invoices,
      providers:Array.from(providerSet).sort((a,b)=>a.localeCompare(b)),
      providerRecords:providersDocs
    });
  }catch(e){next(e)}
}

export async function getPaymentSummary(req,res,next){
  try{
    const {range='all',startDate,endDate}=req.query;
    const {filter:dateFilter,error}=buildDateRangeFilter({range,startDate,endDate});
    if(error) return res.status(400).json({message:error});

    const scope=await getScopedFilter(req.user);
    const match={...scope};
    if(dateFilter) match.paymentDate=dateFilter;

    const startOfToday=computeStartOfToday();

    const [
      totalPayments,
      paidAgg,
      pendingPayments,
      overduePayments,
      failedPayments,
      outstandingAgg,
      monthlyAgg,
      statusAgg,
      deptAgg,
      providerAgg,
      providers,
      departments
    ]=await Promise.all([
      Payment.countDocuments(match),
      Payment.aggregate([
        {$match:{...match,status:{$in:['Paid','Partially Paid']}}},
        {$group:{_id:null,total:{$sum:'$amountPaid'}}}
      ]),
      Payment.countDocuments({
        ...match,
        status:{$in:['Pending','Processing']}
      }),
      Payment.countDocuments({
        ...match,
        $or:[
          {status:'Overdue'},
          {status:{$in:['Pending','Processing','Partially Paid']},dueDate:{$lt:startOfToday}}
        ]
      }),
      Payment.countDocuments({...match,status:'Failed'}),
      Payment.aggregate([
        {$match:{...match,status:{$nin:['Paid','Cancelled','Refunded','Failed']}}},
        {$group:{_id:null,total:{$sum:'$outstandingBalance'}}}
      ]),
      Payment.aggregate([
        {$match:match},
        {
          $group:{
            _id:{$dateToString:{format:'%Y-%m',date:'$paymentDate'}},
            paidAmount:{$sum:'$amountPaid'},
            billedAmount:{$sum:'$paymentAmount'},
            count:{$sum:1}
          }
        },
        {$sort:{_id:1}}
      ]),
      Payment.aggregate([
        {$match:match},
        {
          $group:{
            _id:'$status',
            count:{$sum:1},
            amount:{$sum:'$paymentAmount'}
          }
        },
        {$sort:{count:-1}}
      ]),
      Payment.aggregate([
        {$match:{...match,status:{$nin:['Cancelled','Refunded']}}},
        {
          $group:{
            _id:'$department',
            paidAmount:{$sum:'$amountPaid'},
            billedAmount:{$sum:'$paymentAmount'},
            outstandingAmount:{$sum:'$outstandingBalance'},
            count:{$sum:1}
          }
        },
        {$sort:{billedAmount:-1}},
        {$limit:8}
      ]),
      Payment.aggregate([
        {$match:{...match,status:{$nin:['Cancelled','Refunded']}}},
        {
          $group:{
            _id:'$provider',
            paidAmount:{$sum:'$amountPaid'},
            billedAmount:{$sum:'$paymentAmount'},
            outstandingAmount:{$sum:'$outstandingBalance'},
            count:{$sum:1}
          }
        },
        {$sort:{billedAmount:-1}},
        {$limit:8}
      ]),
      Payment.distinct('provider',scope),
      Payment.distinct('department',scope)
    ]);

    const monthlyTrends=monthlyAgg.map(m=>{
      const [y,mo]=String(m._id||'').split('-');
      const d=y&&mo?new Date(Number(y),Number(mo)-1,1):new Date();
      return {
        month:m._id,
        label:d.toLocaleDateString('en-US',{month:'short',year:'2-digit'}),
        paidAmount:roundCurrency(m.paidAmount),
        billedAmount:roundCurrency(m.billedAmount),
        count:m.count
      };
    });

    res.json({
      kpis:{
        totalPayments,
        totalPaidAmount:roundCurrency(paidAgg[0]?.total||0),
        pendingPayments,
        overduePayments,
        failedPayments,
        outstandingAmount:roundCurrency(outstandingAgg[0]?.total||0)
      },
      analytics:{
        monthlyTrends,
        statusDistribution:statusAgg.map(s=>({
          status:s._id||'Pending',
          count:s.count,
          amount:roundCurrency(s.amount)
        })),
        departmentExpenditure:deptAgg.map(d=>({
          department:d._id||'Unassigned',
          paidAmount:roundCurrency(d.paidAmount),
          billedAmount:roundCurrency(d.billedAmount),
          outstandingAmount:roundCurrency(d.outstandingAmount),
          count:d.count
        })),
        providerExpenditure:providerAgg.map(p=>({
          provider:p._id||'Unknown',
          paidAmount:roundCurrency(p.paidAmount),
          billedAmount:roundCurrency(p.billedAmount),
          outstandingAmount:roundCurrency(p.outstandingAmount),
          count:p.count
        }))
      },
      filters:{
        providers:providers.filter(Boolean).sort((a,b)=>a.localeCompare(b)),
        departments:departments.filter(Boolean).sort((a,b)=>a.localeCompare(b)),
        methods:PAYMENT_METHODS
      }
    });
  }catch(e){next(e)}
}

export async function listPayments(req,res,next){
  try{
    const {
      search,
      status,
      provider,
      department,
      method,
      range='all',
      startDate,
      endDate,
      overdueOnly,
      sort='date_desc',
      page=1,
      limit=12
    }=req.query;

    const {filter:dateFilter,error}=buildDateRangeFilter({range,startDate,endDate});
    if(error) return res.status(400).json({message:error});

    const scope=await getScopedFilter(req.user);
    const clauses=[];
    if(Object.keys(scope).length) clauses.push(scope);
    if(dateFilter) clauses.push({paymentDate:dateFilter});

    const startOfToday=computeStartOfToday();
    if(overdueOnly==='true'||status==='Overdue'){
      clauses.push({
        $or:[
          {status:'Overdue'},
          {status:{$in:['Pending','Processing','Partially Paid']},dueDate:{$lt:startOfToday}}
        ]
      });
    }else if(status&&PAYMENT_STATUSES.includes(status)){
      clauses.push({status});
    }

    if(provider&&String(provider).trim()) clauses.push({provider:String(provider).trim()});
    if(department&&String(department).trim()) clauses.push({department:String(department).trim()});
    if(method&&PAYMENT_METHODS.includes(method)) clauses.push({paymentMethod:method});

    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      clauses.push({
        $or:[
          {paymentId:{$regex:pattern,$options:'i'}},
          {invoiceNumber:{$regex:pattern,$options:'i'}},
          {provider:{$regex:pattern,$options:'i'}},
          {department:{$regex:pattern,$options:'i'}},
          {relatedServiceName:{$regex:pattern,$options:'i'}},
          {relatedPurchaseCode:{$regex:pattern,$options:'i'}},
          {transactionReference:{$regex:pattern,$options:'i'}}
        ]
      });
    }

    const q=clauses.length?{$and:clauses}:{};
    const sortMap={
      date_desc:{paymentDate:-1,createdAt:-1},
      date_asc:{paymentDate:1,createdAt:1},
      amount_desc:{paymentAmount:-1,paymentDate:-1},
      amount_asc:{paymentAmount:1,paymentDate:-1}
    };

    const safeLimit=Math.min(Math.max(Number(limit)||12,1),100);
    const safePage=Math.max(Number(page)||1,1);

    const [items,total]=await Promise.all([
      Payment.find(q)
        .populate('recordedBy','name email role')
        .populate('confirmedBy','name email role')
        .populate('relatedService','name provider')
        .populate('relatedPurchase','requestId title')
        .sort(sortMap[sort]||sortMap.date_desc)
        .skip((safePage-1)*safeLimit)
        .limit(safeLimit),
      Payment.countDocuments(q)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}

export async function exportPaymentsCsv(req,res,next){
  try{
    const {
      search,
      status,
      provider,
      department,
      method,
      range='all',
      startDate,
      endDate,
      sort='date_desc'
    }=req.query;

    const {filter:dateFilter,error}=buildDateRangeFilter({range,startDate,endDate});
    if(error) return res.status(400).json({message:error});

    const scope=await getScopedFilter(req.user);
    const clauses=[];
    if(Object.keys(scope).length) clauses.push(scope);
    if(dateFilter) clauses.push({paymentDate:dateFilter});
    if(status&&PAYMENT_STATUSES.includes(status)) clauses.push({status});
    if(provider&&String(provider).trim()) clauses.push({provider:String(provider).trim()});
    if(department&&String(department).trim()) clauses.push({department:String(department).trim()});
    if(method&&PAYMENT_METHODS.includes(method)) clauses.push({paymentMethod:method});
    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      clauses.push({
        $or:[
          {paymentId:{$regex:pattern,$options:'i'}},
          {invoiceNumber:{$regex:pattern,$options:'i'}},
          {provider:{$regex:pattern,$options:'i'}}
        ]
      });
    }
    const q=clauses.length?{$and:clauses}:{};
    const sortMap={
      date_desc:{paymentDate:-1},
      date_asc:{paymentDate:1},
      amount_desc:{paymentAmount:-1},
      amount_asc:{paymentAmount:1}
    };
    const rows=await Payment.find(q).sort(sortMap[sort]||sortMap.date_desc).limit(1000);

    const esc=v=>`"${String(v??'').replace(/"/g,'""')}"`;
    const headers=[
      'Payment ID','Invoice Number','Related Service / Purchase','Provider','Department',
      'Payment Date','Due Date','Method','Payment Amount (INR)','Amount Paid (INR)','Outstanding (INR)','Status','Reference'
    ];
    const csvLines=[
      headers.map(esc).join(','),
      ...rows.map(r=>[
        r.paymentId,
        r.invoiceNumber||'â€”',
        r.relatedServiceName||r.relatedPurchaseCode||'Standalone',
        r.provider,
        r.department,
        r.paymentDate?new Date(r.paymentDate).toISOString().slice(0,10):'',
        r.dueDate?new Date(r.dueDate).toISOString().slice(0,10):'',
        r.paymentMethod,
        r.paymentAmount,
        r.amountPaid,
        r.outstandingBalance,
        r.status,
        r.transactionReference||''
      ].map(esc).join(','))
    ];

    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',`attachment; filename="primepro-payments-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csvLines.join('\n'));
  }catch(e){next(e)}
}

export async function getPaymentById(req,res,next){
  try{
    const payment=await Payment.findById(req.params.id)
      .populate('recordedBy','name email role')
      .populate('confirmedBy','name email role')
      .populate('relatedService','name provider category amount billingCycle')
      .populate('relatedPurchase','requestId title estimatedAmount status')
      .populate('invoice');

    if(!payment) return res.status(404).json({message:'Payment record not found'});

    const ownedPurchaseIds=req.user.role==='Employee'
      ?(await PurchaseRequest.find({requestedBy:req.user._id}).select('_id')).map(p=>p._id)
      :[];
    if(!canViewPayment(req.user,payment,ownedPurchaseIds)){
      return res.status(403).json({message:'You do not have permission to view this payment record'});
    }
    if(req.user.role==='Manager'&&payment.department!==await userDepartment(req.user))return res.status(403).json({message:'You do not have access to this department payment.'});

    const transactions=await PaymentTransaction.find({payment:payment._id}).sort({transactionDate:-1,createdAt:-1});
    res.json({payment,invoice:payment.invoice||null,transactions});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid payment ID'});
    next(e);
  }
}

export async function createPayment(req,res,next){
  try{
    const {payload,errors}=validatePaymentPayload(req.body);
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }
    if(req.user.role==='Manager')payload.department=await userDepartment(req.user);

    const result=await runWithOptionalTransaction(async session=>{
      let linkedInvoice=null;
      let relatedServiceId=req.body.relatedService||null;
      let relatedServiceName='';
      let relatedPurchaseId=req.body.relatedPurchase||null;
      let relatedPurchaseCode='';
      let invoiceAmount=payload.paymentAmount;
      let invoiceNumber='';

      if(req.body.invoice){
        linkedInvoice=await Invoice.findById(req.body.invoice).session(session||null);
        if(!linkedInvoice) return {status:404,body:{message:'Selected invoice was not found.'}};
        if(req.user.role==='Manager'&&linkedInvoice.department!==await userDepartment(req.user))return {status:403,body:{message:'Selected invoice is outside your department.'}};
        if(linkedInvoice.status==='Cancelled'){
          return {status:400,body:{message:'Cannot record a payment against a cancelled invoice.'}};
        }
        if(linkedInvoice.outstandingBalance<=0||linkedInvoice.status==='Paid'){
          return {status:400,body:{message:'This invoice is already fully paid.'}};
        }
        if(payload.paymentAmount>linkedInvoice.outstandingBalance){
          return {
            status:400,
            body:{
              message:`Payment amount cannot exceed invoice outstanding balance (â‚¹${linkedInvoice.outstandingBalance.toLocaleString('en-IN')}).`,
              errors:{paymentAmount:`Cannot exceed â‚¹${linkedInvoice.outstandingBalance.toLocaleString('en-IN')}.`}
            }
          };
        }
        invoiceNumber=linkedInvoice.invoiceNumber;
        invoiceAmount=linkedInvoice.totalAmount;
        if(!relatedServiceId&&linkedInvoice.relatedService) relatedServiceId=linkedInvoice.relatedService;
        if(!relatedPurchaseId&&linkedInvoice.relatedPurchase) relatedPurchaseId=linkedInvoice.relatedPurchase;
        if(linkedInvoice.relatedServiceName) relatedServiceName=linkedInvoice.relatedServiceName;
        if(linkedInvoice.relatedPurchaseCode) relatedPurchaseCode=linkedInvoice.relatedPurchaseCode;
      }

      if(relatedServiceId){
        const svc=await Service.findById(relatedServiceId).session(session||null);
        if(!svc) return {status:404,body:{message:'Selected service was not found.'}};
        if(req.user.role==='Manager'&&svc.department!==await userDepartment(req.user))return {status:403,body:{message:'Selected service is outside your department.'}};
        relatedServiceName=svc.name;
      }

      if(relatedPurchaseId){
        const pr=await PurchaseRequest.findById(relatedPurchaseId).session(session||null);
        if(!pr) return {status:404,body:{message:'Selected purchase request was not found.'}};
        if(req.user.role==='Manager'&&pr.department!==await userDepartment(req.user))return {status:403,body:{message:'Selected purchase is outside your department.'}};
        if(!['Approved','Processing','Completed'].includes(pr.status)){
          return {status:400,body:{message:'Payments can only be linked to Approved, Processing, or Completed purchase requests.'}};
        }
        relatedPurchaseCode=`${pr.requestId} â€“ ${pr.title}`;
      }

      const startOfToday=computeStartOfToday();
      // Creating a payment never marks it as Paid automatically; confirmation is separate.
      const initialStatus=payload.dueDate<startOfToday?'Overdue':'Pending';

      const paymentId = await generateSequentialCode(
        Payment,
        'paymentId',
        'PAY',
        session
      );

      const transactionId = await generateSequentialCode(
        PaymentTransaction,
        'transactionId',
        'TXN',
        session
      );

      const [created]=await Payment.create([{
        paymentId,
        invoice:linkedInvoice?._id||null,
        invoiceNumber,
        relatedService:relatedServiceId||null,
        relatedServiceName,
        relatedPurchase:relatedPurchaseId||null,
        relatedPurchaseCode,
        provider:payload.provider,
        department:payload.department,
        invoiceAmount,
        paymentAmount:payload.paymentAmount,
        amountPaid:0,
        outstandingBalance:payload.paymentAmount,
        paymentDate:payload.paymentDate,
        dueDate:payload.dueDate,
        paymentMethod:payload.paymentMethod,
        transactionReference:payload.transactionReference,
        description:payload.description,
        internalNotes:payload.internalNotes,
        attachments:payload.attachments||[],
        status:initialStatus,
        recordedBy:req.user._id,
        recordedByName:req.user.name
      }],session?{session}:{});

      await PaymentTransaction.create([{
        transactionId,
        payment:created._id,
        paymentId:created.paymentId,
        invoice:linkedInvoice?._id||null,
        invoiceNumber,
        relatedLabel:relatedServiceName||relatedPurchaseCode||created.provider,
        provider:created.provider,
        department:created.department,
        amount:created.paymentAmount,
        paymentMethod:created.paymentMethod,
        transactionReference:created.transactionReference,
        transactionDate:created.paymentDate,
        status:'Pending',
        actionType:'Created',
        notes:created.description||'Payment record created (awaiting confirmation)',
        recordedBy:req.user._id,
        recordedByName:req.user.name
      }],session?{session}:{});

      await createInAppNotifications({
        roles:['Super Admin','Manager'],
        excludeUserId:req.user._id,
        title:`Payment Scheduled: ${created.paymentId}`,
        message:`${req.user.name} created payment ${created.paymentId} for ${created.provider} (â‚¹${created.paymentAmount.toLocaleString('en-IN')}).`,
        type:'info'
      },session);

      return {status:201,body:created};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError'||e.name==='ValidationError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function confirmPayment(req,res,next){
  try{
    const result=await runWithOptionalTransaction(async session=>{
      const payment=await Payment.findById(req.params.id).session(session||null);
      if(!payment) return {status:404,body:{message:'Payment record not found'}};
      if(req.user.role==='Manager'&&payment.department!==await userDepartment(req.user))return {status:403,body:{message:'You do not have access to this department payment.'}};

      if(['Paid','Cancelled','Refunded'].includes(payment.status)){
        return {status:400,body:{message:`Cannot confirm a payment in "${payment.status}" status.`}};
      }

      const rawAmt=req.body?.amount!==undefined&&req.body?.amount!==''
        ?Number(req.body.amount)
        :payment.outstandingBalance;

      if(!Number.isFinite(rawAmt)||rawAmt<=0){
        return {status:400,body:{message:'Confirmation amount must be greater than 0.'}};
      }
      const confirmAmt=roundCurrency(rawAmt);
      if(confirmAmt>payment.outstandingBalance){
        return {
          status:400,
          body:{message:`Confirmation amount cannot exceed outstanding payment balance (â‚¹${payment.outstandingBalance.toLocaleString('en-IN')}).`}
        };
      }

      const method=req.body?.paymentMethod&&PAYMENT_METHODS.includes(req.body.paymentMethod)
        ?req.body.paymentMethod
        :payment.paymentMethod;
      const ref=req.body?.transactionReference!==undefined
        ?String(req.body.transactionReference).trim().slice(0,120)
        :payment.transactionReference;
      const notes=String(req.body?.notes||'').trim().slice(0,500);
      const txDate=req.body?.paymentDate?new Date(req.body.paymentDate):new Date();
      if(Number.isNaN(txDate.getTime())){
        return {status:400,body:{message:'Confirmation date is invalid.'}};
      }

      let linkedInvoice=null;
      if(payment.invoice){
        linkedInvoice=await Invoice.findById(payment.invoice).session(session||null);
        if(linkedInvoice){
          if(linkedInvoice.status==='Cancelled'){
            return {status:400,body:{message:'Linked invoice has been cancelled.'}};
          }
          if(confirmAmt>linkedInvoice.outstandingBalance){
            return {
              status:400,
              body:{message:`Confirmation amount exceeds linked invoice remaining balance (â‚¹${linkedInvoice.outstandingBalance.toLocaleString('en-IN')}).`}
            };
          }
        }
      }

      const nextAmountPaid=roundCurrency(payment.amountPaid+confirmAmt);
      const nextOutstanding=roundCurrency(Math.max(0,payment.paymentAmount-nextAmountPaid));
      const nextStatus=nextOutstanding===0?'Paid':'Partially Paid';
      const now=new Date();

      const updatedPayment=await Payment.findOneAndUpdate(
        {_id:payment._id,outstandingBalance:{$gte:confirmAmt},status:{$nin:['Paid','Cancelled','Refunded']}},
        {
          amountPaid:nextAmountPaid,
          outstandingBalance:nextOutstanding,
          status:nextStatus,
          paymentMethod:method,
          transactionReference:ref,
          confirmedBy:req.user._id,
          confirmedByName:req.user.name,
          confirmedAt:now
        },
        {returnDocument:'after',session:session||undefined}
      );

      if(!updatedPayment){
        return {status:409,body:{message:'Payment state changed concurrently. Please refresh and try again.'}};
      }

      if(linkedInvoice){
        const invPaid=roundCurrency(linkedInvoice.amountPaid+confirmAmt);
        const invOut=roundCurrency(Math.max(0,linkedInvoice.totalAmount-invPaid));
        const invStatus=invOut===0?'Paid':'Partially Paid';
        await Invoice.findByIdAndUpdate(
          linkedInvoice._id,
          {amountPaid:invPaid,outstandingBalance:invOut,status:invStatus},
          {session:session||undefined}
        );
      }

      const transactionId=await generateSequentialCode(PaymentTransaction,'transactionId','TXN',session);
      await PaymentTransaction.create([{
        transactionId,
        payment:updatedPayment._id,
        paymentId:updatedPayment.paymentId,
        invoice:updatedPayment.invoice||null,
        invoiceNumber:updatedPayment.invoiceNumber||'',
        relatedLabel:updatedPayment.relatedServiceName||updatedPayment.relatedPurchaseCode||updatedPayment.provider,
        provider:updatedPayment.provider,
        department:updatedPayment.department,
        amount:confirmAmt,
        paymentMethod:method,
        transactionReference:ref,
        transactionDate:txDate,
        status:nextStatus,
        actionType:nextOutstanding===0?'Payment Confirmed':'Partial Payment Confirmed',
        notes:notes||(nextOutstanding===0?'Full payment confirmed':'Partial payment confirmed'),
        recordedBy:req.user._id,
        recordedByName:req.user.name
      }],session?{session}:{});

      await createInAppNotifications({
        userIds:[updatedPayment.recordedBy],
        title:`${nextStatus==='Paid'?'Payment Confirmed':'Partial Payment Recorded'}: ${updatedPayment.paymentId}`,
        message:`${req.user.name} confirmed â‚¹${confirmAmt.toLocaleString('en-IN')} for ${updatedPayment.provider}. Remaining balance: â‚¹${nextOutstanding.toLocaleString('en-IN')}.`,
        type:'success'
      },session);

      return {status:200,body:updatedPayment};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid payment ID'});
    next(e);
  }
}

export async function updatePaymentStatus(req,res,next){
  try{
    const targetStatus=req.body?.status;
    const notes=String(req.body?.notes||'').trim().slice(0,500);

    const allowedTransitions={
      Pending:['Processing','Failed','Cancelled'],
      Overdue:['Processing','Failed','Cancelled'],
      Processing:['Failed','Cancelled'],
      Failed:['Pending','Processing','Cancelled'],
      Paid:['Refunded'],
      'Partially Paid':['Refunded']
    };

    const result=await runWithOptionalTransaction(async session=>{
      const payment=await Payment.findById(req.params.id).session(session||null);
      if(!payment) return {status:404,body:{message:'Payment record not found'}};
      if(req.user.role==='Manager'&&payment.department!==await userDepartment(req.user))return {status:403,body:{message:'You do not have access to this department payment.'}};

      const allowed=allowedTransitions[payment.status]||[];
      if(!allowed.includes(targetStatus)){
        return {
          status:400,
          body:{message:`Transition from "${payment.status}" to "${targetStatus||'unknown'}" is not permitted.`}
        };
      }

      if(targetStatus==='Refunded'&&req.user.role!=='Super Admin'){
        return {status:403,body:{message:'Only Super Admin can mark a confirmed payment as Refunded.'}};
      }

      if(['Failed','Cancelled','Refunded'].includes(targetStatus)&&notes.length<3){
        return {status:400,body:{message:'Please enter a reason (at least 3 characters).'}};
      }

      const updateFields={status:targetStatus};
      const refundedAmount=payment.amountPaid;

      if(targetStatus==='Refunded'){
        updateFields.amountPaid=0;
        updateFields.outstandingBalance=payment.paymentAmount;
      }

      const updated=await Payment.findOneAndUpdate(
        {_id:payment._id,status:payment.status},
        updateFields,
        {returnDocument:'after',session:session||undefined}
      );
      if(!updated) return {status:409,body:{message:'Payment state changed concurrently.'}};

      if(targetStatus==='Refunded'&&payment.invoice&&refundedAmount>0){
        const inv=await Invoice.findById(payment.invoice).session(session||null);
        if(inv){
          const invPaid=roundCurrency(Math.max(0,inv.amountPaid-refundedAmount));
          const invOut=roundCurrency(Math.max(0,inv.totalAmount-invPaid));
          const startOfToday=computeStartOfToday();
          const invStatus=invOut===0?'Paid':invPaid>0?'Partially Paid':inv.dueDate<startOfToday?'Overdue':'Issued';
          await Invoice.findByIdAndUpdate(inv._id,{amountPaid:invPaid,outstandingBalance:invOut,status:invStatus},{session:session||undefined});
        }
      }

      const actionMap={
        Processing:'Processing',
        Failed:'Marked Failed',
        Refunded:'Refunded',
        Cancelled:'Cancelled',
        Pending:'Created'
      };

      const transactionId=await generateSequentialCode(PaymentTransaction,'transactionId','TXN',session);
      await PaymentTransaction.create([{
        transactionId,
        payment:updated._id,
        paymentId:updated.paymentId,
        invoice:updated.invoice||null,
        invoiceNumber:updated.invoiceNumber||'',
        relatedLabel:updated.relatedServiceName||updated.relatedPurchaseCode||updated.provider,
        provider:updated.provider,
        department:updated.department,
        amount:targetStatus==='Refunded'?refundedAmount:updated.paymentAmount,
        paymentMethod:updated.paymentMethod,
        transactionReference:updated.transactionReference,
        transactionDate:new Date(),
        status:targetStatus,
        actionType:actionMap[targetStatus]||'Processing',
        notes:notes||`Status changed to ${targetStatus}`,
        recordedBy:req.user._id,
        recordedByName:req.user.name
      }],session?{session}:{});

      if(['Failed','Refunded'].includes(targetStatus)){
        await createInAppNotifications({
          userIds:[updated.recordedBy],
          title:`Payment ${targetStatus}: ${updated.paymentId}`,
          message:`${updated.paymentId} (${updated.provider}) was marked ${targetStatus} by ${req.user.name}.`,
          type:targetStatus==='Failed'?'danger':'warning'
        },session);
      }

      return {status:200,body:updated};
    });

    res.status(result.status).json(result.body);
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid payment ID'});
    next(e);
  }
}

export async function listInvoices(req,res,next){
  try{
    const {
      search,
      status,
      provider,
      department,
      startDate,
      endDate,
      sort='date_desc',
      page=1,
      limit=12
    }=req.query;

    const {filter:dateFilter,error}=buildDateRangeFilter({range:startDate||endDate?'custom':'all',startDate,endDate});
    if(error) return res.status(400).json({message:error});

    const scope=await getScopedInvoiceFilter(req.user);
    const clauses=[];
    if(Object.keys(scope).length) clauses.push(scope);
    if(dateFilter) clauses.push({invoiceDate:dateFilter});

    const startOfToday=computeStartOfToday();
    if(status==='Overdue'){
      clauses.push({
        $or:[
          {status:'Overdue'},
          {status:{$in:['Issued','Pending','Partially Paid']},dueDate:{$lt:startOfToday},outstandingBalance:{$gt:0}}
        ]
      });
    }else if(status&&INVOICE_STATUSES.includes(status)){
      clauses.push({status});
    }

    if(provider&&String(provider).trim()) clauses.push({provider:String(provider).trim()});
    if(department&&String(department).trim()) clauses.push({department:String(department).trim()});
    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      clauses.push({
        $or:[
          {invoiceNumber:{$regex:pattern,$options:'i'}},
          {provider:{$regex:pattern,$options:'i'}},
          {department:{$regex:pattern,$options:'i'}},
          {relatedServiceName:{$regex:pattern,$options:'i'}},
          {relatedPurchaseCode:{$regex:pattern,$options:'i'}}
        ]
      });
    }

    const q=clauses.length?{$and:clauses}:{};
    const sortMap={
      date_desc:{invoiceDate:-1,createdAt:-1},
      date_asc:{invoiceDate:1,createdAt:1},
      amount_desc:{totalAmount:-1,invoiceDate:-1},
      amount_asc:{totalAmount:1,invoiceDate:-1}
    };

    const safeLimit=Math.min(Math.max(Number(limit)||12,1),100);
    const safePage=Math.max(Number(page)||1,1);

    const [items,total]=await Promise.all([
      Invoice.find(q)
        .populate('createdBy','name email role')
        .sort(sortMap[sort]||sortMap.date_desc)
        .skip((safePage-1)*safeLimit)
        .limit(safeLimit),
      Invoice.countDocuments(q)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}

export async function getInvoiceById(req,res,next){
  try{
    const invoice=await Invoice.findById(req.params.id)
      .populate('createdBy','name email role')
      .populate('relatedService','name provider plan billingCycle')
      .populate('relatedPurchase','requestId title estimatedAmount');
    if(!invoice) return res.status(404).json({message:'Invoice not found'});

    const ownedPurchaseIds=req.user.role==='Employee'
      ?(await PurchaseRequest.find({requestedBy:req.user._id}).select('_id')).map(p=>p._id)
      :[];
    if(!canViewInvoice(req.user,invoice,ownedPurchaseIds)){
      return res.status(403).json({message:'You do not have permission to view this invoice'});
    }
    if(req.user.role==='Manager'&&invoice.department!==await userDepartment(req.user))return res.status(403).json({message:'You do not have access to this department invoice.'});

    const [payments,transactions]=await Promise.all([
      Payment.find({invoice:invoice._id}).sort({paymentDate:-1}),
      PaymentTransaction.find({invoice:invoice._id}).sort({transactionDate:-1,createdAt:-1})
    ]);

    res.json({invoice,payments,transactions});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid invoice ID'});
    next(e);
  }
}

export async function createInvoice(req,res,next){
  try{
    const {payload,errors}=validateInvoicePayload(req.body,{isUpdate:false});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }
    if(req.user.role==='Manager')payload.department=await userDepartment(req.user);

    let relatedServiceId=req.body.relatedService||null;
    let relatedServiceName='';
    let relatedPurchaseId=req.body.relatedPurchase||null;
    let relatedPurchaseCode='';

    if(relatedServiceId){
      const svc=await Service.findById(relatedServiceId);
      if(!svc) return res.status(404).json({message:'Selected service not found'});
      if(req.user.role==='Manager'&&svc.department!==await userDepartment(req.user))return res.status(403).json({message:'Selected service is outside your department.'});
      relatedServiceName=svc.name;
    }

    if(relatedPurchaseId){
      const pr=await PurchaseRequest.findById(relatedPurchaseId);
      if(!pr) return res.status(404).json({message:'Selected purchase request not found'});
      if(req.user.role==='Manager'&&pr.department!==await userDepartment(req.user))return res.status(403).json({message:'Selected purchase is outside your department.'});
      if(!['Approved','Processing','Completed'].includes(pr.status)){
        return res.status(400).json({message:'Invoices can only link to Approved, Processing, or Completed purchase requests.'});
      }
      relatedPurchaseCode=`${pr.requestId} â€“ ${pr.title}`;
    }

    if(!payload.providerDetails?.email){
      const provDoc=await Provider.findOne({name:payload.provider});
      if(provDoc){
        payload.providerDetails={
          address:payload.providerDetails?.address||'',
          contactName:payload.providerDetails?.contactName||provDoc.contactName||'',
          email:provDoc.email||'',
          phone:payload.providerDetails?.phone||provDoc.phone||''
        };
      }
    }

    const invoiceNumber=await generateSequentialCode(Invoice,'invoiceNumber','INV');
    const startOfToday=computeStartOfToday();
    const initialStatus=req.body.status==='Draft'
      ?'Draft'
      :payload.dueDate<startOfToday?'Overdue':'Issued';

    const created=await Invoice.create({
      ...payload,
      invoiceNumber,
      relatedService:relatedServiceId||null,
      relatedServiceName,
      relatedPurchase:relatedPurchaseId||null,
      relatedPurchaseCode,
      amountPaid:0,
      outstandingBalance:payload.totalAmount,
      status:initialStatus,
      createdBy:req.user._id,
      createdByName:req.user.name
    });

    res.status(201).json(created);
  }catch(e){
    if(e.name==='CastError'||e.name==='ValidationError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function updateInvoice(req,res,next){
  try{
    const existing=await Invoice.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Invoice not found'});
    if(req.user.role==='Manager'&&existing.department!==await userDepartment(req.user))return res.status(403).json({message:'You do not have access to this department invoice.'});

    if(['Paid','Cancelled'].includes(existing.status)){
      return res.status(400).json({message:`Invoices in "${existing.status}" status cannot be edited.`});
    }

    const {payload,errors}=validateInvoicePayload(req.body,{isUpdate:true});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }

    const effectiveInvoiceDate=payload.invoiceDate||existing.invoiceDate;
    const effectiveDueDate=payload.dueDate||existing.dueDate;
    if(effectiveDueDate<effectiveInvoiceDate){
      return res.status(400).json({message:'Due date cannot be earlier than invoice date.',errors:{dueDate:'Due date cannot be earlier than invoice date.'}});
    }

    if(payload.subtotal!==undefined||payload.taxRate!==undefined){
      const sub=payload.subtotal!==undefined?payload.subtotal:existing.subtotal;
      const rate=payload.taxRate!==undefined?payload.taxRate:existing.taxRate;
      payload.taxAmount=roundCurrency(sub*(rate/100));
      payload.totalAmount=roundCurrency(sub+payload.taxAmount);
    }

    const nextTotal=payload.totalAmount!==undefined?payload.totalAmount:existing.totalAmount;
    if(nextTotal<existing.amountPaid){
      return res.status(400).json({
        message:`Invoice total cannot be lower than already confirmed paid amount (â‚¹${existing.amountPaid.toLocaleString('en-IN')}).`
      });
    }

    payload.outstandingBalance=roundCurrency(Math.max(0,nextTotal-existing.amountPaid));
    if(req.body.status==='Cancelled'&&existing.amountPaid===0){
      payload.status='Cancelled';
    }else if(payload.outstandingBalance===0&&nextTotal>0){
      payload.status='Paid';
    }else if(existing.amountPaid>0){
      payload.status='Partially Paid';
    }else if(req.body.status==='Issued'&&existing.status==='Draft'){
      payload.status=effectiveDueDate<computeStartOfToday()?'Overdue':'Issued';
    }

    const updated=await Invoice.findByIdAndUpdate(existing._id,payload,{returnDocument:'after',runValidators:true});
    res.json(updated);
  }catch(e){
    if(e.name==='CastError'||e.name==='ValidationError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function listPaymentHistory(req,res,next){
  try{
    const {
      search,
      status,
      method,
      provider,
      department,
      startDate,
      endDate,
      page=1,
      limit=15
    }=req.query;

    const {filter:dateFilter,error}=buildDateRangeFilter({range:startDate||endDate?'custom':'all',startDate,endDate});
    if(error) return res.status(400).json({message:error});

    const clauses=[];
    if(req.user.role==='Employee'){
      const scope=await getScopedFilter(req.user);
      const scopedPayments=await Payment.find(scope).select('_id');
      clauses.push({payment:{$in:scopedPayments.map(p=>p._id)}});
    }
    if(dateFilter) clauses.push({transactionDate:dateFilter});
    if(status&&PAYMENT_STATUSES.includes(status)) clauses.push({status});
    if(method&&PAYMENT_METHODS.includes(method)) clauses.push({paymentMethod:method});
    if(provider&&String(provider).trim()) clauses.push({provider:String(provider).trim()});
    if(department&&String(department).trim()) clauses.push({department:String(department).trim()});

    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      clauses.push({
        $or:[
          {transactionId:{$regex:pattern,$options:'i'}},
          {paymentId:{$regex:pattern,$options:'i'}},
          {invoiceNumber:{$regex:pattern,$options:'i'}},
          {relatedLabel:{$regex:pattern,$options:'i'}},
          {provider:{$regex:pattern,$options:'i'}},
          {transactionReference:{$regex:pattern,$options:'i'}},
          {recordedByName:{$regex:pattern,$options:'i'}}
        ]
      });
    }

    const q=clauses.length?{$and:clauses}:{};
    const safeLimit=Math.min(Math.max(Number(limit)||15,1),100);
    const safePage=Math.max(Number(page)||1,1);

    const [items,total]=await Promise.all([
      PaymentTransaction.find(q)
        .sort({transactionDate:-1,createdAt:-1})
        .skip((safePage-1)*safeLimit)
        .limit(safeLimit),
      PaymentTransaction.countDocuments(q)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}
