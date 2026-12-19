import mongoose from 'mongoose';
import PurchaseRequest from '../models/PurchaseRequest.js';
import ApprovalConfiguration from '../models/ApprovalConfiguration.js';

export const PURCHASE_PRIORITIES=['Low','Medium','High','Urgent'];
export const PURCHASE_STATUSES=[
  'Draft',
  'Submitted',
  'Pending Approval',
  'Changes Requested',
  'Approved',
  'Rejected',
  'Processing',
  'Completed',
  'Cancelled'
];

export function escapeRegex(value){
  return String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
}

export async function getApprovalConfig(session=null){
  let cfg=await ApprovalConfiguration.findOne({key:'default'}).session(session||null);
  if(!cfg){
    const created=await ApprovalConfiguration.create([{key:'default'}],session?{session}:{});
    cfg=created[0];
  }
  return cfg;
}

export function buildApprovalChain({estimatedAmount,priority,requesterRole,config}){
  const threshold=Number(config?.singleLevelMaxAmount??50000);
  const needsMultiLevel=
    Number(estimatedAmount)>threshold||
    (Boolean(config?.urgentRequiresFinalAdmin)&&priority==='Urgent');

  if(requesterRole==='Manager'){
    return [
      {level:1,role:'Super Admin',label:'Super Admin Final Approval',status:'Pending'}
    ];
  }

  if(requesterRole==='Super Admin'){
    return [
      {level:1,role:'Manager',label:'Manager Review',status:'Pending'}
    ];
  }

  if(needsMultiLevel){
    return [
      {level:1,role:'Manager',label:'Manager Review',status:'Pending'},
      {level:2,role:'Super Admin',label:'Super Admin Final Approval',status:'Pending'}
    ];
  }

  return [
    {level:1,role:'Manager',label:'Manager Approval',status:'Pending'}
  ];
}

export async function generateRequestId(session=null){
  const year=new Date().getFullYear();
  const prefix=`PR-${year}-`;
  const latest=await PurchaseRequest.findOne({requestId:{$regex:`^${prefix}`}})
    .sort({requestId:-1})
    .select('requestId')
    .session(session||null);
  let nextNum=1;
  if(latest?.requestId){
    const tail=Number(latest.requestId.slice(prefix.length));
    if(Number.isFinite(tail)) nextNum=tail+1;
  }
  return `${prefix}${String(nextNum).padStart(4,'0')}`;
}

export async function runWithOptionalTransaction(work){
  const session=await mongoose.startSession();
  try{
    let result;
    await session.withTransaction(async()=>{
      result=await work(session);
    });
    return result;
  }catch(err){
    const msg=String(err?.message||'');
    const isUnsupportedTx=
      err?.code===20&&err?.codeName==='IllegalOperation'&&(
        msg.includes('Transaction numbers are only allowed on a replica set')||
        msg.includes('Only servers in a sharded cluster can start a new transaction')
      );
    const isLocalDevelopment=
      process.env.NODE_ENV==='development'&&
      !process.env.VERCEL&&
      !['preview','production'].includes(process.env.VERCEL_ENV);
    if(isUnsupportedTx&&isLocalDevelopment){
      return work(null);
    }
    throw err;
  }finally{
    await session.endSession();
  }
}

function sanitizeAttachments(raw){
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

export function validatePurchasePayload(body,{isUpdate=false,existing=null}={}){
  const errors={};
  const payload={};

  if(!isUpdate||body.title!==undefined){
    const title=typeof body.title==='string'?body.title.trim():'';
    if(title.length<3) errors.title='Purchase title must be at least 3 characters.';
    else payload.title=title;
  }

  if(body.description!==undefined){
    payload.description=String(body.description).trim();
  }

  if(!isUpdate||body.department!==undefined){
    const dept=typeof body.department==='string'?body.department.trim():'';
    if(!dept) errors.department='Department is required.';
    else payload.department=dept;
  }

  if(!isUpdate||body.provider!==undefined){
    const provider=typeof body.provider==='string'?body.provider.trim():'';
    if(provider.length<2) errors.provider='Vendor / Provider must be at least 2 characters.';
    else payload.provider=provider;
  }

  if(body.category!==undefined){
    payload.category=String(body.category).trim()||'Software Licenses';
  }

  if(!isUpdate||body.itemName!==undefined){
    const itemName=typeof body.itemName==='string'?body.itemName.trim():'';
    if(itemName.length<2) errors.itemName='Item name must be at least 2 characters.';
    else payload.itemName=itemName;
  }

  const rawQty=body.quantity!==undefined?body.quantity:existing?.quantity;
  const qty=Number(rawQty);
  if(!isUpdate||body.quantity!==undefined){
    if(!Number.isFinite(qty)||qty<1||!Number.isInteger(qty)){
      errors.quantity='Quantity must be a whole number of at least 1.';
    }else{
      payload.quantity=qty;
    }
  }

  const rawPrice=body.unitPrice!==undefined?body.unitPrice:existing?.unitPrice;
  const price=Number(rawPrice);
  if(!isUpdate||body.unitPrice!==undefined){
    if(!Number.isFinite(price)||price<=0){
      errors.unitPrice='Unit price must be greater than 0.';
    }else{
      payload.unitPrice=Math.round(price*100)/100;
    }
  }

  if(!errors.quantity&&!errors.unitPrice){
    const calcQty=payload.quantity??existing?.quantity??0;
    const calcPrice=payload.unitPrice??existing?.unitPrice??0;
    payload.estimatedAmount=Math.round(calcQty*calcPrice*100)/100;
  }

  if(!isUpdate||body.priority!==undefined){
    const priority=body.priority||'Medium';
    if(!PURCHASE_PRIORITIES.includes(priority)){
      errors.priority=`Priority must be one of: ${PURCHASE_PRIORITIES.join(', ')}.`;
    }else{
      payload.priority=priority;
    }
  }

  if(!isUpdate||body.expectedPurchaseDate!==undefined){
    if(!body.expectedPurchaseDate){
      errors.expectedPurchaseDate='Expected purchase date is required.';
    }else{
      const rawDate=String(body.expectedPurchaseDate).trim();
      const expDate=new Date(rawDate);
      if(Number.isNaN(expDate.getTime())){
        errors.expectedPurchaseDate='Expected purchase date is invalid.';
      }else{
        const now=new Date();
        const todayStr=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
        const isIsoDateOnly=/^\d{4}-\d{2}-\d{2}$/.test(rawDate);
        const isPast=isIsoDateOnly
          ?rawDate<todayStr
          :expDate<new Date(now.getFullYear(),now.getMonth(),now.getDate());
        if(!isUpdate&&isPast){
          errors.expectedPurchaseDate='Expected purchase date cannot be in the past.';
        }else{
          payload.expectedPurchaseDate=expDate;
        }
      }
    }
  }

  if(!isUpdate||body.businessJustification!==undefined){
    const just=typeof body.businessJustification==='string'?body.businessJustification.trim():'';
    if(just.length<5) errors.businessJustification='Business justification must be at least 5 characters.';
    else payload.businessJustification=just;
  }

  if(body.attachments!==undefined){
    const {attachments,error}=sanitizeAttachments(body.attachments);
    if(error) errors.attachments=error;
    else payload.attachments=attachments;
  }

  return {payload,errors};
}
