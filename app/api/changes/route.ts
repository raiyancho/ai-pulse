import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { changesView } from "@/lib/changes-store";
const LOCAL="This app only accepts requests from its local browser.";
// What changed since the previous New York day (lib/changes.ts), from the local database only (no downloads here). GET reads;
// POST, which the Pulse page sends, also records today's digest.
async function view(record:boolean){
  try{return json(await changesView(record));}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the local database."},500);}
}
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  return view(false);
}
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  return view(true);
}
