import { json, readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { pulseData } from "@/lib/refresh";
import { healthView, pulseSources, reportSchema } from "@/lib/health";
import { labHealth, pulseExtras, readHost, saveHost, storage } from "@/lib/health-store";
const LOCAL="This app only accepts requests from its local browser.";
// The Health page: both apps' servers, sources, jobs, storage and backups, assessed (lib/health.ts). Reads only; Portfolio Lab
// is asked for its own sources.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{
    const now=new Date(),[{report,history},data,extras,store]=await Promise.all([readHost(),pulseData(now),pulseExtras(),storage()]);
    const lab=await labHealth(report?.apps.find(a=>a.id==="lab")?.port??5173);
    return json(healthView({now,report,history,pulse:{sources:pulseSources(data.sources,data.extra,extras),storage:store},lab}));
  }catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
// The launcher's report (scripts/health.mjs), once a minute.
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=reportSchema.safeParse(await readBody(request).catch(()=>null));
  if(!parsed.success)return json({error:"Invalid health report."},400);
  try{await saveHost(parsed.data);return json({ok:true});}
  catch(e){return json({error:e instanceof Error?e.message:"Could not store the report."},500);}
}
