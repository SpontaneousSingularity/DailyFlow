import mongoose from "mongoose";
const schema=new mongoose.Schema({date:{type:String,unique:true,required:true},locked:{type:Boolean,default:false},manualOverride:{type:Boolean,default:false},lockedAt:Date,lockedBy:{type:mongoose.Schema.Types.ObjectId,ref:"User"},reason:String},{timestamps:true});
export default mongoose.model("SheetLock",schema);
