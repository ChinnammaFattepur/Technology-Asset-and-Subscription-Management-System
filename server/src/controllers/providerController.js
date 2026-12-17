import mongoose from 'mongoose';
import Provider from '../models/Provider.js';
import Category from '../models/Category.js';
import Department from '../models/Department.js';
import Service from '../models/Service.js';
import PurchaseRequest from '../models/PurchaseRequest.js';
import Payment from '../models/Payment.js';
import PaymentTransaction from '../models/PaymentTransaction.js';
import Invoice from '../models/Invoice.js';
import Document from '../models/Document.js';

const DAY=86400000;
const WRITE_ROLES=['Super Admin'];
const escapeRegex=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const normalizeName=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const dateWindow=()=>({$gte:new Date(),$lte:new Date(Date.now()+30*DAY)});
const round=value=>Math.round((Number(value)||0)*100)/100;

export async function accessScope(user){
 if(['Super Admin','MD / Executive Viewer'].includes(user.role))return {role:user.role,userId:user._id,department:null,providerNames:null,purchaseIds:null,paymentFilter:null,invoiceFilter:null};
 const departmentRecord=user.department?await Department.findById(user.department).select('name').lean():null;
 const department=departmentRecord?.name||'Unassigned';
 const filters={department};let purchaseIds=null,paymentFilter=null,invoiceFilter=null;
 if(user.role==='Employee'){
  const purchases=await PurchaseRequest.find({requestedBy:user._id}).select('_id').lean();purchaseIds=purchases.map(item=>item._id);
  paymentFilter={$or:[{recordedBy:user._id},...(purchaseIds.length?[{relatedPurchase:{$in:purchaseIds}}]:[])]};
  invoiceFilter={$or:[{createdBy:user._id},...(purchaseIds.length?[{relatedPurchase:{$in:purchaseIds}}]:[])]};
 }
 const [services,purchases,payments,invoices,documents]=await Promise.all([
  Service.distinct('provider',filters),PurchaseRequest.distinct('provider',user.role==='Employee'?{requestedBy:user._id}:filters),Payment.distinct('provider',paymentFilter||filters),Invoice.distinct('provider',invoiceFilter||filters),Document.distinct('provider',filters)
 ]);
 return {role:user.role,userId:user._id,department,providerNames:[...new Set([...services,...purchases,...payments,...invoices,...documents].filter(Boolean))],purchaseIds,paymentFilter,invoiceFilter};
}
function providerMatch(scope){return scope.providerNames?{name:{$in:scope.providerNames}}:{ };}
function relationMatch(scope,providerNames){return {...(scope.department?{department:scope.department}:{}),provider:{$in:providerNames}};}
function purchaseMatch(scope,providerNames){return {...(scope.role==='Employee'?{requestedBy:scope.userId}:scope.department?{department:scope.department}:{}),provider:{$in:providerNames}};}
function paymentMatch(scope,providerNames){return {...(scope.role==='Employee'?(scope.paymentFilter||{_id:{$in:[]}}):scope.department?{department:scope.department}:{}),provider:{$in:providerNames}};}
function invoiceMatch(scope,providerNames){return {...(scope.role==='Employee'?(scope.invoiceFilter||{_id:{$in:[]}}):scope.department?{department:scope.department}:{}),provider:{$in:providerNames}};}
function publicProvider(provider,role){const item=provider.toObject?provider.toObject():{...provider};delete item.normalizedName;delete item.__v;if(['Employee','MD / Executive Viewer'].includes(role)){delete item.contactName;delete item.email;delete item.phone;delete item.address;delete item.logoUrl;}return item;}
function publicStats(stats,role){if(!stats)return stats;const item={...stats};if(['Employee','MD / Executive Viewer'].includes(role)){delete item.paymentCount;delete item.invoiceCount;}return item;}
function getError(message,status=400){return Object.assign(new Error(message),{status});}

async function usageByProvider(names,scope){
 if(!names.length)return new Map();
 const provider={$in:names};
 const svcMatch={provider,...(scope.department?{department:scope.department}:{})};
 const [services,purchases,payments,invoices,documents]=await Promise.all([
  Service.aggregate([{$match:svcMatch},{$group:{_id:'$provider',serviceCount:{$sum:1},activeServices:{$sum:{$cond:[{$eq:['$status','Active']},1,0]}},annualCost:{$sum:{$cond:[{$eq:['$status','Active']},{$switch:{branches:[{case:{$eq:['$billingCycle','Monthly']},then:{$multiply:[{$ifNull:['$amount',0]},12]}},{case:{$eq:['$billingCycle','Quarterly']},then:{$multiply:[{$ifNull:['$amount',0]},4]}},{case:{$eq:['$billingCycle','Yearly']},then:{$ifNull:['$amount',0]}}],default:0}},0]}},upcomingRenewals:{$sum:{$cond:[{$and:[{$gte:['$renewalDate',new Date()]},{$lte:['$renewalDate',new Date(Date.now()+30*DAY)]},{$not:[{$in:['$status',['Cancelled','Expired']]}]}]},1,0]}}}}]),
  PurchaseRequest.aggregate([{$match:purchaseMatch(scope,names)},{$group:{_id:'$provider',purchaseCount:{$sum:1}}}]),
  Payment.aggregate([{$match:paymentMatch(scope,names)},{$group:{_id:'$provider',paymentCount:{$sum:1}}}]),
  Invoice.aggregate([{$match:invoiceMatch(scope,names)},{$group:{_id:'$provider',invoiceCount:{$sum:1}}}]),
  Document.aggregate([{$match:relationMatch(scope,names)},{$group:{_id:'$provider',documentCount:{$sum:1}}}])
 ]);
 const result=new Map(names.map(name=>[name,{serviceCount:0,activeServices:0,annualCost:0,upcomingRenewals:0,purchaseCount:0,paymentCount:0,invoiceCount:0,documentCount:0}]));
 for(const rows of [services,purchases,payments,invoices,documents])for(const row of rows){const item=result.get(row._id);if(item)Object.assign(item,row);}
 for(const item of result.values())item.annualCost=round(item.annualCost);
 return result;
}

function providerQuery(query,scope){
 const match={};const conditions=[];
 if(scope.providerNames)conditions.push({name:{$in:scope.providerNames}});
 if(query.status==='active')match.active=true;
 else if(query.status==='inactive')match.active=false;
 if(query.category)match.category=String(query.category).slice(0,120);
 if(query.search){const pattern=escapeRegex(String(query.search).trim().slice(0,80));if(pattern)conditions.push({name:{$regex:pattern,$options:'i'}});}
 if(query.recent==='true')match.createdAt={$gte:new Date(Date.now()-30*DAY)};
 if(conditions.length)match.$and=conditions;
 return match;
}

export async function listProviders(req,res,next){try{
 const scope=await accessScope(req.user);const match=providerQuery(req.query,scope);const page=Math.max(1,Number(req.query.page)||1),limit=Math.min(100,Math.max(1,Number(req.query.limit)||20));
 const sortMap={name_asc:{name:1},name_desc:{name:-1},newest:{createdAt:-1},oldest:{createdAt:1}};const sort=sortMap[req.query.sort]||sortMap.name_asc;
 const linkedSort=['services_desc','renewals_desc'].includes(req.query.sort);const postFilter=linkedSort||['true','false'].includes(req.query.activeServices);const offset=(page-1)*limit;
 const [providers,matchedTotal]=await Promise.all([Provider.find(match).sort(sort).skip(postFilter?0:offset).limit(postFilter?0:limit).lean(),Provider.countDocuments(match)]);
 const names=providers.map(item=>item.name);const usage=await usageByProvider(names,scope);
 let items=providers.map(item=>({...publicProvider(item,req.user.role),stats:publicStats(usage.get(item.name),req.user.role)}));
 if(req.query.activeServices==='true')items=items.filter(item=>item.stats.activeServices>0);else if(req.query.activeServices==='false')items=items.filter(item=>item.stats.activeServices===0);
 if(linkedSort)items.sort((a,b)=>req.query.sort==='services_desc'?b.stats.serviceCount-a.stats.serviceCount:b.stats.upcomingRenewals-a.stats.upcomingRenewals);
 const total=postFilter?items.length:matchedTotal;
 res.json({items:postFilter?items.slice(offset,offset+limit):items,total,page,pages:Math.max(1,Math.ceil(total/limit))});
 }catch(error){next(error);}}

export async function providerSummary(req,res,next){try{
 const scope=await accessScope(req.user);const base=providerMatch(scope);
 const [providers,categoryDocs]=await Promise.all([Provider.aggregate([{$match:base},{$group:{_id:null,total:{$sum:1},active:{$sum:{$cond:['$active',1,0]}},inactive:{$sum:{$cond:['$active',0,1]}}}}]),Category.find().select('name aliases').lean()]);
 const allNames=await Provider.find(base).distinct('name');const usage=await usageByProvider(allNames,scope);const providersWithActiveServices=[...usage.values()].filter(item=>item.activeServices>0).length;const upcomingRenewals=[...usage.values()].reduce((sum,item)=>sum+item.upcomingRenewals,0);
 const [legacyProviderCategories,serviceCategories,purchaseCategories,documentCategories]=await Promise.all([
  Provider.distinct('category',base),Service.distinct('category',scope.department?{department:scope.department}:{}),PurchaseRequest.distinct('category',scope.role==='Employee'?{requestedBy:scope.userId}:scope.department?{department:scope.department}:{}),Document.distinct('category',scope.department?{department:scope.department}: {})
 ]);
 const legacyValues=[...new Set([...legacyProviderCategories,...serviceCategories,...purchaseCategories,...documentCategories].filter(Boolean).map(value=>String(value).trim()))];const scopedCategoryDocs=scope.providerNames?categoryDocs.filter(item=>[item.name,...item.aliases].some(name=>legacyValues.some(value=>normalizeName(value)===normalizeName(name)))):categoryDocs;
 const represented=new Set(scopedCategoryDocs.flatMap(item=>[item.name,...item.aliases].map(normalizeName)));const unregistered=legacyValues.filter(value=>!represented.has(normalizeName(value))).map(normalizeName);const totalCategories=scopedCategoryDocs.length+new Set(unregistered).size;
 res.json({totalProviders:providers[0]?.total||0,activeProviders:providers[0]?.active||0,inactiveProviders:providers[0]?.inactive||0,totalCategories,providersWithActiveServices,upcomingRenewals});
 }catch(error){next(error);}}

async function duplicateProvider(name,excludeId){const normalizedName=normalizeName(name);const spaced=String(name).trim().replace(/\s+/g,' ').split(' ').map(escapeRegex).join('\\s+');const duplicate=await Provider.findOne({...(excludeId?{_id:{$ne:excludeId}}:{}),$or:[{normalizedName},{name:{$regex:`^${spaced}$`,$options:'i'}}]}).select('_id').lean();return duplicate;}
async function categoryAllowed(name){if(!name)return true;const normalizedName=normalizeName(name);if(await Category.exists({normalizedName,active:true}))return true;const [provider,service,purchase,document]=await Promise.all([Provider.exists({category:{$regex:`^${escapeRegex(name.trim())}$`,$options:'i'}}),Service.exists({category:{$regex:`^${escapeRegex(name.trim())}$`,$options:'i'}}),PurchaseRequest.exists({category:{$regex:`^${escapeRegex(name.trim())}$`,$options:'i'}}),Document.exists({category:{$regex:`^${escapeRegex(name.trim())}$`,$options:'i'}})]);return Boolean(provider||service||purchase||document);}
function urlValue(value,field,{httpsOnly=false}={}){const text=String(value||'').trim();if(!text)return '';try{const url=new URL(text);if(!['http:','https:'].includes(url.protocol)||(httpsOnly&&url.protocol!=='https:'))throw new Error();return url.toString();}catch{throw getError(`${field} must be a valid ${httpsOnly?'HTTPS ':''}URL.`);}}
function validateProvider(body,{partial=false}={}){
 const payload={};const errors={};const textFields={name:120,category:120,contactName:120,email:254,phone:32,website:500,logoUrl:1000,address:500,description:3000};
 for(const [field,max] of Object.entries(textFields))if(!partial||body[field]!==undefined){const value=typeof body[field]==='string'?body[field].trim():'';if(value.length>max)errors[field]=`${field} is too long.`;else payload[field]=value;}
 if((!partial||body.name!==undefined)&&payload.name.length<2)errors.name='Provider name must be at least 2 characters.';
 if(payload.email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)))errors.email='Enter a valid email address.';
 if(payload.phone&&!/^[+()\d.\-\s]{7,32}$/.test(payload.phone))errors.phone='Enter a valid phone number.';
 if((!partial||body.website!==undefined)&&payload.website)try{payload.website=urlValue(payload.website,'Website');}catch(error){errors.website=error.message;}
 if((!partial||body.logoUrl!==undefined)&&payload.logoUrl)try{payload.logoUrl=urlValue(payload.logoUrl,'Logo URL',{httpsOnly:true});}catch(error){errors.logoUrl=error.message;}
 if((!partial||body.active!==undefined)&&body.active!==undefined){if(typeof body.active!=='boolean'&&body.active!=='true'&&body.active!=='false')errors.active='Status must be active or inactive.';else payload.active=body.active===true||body.active==='true';}
 if(Object.keys(errors).length)throw Object.assign(getError(Object.values(errors)[0]),{errors});
 return payload;
}

export async function createProvider(req,res,next){try{
 const payload=validateProvider(req.body);payload.normalizedName=normalizeName(payload.name);payload.createdBy=req.user._id;payload.updatedBy=req.user._id;
 if(await duplicateProvider(payload.name))return res.status(409).json({message:'A provider with this name already exists.',errors:{name:'Provider names must be unique.'}});
 if(payload.category&&!await categoryAllowed(payload.category))return res.status(400).json({message:'Choose a category that exists in the category directory.'});
 const provider=await Provider.create(payload);res.status(201).json({item:publicProvider(provider,req.user.role)});
 }catch(error){if(error.status>=400&&error.status<500)return res.status(error.status).json({message:error.message,errors:error.errors});if(error.code===11000)return res.status(409).json({message:'A provider with this name already exists.'});if(error.name==='ValidationError')return res.status(400).json({message:error.message});next(error);}}

export async function getProvider(req,res,next){try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid provider identifier.'});const scope=await accessScope(req.user);const provider=await Provider.findOne({_id:req.params.id,...providerMatch(scope)}).lean();if(!provider)return res.status(404).json({message:'Provider not found.'});
 const providerNames=[provider.name];const serviceFilter={provider:{$in:providerNames},...(scope.department?{department:scope.department}:{})};const linkedFilter=relationMatch(scope,providerNames);const [services,purchases,documents,payments,invoices,usage]=await Promise.all([
  Service.find(serviceFilter).sort({renewalDate:1}).limit(50).select('name department category amount currency billingCycle status renewalDate').lean(),
  PurchaseRequest.find(purchaseMatch(scope,providerNames)).sort({requestDate:-1}).limit(30).select('requestId title department estimatedAmount currency status requestDate').lean(),
  Document.find(linkedFilter).sort({createdAt:-1}).limit(30).select('documentCode name category department status createdAt expiryDate').lean(),
  ['Super Admin','Manager'].includes(req.user.role)?Payment.find(paymentMatch(scope,providerNames)).sort({paymentDate:-1}).limit(30).select('paymentId invoiceNumber department paymentAmount amountPaid outstandingBalance currency status paymentDate').lean():[],
  ['Super Admin','Manager'].includes(req.user.role)?Invoice.find(invoiceMatch(scope,providerNames)).sort({invoiceDate:-1}).limit(30).select('invoiceNumber department totalAmount outstandingBalance currency status invoiceDate dueDate').lean():[],
  usageByProvider(providerNames,scope)
 ]);
 const stats=publicStats(usage.get(provider.name),req.user.role);res.json({item:publicProvider(provider,req.user.role),stats,related:{services,purchases,documents,payments,invoices}});
 }catch(error){next(error);}}

export async function updateProvider(req,res,next){try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid provider identifier.'});const provider=await Provider.findById(req.params.id);if(!provider)return res.status(404).json({message:'Provider not found.'});
 const payload=validateProvider(req.body,{partial:true});
 if(payload.name&&normalizeName(payload.name)!==normalizeName(provider.name)){
  const linked=await linkedProviderCounts(provider.name);if(linked.total)return res.status(409).json({message:'Provider name cannot be changed while business records reference it. This protects existing relationships and history.',linked:linked.counts});
  if(await duplicateProvider(payload.name,provider._id))return res.status(409).json({message:'A provider with this name already exists.',errors:{name:'Provider names must be unique.'}});payload.normalizedName=normalizeName(payload.name);
 }
 if(payload.category&&!await categoryAllowed(payload.category))return res.status(400).json({message:'Choose a category that exists in the category directory.'});
 Object.assign(provider,payload,{updatedBy:req.user._id});await provider.save();res.json({item:publicProvider(provider,req.user.role)});
 }catch(error){if(error.status>=400&&error.status<500)return res.status(error.status).json({message:error.message,errors:error.errors});if(error.code===11000)return res.status(409).json({message:'A provider with this name already exists.'});if(error.name==='ValidationError')return res.status(400).json({message:error.message});next(error);}}

export async function updateProviderStatus(req,res,next){try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid provider identifier.'});if(typeof req.body.active!=='boolean')return res.status(400).json({message:'Choose active or inactive status.'});const item=await Provider.findByIdAndUpdate(req.params.id,{active:req.body.active,updatedBy:req.user._id},{returnDocument:'after',runValidators:true}).lean();if(!item)return res.status(404).json({message:'Provider not found.'});res.json({item:publicProvider(item,req.user.role)});
 }catch(error){next(error);}}

async function linkedProviderCounts(name){const filter={provider:{$regex:`^${escapeRegex(name)}$`,$options:'i'}};const [services,purchases,payments,invoices,documents,transactions]=await Promise.all([Service.countDocuments(filter),PurchaseRequest.countDocuments(filter),Payment.countDocuments(filter),Invoice.countDocuments(filter),Document.countDocuments(filter),PaymentTransaction.countDocuments(filter)]);const counts={services,purchases,payments,invoices,documents,paymentTransactions:transactions};return {counts,total:Object.values(counts).reduce((sum,count)=>sum+count,0)};}
export async function deleteProvider(req,res,next){try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid provider identifier.'});const provider=await Provider.findById(req.params.id);if(!provider)return res.status(404).json({message:'Provider not found.'});const linked=await linkedProviderCounts(provider.name);if(linked.total)return res.status(409).json({message:'This provider is linked to business records and cannot be deleted. Deactivate it to preserve history.',linked:linked.counts});await provider.deleteOne();res.json({message:'Provider deleted.'});
 }catch(error){next(error);}}
