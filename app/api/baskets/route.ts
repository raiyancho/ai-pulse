import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { basketCatalog } from "@/lib/owned";
const LOCAL="This app only accepts requests from its local browser.";
// The supply-chain map's baskets and their companies, for Portfolio Lab's server (which sends the app's own header, as AI
// Pulse's pages do). Read-only, from the catalog in lib/chain.ts.
export async function GET(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  return json(basketCatalog());
}
