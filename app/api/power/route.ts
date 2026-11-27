import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { readAll } from "@/lib/store";
import { SEED } from "@/lib/power/seed";
import { readStored, type PowerView } from "@/lib/power/view";
const LOCAL="This app only accepts requests from its local browser.";
// The Power page: EIA's generator lists and the ISO queues as stored (no downloads here; both sources refresh with the
// others through /api/refresh), with the curated figures in lib/power/seed.json.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{
    const {series,status}=await readAll(),own=Object.fromEntries(Object.entries(series).filter(([,s])=>s.source==="eia"||s.source==="queues"));
    const view:PowerView={now:new Date().toISOString(),...readStored(own),seed:SEED,fetched:{eia:status.eia?.fetchedAt??null,queues:status.queues?.fetchedAt??null}};
    return json(view);
  }catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
