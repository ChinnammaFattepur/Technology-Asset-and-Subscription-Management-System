import mongoose from 'mongoose';

const auditLogSchema=new mongoose.Schema({
 actor:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null,index:true},
 actorName:{type:String,default:'System',trim:true},
 actorEmail:{type:String,default:'',trim:true,lowercase:true},
 actorRole:{type:String,default:'System',trim:true},
 action:{type:String,required:true,trim:true,index:true},
 module:{type:String,required:true,trim:true,index:true},
 entityType:{type:String,default:'',trim:true},
 entityId:{type:String,default:'',trim:true},
 description:{type:String,required:true,trim:true,maxlength:500},
 result:{type:String,enum:['Success','Failed','Blocked'],default:'Success',index:true},
 severity:{type:String,enum:['Info','Warning','Critical'],default:'Info',index:true},
 ipAddress:{type:String,default:'',trim:true},
 metadata:{type:mongoose.Schema.Types.Mixed,default:{}}
},{timestamps:{createdAt:'occurredAt',updatedAt:false},versionKey:false});

auditLogSchema.index({occurredAt:-1});
auditLogSchema.index({module:1,action:1,occurredAt:-1});
auditLogSchema.index({actor:1,occurredAt:-1});

export default mongoose.model('AuditLog',auditLogSchema);
