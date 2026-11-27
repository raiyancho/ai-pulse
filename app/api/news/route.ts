import { z } from "zod";
import { json,readBody } from "@/lib/security";
import { guard } from "@/lib/guard";
import { newsView,scanNews } from "@/lib/news-store";
const LOCAL="This app only accepts requests from its local browser.";
const bodySchema=z.object({force:z.boolean().default(false),tickers:z.array(z.string().max(8)).max(10).optional(),
  feeds:z.array(z.object({ticker:z.string().max(8),xml:z.string().max(400_000)})).max(5).optional()});
// The capex watch. GET: the stored outlook, the earnings calendar as of now and what is due (no downloads). POST: scan the
// due companies (force: now, the given ones or all; the page's Scan now and the launcher's timer), or read saved feeds
// (feeds; npm run news:import), then the same as GET.
export async function GET(request:Request){
  try{guard(request);}catch{return json({error:LOCAL},403);}
  try{return json(await newsView());}
  catch(e){return json({error:e instanceof Error?e.message:"Could not read the capex watch."},500);}
}
export async function POST(request:Request){
  try{guard(request,true);}catch{return json({error:LOCAL},403);}
  const parsed=bodySchema.safeParse(await readBody(request).catch(()=>({})));
  if(!parsed.success)return json({error:parsed.error.issues[0]?.message??"Invalid request."},400);
  try{const scan=await scanNews(parsed.data);return json({...await newsView(),scan});}
  catch(e){return json({error:e instanceof Error?e.message:"The scan failed."},500);}
}
