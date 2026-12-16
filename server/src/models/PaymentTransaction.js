import mongoose from 'mongoose';

const paymentTransactionSchema=new mongoose.Schema({
  transactionId:{type:String,required:true,unique:true,trim:true},
  payment:{type:mongoose.Schema.Types.ObjectId,ref:'Payment',required:true,index:true},
  paymentId:{type:String,required:true,trim:true},
  invoice:{type:mongoose.Schema.Types.ObjectId,ref:'Invoice',default:null},
  invoiceNumber:{type:String,default:'',trim:true},
  relatedLabel:{type:String,default:'',trim:true},
  provider:{type:String,default:'',trim:true},
  department:{type:String,default:'',trim:true},
  amount:{type:Number,required:true,min:0},
  paymentMethod:{
    type:String,
    enum:['Bank Transfer','UPI','Credit Card','Debit Card','Cash','Cheque','Other'],
    required:true
  },
  transactionReference:{type:String,default:'',trim:true},
  transactionDate:{type:Date,required:true,default:Date.now},
  status:{
    type:String,
    enum:['Pending','Processing','Partially Paid','Paid','Failed','Refunded','Cancelled'],
    required:true
  },
  actionType:{
    type:String,
    enum:['Created','Processing','Payment Confirmed','Partial Payment Confirmed','Marked Failed','Refunded','Cancelled'],
    required:true
  },
  notes:{type:String,default:'',trim:true},
  recordedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  recordedByName:{type:String,required:true,trim:true}
},{timestamps:true});

paymentTransactionSchema.index({transactionDate:-1});
paymentTransactionSchema.index({payment:1,transactionDate:-1});

export default mongoose.model('PaymentTransaction',paymentTransactionSchema);
