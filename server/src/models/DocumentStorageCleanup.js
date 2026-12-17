import mongoose from 'mongoose';

const schema=new mongoose.Schema({
  storageProvider:{type:String,enum:['local','vercel-blob'],required:true},
  blobPathname:{type:String,default:''},
  storedName:{type:String,default:''},
  reason:{type:String,enum:['upload-rollback','replacement','deletion','migration'],required:true},
  attempts:{type:Number,default:0,min:0},
  lastErrorAt:{type:Date,default:null},
  status:{type:String,enum:['pending','processing','complete','cancelled'],default:'pending'},
  leaseId:{type:String,default:''},
  leaseUntil:{type:Date,default:null},
  lastErrorCode:{type:String,enum:['','invalid_reference','active_reference','storage_delete_failed','reference_check_failed','queue_update_failed'],default:''}
},{timestamps:true});
schema.index({status:1,leaseUntil:1,createdAt:1});
schema.index({blobPathname:1,status:1});
schema.index({storedName:1,status:1});
export default mongoose.model('DocumentStorageCleanup',schema);
