import mongoose from 'mongoose';
const schema=new mongoose.Schema({
 name:{type:String,required:true,trim:true},provider:{type:String,required:true},category:{type:String,default:'Other'},plan:{type:String,default:''},
 department:{type:String,default:'Unassigned'},owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
 amount:{type:Number,default:0,min:0},currency:{type:String,default:'INR'},billingCycle:{type:String,enum:['Monthly','Quarterly','Yearly','One-time'],default:'Yearly'},
 startDate:{type:Date},renewalDate:{type:Date},status:{type:String,enum:['Active','Upcoming','Expired','Cancelled'],default:'Active'},autoRenew:{type:Boolean,default:false},notes:{type:String,default:''}
},{timestamps:true});
schema.index({name:'text',provider:'text',category:'text'});
export default mongoose.model('Service',schema);
