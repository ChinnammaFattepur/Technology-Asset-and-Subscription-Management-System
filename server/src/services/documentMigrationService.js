import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

function sameOrMissing(value){return value===undefined||value===null||value===''?{$in:[null,'']}:value;}
export function documentUnchangedFilter(doc){return {_id:doc._id,storedName:sameOrMissing(doc.storedName),checksum:sameOrMissing(doc.checksum),version:doc.version??1,storageProvider:doc.storageProvider??{$in:[null,'local']},blobPathname:sameOrMissing(doc.blobPathname)};}
function safeReferenceId(reference){const raw=String(reference.blobPathname||reference.storedName||'').split('/').pop();return /^[a-f\d-]{36}\.[a-z\d]+$/i.test(raw)?raw:crypto.createHash('sha256').update(raw||'unknown').digest('hex').slice(0,16);}
async function enqueueSafely(queueCleanup,reference,reason){try{await queueCleanup(reference,reason);}catch{console.error('Document migration cleanup callback failed.',{provider:reference.storageProvider,operation:reason,referenceId:safeReferenceId(reference)});}}

export async function migrateLocalDocument({doc,root,execute,uploadDocument,downloadDocument,updateDocument,queueCleanup,readFile=fs.readFile,realpath=fs.realpath}){
 if(doc.storageProvider==='vercel-blob'||doc.blobPathname)return 'already-migrated';
 if(typeof doc.storedName!=='string'||!doc.storedName)return 'invalid-local-reference';
 const file=path.resolve(root,doc.storedName);if(path.dirname(file)!==root)return 'invalid-local-reference';
 let data;try{const [realRoot,realFile]=await Promise.all([realpath(root),realpath(file)]);if(path.dirname(realFile)!==realRoot)return 'invalid-local-reference';data=await readFile(realFile);}catch{return 'missing-local-file';}
 const checksum=crypto.createHash('sha256').update(data).digest('hex');if(doc.checksum&&checksum!==doc.checksum)return 'checksum-mismatch';
 if(!execute)return 'would-migrate';
 let uploaded;try{uploaded=await uploadDocument({data,fileName:doc.fileName,mimeType:doc.mimeType,extension:`.${doc.fileExtension}`,checksum});}catch{return 'upload-failed';}
 let verified=false;try{const stream=await downloadDocument({...doc,...uploaded});const hash=crypto.createHash('sha256');for await(const part of stream)hash.update(part);verified=hash.digest('hex')===checksum;}catch{}
 if(!verified){await enqueueSafely(queueCleanup,uploaded,'migration');return 'uploaded-checksum-mismatch';}
 let result;try{result=await updateDocument(documentUnchangedFilter(doc),{$set:{storageProvider:'vercel-blob',blobPathname:uploaded.blobPathname,storageStatus:'available',checksum}});}catch{await enqueueSafely(queueCleanup,uploaded,'migration');return 'database-update-failed';}
 if(result.matchedCount!==1){await enqueueSafely(queueCleanup,uploaded,'migration');return 'concurrent-modification';}
 return 'migrated';
}
