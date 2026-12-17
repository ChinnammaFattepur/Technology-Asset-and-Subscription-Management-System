import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import DocumentStorageCleanup from '../models/DocumentStorageCleanup.js';
import { deleteDocumentStorage } from '../services/documentStorageService.js';
import { createDocumentStorageCleanupProcessor } from '../services/documentStorageCleanupService.js';
import { connectMigrationTarget } from './migrationTarget.js';

const here=path.dirname(fileURLToPath(import.meta.url));dotenv.config({path:path.resolve(here,'../../.env'),quiet:true});
const targetArg=process.argv.find(arg=>arg.startsWith('--target='));const target=targetArg?.slice('--target='.length)||'';
async function main(){
 const identity=await connectMigrationTarget(target,process.env,mongoose);const report={target,databaseName:identity.database,selected:0,completed:0,failed:0,referenced:0,invalidReferences:0,busy:0,results:[]};
 try{const rows=await DocumentStorageCleanup.find({status:{$in:['pending','processing']}}).sort({createdAt:1}).limit(100).select('_id').lean();report.selected=rows.length;const processor=createDocumentStorageCleanupProcessor({cleanupModel:DocumentStorageCleanup,documentModel:Document,deleteDocumentStorage});for(const row of rows){const outcome=await processor.process(row._id);if(outcome.status==='complete')report.completed++;else if(outcome.status==='delete-failed')report.failed++;else if(outcome.status==='active-reference-skipped')report.referenced++;else if(outcome.status==='invalid-reference')report.invalidReferences++;else report.busy++;report.results.push({cleanupId:String(row._id),status:outcome.status});}console.log(JSON.stringify(report));}
 finally{await mongoose.disconnect();}
}
main().catch(error=>{console.error(`Document cleanup retry stopped: ${error.message}`);process.exitCode=1;});
