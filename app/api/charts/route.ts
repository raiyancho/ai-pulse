import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { readAll } from "@/lib/store";
import { chartsView } from "@/lib/charts";
const LOCAL="This app only accepts requests from its local browser.";
// The Demand page's rankings: the App Store chart and the Tranco web ranks as stored (no downloads here; the source refreshes
// with the others through /api/refresh). Only the view goes out, not every app's whole history.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{
    const {series,status}=await readAll();
    return json(chartsView(Object.fromEntries(Object.entries(series).filter(([,s])=>s.source==="charts")),status.charts?.fetchedAt??null));
  }catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
