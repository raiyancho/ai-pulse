import { z } from "zod";
import { json } from "@/lib/security";
import { guard } from "@/lib/guard";
import { companyData } from "@/lib/company-store";
const LOCAL="This app only accepts requests from its local browser.";
const symbol=z.string().regex(/^[A-Z0-9.^=-]{1,20}$/);
// One company as AI Pulse knows it, for Portfolio Lab's ticker page (lib/company.ts), read by Portfolio Lab's server with the
// app's own header, as for /api/baskets. symbol: the one ticker asked about; listing: its home listing when Portfolio Lab knows
// one (an over-the-counter ticker's Tokyo listing). Read-only, from the local database; it receives nothing else.
export async function GET(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const q=new URL(request.url).searchParams,s=symbol.safeParse(q.get("symbol")),l=q.get("listing")?symbol.safeParse(q.get("listing")):null;
  if(!s.success||(l&&!l.success))return json({error:"Give one ticker symbol, such as NVDA."},400);
  try{return json(await companyData(s.data,l?.data??null));}
  catch{return json({error:"Could not read the local database."},500);}
}
