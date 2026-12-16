import mongoose from 'mongoose';

const attachmentSchema=new mongoose.Schema({
  name:{type:String,required:true,trim:true,maxlength:140},
  url:{type:String,default:'',trim:true,maxlength:500},
  type:{type:String,default:'document',trim:true,maxlength:40},
  size:{type:Number,default:0,min:0}
},{_id:false});

const approvalStageSchema=new mongoose.Schema({
  level:{type:Number,required:true,min:1},
  role:{type:String,required:true},
  label:{type:String,required:true},
  status:{type:String,enum:['Pending','Approved','Rejected','Changes Requested'],default:'Pending'},
  decidedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  decidedByName:{type:String,default:''},
  decidedAt:{type:Date,default:null}
});

const purchaseRequestSchema=new mongoose.Schema({
  requestId:{type:String,required:true,trim:true,unique:true},
  title:{type:String,required:true,trim:true,minlength:3},
  description:{type:String,default:''},
  department:{type:String,required:true,trim:true},
  provider:{type:String,required:true,trim:true,minlength:2},
  category:{type:String,default:'Software Licenses',trim:true},
  itemName:{type:String,required:true,trim:true,minlength:2},
  quantity:{type:Number,required:true,min:1,default:1},
  unitPrice:{type:Number,required:true,min:0.01},
  estimatedAmount:{type:Number,required:true,min:0},
  priority:{type:String,enum:['Low','Medium','High','Urgent'],default:'Medium'},
  expectedPurchaseDate:{type:Date,required:true},
  businessJustification:{type:String,required:true,minlength:5},
  attachments:{type:[attachmentSchema],default:[]},
  requestedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  requestedByName:{type:String,required:true},
  requestDate:{type:Date,default:Date.now},
  status:{type:String,enum:['Draft','Submitted','Pending Approval','Changes Requested','Approved','Rejected','Processing','Completed','Cancelled'],default:'Draft'},
  approvalChain:{type:[approvalStageSchema],default:[]},
  approvalStageIndex:{type:Number,min:0,default:0},
  approvalLevel:{type:Number,min:0,default:0},
  totalApprovalLevels:{type:Number,min:0,default:0},
  currentApproverRole:{type:String,default:null},
  submittedAt:{type:Date,default:null},
  dueBy:{type:Date,default:null},
  approvedAt:{type:Date,default:null},
  completedAt:{type:Date,default:null}
},{timestamps:true});

purchaseRequestSchema.index({status:1,requestDate:-1});
purchaseRequestSchema.index({requestedBy:1,requestDate:-1});
purchaseRequestSchema.index({currentApproverRole:1,status:1,dueBy:1});

const PurchaseRequest=mongoose.models.PurchaseRequest||
  mongoose.model('PurchaseRequest',purchaseRequestSchema);

export default PurchaseRequest;
