import { z } from "zod";
import { json,readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { econData,refreshEcon } from "@/lib/econ/service";
const LOCAL="This app only accepts requests from its local browser.";
const bodySchema=z.object({force:z.boolean().default(false)});
// The Macro tab's economic releases (lib/econ/): GET reads what is stored; POST also reads the sources that are due (force: all
// of them, the Check now link) and returns the same view.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await econData());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=bodySchema.safeParse(await readBody(request).catch(()=>({})));
  if(!parsed.success)return json({error:parsed.error.issues[0]?.message??"Invalid request."},400);
  try{return json(await refreshEcon(parsed.data.force));}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the economic calendars."},500);}
}
