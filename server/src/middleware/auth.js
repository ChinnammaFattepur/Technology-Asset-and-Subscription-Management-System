import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import {writeAudit} from '../utils/audit.js';
export async function protect(req,res,next){
 try{const token=(req.headers.authorization||'').startsWith('Bearer ')?req.headers.authorization.split(' ')[1]:null;
  if(!token){void writeAudit({req,action:'Unauthorized Access',module:'Authentication',description:'An unauthenticated request was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.baseUrl||''}});return res.status(401).json({message:'Authentication required'});}
  const decoded=jwt.verify(token,process.env.JWT_SECRET); const user=await User.findById(decoded.id).select('+tokenVersion');
  if(!user||!user.active||(decoded.tokenVersion??0)!==(user.tokenVersion||0)){void writeAudit({req,actor:user||null,action:'Unauthorized Access',module:'Authentication',description:'An unavailable account or stale session was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.baseUrl||''}});return res.status(401).json({message:'Account unavailable'});} req.user=user; next();
 }catch(e){void writeAudit({req,action:'Unauthorized Access',module:'Authentication',description:'An invalid or expired session was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.baseUrl||''}});return res.status(401).json({message:'Invalid or expired token'});}
}
export const allowRoles=(...roles)=>(req,res,next)=>roles.includes(req.user.role)?next():(void writeAudit({req,action:'Unauthorized Access',module:'Authentication',description:'A role-restricted operation was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.baseUrl||''}}),res.status(403).json({message:'You do not have permission to perform this action'}));
