import mongoose from 'mongoose';

const categorySchema=new mongoose.Schema({
 name:{type:String,required:true,trim:true},
 normalizedName:{type:String,required:true,trim:true,unique:true},
 aliases:{type:[String],default:[]},
 description:{type:String,default:'',trim:true},
 icon:{type:String,default:'Layers',trim:true},
 active:{type:Boolean,default:true},
 createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
 updatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null}
},{timestamps:true});

categorySchema.index({active:1,name:1});
export default mongoose.model('Category',categorySchema);
