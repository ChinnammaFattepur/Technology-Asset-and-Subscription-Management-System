import Notification from '../models/Notification.js';
import User from '../models/User.js';

export async function createInAppNotifications({userIds=[],roles=[],excludeUserId=null,title,message,type='info'},session=null){
  const recipients=new Set((userIds||[]).filter(Boolean).map(id=>String(id)));

  if(roles?.length){
    const roleUsers=await User.find({role:{$in:roles},active:true}).select('_id').session(session||null);
    roleUsers.forEach(u=>recipients.add(String(u._id)));
  }

  if(excludeUserId){
    recipients.delete(String(excludeUserId));
  }

  if(!recipients.size) return [];

  const docs=Array.from(recipients).map(user=>({
    user,
    title,
    message,
    type,
    read:false
  }));

  if(session){
    return Notification.insertMany(docs,{session});
  }
  return Notification.insertMany(docs);
}
