import { env } from "cloudflare:workers";
import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { LAB_URL, fetchWeights, localUrl, ownedView } from "@/lib/owned";
const LOCAL="This app only accepts requests from its local browser.";
// The names you hold among those AI Pulse shows, with their portfolio weights (percentages only), read from Portfolio Lab's
// server at PORTFOLIO_LAB_URL (default 127.0.0.1:5173). When Portfolio Lab is down or holds nothing, available is false and
// the pages show no marks; it is never an error.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  const base=localUrl(env.PORTFOLIO_LAB_URL,LAB_URL),weights=base?await fetchWeights(base):null;
  return json(weights?.names.length?{available:true,...ownedView(weights)}:{available:false});
}
