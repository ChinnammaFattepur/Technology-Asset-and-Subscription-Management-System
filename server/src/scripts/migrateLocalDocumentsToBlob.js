import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import DocumentStorageCleanup from '../models/DocumentStorageCleanup.js';
import { uploadDocument,downloadDocument,assertBlobConfigured } from '../services/documentStorageService.js';
import { migrateLocalDocument } from '../services/documentMigrationService.js';
import { connectMigrationTarget,resolveMigrationTarget } from './migrationTarget.js';

const here=path.dirname(fileURLToPath(import.meta.url));
dotenv.config({path:path.resolve(here,'../../.env'),quiet:true});
const args=process.argv.slice(2),targetArg=args.find(arg=>arg.startsWith('--target='));
const target=targetArg?.slice('--target='.length)||'';
const execute=args.includes('--confirm-migration');
const report={target,databaseName:null,startedAt:new Date().toISOString(),completedAt:null,totalRecords:0,successfullyMigrated:0,alreadyMigrated:0,missingLocalFiles:0,failedUploads:0,checksumMismatches:0,concurrentModificationSkips:0,databaseUpdateFailures:0,cleanupPending:0,cleanupFailures:0,results:[]};
const referenceId=reference=>{const raw=String(reference.blobPathname||reference.storedName||'').split('/').pop();return /^[a-f\d-]{36}\.[a-z\d]+$/i.test(raw)?raw:crypto.createHash('sha256').update(raw||'unknown').digest('hex').slice(0,16);};
function safeResult(documentId,status){report.results.push({documentId:String(documentId),status});}
async function queueCleanup(reference,reason){
 try{const row=await DocumentStorageCleanup.create({...reference,reason,status:'pending',attempts:0});report.cleanupPending++;return String(row._id);}
 catch{report.cleanupFailures++;report.cleanupPending++;console.error('Document migration cleanup queue failed.',{provider:reference.storageProvider,operation:reason,referenceId:referenceId(reference)});return null;}
}
async function writeReport(reportDirectory){
 report.completedAt=new Date().toISOString();await fs.mkdir(reportDirectory,{recursive:true});const stamp=report.completedAt.replace(/[:.]/g,'-');const file=path.join(reportDirectory,`document-migration-${target}-${stamp}.json`);await fs.writeFile(file,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});console.log(`Migration report written: ${path.relative(process.cwd(),file)}`);console.log(JSON.stringify(report));
}
async function migrateOne(doc,root){
 const status=await migrateLocalDocument({doc,root,execute,uploadDocument,downloadDocument,updateDocument:(filter,update)=>Document.updateOne(filter,update),queueCleanup});
 if(status==='migrated')report.successfullyMigrated++;else if(status==='already-migrated')report.alreadyMigrated++;else if(status==='missing-local-file')report.missingLocalFiles++;else if(status==='checksum-mismatch'||status==='uploaded-checksum-mismatch')report.checksumMismatches++;else if(status==='concurrent-modification')report.concurrentModificationSkips++;else if(status==='database-update-failed')report.databaseUpdateFailures++;else if(['upload-failed','invalid-local-reference'].includes(status))report.failedUploads++;
 safeResult(doc._id,status);
}
async function main(){
 if(execute&&!target)throw new Error('Confirmed migration requires an explicit database target.');
 const identity=resolveMigrationTarget(target);report.databaseName=identity.database;
 if(execute){assertBlobConfigured();process.env.DOCUMENT_STORAGE_PROVIDER='vercel-blob';}
 console.log(`Document migration ${execute?'execute':'dry-run'} started for target=${target}, database=${identity.database}.`);
 const reportDirectory=path.resolve(here,'../../migration-reports');let connected=false;
 try{await connectMigrationTarget(target,process.env,mongoose);connected=true;const docs=await Document.find({}).select('+blobPathname').lean();report.totalRecords=docs.length;const root=path.resolve(process.env.DOCUMENT_STORAGE_DIR||'private-documents');for(const doc of docs)await migrateOne(doc,root);}
 finally{if(connected)await mongoose.disconnect();await writeReport(reportDirectory);}
}
main().catch(error=>{console.error(`Document migration stopped: ${error.message}`);process.exitCode=1;});
