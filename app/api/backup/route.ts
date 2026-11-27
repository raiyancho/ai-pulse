import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { allRows } from "@/lib/health-store";
const LOCAL="This app only accepts requests from its local browser.";
// Every row of the local database, for the nightly backup (scripts/backup.mjs). It needs the app's own header, like a write,
// so no other page can read it.
export async function GET(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  try{return json({app:"ai-pulse",version:1,takenAt:new Date().toISOString(),rows:await allRows()});}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
