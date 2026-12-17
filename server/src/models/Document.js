import mongoose from 'mongoose';

export const DOCUMENT_CATEGORIES=[
  'Contracts',
  'Invoices',
  'Purchase Orders',
  'Subscription Agreements',
  'Software Licenses',
  'Compliance Certificates',
  'Warranty Documents',
  'Provider Documents',
  'Asset Documents',
  'Other Documents'
];

export const DOCUMENT_TYPES=[
  'Contract',
  'SLA',
  'Invoice',
  'Purchase Order',
  'License',
  'Compliance Certificate',
  'Warranty',
  'Audit Report',
  'Policy',
  'Other'
];

export const DOCUMENT_STATUSES=[
  'Active',
  'Expiring Soon',
  'Expired',
  'Pending Review',
  'Under Review',
  'Archived'
];

export const REVIEW_STATUSES=[
  'Pending Review',
  'Under Review',
  'Approved',
  'Rejected'
];

const documentSchema=new mongoose.Schema({
  documentCode:{type:String,required:true,unique:true,trim:true},
  name:{type:String,required:true,trim:true},
  documentNumber:{type:String,default:'',trim:true},
  category:{type:String,required:true,enum:DOCUMENT_CATEGORIES,default:'Other Documents'},
  documentType:{type:String,required:true,enum:DOCUMENT_TYPES,default:'Other'},
  description:{type:String,default:'',trim:true},
  provider:{type:String,default:'',trim:true},
  department:{type:String,required:true,default:'Unassigned',trim:true},
  relatedService:{type:mongoose.Schema.Types.ObjectId,ref:'Service',default:null},
  relatedServiceName:{type:String,default:'',trim:true},
  relatedPurchase:{type:mongoose.Schema.Types.ObjectId,ref:'PurchaseRequest',default:null},
  relatedPurchaseCode:{type:String,default:'',trim:true},
  relatedInvoice:{type:mongoose.Schema.Types.ObjectId,ref:'Invoice',default:null},
  relatedInvoiceNumber:{type:String,default:'',trim:true},
  issueDate:{type:Date,default:null},
  expiryDate:{type:Date,default:null},
  reviewDate:{type:Date,default:null},
  tags:{type:[String],default:[]},
  internalNotes:{type:String,default:'',trim:true},
  supportingInfo:{type:String,default:'',trim:true},
  fileName:{type:String,required:true,trim:true},
  storedName:{type:String,default:'',trim:true},
  storageProvider:{type:String,enum:['local','vercel-blob'],default:'local'},
  blobPathname:{type:String,default:'',trim:true,select:false},
  storageStatus:{type:String,enum:['available','cleanup-pending','missing'],default:'available'},
  mimeType:{type:String,required:true,trim:true},
  fileExtension:{type:String,required:true,trim:true},
  fileSize:{type:Number,required:true,min:0},
  checksum:{type:String,default:'',trim:true},
  version:{type:Number,default:1,min:1},
  status:{type:String,enum:DOCUMENT_STATUSES,default:'Pending Review'},
  reviewStatus:{type:String,enum:REVIEW_STATUSES,default:'Pending Review'},
  uploadedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  uploadedByName:{type:String,required:true,trim:true},
  reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  reviewedByName:{type:String,default:'',trim:true},
  reviewedAt:{type:Date,default:null}
},{timestamps:true});

documentSchema.index({createdAt:-1});
documentSchema.index({category:1,status:1});
documentSchema.index({department:1,provider:1});
documentSchema.index({expiryDate:1,status:1});
documentSchema.index({uploadedBy:1});
function hideStorageDetails(_doc,ret){for(const key of ['storedName','blobPathname','blobUrl','storageProvider','storageStatus','BLOB_READ_WRITE_TOKEN','token','storageToken'])delete ret[key];return ret;}
documentSchema.set('toJSON',{transform:hideStorageDetails});
documentSchema.set('toObject',{transform:hideStorageDetails});

export default mongoose.model('Document',documentSchema);
