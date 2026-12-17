import mongoose from 'mongoose';
import Notification from '../models/Notification.js';

const importantTypes=['approval','warning','danger'];
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const escapeRegex=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function notificationFilter(query,userId){
 const filter={user:userId};
 if(query.status==='unread')filter.read=false;
 else if(query.status==='read')filter.read=true;
 if(query.type)filter.type=String(query.type).trim().slice(0,40);
 const term=String(query.search||'').trim().slice(0,100);
 if(term){const regex=escapeRegex(term);filter.$or=[{title:{$regex:regex,$options:'i'}},{message:{$regex:regex,$options:'i'}}];}
 if(query.startDate||query.endDate){const date={};if(query.startDate){const start=new Date(`${query.startDate}T00:00:00.000Z`);if(Number.isNaN(start.getTime()))throw fail('Invalid start date.');date.$gte=start;}if(query.endDate){const end=new Date(`${query.endDate}T23:59:59.999Z`);if(Number.isNaN(end.getTime()))throw fail('Invalid end date.');date.$lte=end;}if(date.$gte&&date.$lte&&date.$gte>date.$lte)throw fail('End date cannot be earlier than start date.');filter.createdAt=date;}
 return filter;
}

export async function notificationSummary(req,res,next){try{const user=req.user._id;const [total,unread,important]=await Promise.all([Notification.countDocuments({user}),Notification.countDocuments({user,read:false}),Notification.countDocuments({user,type:{$in:importantTypes}})]);const types=(await Notification.distinct('type',{user})).filter(Boolean).sort();res.json({total,unread,read:Math.max(0,total-unread),important,types});}catch(error){next(error);}}

export async function listNotifications(req,res,next){try{const filter=notificationFilter(req.query,req.user._id);const page=Math.max(1,Number.isFinite(Number(req.query.page))?Math.floor(Number(req.query.page)):1),limit=Math.min(100,Math.max(1,Number.isFinite(Number(req.query.limit))?Math.floor(Number(req.query.limit)):20)),sort=req.query.sort==='oldest'?{createdAt:1}:{createdAt:-1};const [items,total]=await Promise.all([Notification.find(filter).sort(sort).skip((page-1)*limit).limit(limit).select('title message type read createdAt updatedAt').lean(),Notification.countDocuments(filter)]);res.json({items,total,page,pages:Math.max(1,Math.ceil(total/limit))});}catch(error){if(error.status>=400&&error.status<500)return res.status(error.status).json({message:error.message});next(error);}}

export async function markNotificationRead(req,res,next){try{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid notification identifier.'});const item=await Notification.findOneAndUpdate({_id:req.params.id,user:req.user._id},{$set:{read:true}},{returnDocument:'after'}).select('title message type read createdAt updatedAt').lean();if(!item)return res.status(404).json({message:'Notification not found.'});res.json({item});}catch(error){next(error);}}

export async function markAllNotificationsRead(req,res,next){try{const result=await Notification.updateMany({user:req.user._id,read:false},{$set:{read:true}});res.json({message:'All notifications marked as read.',modifiedCount:result.modifiedCount||0});}catch(error){next(error);}}
