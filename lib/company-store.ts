import { env } from "cloudflare:workers";
import { companyView, findCompany, seriesIds, type CompanyView } from "./company";
import { SEED } from "./job-headlines/seed";
import { unpackItems } from "./news-rows";
import { seriesSchema, type Series } from "./series";

// The ticker page's company from the local database: only the series it reads, and the capex watch's stored headlines.
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
export async function companyData(symbol:string,listing:string|null):Promise<CompanyView>{
  const ids=seriesIds(findCompany(symbol,listing),symbol).map(id=>`series:${id}`),series:Record<string,Series>={};
  const [found,news]=await Promise.all([
    ids.length?db().prepare(`SELECT key,value FROM documents WHERE key IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all<{key:string;value:string}>():Promise.resolve({results:[]}),
    db().prepare("SELECT key,value FROM documents WHERE key LIKE 'news:items%'").all<{key:string;value:string}>()]);
  for(const r of found.results){try{const p=seriesSchema.safeParse(JSON.parse(r.value));if(p.success)series[p.data.id]=p.data;}catch{/* skip a bad row */}}
  return companyView({symbol,listing,series,items:unpackItems(news.results),headlines:SEED.headlines});
}
