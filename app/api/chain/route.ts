import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { chainData } from "@/lib/refresh";
const LOCAL="This app only accepts requests from its local browser.";
// The supply-chain map: every basket and company with its latest close, returns and revenue growth, computed from the local
// database (no downloads here; the stocks refresh with the other sources through /api/refresh).
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await chainData());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
