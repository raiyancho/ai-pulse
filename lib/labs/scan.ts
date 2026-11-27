import { addDays } from "../series";
import { searchNews, type NewsFetch } from "./news";
import { parseHeadline } from "./claims";
import { clusterClaims, promote } from "./triangulate";
import type { Claim, Point, ScanStatus } from "./types";

// The headline scan (pure apart from the fetch passed in): search Google News for each query, read claims from the
// headlines, add them to the stored ones, and let triangulation promote confirmed figures into the history.
export const QUERIES=["Anthropic annualized revenue","Anthropic run-rate revenue","Anthropic ARR","Anthropic revenue",
  "OpenAI annualized revenue","OpenAI revenue run rate","OpenAI ARR","OpenAI revenue"];
// Every 2.5 hours while the app is open (and on the first page load after that); a failed scan is retried after 30 minutes.
export const SCAN_EVERY_MS=150*60_000,RETRY_MS=30*60_000;
// Claims are kept for 180 days, long enough for slow corroboration.
const KEEP_DAYS=180;

export function scanDue(status:ScanStatus,now:Date){
  if(!status.attemptedAt)return true;
  const since=now.getTime()-Date.parse(status.attemptedAt);
  return since>=(status.error?RETRY_MS:SCAN_EVERY_MS);
}
export const nextScan=(status:ScanStatus)=>status.attemptedAt?new Date(Date.parse(status.attemptedAt)+(status.error?RETRY_MS:SCAN_EVERY_MS)).toISOString():null;

// Stored claims read again with the current parser (each claim keeps its headline), so a better parser corrects old reads.
export function reparse(claims:Claim[]):Claim[]{
  const byUrl=new Map<string,Claim>();for(const c of claims)if(!byUrl.has(c.url))byUrl.set(c.url,c);
  return [...byUrl.values()].flatMap(c=>parseHeadline({id:c.url,title:c.title,outlet:c.outlet,outletUrl:null,url:c.url,published:c.published},c.seenAt));
}

// The history as the current headlines (and Epoch records and run findings, passed in with them) support it. What earlier
// rebuilds contributed while their claims are still held (points they added, and sources they added to other points) is
// taken out and derived again, so a figure no longer confirmed (or a headline the parser no longer reads) leaves;
// contributions whose claims have aged out stay as they were. held: the links of every claim still held, including
// headlines that no longer give a claim.
export function rebuild(points:Point[],claims:Claim[],now:Date,held:Iterable<string>=claims.map(c=>c.url)){
  const urls=new Set(held),current=(s:{url:string})=>urls.has(s.url);
  const base=points.filter(p=>!(p.id.startsWith("scan-")&&p.sources.some(current))).map(p=>p.sources.some(s=>s.via&&current(s))?{...p,sources:p.sources.filter(s=>!(s.via&&current(s)))}:p);
  const before=new Map(points.map(p=>[p.id,p]));
  const next=promote(clusterClaims(claims,base),base,now).points.map(p=>before.get(p.id)?.added&&p.added?{...p,added:before.get(p.id)!.added}:p);
  const ids=new Set(next.map(p=>p.id));
  return {points:next,added:next.filter(p=>!before.has(p.id)).map(p=>p.id),
    changed:next.filter(p=>before.has(p.id)&&JSON.stringify(before.get(p.id))!==JSON.stringify(p)).map(p=>p.id),
    removed:points.filter(p=>!ids.has(p.id)).map(p=>p.id)};
}

// extra: claims that are not headlines (Epoch AI records, run findings), triangulated with them but stored elsewhere.
export async function scan({fetch,now,points,claims,status,extra=[]}:{fetch:NewsFetch;now:Date;points:Point[];claims:Claim[];status:ScanStatus;extra?:Claim[]}){
  // The first scan looks back 30 days; later ones a week, which overlaps comfortably at 2.5-hour intervals.
  const window=status.scannedAt?"7d":"30d",at=now.toISOString(),queries:ScanStatus["queries"]=[];
  const known=new Map(reparse(claims).map(c=>[c.id,c])),fresh=new Map<string,Claim>();
  for(const query of QUERIES){
    try{
      const headlines=await searchNews(fetch,query,window);
      let n=0;
      for(const h of headlines)for(const c of parseHeadline(h,at)){n++;if(!known.has(c.id))fresh.set(c.id,c);}
      queries.push({query,items:headlines.length,claims:n,error:null});
    }catch(e){queries.push({query,items:0,claims:0,error:e instanceof Error?e.message:String(e)});}
  }
  if(queries.every(q=>q.error))throw new Error(`Google News: every search failed (${queries[0].error})`);
  const since=addDays(at.slice(0,10),-KEEP_DAYS);
  const kept=[...known.values(),...fresh.values()].filter(c=>c.published.slice(0,10)>=since);
  const held=[...claims,...fresh.values()].filter(c=>c.published.slice(0,10)>=since).map(c=>c.url);
  return {claims:kept,...rebuild(points,[...kept,...extra],now,[...held,...extra.map(c=>c.url)]),queries,newClaims:fresh.size};
}
