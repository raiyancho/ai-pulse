import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { pulseData } from "@/lib/refresh";
const LOCAL="This app only accepts requests from its local browser.";
// Every stored series and each source's freshness, straight from the local database (no downloads here).
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await pulseData());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
