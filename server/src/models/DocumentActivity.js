import mongoose from 'mongoose';

export const DOCUMENT_ACTIONS=[
  'Document Uploaded',
  'Document Updated',
  'Metadata Changed',
  'File Replaced',
  'Document Downloaded',
  'Document Reviewed',
  'Document Status Changed'
];

const documentActivitySchema=new mongoose.Schema({
  document:{type:mongoose.Schema.Types.ObjectId,ref:'Document',required:true,index:true},
  documentCode:{type:String,required:true,trim:true},
  documentName:{type:String,required:true,trim:true},
  action:{type:String,enum:DOCUMENT_ACTIONS,required:true},
  version:{type:Number,default:1,min:1},
  description:{type:String,default:'',trim:true},
  performedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  performedByName:{type:String,required:true,trim:true},
  performedByRole:{type:String,required:true,trim:true},
  performedAt:{type:Date,default:Date.now}
},{timestamps:true});

documentActivitySchema.index({document:1,performedAt:-1});

export default mongoose.model('DocumentActivity',documentActivitySchema);
