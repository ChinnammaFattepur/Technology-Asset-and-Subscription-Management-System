import Service from '../models/Service.js';
import {andFilters,departmentScope,userDepartmentName} from '../utils/recordScope.js';

const ALLOWED_BILLING_CYCLES=['Monthly','Quarterly','Yearly','One-time'];
const ALLOWED_STATUSES=['Active','Upcoming','Expired','Cancelled'];
const SORT_MAP={
  renewal_asc:{renewalDate:1,createdAt:-1},
  renewal_desc:{renewalDate:-1,createdAt:-1},
  amount_desc:{amount:-1,name:1},
  amount_asc:{amount:1,name:1},
  name_asc:{name:1},
  name_desc:{name:-1},
  newest:{createdAt:-1}
};

function escapeRegex(value){
  return String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
}

function validateServicePayload(body,{isUpdate=false}={}){
  const errors={};
  const payload={};

  if(!isUpdate||body.name!==undefined){
    const name=typeof body.name==='string'?body.name.trim():'';
    if(name.length<2) errors.name='Service name must be at least 2 characters.';
    else payload.name=name;
  }

  if(!isUpdate||body.provider!==undefined){
    const provider=typeof body.provider==='string'?body.provider.trim():'';
    if(provider.length<2) errors.provider='Provider name must be at least 2 characters.';
    else payload.provider=provider;
  }

  if(body.category!==undefined){
    const category=String(body.category).trim();
    payload.category=category||'Other';
  }

  if(body.plan!==undefined) payload.plan=String(body.plan).trim();

  if(body.department!==undefined){
    const department=String(body.department).trim();
    payload.department=department||'Unassigned';
  }

  if(body.notes!==undefined) payload.notes=String(body.notes).trim();

  if(body.amount!==undefined&&body.amount!==''){
    const num=Number(body.amount);
    if(!Number.isFinite(num)||num<0) errors.amount='Amount must be a valid number of 0 or greater.';
    else payload.amount=num;
  }else if(isUpdate&&body.amount===''){
    payload.amount=0;
  }

  if(body.billingCycle!==undefined&&body.billingCycle!==''){
    if(!ALLOWED_BILLING_CYCLES.includes(body.billingCycle)){
      errors.billingCycle=`Billing cycle must be one of: ${ALLOWED_BILLING_CYCLES.join(', ')}.`;
    }else{
      payload.billingCycle=body.billingCycle;
    }
  }

  if(body.status!==undefined&&body.status!==''){
    if(!ALLOWED_STATUSES.includes(body.status)){
      errors.status=`Status must be one of: ${ALLOWED_STATUSES.join(', ')}.`;
    }else{
      payload.status=body.status;
    }
  }

  if(body.startDate!==undefined){
    if(body.startDate===''||body.startDate===null){
      payload.startDate=null;
    }else{
      const d=new Date(body.startDate);
      if(Number.isNaN(d.getTime())) errors.startDate='Start date is invalid.';
      else payload.startDate=d;
    }
  }

  if(body.renewalDate!==undefined){
    if(body.renewalDate===''||body.renewalDate===null){
      payload.renewalDate=null;
    }else{
      const d=new Date(body.renewalDate);
      if(Number.isNaN(d.getTime())) errors.renewalDate='Renewal date is invalid.';
      else payload.renewalDate=d;
    }
  }

  if(payload.startDate&&payload.renewalDate&&payload.renewalDate<payload.startDate){
    errors.renewalDate='Renewal date cannot be earlier than start date.';
  }

  if(body.autoRenew!==undefined){
    payload.autoRenew=body.autoRenew===true||body.autoRenew==='true'||body.autoRenew==='on';
  }

  return {payload,errors};
}

export async function listServices(req,res,next){
  try{
    const {search,status,category,department,sort='renewal_asc',page=1,limit=20}=req.query;
    const q={};
    if(status) q.status=status;
    if(category) q.category=category;
    if(department) q.department=department;
    if(search&&String(search).trim()){
      const safePattern=escapeRegex(String(search).trim());
      q.$or=[
        {name:{$regex:safePattern,$options:'i'}},
        {provider:{$regex:safePattern,$options:'i'}},
        {category:{$regex:safePattern,$options:'i'}},
        {department:{$regex:safePattern,$options:'i'}},
        {plan:{$regex:safePattern,$options:'i'}}
      ];
    }

    const safeLimit=Math.min(Math.max(Number(limit)||20,1),100);
    const safePage=Math.max(Number(page)||1,1);
    const sortSpec=SORT_MAP[sort]||SORT_MAP.renewal_asc;

    const scope=req.user.role==='Employee'?{owner:req.user._id}:await departmentScope(req.user);
    const filter=andFilters(scope,q);
    const [items,total]=await Promise.all([
      Service.find(filter).sort(sortSpec).skip((safePage-1)*safeLimit).limit(safeLimit),
      Service.countDocuments(filter)
    ]);

    res.json({
      items,
      total,
      page:safePage,
      pages:Math.max(1,Math.ceil(total/safeLimit))
    });
  }catch(e){next(e)}
}

export async function createService(req,res,next){
  try{
    const {payload,errors}=validateServicePayload(req.body,{isUpdate:false});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }
    if(req.user.role==='Manager')payload.department=await userDepartmentName(req.user);
    const item=await Service.create(payload);
    res.status(201).json(item);
  }catch(e){
    if(e.name==='ValidationError'||e.name==='CastError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function updateService(req,res,next){
  try{
    const {payload,errors}=validateServicePayload(req.body,{isUpdate:true});
    if(Object.keys(errors).length){
      return res.status(400).json({message:Object.values(errors)[0],errors});
    }
    const existing=await Service.findById(req.params.id);
    if(!existing) return res.status(404).json({message:'Service not found'});
    if(req.user.role==='Manager'){
      const department=await userDepartmentName(req.user);
      if(existing.department!==department) return res.status(403).json({message:'You do not have access to this department service.'});
      if(payload.department!==undefined&&payload.department!==department) return res.status(403).json({message:'Managers cannot move services outside their department.'});
    }

    const effectiveStart=payload.startDate!==undefined?payload.startDate:existing.startDate;
    const effectiveRenewal=payload.renewalDate!==undefined?payload.renewalDate:existing.renewalDate;
    if(effectiveStart&&effectiveRenewal&&effectiveRenewal<effectiveStart){
      return res.status(400).json({
        message:'Renewal date cannot be earlier than start date.',
        errors:{renewalDate:'Renewal date cannot be earlier than start date.'}
      });
    }

    const item=await Service.findByIdAndUpdate(req.params.id,payload,{returnDocument:'after',runValidators:true});
    res.json(item);
  }catch(e){
    if(e.name==='ValidationError'||e.name==='CastError') return res.status(400).json({message:e.message});
    next(e);
  }
}

export async function deleteService(req,res,next){
  try{
    if(req.user.role==='Manager'){
      const existing=await Service.findById(req.params.id).select('department');
      if(!existing) return res.status(404).json({message:'Service not found'});
      if(existing.department!==await userDepartmentName(req.user)) return res.status(403).json({message:'You do not have access to this department service.'});
    }
    const item=await Service.findByIdAndDelete(req.params.id);
    if(!item) return res.status(404).json({message:'Service not found'});
    res.json({message:'Service deleted'});
  }catch(e){
    if(e.name==='CastError') return res.status(400).json({message:'Invalid service identifier'});
    next(e);
  }
}
