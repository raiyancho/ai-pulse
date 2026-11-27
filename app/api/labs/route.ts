import { z } from "zod";
import { json,readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { addFindings,labsData,scanLabs } from "@/lib/labs/service";
import { findingSchema } from "@/lib/labs/findings";
const LOCAL="This app only accepts requests from its local browser.";
const bodySchema=z.union([z.object({action:z.literal("findings"),findings:z.array(findingSchema).min(1).max(50)}),z.object({action:z.literal("scan").optional(),force:z.boolean().default(false)})]);
// Frontier labs: GET reads the history, pending claims and scan status (loading the seed file when it changed); POST runs
// the headline scan when it is due (force: now, the Scan now button) and returns the same data; POST findings takes the
// compute tracker run's revenue finds (npm run tracker -- revenue).
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await labsData());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=bodySchema.safeParse(await readBody(request).catch(()=>({})));
  if(!parsed.success)return json({error:parsed.error.issues[0]?.message??"Invalid request."},400);
  const b=parsed.data;
  try{return json("findings" in b?await addFindings(b.findings):await scanLabs(b.force));}
  catch(e){return json({error:e instanceof Error?e.message:"The scan failed."},500);}
}
