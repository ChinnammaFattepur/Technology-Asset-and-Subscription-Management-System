import {escapeRegex,runWithOptionalTransaction} from './purchaseWorkflow.js';

export {escapeRegex,runWithOptionalTransaction};

export const PAYMENT_METHODS=[
  'Bank Transfer',
  'UPI',
  'Credit Card',
  'Debit Card',
  'Cash',
  'Cheque',
  'Other'
];

export const PAYMENT_STATUSES=[
  'Pending',
  'Processing',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Failed',
  'Refunded',
  'Cancelled'
];

export const INVOICE_STATUSES=[
  'Draft',
  'Issued',
  'Pending',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled'
];

export function roundCurrency(value){
  return Math.round((Number(value)||0)*100)/100;
}

export async function generateSequentialCode(Model,field,prefixBase,session=null){
  const year=new Date().getFullYear();
  const prefix=`${prefixBase}-${year}-`;
  const latest=await Model.findOne({[field]:{$regex:`^${prefix}`}})
    .sort({[field]:-1})
    .select(field)
    .session(session||null);
  let nextNum=1;
  if(latest?.[field]){
    const tail=Number(String(latest[field]).slice(prefix.length));
    if(Number.isFinite(tail)) nextNum=tail+1;
  }
  return `${prefix}${String(nextNum).padStart(4,'0')}`;
}

export function buildDateRangeFilter({range='all',startDate,endDate}){
  const now=new Date();
  const startOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,0,0);
  const endOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate(),23,59,59,999);

  if(range==='today'){
    return {filter:{$gte:startOfToday,$lte:endOfToday},error:null};
  }
  if(range==='week'){
    const startOfWeek=new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate()-startOfWeek.getDay());
    const endOfWeek=new Date(startOfWeek);
    endOfWeek.setDate(endOfWeek.getDate()+6);
    endOfWeek.setHours(23,59,59,999);
    return {filter:{$gte:startOfWeek,$lte:endOfWeek},error:null};
  }
  if(range==='month'){
    const startOfMonth=new Date(now.getFullYear(),now.getMonth(),1,0,0,0,0);
    const endOfMonth=new Date(now.getFullYear(),now.getMonth()+1,0,23,59,59,999);
    return {filter:{$gte:startOfMonth,$lte:endOfMonth},error:null};
  }
  if(range==='year'){
    const startOfYear=new Date(now.getFullYear(),0,1,0,0,0,0);
    const endOfYear=new Date(now.getFullYear(),11,31,23,59,59,999);
    return {filter:{$gte:startOfYear,$lte:endOfYear},error:null};
  }
  if(range==='custom'||startDate||endDate){
    const filter={};
    if(startDate){
      const s=new Date(startDate);
      if(Number.isNaN(s.getTime())) return {filter:null,error:'Invalid start date.'};
      s.setHours(0,0,0,0);
      filter.$gte=s;
    }
    if(endDate){
      const e=new Date(endDate);
      if(Number.isNaN(e.getTime())) return {filter:null,error:'Invalid end date.'};
      e.setHours(23,59,59,999);
      filter.$lte=e;
    }
    if(filter.$gte&&filter.$lte&&filter.$lte<filter.$gte){
      return {filter:null,error:'End date cannot be earlier than start date.'};
    }
    return {filter:Object.keys(filter).length?filter:null,error:null};
  }
  return {filter:null,error:null};
}

export function sanitizePaymentAttachments(raw){
  if(!Array.isArray(raw)) return {attachments:[],error:null};
  const clean=[];
  for(const item of raw.slice(0,10)){
    if(!item||typeof item!=='object') continue;
    const name=String(item.name||'').trim();
    if(!name) continue;
    const url=String(item.url||'').trim();
    if(url&&!/^(https?:\/\/|\/)/i.test(url)){
      return {attachments:[],error:'Attachment URLs must start with https://, http://, or /.'};
    }
    clean.push({
      name:name.slice(0,140),
      url:url.slice(0,500),
      type:String(item.type||'document').trim().slice(0,40),
      size:Math.max(0,Number(item.size)||0)
    });
  }
  return {attachments:clean,error:null};
}

export function validateInvoicePayload(body,{isUpdate=false}={}){
  const errors={};
  const payload={};

  if(!isUpdate||body.provider!==undefined){
    const provider=typeof body.provider==='string'?body.provider.trim():'';
    if(provider.length<2) errors.provider='Provider name must be at least 2 characters.';
    else payload.provider=provider;
  }

  if(!isUpdate||body.department!==undefined){
    const department=typeof body.department==='string'?body.department.trim():'';
    if(!department) errors.department='Department is required.';
    else payload.department=department;
  }

  if(body.providerDetails!==undefined&&typeof body.providerDetails==='object'&&body.providerDetails!==null){
    payload.providerDetails={
      address:String(body.providerDetails.address||'').trim().slice(0,300),
      contactName:String(body.providerDetails.contactName||'').trim().slice(0,120),
      email:String(body.providerDetails.email||'').trim().slice(0,140),
      phone:String(body.providerDetails.phone||'').trim().slice(0,40)
    };
  }

  if(body.description!==undefined) payload.description=String(body.description).trim();
  if(body.paymentTerms!==undefined) payload.paymentTerms=String(body.paymentTerms).trim();
  if(body.notes!==undefined) payload.notes=String(body.notes).trim();

  if(!isUpdate||body.invoiceDate!==undefined){
    const raw=body.invoiceDate||new Date().toISOString().slice(0,10);
    const d=new Date(raw);
    if(Number.isNaN(d.getTime())) errors.invoiceDate='Invoice date is invalid.';
    else payload.invoiceDate=d;
  }

  if(!isUpdate||body.dueDate!==undefined){
    if(!body.dueDate){
      errors.dueDate='Due date is required.';
    }else{
      const d=new Date(body.dueDate);
      if(Number.isNaN(d.getTime())) errors.dueDate='Due date is invalid.';
      else payload.dueDate=d;
    }
  }

  if(payload.invoiceDate&&payload.dueDate&&payload.dueDate<payload.invoiceDate){
    errors.dueDate='Due date cannot be earlier than invoice date.';
  }

  if(!isUpdate||body.taxRate!==undefined){
    const taxRate=body.taxRate===''||body.taxRate===undefined?0:Number(body.taxRate);
    if(!Number.isFinite(taxRate)||taxRate<0||taxRate>100){
      errors.taxRate='Tax rate must be between 0% and 100%.';
    }else{
      payload.taxRate=roundCurrency(taxRate);
    }
  }

  if(!isUpdate||body.items!==undefined){
    const rawItems=Array.isArray(body.items)?body.items:[];
    if(!rawItems.length){
      errors.items='At least one invoice line item is required.';
    }else{
      const cleanItems=[];
      for(let i=0;i<rawItems.length;i++){
        const it=rawItems[i]||{};
        const desc=String(it.description||'').trim();
        const qty=Number(it.quantity);
        const unitPrice=Number(it.unitPrice);
        if(desc.length<2){
          errors.items=`Item #${i+1} description must be at least 2 characters.`;
          break;
        }
        if(!Number.isFinite(qty)||qty<1||!Number.isInteger(qty)){
          errors.items=`Item #${i+1} quantity must be a whole number of at least 1.`;
          break;
        }
        if(!Number.isFinite(unitPrice)||unitPrice<0){
          errors.items=`Item #${i+1} unit price must be 0 or greater.`;
          break;
        }
        cleanItems.push({
          description:desc.slice(0,200),
          quantity:qty,
          unitPrice:roundCurrency(unitPrice),
          subtotal:roundCurrency(qty*roundCurrency(unitPrice))
        });
      }
      if(!errors.items){
        payload.items=cleanItems;
        payload.subtotal=roundCurrency(cleanItems.reduce((sum,it)=>sum+it.subtotal,0));
      }
    }
  }

  if(payload.subtotal!==undefined&&!errors.taxRate){
    const rate=payload.taxRate??0;
    payload.taxAmount=roundCurrency(payload.subtotal*(rate/100));
    payload.totalAmount=roundCurrency(payload.subtotal+payload.taxAmount);
  }

  return {payload,errors};
}

export function validatePaymentPayload(body){
  const errors={};
  const payload={};

  const provider=typeof body.provider==='string'?body.provider.trim():'';
  if(provider.length<2) errors.provider='Provider name must be at least 2 characters.';
  else payload.provider=provider;

  const department=typeof body.department==='string'?body.department.trim():'';
  if(!department) errors.department='Department is required.';
  else payload.department=department;

  const amt=Number(body.paymentAmount);
  if(!Number.isFinite(amt)||amt<=0){
    errors.paymentAmount='Payment amount must be greater than 0.';
  }else{
    payload.paymentAmount=roundCurrency(amt);
  }

  const rawPayDate=body.paymentDate||new Date().toISOString().slice(0,10);
  const payDate=new Date(rawPayDate);
  if(Number.isNaN(payDate.getTime())){
    errors.paymentDate='Payment date is invalid.';
  }else{
    payload.paymentDate=payDate;
  }

  if(!body.dueDate){
    errors.dueDate='Due date is required.';
  }else{
    const due=new Date(body.dueDate);
    if(Number.isNaN(due.getTime())){
      errors.dueDate='Due date is invalid.';
    }else{
      payload.dueDate=due;
    }
  }

  if(!PAYMENT_METHODS.includes(body.paymentMethod)){
    errors.paymentMethod=`Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.`;
  }else{
    payload.paymentMethod=body.paymentMethod;
  }

  payload.transactionReference=String(body.transactionReference||'').trim().slice(0,120);
  payload.description=String(body.description||'').trim().slice(0,500);
  payload.internalNotes=String(body.internalNotes||'').trim().slice(0,1000);

  if(body.attachments!==undefined){
    const {attachments,error}=sanitizePaymentAttachments(body.attachments);
    if(error) errors.attachments=error;
    else payload.attachments=attachments;
  }

  return {payload,errors};
}
