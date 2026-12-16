import mongoose from 'mongoose';
const userSchema=new mongoose.Schema({
  name:{type:String,required:true,trim:true}, email:{type:String,required:true,unique:true,lowercase:true,trim:true},
  password:{type:String,required:true,select:false}, role:{type:String,enum:['Super Admin','Manager','Employee','MD / Executive Viewer'],default:'Employee'},
  department:{type:mongoose.Schema.Types.ObjectId,ref:'Department',default:null}, active:{type:Boolean,default:true}, lastLoginAt:{type:Date,default:null}, tokenVersion:{type:Number,default:0,select:false}
},{timestamps:true});
export default mongoose.model('User',userSchema);
