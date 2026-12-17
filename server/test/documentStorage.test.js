import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe,it } from 'node:test';
import Document from '../src/models/Document.js';
import { createDocumentStorageService } from '../src/services/documentStorageService.js';

const bytes=Buffer.from('%PDF-1.7 test content');
const fixture=()=>({
  async put(){return {pathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'};},
  async get(){return {statusCode:200,stream:new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}})};},
  async del(){return undefined;}
});
const environment={DOCUMENT_STORAGE_PROVIDER:'vercel-blob',BLOB_READ_WRITE_TOKEN:'local-test-token',NODE_ENV:'test'};

describe('private document storage',()=>{
 it('uploads private objects with supported cache age, MIME type, unpredictable pathname and checksum',async()=>{
  const calls=[];const client=fixture();client.put=async(...args)=>{calls.push(args);return {pathname:args[0]};};
  const service=createDocumentStorageService({blobClient:client,environment:()=>environment});
  const result=await service.uploadDocument({data:bytes,fileName:'confidential.pdf',mimeType:'application/pdf',extension:'.pdf'});
  assert.equal(calls[0][1],bytes);assert.equal(calls[0][2].access,'private');assert.equal(calls[0][2].contentType,'application/pdf');assert.equal(calls[0][2].cacheControlMaxAge,60);assert.notEqual(calls[0][0],'documents/confidential.pdf');
  assert.equal(result.checksum,crypto.createHash('sha256').update(bytes).digest('hex'));assert.equal(result.blobUrl,undefined);assert.equal(result.token,undefined);
 });
 it('accepts configured Vercel OIDC only with an explicit Blob store, not VERCEL alone',async()=>{
  const onlyVercel=createDocumentStorageService({blobClient:fixture(),environment:()=>({DOCUMENT_STORAGE_PROVIDER:'vercel-blob',VERCEL:'1'})});
  await assert.rejects(()=>onlyVercel.uploadDocument({data:bytes,extension:'.pdf'}),/credentials are unavailable/);
  let options;const client=fixture();client.put=async(_path,_data,opts)=>{options=opts;return {pathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'};};
  const oidc=createDocumentStorageService({blobClient:client,environment:()=>({DOCUMENT_STORAGE_PROVIDER:'vercel-blob',VERCEL:'1',BLOB_STORE_ID:'store_test'})});
  await oidc.uploadDocument({data:bytes,extension:'.pdf',mimeType:'application/pdf'});assert.equal(options.storeId,'store_test');assert.equal(options.token,undefined);
 });
 it('propagates upload failures and streams authorized private reads without buffering in the service',async()=>{
  const broken=fixture();broken.put=async()=>{throw new Error('upload failed');};const service=createDocumentStorageService({blobClient:broken,environment:()=>environment});
  await assert.rejects(()=>service.uploadDocument({data:bytes,extension:'.pdf'}),/upload failed/);
  const downloaded=createDocumentStorageService({blobClient:fixture(),environment:()=>environment});const stream=await downloaded.downloadDocument({storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'});const chunks=[];for await(const chunk of stream)chunks.push(chunk);assert.equal(Buffer.concat(chunks).toString(),bytes.toString());
 });
 it('rejects missing objects, propagates delete failures, and detects checksum mismatches',async()=>{
  const client=fixture();client.get=async()=>null;client.del=async()=>{throw new Error('delete failed');};
  const service=createDocumentStorageService({blobClient:client,environment:()=>environment});
  await assert.rejects(()=>service.downloadDocument({storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'}),/unavailable/);
  await assert.rejects(()=>service.deleteDocumentStorage({storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'}),/delete failed/);
  const mismatch=createDocumentStorageService({blobClient:fixture(),environment:()=>environment});assert.equal(await mismatch.verifyDocumentChecksum({storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf'},'0'.repeat(64)),false);
 });
 it('hides all internal storage references while preserving public document metadata',()=>{
  const doc=new Document({documentCode:'DOC-TEST',name:'Storage test',category:'Contracts',documentType:'Contract',department:'Engineering',fileName:'contract.pdf',storedName:'01234567-89ab-cdef-0123-456789abcdef.pdf',storageProvider:'vercel-blob',blobPathname:'documents/01234567-89ab-cdef-0123-456789abcdef.pdf',mimeType:'application/pdf',fileExtension:'pdf',fileSize:bytes.length,uploadedBy:'0123456789abcdef01234567',uploadedByName:'Test'});
  doc.set('storageToken','never-return');doc.set('BLOB_READ_WRITE_TOKEN','never-return');
  for(const output of [doc.toJSON(),doc.toObject()]){for(const key of ['storedName','blobPathname','blobUrl','storageProvider','storageStatus','storageToken','BLOB_READ_WRITE_TOKEN'])assert.equal(Object.hasOwn(output,key),false,key);assert.equal(output.name,'Storage test');assert.equal(output.fileName,'contract.pdf');}
 });
});
