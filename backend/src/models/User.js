import mongoose from "mongoose";
const userSchema=new mongoose.Schema({
 name:{type:String,required:true,trim:true},email:{type:String,required:true,unique:true,lowercase:true,trim:true},
 passwordHash:{type:String,required:true},role:{type:String,enum:["employee","manager","admin","ceo"],default:"employee"},
 department:{type:String,default:""},company:{type:String,default:"",trim:true,maxlength:80},managerOf:[{type:String}],active:{type:Boolean,default:true},
 nasPath:{type:String,default:"",trim:true,maxlength:1024},nasPathUpdatedAt:{type:Date,default:null}
},{timestamps:true});
export default mongoose.model("User",userSchema);
