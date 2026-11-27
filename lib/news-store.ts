import { env } from "cloudflare:workers";
import { z } from "zod";
import { dueBackfills, dueScan, lastEvent, nextEvent, openWindows, windowOf, type EarningsEvent, type ScanState } from "./earnings";
import { cleanTitle, newsQueries, newsUrl, outletKey, outletName, parseRss } from "./news";
import { LEGACY_KEY, ROW_PREFIX, packItems, unpackItems } from "./news-rows";
import { OUTLOOK_VERSION, companyOutlooks, type CompanyOutlook, type HistoryEntry, type NewsItem } from "./outlook";
import { newYorkDay } from "./schedule";
import { COMPANIES } from "./sources";

// The capex watch's storage and scanner. Documents: news:items:0, :1, … (headlines seen, 400 days, in rows of 500: see
// lib/news-rows.ts), news:state (when each company was last asked, the daily scan, errors, requests per day), news:history
// (guidance changes, rebuilt at each scan) and news:outlook (the outlook built at the last scan, which the pages read).
// Google News is asked one query per company per scan, with the app's own name.
const KEYS={state:"news:state",history:"news:history",outlook:"news:outlook"};
const UA="AI Pulse (local dashboard)",KEEP_DAYS=400,MAX_ITEMS=4000,FULL_EVERY_MS=15*60_000;
const TICKERS=COMPANIES.map(c=>c.ticker);
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}

const stateSchema=z.object({lastScan:z.record(z.string(),z.string()).default({}),lastFull:z.record(z.string(),z.string()).default({}),backfilled:z.record(z.string(),z.string()).default({}),lastDaily:z.string().nullable().default(null),lastRun:z.string().nullable().default(null),
  error:z.string().nullable().default(null),warnings:z.array(z.string()).default([]),requests:z.object({day:z.string(),count:z.number()}).nullable().default(null)});
type State=z.infer<typeof stateSchema>;

async function read(){
  const {results}=await db().prepare("SELECT key,value FROM documents WHERE key LIKE 'news:%'").all<{key:string;value:string}>();
  const doc=(k:string)=>{const r=results.find(x=>x.key===k);if(!r)return null;try{return JSON.parse(r.value) as unknown;}catch{return null;}};
  const state=stateSchema.safeParse(doc(KEYS.state)??{});
  const history=z.object({entries:z.array(z.any())}).safeParse(doc(KEYS.history));
  const outlook=z.object({computedAt:z.string(),version:z.number().default(1),companies:z.array(z.any())}).safeParse(doc(KEYS.outlook));
  return {items:unpackItems(results),state:state.success?state.data:stateSchema.parse({}),history:history.success?history.data.entries as HistoryEntry[]:[],
    outlook:outlook.success?outlook.data as {computedAt:string;version:number;companies:CompanyOutlook[]}:null};
}

// What the pages receive: the stored outlook, plus the calendar as of now (open windows, each company's last and next report)
// and what is due.
export type EventView=EarningsEvent&{start:string;end:string};
export type NewsView={computedAt:string|null;companies:CompanyOutlook[];state:Omit<State,"requests">&{requestsToday:number};due:{tickers:string[];daily:boolean};
  windows:EventView[];events:Record<string,{last:EventView|null;next:EventView|null}>;busy:boolean};
const eventView=(e:EarningsEvent|null):EventView|null=>e?{...e,start:windowOf(e).start.toISOString(),end:windowOf(e).end.toISOString()}:null;
let busy=false;
export async function newsView(now=new Date()):Promise<NewsView>{
  const {state,outlook}=await read(),{requests,...rest}=state;
  return {computedAt:outlook?.computedAt??null,companies:outlook?.companies??[],state:{...rest,requestsToday:requests?.day===newYorkDay(now)?requests.count:0},
    due:dueScan(state as ScanState,now,TICKERS),windows:openWindows(now).map(e=>eventView(e)!),busy,
    events:Object.fromEntries(TICKERS.map(t=>[t,{last:eventView(lastEvent(t,now)),next:eventView(nextEvent(t,now))}]))};
}

// Asks Google News about the due companies (force: the given companies, or all, now), adds new headlines, and rebuilds the
// outlook from every stored headline. A scan already running (another tab, or the launcher's timer) is skipped.
// feeds: saved copies of feeds to read instead of asking Google News (npm run news:import), so headlines that have since
// dropped out of the live feed (its results churn) still count.
export type SavedFeed={ticker:string;xml:string};
export async function scanNews({force=false,tickers,feeds,now=new Date()}:{force?:boolean;tickers?:string[];feeds?:SavedFeed[];now?:Date}={}):Promise<{ran:string[];added:number;failed:string[]}>{
  if(busy)return {ran:[],added:0,failed:[]};
  const {items,state,outlook}=await read();
  const due=feeds?.length?{tickers:[],daily:false}:force?{tickers:(tickers?.length?tickers:TICKERS).filter(t=>TICKERS.includes(t)),daily:!tickers?.length}:dueScan(state,now,TICKERS);
  const backfills=feeds?.length?[]:dueBackfills(state,now,TICKERS);
  // An outlook built by an older parser is rebuilt from the stored headlines, with no requests.
  const stale=!!outlook&&outlook.version!==OUTLOOK_VERSION;
  if(!due.tickers.length&&!backfills.length&&!feeds?.length&&!stale)return {ran:[],added:0,failed:[]};
  busy=true;
  try{
    const at=now.toISOString(),known=new Set(items.map(i=>i.id)),fresh:NewsItem[]=[],failed:string[]=[];
    const add=(xml:string,t:string)=>{
      for(const it of parseRss(xml)){
        if(known.has(it.link))continue;known.add(it.link);
        const published=Date.parse(it.pubDate);
        fresh.push({id:it.link,feed:t,title:cleanTitle(it.title,it.source),link:it.link,outlet:outletName(it.source),outletKey:outletKey(it.source,it.sourceUrl),
          publishedAt:Number.isFinite(published)?new Date(published).toISOString():at,seenAt:at});
      }
    };
    for(const f of feeds??[])add(f.xml,f.ticker);
    let requests=state.requests?.day===newYorkDay(now)?state.requests.count:0;
    for(const t of due.tickers){
      // The fuller set of phrasings every 15 minutes (and on daily and forced scans), "<company> capex" in between.
      const full=force||due.daily||!state.lastFull[t]||now.getTime()-Date.parse(state.lastFull[t])>=FULL_EVERY_MS-5_000;
      try{
        for(const q of newsQueries(t,full)){
          requests++;
          const r=await fetch(newsUrl(q),{headers:{"User-Agent":UA,Accept:"application/rss+xml, application/xml"},signal:AbortSignal.timeout(20000)});
          if(!r.ok)throw new Error(`HTTP ${r.status}`);
          add(await r.text(),t);
          await new Promise(r=>setTimeout(r,300));
        }
        if(full)state.lastFull[t]=at;
      }catch(e){failed.push(`${t} (${e instanceof Error?e.message:String(e)})`);}
      // An attempt counts even when it failed, so a failing feed is retried at the scan cadence, not every minute.
      state.lastScan[t]=at;
    }
    for(const b of backfills){
      try{
        for(const q of newsQueries(b.ticker,true,b)){
          requests++;
          const r=await fetch(newsUrl(q),{headers:{"User-Agent":UA,Accept:"application/rss+xml, application/xml"},signal:AbortSignal.timeout(20000)});
          if(!r.ok)throw new Error(`HTTP ${r.status}`);
          add(await r.text(),b.ticker);
          await new Promise(r=>setTimeout(r,300));
        }
        state.backfilled[b.key]=at;
      }catch(e){failed.push(`${b.ticker} backfill (${e instanceof Error?e.message:String(e)})`);}
    }
    const cutoff=new Date(now.getTime()-KEEP_DAYS*86400_000).toISOString();
    const kept=[...items,...fresh].filter(i=>i.publishedAt>=cutoff).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).slice(0,MAX_ITEMS);
    const built=companyOutlooks(kept,now);
    const next:State={...state,lastDaily:due.daily?at:state.lastDaily,lastRun:at,
      error:due.tickers.length+backfills.length&&failed.length===due.tickers.length+backfills.length?`Google News: every request failed, e.g. ${failed[0]}.`:null,
      warnings:failed.length&&failed.length<due.tickers.length+backfills.length?[`Could not scan ${failed.join(", ")}.`]:[],requests:{day:newYorkDay(now),count:requests}};
    const d=db(),rows=packItems(kept);
    // The rows replace the old ones in the same transaction: rows past the last one written, and the single row from before.
    await d.batch([
      ...rows.map(r=>d.prepare(UPSERT).bind(r.key,r.value,at)),
      d.prepare(`DELETE FROM documents WHERE key = ? OR (key LIKE '${ROW_PREFIX}%' AND CAST(substr(key,${ROW_PREFIX.length+1}) AS INTEGER) >= ?)`).bind(LEGACY_KEY,rows.length),
      d.prepare(UPSERT).bind(KEYS.state,JSON.stringify(next),at),
      d.prepare(UPSERT).bind(KEYS.history,JSON.stringify({entries:built.history}),at),
      d.prepare(UPSERT).bind(KEYS.outlook,JSON.stringify({computedAt:at,version:OUTLOOK_VERSION,companies:built.companies}),at),
    ]);
    return {ran:feeds?.length?feeds.map(f=>f.ticker):[...due.tickers,...backfills.map(b=>b.key)],added:fresh.length,failed};
  }finally{busy=false;}
}
