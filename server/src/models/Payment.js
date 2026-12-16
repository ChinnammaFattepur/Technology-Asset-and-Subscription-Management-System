import mongoose from 'mongoose';

const attachmentSchema=new mongoose.Schema({
  name:{type:String,required:true,trim:true},
  url:{type:String,default:'',trim:true},
  type:{type:String,default:'document',trim:true},
  size:{type:Number,default:0,min:0}
},{_id:false});

const paymentSchema=new mongoose.Schema({
  paymentId:{type:String,required:true,unique:true,trim:true},
  invoice:{type:mongoose.Schema.Types.ObjectId,ref:'Invoice',default:null},
  invoiceNumber:{type:String,default:'',trim:true},
  relatedService:{type:mongoose.Schema.Types.ObjectId,ref:'Service',default:null},
  relatedServiceName:{type:String,default:'',trim:true},
  relatedPurchase:{type:mongoose.Schema.Types.ObjectId,ref:'PurchaseRequest',default:null},
  relatedPurchaseCode:{type:String,default:'',trim:true},
  provider:{type:String,required:true,trim:true},
  department:{type:String,required:true,default:'Unassigned',trim:true},
  invoiceAmount:{type:Number,required:true,min:0},
  paymentAmount:{type:Number,required:true,min:0.01},
  amountPaid:{type:Number,default:0,min:0},
  outstandingBalance:{type:Number,required:true,min:0},
  currency:{type:String,default:'INR'},
  paymentDate:{type:Date,required:true,default:Date.now},
  dueDate:{type:Date,required:true},
  paymentMethod:{
    type:String,
    enum:['Bank Transfer','UPI','Credit Card','Debit Card','Cash','Cheque','Other'],
    required:true
  },
  transactionReference:{type:String,default:'',trim:true},
  description:{type:String,default:'',trim:true},
  internalNotes:{type:String,default:'',trim:true},
  attachments:{type:[attachmentSchema],default:[]},
  status:{
    type:String,
    enum:['Pending','Processing','Partially Paid','Paid','Overdue','Failed','Refunded','Cancelled'],
    default:'Pending'
  },
  recordedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  recordedByName:{type:String,required:true,trim:true},
  confirmedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  confirmedByName:{type:String,default:'',trim:true},
  confirmedAt:{type:Date,default:null}
},{timestamps:true});

paymentSchema.index({paymentDate:-1});
paymentSchema.index({status:1,dueDate:1});
paymentSchema.index({department:1,provider:1});
paymentSchema.index({invoice:1});

export default mongoose.model('Payment',paymentSchema);
