import assert from 'node:assert/strict';
import { describe,it } from 'node:test';
import { createDocumentStorageCleanupProcessor } from '../src/services/documentStorageCleanupService.js';
import { resolveMigrationTarget } from '../src/scripts/migrationTarget.js';

const BLOB_PATH='documents/01234567-89ab-cdef-0123-456789abcdef.pdf';
function fakeQueue(record){
 const row={_id:'cleanup-1',status:'pending',attempts:0,storageProvider:'vercel-blob',blobPathname:BLOB_PATH,storedName:'',...record};
 const cleanupModel={
  async findOneAndUpdate(filter,update){if(row._id!==filter._id)return null;const now=filter.$or[1].leaseUntil.$lte;if(row.status!=='pending'&&!(row.status==='processing'&&row.leaseUntil<=now))return null;Object.assign(row,update.$set);return {...row};},
  async updateOne(filter,update){if(row._id!==filter._id||row.status!==filter.status||row.leaseId!==filter.leaseId)return {matchedCount:0};Object.assign(row,update.$set||{});for(const [key,value] of Object.entries(update.$inc||{}))row[key]=(row[key]||0)+value;return {matchedCount:1};}
 };
 return {row,cleanupModel};
}
function processorFor(queue,{referenced=false,deleteStorage=async()=>{},clock=()=>new Date()}={}){return createDocumentStorageCleanupProcessor({cleanupModel:queue.cleanupModel,documentModel:{exists:async()=>referenced},deleteDocumentStorage:deleteStorage,clock});}

describe('migration target safeguards',()=>{
 it('uses only the explicitly configured isolated test URI',()=>{
  assert.throws(()=>resolveMigrationTarget('test',{MONGO_URI:'mongodb://localhost:27017/primepro'}),/MONGO_TEST_URI is required/);
  assert.equal(resolveMigrationTarget('test',{MONGO_TEST_URI:'mongodb://localhost:27017/primepro_test'}).database,'primepro_test');
  assert.throws(()=>resolveMigrationTarget('test',{MONGO_TEST_URI:'mongodb://localhost:27017/primepro_test?dbName=primepro'}),/database path and dbName must match/);
 });
 it('restricts production to primepro and requires an approved local database and host',()=>{
  assert.throws(()=>resolveMigrationTarget('production',{MONGO_URI:'mongodb://localhost:27017/other'}),/restricted to the primepro/);
  assert.equal(resolveMigrationTarget('production',{MONGO_URI:'mongodb://localhost:27017/primepro'}).database,'primepro');
  assert.throws(()=>resolveMigrationTarget('production',{MONGO_URI:'mongodb://localhost:27017/primepro?dbName=primepro&dbName=primepro'}),/ambiguous database name/);
  assert.throws(()=>resolveMigrationTarget('local',{MONGO_MIGRATION_URI:'mongodb://127.0.0.1:27017/primepro_local'}),/explicitly approve/);
  assert.equal(resolveMigrationTarget('local',{MONGO_MIGRATION_URI:'mongodb://127.0.0.1:27017/primepro_local',DOCUMENT_MIGRATION_LOCAL_DATABASE:'primepro_local'}).database,'primepro_local');
  assert.throws(()=>resolveMigrationTarget('local',{MONGO_MIGRATION_URI:'mongodb://remote.example:27017/primepro_local',DOCUMENT_MIGRATION_LOCAL_DATABASE:'primepro_local'}),/localhost/);
 });
});

describe('cleanup retry processor',()=>{
 it('completes pending cleanup only after storage deletion succeeds',async()=>{
  const queue=fakeQueue(),calls=[];const processor=processorFor(queue,{deleteStorage:async reference=>calls.push(reference)});const result=await processor.process(queue.row._id);
  assert.equal(result.status,'complete');assert.equal(queue.row.status,'complete');assert.equal(queue.row.attempts,1);assert.equal(calls[0].blobPathname,BLOB_PATH);
 });
 it('retains failed deletion as pending and increments actual attempts',async()=>{
  const queue=fakeQueue(),processor=processorFor(queue,{deleteStorage:async()=>{throw new Error('provider unavailable');}});const result=await processor.process(queue.row._id);
  assert.equal(result.status,'delete-failed');assert.equal(queue.row.status,'pending');assert.equal(queue.row.attempts,1);assert.equal(queue.row.lastErrorCode,'storage_delete_failed');
 });
 it('never deletes a reference still used by an active document',async()=>{
  const queue=fakeQueue(),calls=[];const processor=processorFor(queue,{referenced:true,deleteStorage:async ref=>calls.push(ref)});const result=await processor.process(queue.row._id);
  assert.equal(result.status,'active-reference-skipped');assert.equal(queue.row.status,'pending');assert.equal(queue.row.lastErrorCode,'active_reference');assert.equal(queue.row.attempts,0);assert.equal(calls.length,0);
 });
 it('atomically leases work, skips concurrent workers, and reclaims stale leases',async()=>{
  const queue=fakeQueue();let release;const deletion=new Promise(resolve=>{release=resolve;});const processor=processorFor(queue,{deleteStorage:async()=>deletion});
  const first=processor.process(queue.row._id);await new Promise(resolve=>setImmediate(resolve));const second=await processor.process(queue.row._id);assert.equal(second.status,'claimed-by-another-worker');release();assert.equal((await first).status,'complete');
  const stale=fakeQueue({status:'processing',leaseId:'expired',leaseUntil:new Date(Date.now()-1)});const staleProcessor=processorFor(stale);assert.equal((await staleProcessor.process(stale.row._id)).status,'complete');
 });
 it('keeps invalid storage references pending for manual recovery',async()=>{
  const queue=fakeQueue({blobPathname:'https://private.blob.vercel-storage.com/private.pdf'});const processor=processorFor(queue);assert.equal((await processor.process(queue.row._id)).status,'invalid-reference');assert.equal(queue.row.status,'pending');assert.equal(queue.row.attempts,0);
 });
});
