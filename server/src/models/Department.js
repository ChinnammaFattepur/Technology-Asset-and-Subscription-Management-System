import mongoose from 'mongoose';
const schema=new mongoose.Schema({name:{type:String,required:true,unique:true,trim:true},nameKey:{type:String,unique:true,sparse:true,select:false},description:{type:String,default:'',maxlength:500},code:String,head:{type:mongoose.Schema.Types.ObjectId,ref:'User'},budget:{type:Number,default:0},active:{type:Boolean,default:true}},{timestamps:true});
export default mongoose.model('Department',schema);
