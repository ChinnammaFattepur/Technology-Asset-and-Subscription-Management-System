import mongoose from 'mongoose';

const approvalConfigurationSchema=new mongoose.Schema({
  key:{type:String,default:'default',required:true,unique:true},
  singleLevelMaxAmount:{type:Number,default:50000,min:0},
  urgentRequiresFinalAdmin:{type:Boolean,default:false},
  allowSelfApproval:{type:Boolean,default:false},
  overdueDays:{type:Number,default:3,min:1,max:60}
});

const ApprovalConfiguration=mongoose.models.ApprovalConfiguration||
  mongoose.model('ApprovalConfiguration',approvalConfigurationSchema);

export default ApprovalConfiguration;
