import AuditLog from '../models/AuditLog.js';

const REDACTED_KEYS=/password|token|secret|authorization|cookie|api.?key|credential|private.?key|document.?content|file.?buffer/i;
function safeMetadata(source={}){
 const result={};
 for(const [key,value] of Object.entries(source)){
  if(REDACTED_KEYS.test(key)||value===undefined||value===null)continue;
  if(['string','number','boolean'].includes(typeof value))result[key]=String(value).slice(0,240);
 }
 return result;
}
function safeIp(req){return String(req.socket?.remoteAddress||'').slice(0,64);}

export async function writeAudit({req,actor=req?.user,action,module,entityType='',entityId='',description,result='Success',severity='Info',metadata={}}){
 try{
  return await AuditLog.create({actor:actor?._id||null,actorName:actor?.name||'System',actorEmail:actor?.email||'',actorRole:actor?.role||'System',action:String(action||'Activity').slice(0,80),module:String(module||'System').slice(0,80),entityType:String(entityType||'').slice(0,80),entityId:String(entityId||'').slice(0,120),description:String(description||'System activity').slice(0,500),result,severity,ipAddress:req?safeIp(req):'',metadata:safeMetadata(metadata)});
 }catch(error){/* Audit failure must not turn a completed business operation into a failed response. */return null;}
}

const MODULE_LABELS={services:'Services',renewals:'Renewals',purchases:'Purchases',approvals:'Approval Workflow',payments:'Payments & Billing',documents:'Documents',providers:'Providers',categories:'Categories',users:'User Management',settings:'Settings',reports:'Reports & Analytics','audit-logs':'Audit Logs'};
const ACTIONS={POST:'Created',PATCH:'Updated',PUT:'Updated',DELETE:'Deleted'};
export function auditSuccessfulMutation(module){
 return (req,res,next)=>{
  const method=req.method;
  const requestPath=String(req.path||'');const trackedRead=method==='GET'&&/\/(download|export)(?:\/|$)/i.test(requestPath);
  if(!ACTIONS[method]&&!trackedRead)return next();
  res.once('finish',()=>{
   if(res.statusCode<200||res.statusCode>=400)return;
   const path=req.baseUrl+(req.route?.path||req.path);
   const segment=String(req.baseUrl||'').split('/').filter(Boolean).pop()||module;
   const label=MODULE_LABELS[segment]||module;
   const route=String(req.originalUrl||req.path).split('?')[0].toLowerCase();
   const suffix=route.split('/').filter(Boolean).at(-1)||'';
   const semantic={approve:'Approved',reject:'Rejected','request-changes':'Changes Requested',resubmit:'Resubmitted',submit:'Submitted',cancel:'Cancelled',fulfill:'Completed',confirm:'Payment Confirmed','reset-password':'Password Reset',role:'Role Changed',department:'Department Changed',status:'Status Changed',config:'Settings Updated','file':'File Replaced',download:'Document Downloaded',export:'Exported'};
   const action=semantic[suffix]||(method==='POST'?'Created':method==='DELETE'?'Deleted':String(req.path).includes('/status')?'Status Changed':String(req.path).includes('/role')?'Role Changed':String(req.path).includes('/department')?'Department Changed':'Updated');
   const id=req.params?.id||req.params?.documentId||route.match(/\/([a-f\d]{24})(?:\/|$)/i)?.[1]||'';
   void writeAudit({req,action,module:label,entityType:label.replace(/s$/,''),entityId:id,description:`${action} ${label.toLowerCase()} record`,metadata:{method,path,statusCode:res.statusCode}});
  });
  next();
 };
}

export {safeMetadata};
