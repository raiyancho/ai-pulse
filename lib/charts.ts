import { z } from "zod";
import { addDays, type Series } from "./series";
import { newYorkDay } from "./schedule";
import type { FetchContext, Outcome } from "./fetchers";

// What people are picking up: rankings that move when something new catches on (Meta's Muse, for one, went from launch on
// September 8, 2026 to #3 among free iPhone apps in the US by late November). Two free, documented sources, read once a day:
//   * Apple's US App Store chart of the top 100 free iPhone apps (Apple's own RSS feeds). Apple's ranking weighs recent
//     downloads, so it is a read on installs, not use. Apple keeps no history, so the ranks build up here from the first read
//     (November 27, 2026): one series per app, a point for each day it was in the top 100, and APP_DAYS for the days read
//     (an app missing on a day read was outside the top 100).
//   * Tranco (tranco-list.eu), a research ranking of websites built daily from Chrome's UX Report, Cloudflare Radar, Cisco
//     Umbrella, Majestic and Farsight over the trailing 30 days, by registrable domain (Gemini and Copilot count as
//     google.com and microsoft.com, so they can't be followed). It moves slowly by design. AI Pulse follows the AI sites in
//     AI_SITES (Tranco's last ~40 days with each read, kept and extended here) and compares the top 1,000 with the list four
//     weeks earlier for the fastest climbers and the new entries.
// Similarweb's top-websites ranking would fit too, but its terms forbid any automated collection, so it isn't read.
// Apple publishes the chart twice: the iTunes feed (read first) and its newer marketing-tools feed. The newer one refuses the
// Worker runtime's requests (HTTP 403 whatever the headers, though curl and Node get through), so it is only the fallback.
export const APPLE_CHART="https://itunes.apple.com/us/rss/topfreeapplications/limit=100/json";
export const APPLE_CHART_V2="https://rss.marketingtools.apple.com/api/v2/us/apps/top-free/100/apps.json";
export const TRANCO_API="https://tranco-list.eu/api";
export const TRANCO_TOP=1000;
export const TRANCO_GAP_DAYS=28;
export const TRANCO_WAIT_MS=1500;   // Tranco's API allows one request a second (HTTP 429 beyond); a 429 is retried once
export const APP_DAYS="apps:us-free";
export const appSeriesId=(appleId:string)=>`${APP_DAYS}:${appleId}`;
export const siteSeriesId=(domain:string)=>`sites:tranco:${domain}`;
export const SITES_TOP="sites:tranco-top";
export const AI_SITES=["chatgpt.com","claude.ai","meta.ai","perplexity.ai","grok.com","deepseek.com","character.ai","mistral.ai","poe.com","cursor.com"];

// AI apps: by developer, or by product name for the big companies' apps (Google's, Microsoft's and Meta's other apps aren't AI).
const AI_DEVELOPERS=/^(OpenAI|Anthropic|Perplexity|X\.AI|xAI|DeepSeek|Character Technologies|Mistral AI|Moonshot|Midjourney)\b/i;
const AI_NAMES=/\b(ChatGPT|Gemini|Claude|Copilot|Meta AI|Muse from Meta|Grok|Perplexity|DeepSeek|Character\.AI|Le Chat|Sora)\b/i;
export const isAiApp=(name:string,developer:string)=>AI_DEVELOPERS.test(developer)||AI_NAMES.test(name);

// The rank charts' lines: one fixed colour slot per company (the dataviz palette's eight hues, in this order), the same in
// both charts, so a company keeps its colour whatever its rank. A company's second app is dashed. Others are in the tables only.
export const COMPANIES=["OpenAI","Anthropic","Google","Meta","xAI","Perplexity","Microsoft","DeepSeek"] as const;
export type Company=typeof COMPANIES[number];
export type Entity={key:string;label:string;company:Company;dashed:boolean};
const APP_ENTITIES:(Entity&{match:RegExp})[]=[
  {key:"chatgpt",label:"ChatGPT",company:"OpenAI",dashed:false,match:/^ChatGPT\b/i},
  {key:"claude",label:"Claude",company:"Anthropic",dashed:false,match:/^Claude\b/i},
  {key:"gemini",label:"Gemini",company:"Google",dashed:false,match:/^(Google )?Gemini\b/i},
  {key:"muse",label:"Muse (Meta)",company:"Meta",dashed:false,match:/^Muse from Meta\b/i},
  {key:"meta-ai",label:"Meta AI",company:"Meta",dashed:true,match:/^Meta AI\b/i},
  {key:"grok",label:"Grok",company:"xAI",dashed:false,match:/^Grok\b/i},
  {key:"perplexity",label:"Perplexity",company:"Perplexity",dashed:false,match:/^Perplexity\b/i},
  {key:"copilot",label:"Copilot",company:"Microsoft",dashed:false,match:/^(Microsoft )?Copilot\b/i},
  {key:"deepseek",label:"DeepSeek",company:"DeepSeek",dashed:false,match:/^DeepSeek\b/i},
];
export const appEntity=(name:string):Entity|null=>{const e=APP_ENTITIES.find(x=>x.match.test(name));return e?{key:e.key,label:e.label,company:e.company,dashed:e.dashed}:null;};
const SITE_COMPANY:Record<string,Company>={"chatgpt.com":"OpenAI","claude.ai":"Anthropic","meta.ai":"Meta","grok.com":"xAI","perplexity.ai":"Perplexity","deepseek.com":"DeepSeek"};
export const siteEntity=(domain:string):Entity|null=>SITE_COMPANY[domain]?{key:domain,label:domain,company:SITE_COMPANY[domain],dashed:false}:null;

// ---- Parsing.
const appleFeed=z.object({feed:z.object({updated:z.string().optional(),results:z.array(z.object({id:z.string(),name:z.string(),artistName:z.string().default(""),
  url:z.string().default(""),releaseDate:z.string().optional(),artworkUrl100:z.string().optional(),genres:z.array(z.object({name:z.string()}).passthrough()).default([])}).passthrough()).min(1)}).passthrough()});
export type ChartApp={id:string;name:string;developer:string;url:string;released:string|null;icon:string|null;genres:string[];rank:number};
export function parseAppleChart(json:unknown):{updated:string|null;apps:ChartApp[]}{
  const p=appleFeed.safeParse(json);
  if(!p.success)throw new Error("Apple's App Store chart feed changed shape.");
  return {updated:p.data.feed.updated??null,apps:p.data.feed.results.map((r,i)=>({id:r.id,name:r.name,developer:r.artistName,url:r.url,
    released:r.releaseDate?.slice(0,10)??null,icon:r.artworkUrl100??null,genres:r.genres.map(g=>g.name),rank:i+1}))};
}
// The iTunes feed: one entry per app in chart order; a lone link comes as an object, several as a list.
const label=z.object({label:z.string()}).passthrough();
const itunesFeed=z.object({feed:z.object({updated:label.optional(),entry:z.array(z.object({"im:name":label,id:z.object({attributes:z.object({"im:id":z.string()}).passthrough()}).passthrough(),
  "im:artist":label.optional(),category:z.object({attributes:z.object({label:z.string()}).passthrough()}).passthrough().optional(),
  "im:releaseDate":label.optional(),link:z.unknown().optional()}).passthrough()).min(1)}).passthrough()});
export function parseItunesChart(json:unknown):{updated:string|null;apps:ChartApp[]}{
  const p=itunesFeed.safeParse(json);
  if(!p.success)throw new Error("Apple's iTunes chart feed changed shape.");
  const href=(link:unknown)=>{const ls=(Array.isArray(link)?link:[link]) as {attributes?:{rel?:string;href?:string}}[];return ls.find(l=>l?.attributes?.rel==="alternate")?.attributes?.href??"";};
  return {updated:p.data.feed.updated?.label??null,apps:p.data.feed.entry.map((e,i)=>({id:e.id.attributes["im:id"],name:e["im:name"].label,developer:e["im:artist"]?.label??"",
    url:href(e.link).replace(/\?uo=\d+$/,""),released:e["im:releaseDate"]?.label.slice(0,10)??null,icon:null,genres:e.category?[e.category.attributes.label]:[],rank:i+1}))};
}
const trancoRanks=z.object({domain:z.string(),ranks:z.array(z.object({date:z.string(),rank:z.number()}))});
// A domain's daily Tranco ranks, oldest first.
export function parseTrancoRanks(json:unknown):{dates:string[];values:number[]}{
  const p=trancoRanks.safeParse(json);
  if(!p.success)throw new Error("Tranco's rank history changed shape.");
  const pts=[...new Map(p.data.ranks.map(r=>[r.date.slice(0,10),r.rank])).entries()].sort(([a],[b])=>a.localeCompare(b));
  return {dates:pts.map(([d])=>d),values:pts.map(([,v])=>v)};
}
const trancoList=z.object({list_id:z.string(),available:z.boolean().default(true),created_on:z.string().optional()}).passthrough();
export function parseTrancoList(json:unknown):string|null{const p=trancoList.safeParse(json);return p.success&&p.data.available?p.data.list_id:null;}
// "rank,domain" lines → domains in rank order.
export const parseTrancoCsv=(text:string)=>text.split(/\r?\n/).map(l=>l.split(",")).filter(p=>p.length>=2&&/^\d+$/.test(p[0])).sort((a,b)=>Number(a[0])-Number(b[0])).map(p=>p[1].trim());

// ---- Merging into the stored series.
// The stored points with new ones laid over them (a new point replaces the stored one for its day).
export function mergePoints(stored:Series|undefined,dates:string[],values:number[]):{dates:string[];values:number[]}{
  const by=new Map(stored?stored.dates.map((d,i)=>[d,stored.values[i]] as const):[]);
  dates.forEach((d,i)=>by.set(d,values[i]));
  const ds=[...by.keys()].sort();
  return {dates:ds,values:ds.map(d=>by.get(d)!)};
}
export type Mover={domain:string;rank:number;was:number|null};
// Today's top list against the one weeks earlier: the biggest climbers (rank improved by the largest factor, at least 10%)
// and the domains new to the list.
export function topMovers(now:string[],before:string[],limit=15):{climbers:Mover[];entrants:Mover[]}{
  const was=new Map(before.map((d,i)=>[d,i+1]));
  const rows=now.map((domain,i)=>({domain,rank:i+1,was:was.get(domain)??null}));
  return {climbers:rows.filter(r=>r.was!=null&&r.was/r.rank>=1.1).sort((a,b)=>b.was!/b.rank-a.was!/a.rank).slice(0,limit),
    entrants:rows.filter(r=>r.was==null).slice(0,limit)};
}

// ---- The daily read. wait: the pause between Tranco requests (tests pass none).
const UA="AI Pulse (local dashboard)";
export function chartsFetcher(wait:(ms:number)=>Promise<void>=ms=>new Promise(r=>setTimeout(r,ms))){
  return async function fetchCharts({fetch,now,stored}:FetchContext):Promise<Outcome>{
    const at=now.toISOString(),day=newYorkDay(now),series:Series[]=[],failed:string[]=[];
    const get=async(url:string,what:string)=>{
      const ask=()=>fetch(url,{headers:{"User-Agent":UA,Accept:"application/json,text/csv"},signal:AbortSignal.timeout(30000)});
      let r=await ask();
      if(r.status===429){await wait(Math.min(10,Number(r.headers.get("Retry-After"))||3)*1000);r=await ask();}
      if(!r.ok)throw new Error(`${what} returned HTTP ${r.status}.`);
      return r;
    };
    try{
      const {updated,apps}=await get(APPLE_CHART,"Apple's iTunes chart").then(r=>r.json()).then(parseItunesChart)
        .catch(async e=>{try{return parseAppleChart(await (await get(APPLE_CHART_V2,"Apple's App Store chart")).json());}catch{throw e;}});
      for(const a of apps){
        const id=appSeriesId(a.id),{rank,...meta}=a;
        series.push({id,source:"charts",title:`${a.name} (${a.developer}): rank among the top free iPhone apps, US App Store`,unit:"Rank",frequency:"daily",
          fetchedAt:at,...mergePoints(stored[id],[day],[rank]),meta:{...meta,ai:isAiApp(a.name,a.developer)}});
      }
      series.push({id:APP_DAYS,source:"charts",title:"Days the US App Store chart was read (top free iPhone apps)",unit:"Apps listed",frequency:"daily",
        fetchedAt:at,...mergePoints(stored[APP_DAYS],[day],[apps.length]),meta:{updated}});
    }catch(e){failed.push(`the App Store chart (${e instanceof Error?e.message:e})`);}
    let latest="";   // the newest day Tranco has ranks for
    for(const [i,domain] of AI_SITES.entries()){
      if(i)await wait(TRANCO_WAIT_MS);
      try{
        const h=parseTrancoRanks(await (await get(`${TRANCO_API}/ranks/domain/${domain}`,`Tranco (${domain})`)).json()),id=siteSeriesId(domain);
        if(!h.dates.length)continue;   // outside Tranco's top million
        if(h.dates.at(-1)!>latest)latest=h.dates.at(-1)!;
        series.push({id,source:"charts",title:`${domain}: rank among all websites (Tranco)`,unit:"Rank",frequency:"daily",fetchedAt:at,...mergePoints(stored[id],h.dates,h.values),meta:{domain}});
      }catch(e){failed.push(`${domain} (${e instanceof Error?e.message:e})`);}
    }
    try{
      const listDay=latest||addDays(day,-1),earlier=addDays(listDay,-TRANCO_GAP_DAYS),lists:string[][]=[];
      for(const d of [listDay,earlier]){
        await wait(TRANCO_WAIT_MS);
        const id=parseTrancoList(await (await get(`${TRANCO_API}/lists/date/${d}`,`Tranco's list for ${d}`)).json());
        if(!id)throw new Error(`Tranco has no list for ${d}.`);
        await wait(TRANCO_WAIT_MS);
        lists.push(parseTrancoCsv(await (await get(`https://tranco-list.eu/download/${id}/${TRANCO_TOP}`,`Tranco's top ${TRANCO_TOP}`)).text()));
      }
      if(lists[0].length<TRANCO_TOP/2||lists[1].length<TRANCO_TOP/2)throw new Error("Tranco's top list came back short.");
      series.push({id:SITES_TOP,source:"charts",title:`Tranco's top ${TRANCO_TOP} websites: climbers and new entries over ${TRANCO_GAP_DAYS/7} weeks`,unit:"Domains",
        frequency:"daily",fetchedAt:at,dates:[listDay],values:[lists[0].length],meta:{date:listDay,compared:earlier,top:lists[0].slice(0,100),...topMovers(lists[0],lists[1])}});
    }catch(e){failed.push(`Tranco's top list (${e instanceof Error?e.message:e})`);}
    if(!series.length)throw new Error(`No rankings came back: ${failed.join("; ")}.`);
    return {series,warnings:failed.length?[`Could not refresh ${failed.join(", ")}; the stored copy is kept.`]:[]};
  };
}
export const fetchCharts=chartsFetcher();

// ---- The view (GET /api/charts).
export type AppRow={id:string;name:string;developer:string;url:string;icon:string|null;released:string|null;genres:string[];ai:boolean;rank:number;
  prev:number|null;week:number|null;firstSeen:string};
export type RankLine={id:string;name:string;entity:Entity;dates:string[];values:number[]};
export type SiteRow={domain:string;rank:number;date:string;week:number|null;month:number|null};
export type ChartsView={fetchedAt:string|null;apps:{day:string|null;prevDay:string|null;weekDay:string|null;days:number;rows:AppRow[];
    climbers:AppRow[];entrants:AppRow[];dropped:(Omit<AppRow,"rank"|"prev"|"week">&{was:number})[];ai:RankLine[]};
  sites:{rows:SiteRow[];lines:RankLine[];top:{date:string;compared:string;climbers:Mover[];entrants:Mover[]}|null}};
const rankOn=(s:Series,day:string|null)=>{if(!day)return null;const i=s.dates.indexOf(day);return i<0?null:s.values[i];};
const onOrBefore=(s:Series,day:string)=>{let v:number|null=null;s.dates.forEach((d,i)=>{if(d<=day)v=s.values[i];});return v;};
const tail=(s:Series,from:string)=>{const i=s.dates.findIndex(d=>d>=from);return i<0?{dates:[],values:[]}:{dates:s.dates.slice(i),values:s.values.slice(i)};};

// Chart lines in the companies' fixed order (a company's second app after its first), one line per entity.
const byEntity=(lines:RankLine[])=>[...new Map(lines.filter(l=>l.dates.length).map(l=>[l.entity.key,l])).values()]
  .sort((a,b)=>COMPANIES.indexOf(a.entity.company)-COMPANIES.indexOf(b.entity.company)||Number(a.entity.dashed)-Number(b.entity.dashed));
// The comparison days: the read before the latest, and the latest read at least a week before it (or the earliest read, while
// there is less than a week). A rank of null on a read day means the app was outside the top 100 that day.
export function chartsView(series:Record<string,Series>,fetchedAt:string|null=null,historyDays=180):ChartsView{
  const days=series[APP_DAYS]?.dates??[],day=days.at(-1)??null,prevDay=days.at(-2)??null;
  const weekDay=day?[...days].reverse().find(d=>d<=addDays(day,-7))??(days.length>1?days[0]:null):null;
  const apps=Object.values(series).filter(s=>s.id.startsWith(APP_DAYS+":"));
  const row=(s:Series):Omit<AppRow,"rank"|"prev"|"week">=>{const m=(s.meta??{}) as Partial<ChartApp>&{ai?:boolean};
    return {id:s.id.slice(APP_DAYS.length+1),name:String(m.name??s.id),developer:String(m.developer??""),url:String(m.url??""),icon:m.icon??null,
      released:m.released??null,genres:Array.isArray(m.genres)?m.genres.map(String):[],ai:!!m.ai,firstSeen:s.dates[0]};};
  const rows=day?apps.filter(s=>rankOn(s,day)!=null).map(s=>({...row(s),rank:rankOn(s,day)!,prev:rankOn(s,prevDay),week:rankOn(s,weekDay)})).sort((a,b)=>a.rank-b.rank):[];
  const climbers=weekDay?rows.filter(r=>r.week!=null&&r.week>r.rank).sort((a,b)=>(b.week!-b.rank)-(a.week!-a.rank)||a.rank-b.rank).slice(0,10):[];
  const entrants=weekDay?rows.filter(r=>r.week==null).slice(0,10):[];
  const dropped=weekDay?apps.filter(s=>rankOn(s,weekDay)!=null&&rankOn(s,day)==null).map(s=>({...row(s),was:rankOn(s,weekDay)!})).sort((a,b)=>a.was-b.was).slice(0,10):[];
  const from=day?addDays(day,-historyDays):"";
  const ai=byEntity(apps.flatMap(s=>{const e=appEntity(row(s).name);return e&&s.dates.at(-1)!>=from?[{id:s.id,name:e.label,entity:e,...tail(s,from)}]:[];}));
  const sites=AI_SITES.map(d=>series[siteSeriesId(d)]).filter((s):s is Series=>!!s?.dates.length);
  const siteRows=sites.map(s=>{const date=s.dates.at(-1)!;return {domain:String(s.meta?.domain??s.id),rank:s.values.at(-1)!,date,
    week:onOrBefore(s,addDays(date,-7)),month:onOrBefore(s,addDays(date,-TRANCO_GAP_DAYS))};}).sort((a,b)=>a.rank-b.rank);
  const top=series[SITES_TOP]?.meta as {date:string;compared:string;climbers:Mover[];entrants:Mover[]}|undefined;
  return {fetchedAt,apps:{day,prevDay,weekDay,days:days.length,rows,climbers,entrants,dropped,ai},
    sites:{rows:siteRows,lines:byEntity(sites.flatMap(s=>{const e=siteEntity(String(s.meta?.domain??""));
      return e?[{id:s.id,name:e.label,entity:e,...tail(s,from||addDays(s.dates.at(-1)!,-historyDays))}]:[];})),
      top:top?{date:top.date,compared:top.compared,climbers:top.climbers??[],entrants:top.entrants??[]}:null}};
}
