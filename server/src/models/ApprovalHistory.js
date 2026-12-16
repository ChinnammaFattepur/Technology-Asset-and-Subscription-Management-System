import mongoose from 'mongoose';

const approvalHistorySchema=new mongoose.Schema({
  purchaseRequest:{type:mongoose.Schema.Types.ObjectId,ref:'PurchaseRequest',required:true},
  requestId:{type:String,required:true,trim:true},
  approverId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  approverName:{type:String,required:true},
  approverRole:{type:String,required:true},
  decision:{type:String,enum:['Submitted','Resubmitted','Approved','Rejected','Changes Requested','Cancelled','Processing','Completed'],required:true},
  comments:{type:String,default:''},
  approvalLevel:{type:Number,min:0,default:0},
  stageRole:{type:String,default:''},
  decidedAt:{type:Date,default:Date.now}
},{timestamps:true});

approvalHistorySchema.index({purchaseRequest:1,decidedAt:1});
approvalHistorySchema.index({approverId:1,decidedAt:-1});

const ApprovalHistory=mongoose.models.ApprovalHistory||
  mongoose.model('ApprovalHistory',approvalHistorySchema);

export default ApprovalHistory;
