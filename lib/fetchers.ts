import { BLS_MAX_SERIES, BLS_URL, chunks, mergeMonthly, parseBls, yearWindows, type BlsSeries } from "./bls";
import { INDEED_AGGREGATE_URL, INDEED_SECTOR_URL, eachLine, parseAggregate, sectorCollector } from "./indeed";
import { conceptUrl, parseConcept, quarterly, type Fact, type Quarter } from "./sec";
import { QUOTE_BATCH, UA, chartUrl, fxSymbol, parseDailyChart, parseQuotes, quoteUrl } from "./yahoo";
import { BLS_OTHER, BLS_PRICES, BLS_START_YEAR, TOTAL_NONFARM, CAPEX_CONCEPTS, COMPANIES, INDEED_SECTORS, INDEED_TOTAL, INDUSTRIES, REVENUE_CONCEPTS, SUPPLIERS, TAIWAN, blsSeriesId, indeedSeriesId, revenueSeriesId, secSeriesId, twseSeriesId, yahooSeriesId } from "./sources";
import { MOPS_BACKFILL, filingMonth, mergePage, mopsUrl, parseMops, shiftMonth, type TaiwanSeries } from "./twse";
import { SIA_SALES, mergeReleases, parsePosts, siaDueMonth, siaUrl } from "./sia";
import type { Series, SourceId, SourceStatus } from "./series";
import { MARKET_SYMBOLS, fundName, symbolsToFetch } from "./etfs";
import { CHAIN_PRICES, CHAIN_SYMBOLS, chainCompany, chainSeriesId } from "./chain";
import { OPENROUTER, OR_TOTAL, mergeWeeks, orLabSeriesId, parseApps, parseChart, parseModels } from "./openrouter";
import { BTOS, BTOS_SECTORS, aiShares, censusId, latestPeriod, periods, type AiQuestion } from "./census";
import { RAMP, parseRamp } from "./ramp";
import { readXlsx } from "./xlsx";
import { RADAR_QUERIES, RADAR_TOTAL, parseRadar, radarId, type RadarKind } from "./radar";
import { OCF_CONCEPT, ocfSeriesId } from "./capex-revenue";
import { fetchScaling } from "./scaling";
import { fetchEia } from "./power/eia";
import { fetchQueues } from "./power/queues";
import { fetchCharts } from "./charts";
import { BACKFILL_YEARS, BACKLOG_LINES, CLOUD_COMPANIES, CLOUD_LINES, backlogFacts, backlogSeriesId, cloudQuarters, cloudSeriesId, conceptBacklog, filings, lineFacts, mergeFacts, mergeInstants, parseInstance, type InstantFact } from "./cloud";

// One fetcher per source: download, parse and return normalized series. fetch is passed in (the Worker's own, or a stub in
// tests); nothing here touches the database. A fetcher throws only when the source gave nothing usable; partial failures
// come back as warnings and the stored copies of those series are kept.
export type Fetch=(url:string,init?:RequestInit)=>Promise<Response>;
// stored: the series already in the database, by id. force: the Refresh button (fetch everything, even what is current).
export type FetchContext={fetch:Fetch;now:Date;status:SourceStatus;stored:Record<string,Series>;secUserAgent?:string;radarToken?:string;force?:boolean};
export type Outcome={series:Series[];warnings:string[];etags?:Record<string,string>};
const APP_UA="AI Pulse (local dashboard)";
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const kept=(failed:string[])=>failed.length?[`Could not refresh ${failed.join(", ")}; the stored copy is kept.`]:[];

// BLS answers up to 25 series and 10 years per request, 25 requests a day. A refresh asks for the latest ten years (three
// requests for the 75 series) and lays them over the stored history, which keeps older months; the full history back to 2005
// (nine requests) is fetched only when a series has none stored yet.
async function bls({fetch,now,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),year=Number(at.slice(0,4));
  const wanted=[...INDUSTRIES.map(i=>({id:i.id,title:i.title,unit:"Thousands of jobs"})),...BLS_OTHER,...BLS_PRICES.map(p=>({id:p.id,title:p.title,unit:"Index"}))];
  const first=stored[blsSeriesId(TOTAL_NONFARM)]?.dates[0];
  const full=wanted.some(w=>!stored[blsSeriesId(w.id)])||!first||first>`${BLS_START_YEAR}-01-01`;
  const windows=full?yearWindows(BLS_START_YEAR,year):yearWindows(year-9,year);
  const got:Record<string,BlsSeries>={},notes=new Set<string>();
  for(const batch of chunks(wanted.map(w=>w.id),BLS_MAX_SERIES))for(const [from,to] of windows){
    const r=await fetch(BLS_URL,{method:"POST",headers:{"User-Agent":APP_UA,"Content-Type":"application/json"},body:JSON.stringify({seriesid:batch,startyear:String(from),endyear:String(to)}),signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw new Error(`BLS returned HTTP ${r.status}.`);
    const {series,messages}=parseBls(await r.json());
    messages.forEach(m=>notes.add(m));
    for(const [id,s] of Object.entries(series)){
      const g=got[id]??{dates:[],values:[],preliminary:[]},m=mergeMonthly(g,s);
      got[id]={...m,preliminary:[...new Set([...g.preliminary,...s.preliminary])]};
    }
  }
  const series:Series[]=[],missing:string[]=[];
  for(const w of wanted){
    const id=blsSeriesId(w.id),fresh=got[w.id];
    if(!fresh?.dates.length){missing.push(w.id);continue;}
    series.push({id,source:"bls",title:w.title,unit:w.unit,frequency:"monthly",fetchedAt:at,...mergeMonthly(stored[id],fresh),meta:{preliminary:fresh.preliminary}});
  }
  if(!series.length)throw new Error(`BLS returned none of the series${notes.size?` (${[...notes][0]})`:""}.`);
  return {series,warnings:[...kept(missing),...notes]};
}

// Both Indeed files are fetched with the content tag of the last download, so an unchanged file (most days: Hiring Lab updates
// weekly) costs a 304 and no download. A wanted sector missing from the database forces a full download.
async function indeed({fetch,now,status,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),etags={...status.etags},series:Series[]=[],warnings:string[]=[];
  const get=async(url:string,key:string,force:boolean)=>{
    const r=await fetch(url,{headers:{"User-Agent":APP_UA,...(etags[key]&&!force?{"If-None-Match":etags[key]}:{})},signal:AbortSignal.timeout(180000)});
    if(r.status===304)return null;
    if(!r.ok||!r.body)throw new Error(`Indeed (GitHub) returned HTTP ${r.status}.`);
    return r;
  };
  const make=(id:string,title:string,d:{dates:string[];values:number[]}):Series=>({id,source:"indeed",title,unit:"Index, Feb 1 2020 = 100",frequency:"daily",fetchedAt:at,...d});
  const agg=await get(INDEED_AGGREGATE_URL,"aggregate",!stored[INDEED_TOTAL]);
  if(agg){
    const d=parseAggregate(await agg.text());
    if(!d.dates.length)throw new Error("Indeed's national file had no total-postings rows.");
    series.push(make(INDEED_TOTAL,"All job postings",d));
    const tag=agg.headers.get("etag");if(tag)etags.aggregate=tag;else delete etags.aggregate;
  }
  const sectors=await get(INDEED_SECTOR_URL,"sector",INDEED_SECTORS.some(s=>!stored[indeedSeriesId(s)]));
  if(sectors){
    const c=sectorCollector(INDEED_SECTORS);
    await eachLine(sectors.body!,l=>c.line(l));
    const found=c.result(),missing=INDEED_SECTORS.filter(s=>!found[s]?.dates.length);
    if(missing.length===INDEED_SECTORS.length)throw new Error("Indeed's sector file had none of the tracked sectors.");
    for(const s of INDEED_SECTORS)if(found[s]?.dates.length)series.push(make(indeedSeriesId(s),`${s} job postings`,found[s]));
    if(missing.length)warnings.push(`Indeed's sector file no longer lists ${missing.join(", ")}.`);
    const tag=sectors.headers.get("etag");if(tag&&!missing.length)etags.sector=tag;else delete etags.sector;
  }
  return {series,warnings,etags};
}

// Each hyperscaler's capex under whichever tag has its latest quarter (ties: the first in CAPEX_CONCEPTS), then each chip and
// equipment supplier's revenue with its tags merged. Requests go one at a time, well inside the SEC's limit of ten a second,
// and carry the User-Agent the SEC asks for. A refusal (403 or 429) stops the whole source at once with what to check, rather
// than trying the remaining companies.
export const secRefused=(status:number)=>`The SEC refused the request (HTTP ${status}). EDGAR blocks automated requests whose User-Agent lacks a real name and contact email, and throttles bursts: check SEC_USER_AGENT in .dev.vars, relaunch, and use Refresh data later.`;
async function sec({fetch,now,secUserAgent}:FetchContext):Promise<Outcome>{
  if(!secUserAgent)throw new Error("SEC_USER_AGENT is not set.");
  const at=now.toISOString(),series:Series[]=[],failed:string[]=[];
  // One concept's quarters, or null when the company never filed it.
  const concept=async(cik:string,name:string)=>{
    const r=await fetch(conceptUrl(cik,name),{headers:{"User-Agent":secUserAgent,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
    if(r.status===404)return null;
    if(r.status===403||r.status===429)throw Object.assign(new Error(secRefused(r.status)),{name:"SecRefused"});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const {label,facts}=parseConcept(await r.json());
    return {label,quarters:quarterly(facts)};
  };
  for(const c of COMPANIES){
    try{
      let best:{concept:string;label:string|null;quarters:Quarter[]}|null=null;
      for(const name of CAPEX_CONCEPTS){
        const got=await concept(c.cik,name);
        if(got?.quarters.length&&(!best||got.quarters.at(-1)!.end>best.quarters.at(-1)!.end))best={concept:name,...got};
      }
      if(!best)throw new Error("no capex facts filed");
      const q=best.quarters;
      series.push({id:secSeriesId(c.ticker),source:"sec",title:`${c.name} capital expenditure`,unit:"USD",frequency:"quarterly",fetchedAt:at,
        dates:q.map(x=>x.end),values:q.map(x=>x.value),meta:{concept:best.concept,label:best.label,start:q.map(x=>x.start),filed:q.map(x=>x.filed),derived:q.map(x=>x.derived)}});
    }catch(e){
      if(e instanceof Error&&e.name==="SecRefused")throw e;
      failed.push(`${c.ticker} (${message(e)})`);
    }
  }
  // Each hyperscaler's operating cash flow, for capex against cash (lib/capex-revenue.ts).
  for(const c of COMPANIES){
    try{
      const got=await concept(c.cik,OCF_CONCEPT);
      if(!got?.quarters.length)throw new Error("no operating cash flow facts filed");
      const q=got.quarters;
      series.push({id:ocfSeriesId(c.ticker),source:"sec",title:`${c.name} operating cash flow`,unit:"USD",frequency:"quarterly",fetchedAt:at,
        dates:q.map(x=>x.end),values:q.map(x=>x.value),meta:{concept:OCF_CONCEPT,label:got.label,start:q.map(x=>x.start),filed:q.map(x=>x.filed),derived:q.map(x=>x.derived)}});
    }catch(e){
      if(e instanceof Error&&e.name==="SecRefused")throw e;
      failed.push(`${c.ticker} operating cash flow (${message(e)})`);
    }
  }
  for(const c of SUPPLIERS){
    try{
      const lists:{concept:string;quarters:Quarter[]}[]=[];
      for(const name of REVENUE_CONCEPTS){const got=await concept(c.cik,name);if(got?.quarters.length)lists.push({concept:name,quarters:got.quarters});}
      if(!lists.length)throw new Error("no revenue facts filed");
      // The tag with the latest quarter wins where the tags overlap; the other supplies older quarters.
      lists.sort((a,b)=>b.quarters.at(-1)!.end.localeCompare(a.quarters.at(-1)!.end));
      const by=new Map<string,Quarter>();for(const l of lists)for(const q of l.quarters)if(!by.has(q.end))by.set(q.end,q);
      const q=[...by.values()].sort((a,b)=>a.end.localeCompare(b.end));
      series.push({id:revenueSeriesId(c.ticker),source:"sec",title:`${c.name} revenue`,unit:"USD",frequency:"quarterly",fetchedAt:at,
        dates:q.map(x=>x.end),values:q.map(x=>x.value),meta:{concept:lists[0].concept,start:q.map(x=>x.start),filed:q.map(x=>x.filed),derived:q.map(x=>x.derived)}});
    }catch(e){
      if(e instanceof Error&&e.name==="SecRefused")throw e;
      failed.push(`${c.ticker} (${message(e)})`);
    }
  }
  if(!series.length)throw new Error(`SEC EDGAR: every company failed, e.g. ${failed[0]}.`);
  return {series,warnings:kept(failed)};
}

// Taiwan monthly revenue from MOPS: the month being filed now and, the first time, the MOPS_BACKFILL months before it (each
// page also carries the month before and the year before, so over three years are stored). A month is one page for each
// market and registration a tracked company files under (three today), read together, a month at a time. Once every company
// that files has filed the month, nothing is fetched until the next month is due; the Refresh button reads its pages again.
async function twse({fetch,now,status,stored,force}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),target=filingMonth(now),codes=new Set(TAIWAN.map(c=>c.code));
  const merged:Record<string,TaiwanSeries>={};
  for(const c of TAIWAN){const s=stored[twseSeriesId(c.code)];if(s)merged[c.code]={dates:s.dates,values:s.values,direct:(s.meta?.direct as string[]|undefined)??[]};}
  // The backfill runs once for the tracked companies (recorded with the source's status, so adding a company backfills again);
  // a company never seen on a page does not keep the month pending.
  const tracked=TAIWAN.map(c=>c.code).join(","),pages=[...new Set(TAIWAN.map(c=>`${c.otc?"otc":"sii"}${c.foreign?1:0}`))].sort().map(k=>({otc:k.startsWith("otc"),foreign:k.endsWith("1")}));
  const backfill=!status.etags.mopsBackfill||status.etags.mopsCodes!==tracked,pending=!Object.keys(merged).length||TAIWAN.some(c=>merged[c.code]&&!merged[c.code].direct.includes(target));
  const months=backfill?Array.from({length:MOPS_BACKFILL},(_,i)=>shiftMonth(target,i)):pending||force?[target]:[];
  if(!months.length)return {series:[],warnings:[]};
  const failed:string[]=[];let read=0,targetPage=false;
  for(const [i,month] of months.entries()){
    if(i)await new Promise(r=>setTimeout(r,800));
    const got=await Promise.all(pages.map(async({otc,foreign})=>{
      const label=`${month.slice(0,7)}${otc?" TPEx":""}${foreign?" (foreign-registered)":""}`;
      try{
        const r=await fetch(mopsUrl(month,foreign,otc),{headers:{"User-Agent":APP_UA},signal:AbortSignal.timeout(30000)});
        if(r.status===404)return month===target?null:`${label} (not found)`;
        if(!r.ok)throw new Error(`HTTP ${r.status}`);
        const rows=parseMops(new TextDecoder("big5").decode(await r.arrayBuffer()),codes);
        // The month being filed has a page from its first filer on; none of the tracked companies on it yet is no failure.
        if(month===target&&!otc&&!foreign)targetPage=true;
        if(!Object.keys(rows).length&&month!==target)throw new Error("none of the tracked companies on the page");
        return rows;
      }catch(e){return `${label} (${message(e)})`;}
    }));
    for(const rows of got){
      if(typeof rows==="string"){failed.push(rows);continue;}
      if(!rows||!Object.keys(rows).length)continue;
      for(const row of Object.values(rows))merged[row.code]=mergePage(merged[row.code],month,row);
      read++;
    }
  }
  if(!read&&failed.length)throw new Error(`MOPS: every page failed, e.g. ${failed[0]}.`);
  const series:Series[]=TAIWAN.filter(c=>merged[c.code]?.dates.length).map(c=>({id:twseSeriesId(c.code),source:"twse",title:`${c.name} monthly revenue`,unit:"NT$ thousands",
    frequency:"monthly",fetchedAt:at,dates:merged[c.code].dates,values:merged[c.code].values,meta:{direct:merged[c.code].direct}}));
  const waiting=TAIWAN.filter(c=>!merged[c.code]?.direct.includes(target)).map(c=>c.name);
  return {series,etags:{...status.etags,...(backfill&&read?{mopsBackfill:target,mopsCodes:tracked}:{})},warnings:[...(failed.length?[`Could not read MOPS for ${failed.join(", ")}.`]:[]),
    ...(waiting.length?[`${targetPage?"Not yet filed":"MOPS has no page yet"} for ${target.slice(0,7)}: ${waiting.join(", ")} (due by the 10th).`]:[])]};
}

// SIA's monthly release of world chip sales (lib/sia.ts), through its WordPress API: the last 40 matching posts the first
// time (with the year-earlier figures, about three years), then the latest five, until the month due (two before this one) is
// in; nothing more until the next release is due, unless Refresh data asks.
async function sia({fetch,now,stored,force}:FetchContext):Promise<Outcome>{
  const old=stored[SIA_SALES],due=siaDueMonth(now);
  if(old?.dates.length&&old.dates.at(-1)!>=due&&!force)return {series:[],warnings:[]};
  const r=await fetch(siaUrl(old?.dates.length?5:40),{headers:{"User-Agent":APP_UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw new Error(`SIA returned HTTP ${r.status}.`);
  const {dates,values,latest}=mergeReleases(old,parsePosts(await r.json()));
  if(!latest)throw new Error("SIA: none of the latest posts gives a month's sales (has the release's wording changed?).");
  return {series:[{id:SIA_SALES,source:"sia",title:"Global semiconductor sales (three-month average)",unit:"USD",frequency:"monthly",fetchedAt:now.toISOString(),dates,values,
    meta:{release:latest.link,released:latest.date.slice(0,10)}}],
    warnings:dates.at(-1)!<due?[`No release for ${due.slice(0,7)} yet (due in the first week of the month).`]:[]};
}

// Daily closes for a list of symbols, six requests at a time: what came back, and the symbols that failed (with why).
type Closes={symbol:string;dates:string[];values:number[];currency:string|null};
async function downloadCloses(fetch:Fetch,symbols:string[],years:number,now:Date){
  const got:Closes[]=[],failed:string[]=[],queue=[...symbols];
  const one=async(symbol:string)=>{
    try{
      const r=await fetch(chartUrl(symbol,years,now.getTime()),{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const p=parseDailyChart(await r.json(),symbol);
      if(!p.dates.length)throw new Error("no prices");
      // Closes to the hundredth of a cent: enough for returns, and a lighter page.
      got.push({symbol,dates:p.dates,values:p.values.map(v=>Math.round(v*1e4)/1e4),currency:p.currency});
    }catch(err){failed.push(`${symbol} (${message(err)})`);}
  };
  await Promise.all(Array.from({length:Math.min(6,queue.length)},async()=>{for(let s=queue.shift();s;s=queue.shift())await one(s);}));
  return {got,failed};
}
// Five years of daily closes for every Markets ETF (lib/etfs.ts). A symbol stored since the latest close is skipped unless
// forced, so the page load that follows adding symbols fetches just those. Fails only when every symbol does.
async function yahoo({fetch,now,stored,force}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),{got,failed}=await downloadCloses(fetch,symbolsToFetch(stored,now,force),5,now);
  if(!got.length&&failed.length===MARKET_SYMBOLS.length)throw new Error(`Yahoo Finance: every download failed, e.g. ${failed[0]}.`);
  return {series:got.map(c=>({id:yahooSeriesId(c.symbol),source:"yahoo",title:fundName(c.symbol),unit:"USD, adjusted close",frequency:"daily",fetchedAt:at,dates:c.dates,values:c.values})),warnings:kept(failed)};
}
// Market caps in US dollars for a list of symbols: one Yahoo session, then the batch quote endpoint 50 symbols at a time,
// with the exchange rates for every currency they come in. A symbol Yahoo gives no cap (or no rate) for is left out.
type Cap={marketCap:number;currency:string;usd:number};
async function marketCaps(fetch:Fetch,symbols:string[]):Promise<Record<string,Cap>>{
  const first=await fetch("https://fc.yahoo.com",{headers:{"User-Agent":UA},redirect:"manual",signal:AbortSignal.timeout(15000)});
  const cookie=(first.headers.getSetCookie?.()??[]).map(c=>c.split(";")[0].trim()).filter(Boolean).join("; ");
  const r=await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb",{headers:{"User-Agent":UA,Cookie:cookie},signal:AbortSignal.timeout(15000)});
  const crumb=(await r.text()).trim();
  if(!r.ok||!crumb||crumb.length>40||/[<\s]/.test(crumb))throw new Error("Yahoo Finance did not start a session");
  const ask=async(list:string[])=>{
    const out:ReturnType<typeof parseQuotes>={};
    for(let i=0;i<list.length;i+=QUOTE_BATCH){
      const q=await fetch(quoteUrl(list.slice(i,i+QUOTE_BATCH),crumb),{headers:{"User-Agent":UA,Cookie:cookie,Accept:"application/json"},signal:AbortSignal.timeout(20000)});
      if(!q.ok)throw new Error(`HTTP ${q.status} for quotes`);
      Object.assign(out,parseQuotes(await q.json()));
    }
    return out;
  };
  const quotes=await ask(symbols),currencies=[...new Set(Object.values(quotes).flatMap(q=>q.marketCap&&q.currency&&q.currency!=="USD"?[q.currency]:[]))];
  const fx=currencies.length?await ask(currencies.map(fxSymbol)):{};
  const rate=(c:string)=>c==="USD"?1:fx[fxSymbol(c)]?.price??null;
  return Object.fromEntries(Object.entries(quotes).flatMap(([symbol,q])=>{const k=q.currency?rate(q.currency):null;return q.marketCap&&q.currency&&k?[[symbol,{marketCap:q.marketCap,currency:q.currency,usd:q.marketCap*k}]]:[];}));
}
// Two years of daily closes for every stock on the supply-chain map (lib/chain.ts), in each listing's own currency, and its
// market cap (local and in US dollars) as of the fetch; skipped and backfilled like the ETFs. When the caps cannot be read,
// each series keeps the cap it had.
async function chain({fetch,now,stored,force}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),{got,failed}=await downloadCloses(fetch,symbolsToFetch(stored,now,force,CHAIN_PRICES),2,now);
  if(!got.length&&failed.length===CHAIN_SYMBOLS.length)throw new Error(`Yahoo Finance: every download failed, e.g. ${failed[0]}.`);
  const warnings=kept(failed);
  let caps:Record<string,Cap>={};
  if(got.length){
    try{caps=await marketCaps(fetch,got.map(c=>c.symbol));}
    catch(e){warnings.push(`Market caps were not refreshed (${message(e)}); the stored ones are kept.`);}
    const none=got.filter(c=>!caps[c.symbol]&&Object.keys(caps).length).map(c=>c.symbol);
    if(none.length)warnings.push(`No market cap from Yahoo for ${none.join(", ")}.`);
  }
  const capMeta=(symbol:string)=>{const c=caps[symbol];if(c)return {marketCap:c.marketCap,capCurrency:c.currency,marketCapUsd:c.usd,capAt:at};
    const old=stored[chainSeriesId(symbol)]?.meta;return old?.marketCapUsd!=null?{marketCap:old.marketCap,capCurrency:old.capCurrency,marketCapUsd:old.marketCapUsd,capAt:old.capAt}:{};};
  return {series:got.map(c=>({id:chainSeriesId(c.symbol),source:"chain",title:chainCompany(c.symbol)?.name??c.symbol,unit:`${c.currency??"local currency"}, adjusted close`,
    frequency:"daily",fetchedAt:at,dates:c.dates,values:c.values,meta:{currency:c.currency,...capMeta(c.symbol)}})),warnings};
}

// OpenRouter's rankings endpoints, once a day (lib/openrouter.ts). The weekly chart becomes the total and one series per lab,
// laid over the stored history; the trailing week's model list and the top apps ride on the total's meta. Without the chart
// the source fails; when only the model or app list fails, the stored copy of it is kept.
async function openrouter({fetch,now,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),warnings:string[]=[];
  const get=async(url:string)=>{
    const r=await fetch(url,{headers:{"User-Agent":APP_UA,Accept:"application/json"},signal:AbortSignal.timeout(60000)});
    if(!r.ok)throw new Error(`OpenRouter returned HTTP ${r.status}.`);
    return r.json() as Promise<unknown>;
  };
  const {weeks,labs}=parseChart(await get(OPENROUTER.chart)),meta=stored[OR_TOTAL]?.meta??{};
  let snapshot=meta.snapshot,apps=meta.apps;
  try{snapshot=parseModels(await get(OPENROUTER.models));}catch(e){warnings.push(`${message(e)} The stored model list is kept.`);}
  try{apps=parseApps(await get(OPENROUTER.apps));}catch(e){warnings.push(`${message(e)} The stored app list is kept.`);}
  const weekly=(id:string,title:string,values:{date:string;value:number}[],extra:Record<string,unknown>):Series=>
    ({id,source:"openrouter",title,unit:"Tokens",frequency:"weekly",fetchedAt:at,...mergeWeeks(stored[id],values),meta:extra});
  return {series:[weekly(OR_TOTAL,"OpenRouter tokens per week",weeks.map(w=>({date:w.date,value:w.total})),{snapshot,apps}),
    ...Object.values(labs).map(l=>weekly(orLabSeriesId(l.id),`OpenRouter tokens per week, ${l.name}`,weeks.map(w=>({date:w.date,value:w.byLab[l.id]??0})),{lab:l.name,region:l.region}))],warnings};
}

// The big clouds' revenue (lib/cloud.ts): each company's 10-Qs and 10-Ks from its submissions file, each filing's XBRL
// instance read once (the facts it gave are kept on the series, so a later 10-K can still give the fourth quarter), and the
// company's backlog from the concept API. The first fetch reads BACKFILL_YEARS of filings (a few MB each); later ones only
// filings not yet read. Requests go one at a time with the SEC's User-Agent; a refusal stops the source, as for capex.
async function cloud({fetch,now,stored,secUserAgent}:FetchContext):Promise<Outcome>{
  if(!secUserAgent)throw new Error("SEC_USER_AGENT is not set.");
  const at=now.toISOString(),since=`${now.getUTCFullYear()-BACKFILL_YEARS}${at.slice(4,10)}`,series:Series[]=[],failed:string[]=[],warnings:string[]=[];
  const get=async(url:string)=>{
    const r=await fetch(url,{headers:{"User-Agent":secUserAgent,Accept:"application/json, application/xml"},signal:AbortSignal.timeout(120000)});
    if(r.status===403||r.status===429)throw Object.assign(new Error(secRefused(r.status)),{name:"SecRefused"});
    return r;
  };
  for(const c of CLOUD_COMPANIES){
    try{
      const keys=CLOUD_LINES.filter(l=>l.ticker===c.ticker).flatMap(l=>(l.income?["revenue","income"] as const:["revenue"] as const).map(m=>({line:l,measure:m,id:cloudSeriesId(l.id,m)})));
      // Filings already read by every one of the company's series (a series missing from the database reads them all again).
      const backs=BACKLOG_LINES.filter(b=>b.ticker===c.ticker).map(b=>({line:b,id:backlogSeriesId(b.id)}));
      const lists=[...keys,...backs].map(k=>stored[k.id]?.meta?.filings as string[]|undefined),seen=new Set(lists.every(Boolean)?lists[0]!.filter(a=>lists.every(l=>l!.includes(a))):[]);
      const sub=await get(`https://data.sec.gov/submissions/CIK${c.cik}.json`);
      if(!sub.ok)throw new Error(`submissions HTTP ${sub.status}`);
      const todo=filings(await sub.json(),c.cik,since).filter(f=>!seen.has(f.accession)),read:string[]=[];
      const facts:Record<string,Fact[]>=Object.fromEntries(keys.map(k=>[k.id,(stored[k.id]?.meta?.facts as Fact[]|undefined)??[]]));
      const instants:Record<string,InstantFact[]>=Object.fromEntries(backs.map(k=>[k.id,(stored[k.id]?.meta?.facts as InstantFact[]|undefined)??[]]));
      for(const f of todo){
        const r=await get(f.url);
        if(r.status===404){warnings.push(`${c.ticker}: no XBRL instance for the ${f.form} for ${f.period}.`);read.push(f.accession);continue;}
        if(!r.ok)throw new Error(`${f.form} ${f.period} HTTP ${r.status}`);
        const inst=parseInstance(await r.text());
        for(const k of keys)facts[k.id]=mergeFacts(facts[k.id],lineFacts(inst,k.line.member,k.measure,f));
        for(const k of backs)instants[k.id]=mergeInstants(instants[k.id],backlogFacts(inst,k.line.member,f.filed));
        read.push(f.accession);
      }
      if(read.length||keys.some(k=>!stored[k.id]))for(const k of keys){
        const q=cloudQuarters(facts[k.id]);if(!q.length)continue;
        series.push({id:k.id,source:"cloud",title:`${k.line.name} ${k.measure==="revenue"?"revenue":"operating income"}`,unit:"USD",frequency:"quarterly",fetchedAt:at,
          dates:q.map(x=>x.end),values:q.map(x=>x.value),meta:{line:k.line.id,ticker:c.ticker,member:k.line.member,start:q.map(x=>x.start),derived:q.map(x=>x.derived),facts:facts[k.id],filings:[...seen,...read]}});
      }
      // Company totals: the filings' figures over the concept API's longer history (where both have a date, the later filing).
      const b=await get(conceptUrl(c.cik,"RevenueRemainingPerformanceObligation"));
      if(!b.ok&&b.status!==404)throw new Error(`backlog HTTP ${b.status}`);
      const history=b.ok?conceptBacklog(await b.json()):[];
      for(const k of backs){
        const all=mergeInstants(k.line.member?[]:history,instants[k.id]);if(!all.length)continue;
        series.push({id:k.id,source:"cloud",title:`${k.line.name} backlog (remaining performance obligations)`,unit:"USD",frequency:"quarterly",fetchedAt:at,
          dates:all.map(x=>x.end),values:all.map(x=>x.val),meta:{line:k.line.id,ticker:c.ticker,member:k.line.member,facts:instants[k.id],filings:[...seen,...read]}});
      }
    }catch(e){
      if(e instanceof Error&&e.name==="SecRefused")throw e;
      failed.push(`${c.ticker} (${message(e)})`);
    }
  }
  if(failed.length===CLOUD_COMPANIES.length)throw new Error(`No cloud figures: ${failed.join("; ")}.`);
  return {series,warnings:[...kept(failed),...warnings]};
}

// Cloudflare Radar's AI series (lib/radar.ts) with the user's token: four reads, each replacing its stored copy. A refused token
// stops the source with what to check; any other failed read keeps that part's stored copy.
async function radar({fetch,now,radarToken}:FetchContext):Promise<Outcome>{
  if(!radarToken)throw new Error("CLOUDFLARE_API_TOKEN is not set.");
  const at=now.toISOString(),series:Series[]=[],failed:string[]=[];
  const make=(id:string,title:string,unit:string,d:{dates:string[];values:number[]},meta?:Record<string,unknown>):Series=>({id,source:"radar",title,unit,frequency:"weekly",fetchedAt:at,...d,...(meta?{meta}:{})});
  for(const kind of Object.keys(RADAR_QUERIES) as RadarKind[]){
    try{
      const r=await fetch(RADAR_QUERIES[kind],{headers:{Authorization:`Bearer ${radarToken}`,Accept:"application/json"},signal:AbortSignal.timeout(60000)});
      if(r.status===401||r.status===403)throw Object.assign(new Error(`Cloudflare refused the token (HTTP ${r.status}). It needs Account › Radar › Read; some accounts also need User › User Details › Read.`),{name:"Refused"});
      if(!r.ok&&r.status!==400)throw new Error(`HTTP ${r.status}`);
      const groups=parseRadar(await r.json());
      if(kind==="total"){const d=Object.values(groups)[0];if(d)series.push(make(RADAR_TOTAL,"AI crawler traffic (Cloudflare Radar)","Index (Radar's normalization)",d));continue;}
      for(const [key,d] of Object.entries(groups))series.push(kind==="ranks"?{...make(radarId("rank",key),`${key}: rank among generative AI services (Cloudflare Radar)`,"Rank",d,{service:key}),frequency:"daily"}
        :make(radarId(kind==="agents"?"agent":"purpose",key),`${key}: share of AI-bot requests (Cloudflare Radar)`,"% of AI-bot requests",d,kind==="agents"?{agent:key}:{purpose:key}));
    }catch(e){
      if(e instanceof Error&&e.name==="Refused")throw e;
      failed.push(`${kind} (${message(e)})`);
    }
  }
  if(!series.length)throw new Error(`Cloudflare Radar gave nothing: ${failed.join("; ")}.`);
  return {series,warnings:kept(failed)};
}

// The Census Bureau's BTOS workbooks (lib/census.ts), each fetched with the content tag of the last download, so an unchanged
// file costs a 304. A series missing from the database forces its workbook.
async function census({fetch,now,status,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),etags={...status.etags},series:Series[]=[],warnings:string[]=[];
  const get=async(url:string,key:string,force:boolean)=>{
    const r=await fetch(url,{headers:{"User-Agent":APP_UA,...(etags[key]&&!force?{"If-None-Match":etags[key]}:{})},signal:AbortSignal.timeout(120000)});
    if(r.status===304)return null;
    if(!r.ok)throw new Error(`The Census Bureau returned HTTP ${r.status}.`);
    return r;
  };
  const QUESTIONS:Record<AiQuestion,string>={use:"used AI in the last two weeks",expect:"expect to use AI in the next six months"};
  const read=async(r:Response)=>{const x=await readXlsx(await r.arrayBuffer()),dates=periods(await x.sheet("Collection and Reference Dates"));return {dates,shares:aiShares(await x.sheet("Response Estimates"),dates)};};
  const make=(id:string,title:string,d:{dates:string[];values:number[]},meta?:Record<string,unknown>):Series=>({id,source:"census",title,unit:"% of businesses",frequency:"biweekly",fetchedAt:at,...d,...(meta?{meta}:{})});
  const nat=await get(BTOS.national,"national",!stored[censusId("use")]);
  if(nat){
    const {dates,shares}=await read(nat),n=shares[""];
    if(!n?.use)throw new Error("The Census Bureau's national BTOS file had no AI-use estimates.");
    const latest=latestPeriod(dates,n.use);
    for(const q of ["use","expect"] as const)if(n[q])series.push(make(censusId(q),`US businesses that ${QUESTIONS[q]} (Census BTOS)`,n[q]!,q==="use"&&latest?{latest}:undefined));
    const tag=nat.headers.get("etag");if(tag)etags.national=tag;else delete etags.national;
  }
  const sec=await get(BTOS.sector,"sector",Object.keys(BTOS_SECTORS).some(c=>!stored[censusId("use",c)]));
  if(sec){
    const {shares}=await read(sec),missing=Object.keys(BTOS_SECTORS).filter(c=>!shares[c]?.use);
    for(const [code,name] of Object.entries(BTOS_SECTORS))for(const q of ["use","expect"] as const){const d=shares[code]?.[q];if(d)series.push(make(censusId(q,code),`${name}: businesses that ${QUESTIONS[q]} (Census BTOS)`,d,{sector:code,name}));}
    if(missing.length)warnings.push(`The Census Bureau's sector file has no AI estimates for ${missing.map(c=>BTOS_SECTORS[c]).join(", ")}.`);
    const tag=sec.headers.get("etag");if(tag&&missing.length<Object.keys(BTOS_SECTORS).length)etags.sector=tag;else delete etags.sector;
  }
  return {series,warnings,etags};
}

// Ramp's AI Index page, once each weekday (lib/ramp.ts): the whole history comes with every read.
async function ramp({fetch,now}:FetchContext):Promise<Outcome>{
  const r=await fetch(RAMP.page,{headers:{"User-Agent":APP_UA},signal:AbortSignal.timeout(60000)});
  if(!r.ok)throw new Error(`Ramp returned HTTP ${r.status}.`);
  const at=now.toISOString();
  return {series:parseRamp(await r.text()).map(s=>({...s,source:"ramp" as const,frequency:"monthly" as const,fetchedAt:at})),warnings:[]};
}

export const FETCHERS:Record<SourceId,(ctx:FetchContext)=>Promise<Outcome>>={bls,indeed,sec,yahoo,twse,sia,chain,openrouter,census,ramp,cloud,radar,scaling:fetchScaling,eia:fetchEia,queues:fetchQueues,charts:fetchCharts};
