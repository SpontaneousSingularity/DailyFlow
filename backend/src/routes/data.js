import {Router} from "express";
import Task from "../models/Task.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import {auth,allow} from "../middleware/auth.js";
import {asyncHandler} from "../middleware/error.js";

const r=Router();
r.use(auth,allow("admin","ceo"));
const columns=["date","employeeName","employeeEmail","department","title","plannedMinutes","category","startTime","endTime","withPeople","status","projectNumber","projectTitle"];
const csvCell=(v)=>{const s=String(v??"");return /[",\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};

r.get("/export.csv",asyncHandler(async(req,res)=>{
  const filter={};
  if(req.query.dateFrom||req.query.dateTo){filter.date={};if(req.query.dateFrom)filter.date.$gte=req.query.dateFrom;if(req.query.dateTo)filter.date.$lte=req.query.dateTo;}
  if(req.query.userId)filter.user=req.query.userId;
  const tasks=await Task.find(filter).populate("user","name email department").populate("project","projectNumber title").sort({date:1}).lean();
  const lines=[columns.join(","),...tasks.map(t=>[
    t.date,t.user?.name,t.user?.email,t.user?.department,t.title,t.plannedMinutes,t.category,t.startTime,t.endTime,t.withPeople,t.status,t.project?.projectNumber,t.project?.title
  ].map(csvCell).join(","))];
  const filename=`DailyFlow_Export_${req.query.dateFrom||"all"}_to_${req.query.dateTo||"all"}.csv`;
  res.setHeader("Content-Type","text/csv; charset=utf-8");
  res.setHeader("Content-Disposition",`attachment; filename="${filename}"`);
  res.send("\uFEFF"+lines.join("\r\n"));
}));

r.post("/import",allow("admin"),asyncHandler(async(req,res)=>{
  const rows=req.body?.records;
  if(!Array.isArray(rows)||rows.length===0)return res.status(400).json({message:"Upload a CSV containing at least one task row."});
  if(rows.length>10000)return res.status(400).json({message:"Import is limited to 10,000 rows per batch."});
  const users=await User.find({}).select("name email department active").lean();
  const byEmail=new Map(users.map(u=>[u.email.toLowerCase(),u]));
  const byName=new Map(users.map(u=>[u.name.trim().toLowerCase(),u]));
  const projects=await Project.find({}).select("projectNumber title").lean();
  const projectByKey=new Map(projects.flatMap(p=>[[String(p.projectNumber||"").toLowerCase(),p],[String(p.title||"").toLowerCase(),p]]));
  const valid=[],issues=[];
  rows.forEach((row,i)=>{
    const line=i+2;
    const date=String(row.date||"").trim();
    const title=String(row.title||row.task||row.taskDetail||"").trim();
    const mins=Number(row.plannedMinutes??row.durationInMin??row.duration);
    const email=String(row.employeeEmail||row.email||"").trim().toLowerCase();
    const name=String(row.employeeName||row.employee||row.staff||row.name||"").trim().toLowerCase();
    const owner=(email&&byEmail.get(email))||(!email&&name&&byName.get(name))||(name&&byName.get(name));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(`${date}T00:00:00`))||new Date(`${date}T00:00:00.000Z`).toISOString().slice(0,10)!==date){issues.push({row:line,message:"Date must use YYYY-MM-DD."});return;}
    if(!title){issues.push({row:line,message:"Task description is missing."});return;}
    if(!Number.isInteger(mins)||mins<1||mins>1440){issues.push({row:line,message:"Planned minutes must be a whole number from 1 to 1440."});return;}
    if(!owner){issues.push({row:line,message:`Employee not found: ${row.employeeEmail||row.employeeName||row.employee||"blank"}. Create or correct the employee account first.`});return;}
    if(!owner.active){issues.push({row:line,message:`Employee account is inactive: ${owner.name}.`});return;}
    const projectKey=String(row.projectNumber||row.projectTitle||row.project||"").trim().toLowerCase();
    const project=projectKey?projectByKey.get(projectKey)||null:null;
    valid.push({user:owner._id,date,title:title.slice(0,240),plannedMinutes:mins,category:String(row.category||"Assignment").trim()||"Assignment",startTime:String(row.startTime||"").trim(),endTime:String(row.endTime||"").trim(),withPeople:String(row.withPeople||row.people||"").trim(),status:["Planned","In Progress","Completed","Not Completed"].includes(row.status)?row.status:"Planned",project:project?project._id:null});
  });
  // Avoid creating exact duplicates already in the database or repeated inside this upload.
  const seen=new Set();const candidates=[];
  for(const item of valid){const key=[String(item.user),item.date,item.title.toLowerCase(),item.plannedMinutes].join("|");if(seen.has(key))continue;seen.add(key);candidates.push(item);}
  const dates=[...new Set(candidates.map(x=>x.date))];
  const ids=[...new Set(candidates.map(x=>String(x.user)))];
  const existing=dates.length?await Task.find({date:{$in:dates},user:{$in:ids}}).select("user date title plannedMinutes").lean():[];
  const existingKeys=new Set(existing.map(t=>[String(t.user),t.date,t.title.toLowerCase(),t.plannedMinutes].join("|")));
  const fresh=candidates.filter(t=>!existingKeys.has([String(t.user),t.date,t.title.toLowerCase(),t.plannedMinutes].join("|")));
  if(fresh.length)await Task.insertMany(fresh,{ordered:false});
  res.json({received:rows.length,created:fresh.length,duplicates:candidates.length-fresh.length+(valid.length-candidates.length),invalid:issues.length,issues:issues.slice(0,100),message:`Imported ${fresh.length} task(s). Skipped ${candidates.length-fresh.length+(valid.length-candidates.length)} duplicate(s) and ${issues.length} invalid row(s).`});
}));
export default r;
