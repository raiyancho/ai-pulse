import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { readAll } from "@/lib/store";
import { newYorkDay } from "@/lib/schedule";
import { scalingView } from "@/lib/scaling";
const LOCAL="This app only accepts requests from its local browser.";
// The Scaling laws page: each trend's points, its fit and Epoch's published rate, from the local database (no downloads here;
// the source refreshes with the others through /api/refresh).
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{
    const {series,status}=await readAll(),now=new Date();
    return json(scalingView(Object.fromEntries(Object.entries(series).filter(([,s])=>s.source==="scaling")),now,newYorkDay(now),status.scaling?.fetchedAt??null));
  }catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
