import { del, get, put } from '@vercel/blob';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const defaultBlobClient={put,get,del};
const storageError=(message,status=503)=>Object.assign(new Error(message),{status});
const blobPathValid=value=>typeof value==='string'&&/^documents\/[a-f\d-]{36}\.[a-z\d]+$/i.test(value)&&!value.includes('..');
const localNameValid=value=>typeof value==='string'&&/^[a-f\d-]{36}\.[a-z\d]+$/i.test(value);

export function createDocumentStorageService({blobClient=defaultBlobClient,environment=()=>process.env}={}){
 const env=()=>environment();
 const storageRoot=()=>path.resolve(env().DOCUMENT_STORAGE_DIR||'private-documents');
 function localPath(name){if(!localNameValid(name))throw storageError('Invalid local document reference.',400);const root=storageRoot(),file=path.resolve(root,name);if(path.dirname(file)!==root)throw storageError('Invalid local document reference.',400);return file;}
 function assertBlobConfigured(){const values=env();const hasReadWrite=Boolean(values.BLOB_READ_WRITE_TOKEN?.trim());const hasOidc=Boolean(values.BLOB_STORE_ID?.trim()&&(values.VERCEL_OIDC_TOKEN?.trim()||values.VERCEL==='1'));if(!hasReadWrite&&!hasOidc)throw storageError('Vercel Blob credentials are unavailable. Configure BLOB_READ_WRITE_TOKEN locally, or a connected Blob store with Vercel OIDC in the deployed function.',503);}
 function blobOptions(){const values=env();return values.BLOB_READ_WRITE_TOKEN?.trim()?{token:values.BLOB_READ_WRITE_TOKEN}:{...(values.BLOB_STORE_ID?{storeId:values.BLOB_STORE_ID}:{})};}
 function selectedProvider(){const values=env(),value=values.DOCUMENT_STORAGE_PROVIDER||(values.NODE_ENV==='production'?'vercel-blob':'local');if(!['local','vercel-blob'].includes(value))throw storageError('DOCUMENT_STORAGE_PROVIDER must be local or vercel-blob.',500);if(value==='local'&&values.NODE_ENV==='production')throw storageError('Local document storage is disabled in production.',500);if(value==='vercel-blob')assertBlobConfigured();return value;}
 async function uploadDocument({data,fileName,mimeType,extension,checksum}){
  const digest=checksum||crypto.createHash('sha256').update(data).digest('hex'),storageProvider=selectedProvider();
  if(storageProvider==='local'){const root=storageRoot();await fs.promises.mkdir(root,{recursive:true});const storedName=`${crypto.randomUUID()}${extension}`;await fs.promises.writeFile(localPath(storedName),data,{flag:'wx',mode:0o600});return {storageProvider,storedName,blobPathname:null,checksum:digest};}
  const pathname=`documents/${crypto.randomUUID()}${extension}`;
  // Vercel Blob requires at least 60 seconds when cacheControlMaxAge is set.
  // Objects are immutable and uniquely named, and private API responses are no-store.
  const blob=await blobClient.put(pathname,data,{access:'private',addRandomSuffix:false,contentType:mimeType,allowOverwrite:false,cacheControlMaxAge:60,...blobOptions()});
  return {storageProvider:'vercel-blob',storedName:null,blobPathname:blob.pathname,checksum:digest};
 }
 async function downloadDocument(doc){
  if((doc.storageProvider||'local')==='vercel-blob'){
   assertBlobConfigured();if(!blobPathValid(doc.blobPathname))throw storageError('Stored document reference is unavailable.',404);
   const result=await blobClient.get(doc.blobPathname,{access:'private',...blobOptions()});if(!result||result.statusCode!==200||!result.stream)throw storageError('Stored document file is unavailable.',404);return Readable.fromWeb(result.stream);
  }
  const file=localPath(doc.storedName);try{await fs.promises.access(file);}catch{throw storageError('Stored document file is unavailable.',404);}return fs.createReadStream(file);
 }
 async function deleteDocumentStorage(doc){
  if(doc.storageProvider==='vercel-blob'){assertBlobConfigured();if(!blobPathValid(doc.blobPathname))throw storageError('Invalid Blob cleanup reference.',400);await blobClient.del(doc.blobPathname,blobOptions());return;}
  if(doc.storageProvider!=='local'||!localNameValid(doc.storedName))throw storageError('Invalid local cleanup reference.',400);
  try{await fs.promises.unlink(localPath(doc.storedName));}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 async function documentExists(doc){try{const stream=await downloadDocument(doc);stream.destroy();return true;}catch(error){if(error.status===404)return false;throw error;}}
 async function getDocumentMetadata(doc){return {storageProvider:doc.storageProvider||'local',pathname:doc.blobPathname||doc.storedName||null};}
 async function verifyDocumentChecksum(doc,expected){const stream=await downloadDocument(doc),hash=crypto.createHash('sha256');for await(const chunk of stream)hash.update(chunk);return hash.digest('hex')===expected;}
 return {assertBlobConfigured,selectedProvider,uploadDocument,downloadDocument,deleteDocumentStorage,documentExists,getDocumentMetadata,verifyDocumentChecksum};
}

const service=createDocumentStorageService();
export const {assertBlobConfigured,selectedProvider,uploadDocument,downloadDocument,deleteDocumentStorage,documentExists,getDocumentMetadata,verifyDocumentChecksum}=service;
