import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { readMacro } from "@/lib/macro-store";
const LOCAL="This app only accepts requests from its local browser.";
// The market heat map as last imported (npm run macro:refresh), straight from the local database: null if never imported.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json({macro:await readMacro()});}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the stored heat map."},500);}
}
