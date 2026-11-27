import { z } from "zod";
import { json,readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { pulseData,refresh } from "@/lib/refresh";
import { SOURCE_IDS } from "@/lib/series";
const LOCAL="This app only accepts requests from its local browser.";
const bodySchema=z.object({sources:z.array(z.enum(SOURCE_IDS)).default([...SOURCE_IDS]),force:z.boolean().default(false)});
// Fetches the requested sources that are due (force: all of them, the Refresh button), stores them, and returns the same
// data as GET /api/data.
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=bodySchema.safeParse(await readBody(request).catch(()=>({})));
  if(!parsed.success)return json({error:parsed.error.issues[0]?.message??"Invalid request."},400);
  try{
    const result=await refresh(parsed.data.sources,parsed.data.force);
    return json({...await pulseData(),...result});
  }catch(e){return json({error:e instanceof Error?e.message:"The refresh failed."},500);}
}
