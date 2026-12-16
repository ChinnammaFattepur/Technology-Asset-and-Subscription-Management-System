import mongoose from 'mongoose';

const invoiceItemSchema=new mongoose.Schema({
  description:{type:String,required:true,trim:true},
  quantity:{type:Number,required:true,min:1},
  unitPrice:{type:Number,required:true,min:0},
  subtotal:{type:Number,required:true,min:0}
},{_id:false});

const invoiceSchema=new mongoose.Schema({
  invoiceNumber:{type:String,required:true,unique:true,trim:true},
  provider:{type:String,required:true,trim:true},
  providerDetails:{
    address:{type:String,default:'',trim:true},
    contactName:{type:String,default:'',trim:true},
    email:{type:String,default:'',trim:true},
    phone:{type:String,default:'',trim:true}
  },
  department:{type:String,required:true,default:'Unassigned',trim:true},
  relatedService:{type:mongoose.Schema.Types.ObjectId,ref:'Service',default:null},
  relatedServiceName:{type:String,default:'',trim:true},
  relatedPurchase:{type:mongoose.Schema.Types.ObjectId,ref:'PurchaseRequest',default:null},
  relatedPurchaseCode:{type:String,default:'',trim:true},
  description:{type:String,default:'',trim:true},
  items:{type:[invoiceItemSchema],required:true,validate:v=>Array.isArray(v)&&v.length>0},
  subtotal:{type:Number,required:true,min:0},
  taxRate:{type:Number,default:0,min:0,max:100},
  taxAmount:{type:Number,default:0,min:0},
  totalAmount:{type:Number,required:true,min:0},
  amountPaid:{type:Number,default:0,min:0},
  outstandingBalance:{type:Number,required:true,min:0},
  currency:{type:String,default:'INR'},
  invoiceDate:{type:Date,required:true,default:Date.now},
  dueDate:{type:Date,required:true},
  paymentTerms:{type:String,default:'',trim:true},
  notes:{type:String,default:'',trim:true},
  status:{
    type:String,
    enum:['Draft','Issued','Pending','Partially Paid','Paid','Overdue','Cancelled'],
    default:'Issued'
  },
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  createdByName:{type:String,required:true,trim:true}
},{timestamps:true});

invoiceSchema.index({invoiceDate:-1});
invoiceSchema.index({status:1,dueDate:1});
invoiceSchema.index({department:1,provider:1});

export default mongoose.model('Invoice',invoiceSchema);
