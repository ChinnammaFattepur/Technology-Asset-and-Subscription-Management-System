import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Provider from '../models/Provider.js';
import Service from '../models/Service.js';
import PurchaseRequest from '../models/PurchaseRequest.js';
import Document from '../models/Document.js';
import {accessScope} from './providerController.js';

const ICONS=new Set(['Layers','Cloud','ShieldCheck','Database','Network','Laptop','Mail','Boxes','Cpu','Globe','HardDrive','Code','BriefcaseBusiness','Server']);
const normalizeName=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const escapeRegex=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

async function categoryReferences(names,scope){
 const keys=[...new Set(names.filter(Boolean))];if(!keys.length)return new Map();
 const categoryPatterns=keys.map(name=>new RegExp(`^${escapeRegex(name)}$`,'i'));
 const [providers,services,purchases,documents]=await Promise.all([
  Provider.aggregate([{$match:{category:{$in:categoryPatterns},...(scope.providerNames?{name:{$in:scope.providerNames}}:{})}},{$group:{_id:'$category',count:{$sum:1}}}]),
  Service.aggregate([{$match:{category:{$in:categoryPatterns},...(scope.department?{department:scope.department}:{})}},{$group:{_id:'$category',count:{$sum:1}}}]),
  PurchaseRequest.aggregate([{$match:{category:{$in:categoryPatterns},...(scope.role==='Employee'?{requestedBy:scope.userId}:scope.department?{department:scope.department}:{})}},{$group:{_id:'$category',count:{$sum:1}}}]),
  Document.aggregate([{$match:{category:{$in:categoryPatterns},...(scope.department?{department:scope.department}:{})}},{$group:{_id:'$category',count:{$sum:1}}}])
 ]);
 const usage=new Map(keys.map(key=>[normalizeName(key),{providerCount:0,serviceCount:0,purchaseCount:0,documentCount:0}]));
 for(const [rows,field] of [[providers,'providerCount'],[services,'serviceCount'],[purchases,'purchaseCount'],[documents,'documentCount']])for(const row of rows){const item=usage.get(normalizeName(row._id));if(item)item[field]+=row.count;}
 return usage;
}
async function legacyCategories(scope){
 const [providers,services,purchases,documents]=await Promise.all([
  Provider.distinct('category',scope.providerNames?{name:{$in:scope.providerNames}}:{}),
  Service.distinct('category',scope.department?{department:scope.department}:{}),
  PurchaseRequest.distinct('category',scope.role==='Employee'?{requestedBy:scope.userId}:scope.department?{department:scope.department}:{}),
  Document.distinct('category',scope.department?{department:scope.department}: {})
 ]);
 return [...new Set([...providers,...services,...purchases,...documents].map(value=>String(value||'').trim()).filter(Boolean))];
}
function categoryShape(category,usage,{legacy=false}={}){const aliases=legacy?[category.name]:[category.name,...(category.aliases||[])];const stats=aliases.reduce((sum,name)=>{const item=usage.get(normalizeName(name));if(!item)return sum;for(const key of Object.keys(sum))sum[key]+=item[key]||0;return sum;},{providerCount:0,serviceCount:0,purchaseCount:0,documentCount:0});return {_id:category._id||`legacy:${encodeURIComponent(category.name)}`,name:category.name,description:category.description||'',icon:category.icon||'Layers',active:legacy?true:category.active!==false,createdAt:category.createdAt||null,updatedAt:category.updatedAt||null,legacy,...stats,inUse:stats.providerCount+stats.serviceCount+stats.purchaseCount+stats.documentCount>0};}
async function categoryRows(scope){
 const [stored,legacy]=await Promise.all([Category.find().lean(),legacyCategories(scope)]);
 const visibleStored=scope.providerNames?stored.filter(category=>[category.name,...category.aliases].some(name=>legacy.some(value=>normalizeName(value)===normalizeName(name)))):stored;
 const represented=new Set(visibleStored.flatMap(category=>[category.name,...category.aliases].map(normalizeName)));
 const virtual=[...new Map(legacy.filter(name=>!represented.has(normalizeName(name))).map(name=>[normalizeName(name),name])).values()].map(name=>({name,description:'',icon:'Layers',active:true,createdAt:null,legacy:true}));
 const names=[...new Set([...visibleStored.flatMap(category=>[category.name,...category.aliases]),...virtual.map(item=>item.name)])];
 const usage=await categoryReferences(names,scope);
 return [...visibleStored.map(category=>categoryShape(category,usage)),...virtual.map(category=>categoryShape(category,usage,{legacy:true}))];
}

export async function listCategories(req,res,next){try{
 const scope=await accessScope(req.user);let rows=await categoryRows(scope);const search=String(req.query.search||'').trim().slice(0,80).toLocaleLowerCase('en');
 if(search)rows=rows.filter(row=>row.name.toLocaleLowerCase('en').includes(search)||row.description.toLocaleLowerCase('en').includes(search));
 if(req.query.status==='active')rows=rows.filter(row=>row.active);else if(req.query.status==='inactive')rows=rows.filter(row=>!row.active);
 if(req.query.inUse==='true')rows=rows.filter(row=>row.inUse);else if(req.query.inUse==='false')rows=rows.filter(row=>!row.inUse);
 const sortMap={name_asc:(a,b)=>a.name.localeCompare(b.name),name_desc:(a,b)=>b.name.localeCompare(a.name),newest:(a,b)=>new Date(b.createdAt||0)-new Date(a.createdAt||0),oldest:(a,b)=>new Date(a.createdAt||0)-new Date(b.createdAt||0),providers_desc:(a,b)=>b.providerCount-a.providerCount,services_desc:(a,b)=>b.serviceCount-a.serviceCount};rows.sort(sortMap[req.query.sort]||sortMap.name_asc);
 const page=Math.max(1,Number(req.query.page)||1),limit=Math.min(100,Math.max(1,Number(req.query.limit)||20)),total=rows.length,offset=(page-1)*limit;
 res.json({items:rows.slice(offset,offset+limit),total,page,pages:Math.max(1,Math.ceil(total/limit))});
 }catch(error){next(error);}}

export async function categorySummary(req,res,next){try{const rows=await categoryRows(await accessScope(req.user));res.json({totalCategories:rows.length,activeCategories:rows.filter(row=>row.active).length,inactiveCategories:rows.filter(row=>!row.active).length,categoriesInUse:rows.filter(row=>row.inUse).length});}catch(error){next(error);}}

function validate(body,{partial=false}={}){const payload={};if(!partial||body.name!==undefined){const name=String(body.name||'').trim().replace(/\s+/g,' ');if(name.length<2||name.length>120)throw fail('Category name must be between 2 and 120 characters.');payload.name=name;payload.normalizedName=normalizeName(name);}
 if(!partial||body.description!==undefined){const description=String(body.description||'').trim();if(description.length>2000)throw fail('Description must be 2,000 characters or fewer.');payload.description=description;}
 if(!partial||body.icon!==undefined){const icon=String(body.icon||'Layers').trim();if(!ICONS.has(icon))throw fail('Choose a supported category icon.');payload.icon=icon;}
 if(body.active!==undefined){if(typeof body.active!=='boolean'&&body.active!=='true'&&body.active!=='false')throw fail('Choose active or inactive status.');payload.active=body.active===true||body.active==='true';}
 return payload;}
function publicCategory(category){const item=category.toObject?category.toObject():{...category};delete item.normalizedName;delete item.__v;return item;}
async function duplicateCategory(name,excludeId){const pattern=`^${escapeRegex(name.trim())}$`;const found=await Category.findOne({...(excludeId?{_id:{$ne:excludeId}}:{}),$or:[{normalizedName:normalizeName(name)},{aliases:{$regex:pattern,$options:'i'}}]}).select('_id').lean();return Boolean(found);}

export async function createCategory(req,res,next){try{const payload=validate(req.body);if(await duplicateCategory(payload.name))return res.status(409).json({message:'A category with this name already exists.',errors:{name:'Category names must be unique.'}});payload.createdBy=req.user._id;payload.updatedBy=req.user._id;const item=await Category.create(payload);res.status(201).json({item:publicCategory(item)});}catch(error){if(error.status>=400&&error.status<500)return res.status(error.status).json({message:error.message});if(error.code===11000)return res.status(409).json({message:'A category with this name already exists.'});if(error.name==='ValidationError')return res.status(400).json({message:error.message});next(error);}}

export async function updateCategory(req,res,next){try{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid category identifier.'});const category=await Category.findById(req.params.id);if(!category)return res.status(404).json({message:'Category not found.'});const payload=validate(req.body,{partial:true});if(payload.name&&payload.normalizedName!==category.normalizedName){if(await duplicateCategory(payload.name,category._id))return res.status(409).json({message:'A category with this name already exists.',errors:{name:'Category names must be unique.'}});const existingAlias=await Category.findOne({_id:{$ne:category._id},aliases:{$elemMatch:{$regex:`^${escapeRegex(payload.name)}$`,$options:'i'}}}).select('_id').lean();if(existingAlias)return res.status(409).json({message:'That name is already retained by another category.'});category.aliases=[...new Set([...(category.aliases||[]),category.name])];}
 Object.assign(category,payload,{updatedBy:req.user._id});await category.save();res.json({item:publicCategory(category)});
 }catch(error){if(error.status>=400&&error.status<500)return res.status(error.status).json({message:error.message});if(error.code===11000)return res.status(409).json({message:'A category with this name already exists.'});if(error.name==='ValidationError')return res.status(400).json({message:error.message});next(error);}}

export async function updateCategoryStatus(req,res,next){try{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid category identifier.'});if(typeof req.body.active!=='boolean')return res.status(400).json({message:'Choose active or inactive status.'});const item=await Category.findByIdAndUpdate(req.params.id,{active:req.body.active,updatedBy:req.user._id},{returnDocument:'after',runValidators:true}).lean();if(!item)return res.status(404).json({message:'Category not found.'});res.json({item:publicCategory(item)});}catch(error){next(error);}}

export async function deleteCategory(req,res,next){try{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid category identifier.'});const category=await Category.findById(req.params.id);if(!category)return res.status(404).json({message:'Category not found.'});const usage=await categoryReferences([category.name,...category.aliases],{providerNames:null,department:null});const stats=[category.name,...category.aliases].reduce((sum,name)=>{const item=usage.get(normalizeName(name));if(item)for(const key of Object.keys(sum))sum[key]+=item[key]||0;return sum;},{providerCount:0,serviceCount:0,purchaseCount:0,documentCount:0});if(Object.values(stats).some(value=>value>0))return res.status(409).json({message:'This category is used by existing business records and cannot be deleted. Deactivate it to preserve history.',linked:stats});await category.deleteOne();res.json({message:'Category deleted.'});}catch(error){next(error);}}
