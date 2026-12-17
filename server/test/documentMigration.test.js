import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { describe,it } from 'node:test';
import { documentUnchangedFilter,migrateLocalDocument } from '../src/services/documentMigrationService.js';

const bytes=Buffer.from('retained local source bytes');
const root=path.resolve(os.tmpdir(),'primepro-migration-fixture');
const doc={_id:'doc-1',storedName:'01234567-89ab-cdef-0123-456789abcdef.txt',checksum:crypto.createHash('sha256').update(bytes).digest('hex'),version:4,storageProvider:'local',blobPathname:'',fileName:'source.txt',fileExtension:'txt',mimeType:'text/plain'};
function dependencies(overrides={}){const calls={upload:0,update:0,queued:[]};return {calls,options:{doc:{...doc},root,execute:false,uploadDocument:async options=>{calls.upload++;return {storageProvider:'vercel-blob',storedName:null,blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.txt',checksum:options.checksum};},downloadDocument:async()=>new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),updateDocument:async(filter,update)=>{calls.update++;calls.filter=filter;calls.updatePayload=update;return {matchedCount:1};},queueCleanup:async(reference,reason)=>calls.queued.push({reference,reason}),readFile:async()=>bytes,realpath:async file=>file,...overrides}};}

describe('safe local document migration',()=>{
 it('dry-run reads and checks the source without uploading, updating MongoDB or queuing cleanup',async()=>{const d=dependencies();const result=await migrateLocalDocument(d.options);assert.equal(result,'would-migrate');assert.equal(d.calls.upload,0);assert.equal(d.calls.update,0);assert.equal(d.calls.queued.length,0);});
 it('rejects a source checksum mismatch without uploading',async()=>{const d=dependencies({doc:{...doc,checksum:'0'.repeat(64)}});assert.equal(await migrateLocalDocument(d.options),'checksum-mismatch');assert.equal(d.calls.upload,0);});
 it('verifies uploaded bytes, conditionally updates the original version, and leaves the local source alone',async()=>{const d=dependencies({execute:true});assert.equal(await migrateLocalDocument(d.options),'migrated');assert.equal(d.calls.upload,1);assert.equal(d.calls.update,1);for(const key of ['_id','storedName','checksum','version','storageProvider','blobPathname'])assert.deepEqual(d.calls.filter[key],documentUnchangedFilter(doc)[key],`conditional update includes ${key}`);assert.equal(d.calls.updatePayload.$set.version,undefined);assert.equal(d.calls.queued.length,0);});
 it('queues the new Blob and skips if the document changed while migration was uploading',async()=>{const d=dependencies({execute:true,updateDocument:async()=>({matchedCount:0})});assert.equal(await migrateLocalDocument(d.options),'concurrent-modification');assert.equal(d.calls.queued.length,1);assert.equal(d.calls.queued[0].reason,'migration');});
 it('queues a Blob after checksum verification or database persistence failure',async()=>{
  const mismatch=dependencies({execute:true,downloadDocument:async()=>new ReadableStream({start(controller){controller.enqueue(Buffer.from('different'));controller.close();}})});assert.equal(await migrateLocalDocument(mismatch.options),'uploaded-checksum-mismatch');assert.equal(mismatch.calls.queued.length,1);
  const dbFailure=dependencies({execute:true,updateDocument:async()=>{throw new Error('database failure');}});assert.equal(await migrateLocalDocument(dbFailure.options),'database-update-failed');assert.equal(dbFailure.calls.queued.length,1);
 });
 it('prevents duplicate uploads for records already on Blob and survives cleanup queue failure',async()=>{
  const already=dependencies({doc:{...doc,storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.txt'},execute:true});assert.equal(await migrateLocalDocument(already.options),'already-migrated');assert.equal(already.calls.upload,0);
  const race=dependencies({execute:true,updateDocument:async()=>({matchedCount:0}),queueCleanup:async()=>{throw new Error('queue offline');}});const original=console.error;console.error=()=>{};try{assert.equal(await migrateLocalDocument(race.options),'concurrent-modification');}finally{console.error=original;}
 });
});
