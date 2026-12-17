import crypto from 'node:crypto';

const leaseMs=5*60*1000;
function referenceFor(row){
 if(row.storageProvider==='vercel-blob'&&typeof row.blobPathname==='string'&&/^documents\/[a-f\d-]{36}\.[a-z\d]+$/i.test(row.blobPathname)&&!row.blobPathname.includes('..')&&!row.storedName)return {storageProvider:'vercel-blob',blobPathname:row.blobPathname,storedName:''};
 if(row.storageProvider==='local'&&typeof row.storedName==='string'&&/^[a-f\d-]{36}\.[a-z\d]+$/i.test(row.storedName)&&!row.blobPathname)return {storageProvider:'local',storedName:row.storedName,blobPathname:''};
 return null;
}
export function createDocumentStorageCleanupProcessor({cleanupModel,documentModel,deleteDocumentStorage,clock=()=>new Date(),leaseDurationMs=leaseMs}){
 async function updateClaim(row,leaseId,update){const result=await cleanupModel.updateOne({_id:row._id,status:'processing',leaseId},update);if(result.matchedCount!==1)throw new Error(`Cleanup record ${row._id} lease update was not acknowledged.`);}
 async function process(cleanupId){
  const leaseId=crypto.randomUUID(),now=clock();
  const claimed=await cleanupModel.findOneAndUpdate({_id:cleanupId,$or:[{status:'pending'},{status:'processing',leaseUntil:{$lte:now}}]},{$set:{status:'processing',leaseId,leaseUntil:new Date(now.getTime()+leaseDurationMs)}},{returnDocument:'after'});
  if(!claimed)return {status:'claimed-by-another-worker'};
  const reference=referenceFor(claimed);
  if(!reference){await updateClaim(claimed,leaseId,{$set:{status:'pending',leaseId:'',leaseUntil:null,lastErrorCode:'invalid_reference'}});return {status:'invalid-reference'};}
  let active;
  try{active=reference.storageProvider==='vercel-blob'?await documentModel.exists({blobPathname:reference.blobPathname}):await documentModel.exists({storedName:reference.storedName});}
  catch{await updateClaim(claimed,leaseId,{$set:{status:'pending',leaseId:'',leaseUntil:null,lastErrorCode:'reference_check_failed'}});throw new Error(`Could not check active document references for cleanup record ${cleanupId}.`);}
  if(active){await updateClaim(claimed,leaseId,{$set:{status:'pending',leaseId:'',leaseUntil:null,lastErrorCode:'active_reference'}});return {status:'active-reference-skipped'};}
  try{await deleteDocumentStorage(reference);await updateClaim(claimed,leaseId,{$set:{status:'complete',leaseId:'',leaseUntil:null,lastErrorAt:null,lastErrorCode:''},$inc:{attempts:1}});return {status:'complete'};}
  catch(error){await updateClaim(claimed,leaseId,{$set:{status:'pending',leaseId:'',leaseUntil:null,lastErrorAt:clock(),lastErrorCode:'storage_delete_failed'},$inc:{attempts:1}});return {status:'delete-failed'};}
 }
 return {process};
}
