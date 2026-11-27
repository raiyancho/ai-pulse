import { z } from "zod";
import { json,readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { applyTracker,refreshEpoch,trackerData } from "@/lib/tracker/service";
const LOCAL="This app only accepts requests from its local browser.";
const bodySchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("epoch"),force:z.boolean().default(false)}),
  z.object({action:z.enum(["apply","check"]),datasets:z.record(z.string(),z.unknown()),by:z.string().max(120).optional(),checked:z.array(z.string()).optional()}),
]);
// The compute tracker: GET reads every dataset (loading the import from the claude.ai dashboard on first use). POST epoch
// refreshes the AI economy datasets from Epoch AI when due (force: now); POST apply writes a daily research run's edits after
// the checks pass (check: the same checks, writing nothing). scripts/tracker.ts sends the run's files.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await trackerData());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=bodySchema.safeParse(await readBody(request).catch(()=>({})));
  if(!parsed.success)return json({error:parsed.error.issues[0]?.message??"Invalid request."},400);
  const b=parsed.data;
  try{
    if(b.action==="epoch")return json(await refreshEpoch(b.force));
    const out=await applyTracker({datasets:b.datasets,by:b.by,checked:b.checked},b.action==="check");
    return json(out,out.ok?200:422);
  }catch(e){return json({error:e instanceof Error?e.message:"The tracker update failed."},500);}
}
