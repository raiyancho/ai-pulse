import { BLS_URL, parseBls } from "../bls";
import { newYorkDay } from "../schedule";
import { addDays } from "../series";
import { EIA_SCHEDULE, TREASURY_DOCS, fedUrl, nyfedUrl, parseEiaSchedule, parseFedCalendar, parseNyFed, parseTreasury, wpsrEvents } from "./calendars";
import { calendarMonths, dueSources, econView, mergeEvents, mergeReleases, PAST_DAYS, AHEAD_DAYS, type EconView, type Scope } from "./feed";
import { BEA_FEED, BLS_ECON_IDS, CENSUS_FEED, FED_PRESS_FEED, WPSR_TABLE, blsReleases, fomcStatements, parseBeaIncomePage, parseBeaRss, parseCensusRss, parseFomcStatement, parseWpsr } from "./figures";
import { readEcon, writeEcon, type EconState } from "./store";
import { CALENDARS, emptyState, type CalendarId, type EconEvent, type EconSourceId, type FigureSource, type Release, type SourceState } from "./types";

// The economic feed on the server: read what is stored, read the sources that are due (lib/econ/feed.ts decides), and store
// the result. One read at a time: a second request while one runs gets the stored data. Every request carries the app's
// User-Agent; files that send an ETag or Last-Modified are asked for with it, so an unchanged file costs a 304 (except on Check
// now, which reads everything in full).
const UA="AI Pulse (local dashboard)";
let busy=false;
type Page={status:200;text:string}|{status:304|404};
async function get(url:string,state:SourceState,force=false,init:RequestInit={}):Promise<Page>{
  const v=force?undefined:state.validators[url],headers:Record<string,string>={"User-Agent":UA,...(init.headers as Record<string,string>|undefined)};
  if(v?.startsWith("etag:"))headers["If-None-Match"]=v.slice(5);else if(v?.startsWith("lm:"))headers["If-Modified-Since"]=v.slice(3);
  const r=await fetch(url,{...init,headers,signal:AbortSignal.timeout(30000)});
  if(r.status===304||r.status===404){await r.body?.cancel();return {status:r.status};}
  if(!r.ok){await r.body?.cancel();throw new Error(`${new URL(url).hostname} answered HTTP ${r.status}.`);}
  const etag=r.headers.get("etag"),lm=r.headers.get("last-modified");
  if(etag)state.validators[url]=`etag:${etag}`;else if(lm)state.validators[url]=`lm:${lm}`;else delete state.validators[url];
  return {status:200,text:await r.text()};
}

// Each calendar: the events it read and what they replace.
type CalendarRead={events:EconEvent[];scope:Scope}|null;
async function readCalendar(id:CalendarId,state:SourceState,now:Date,force:boolean):Promise<CalendarRead>{
  const today=newYorkDay(now);
  if(id==="nyfed"||id==="fed"){
    const events:EconEvent[]=[],months:string[]=[];
    for(const month of calendarMonths(today)){
      const url=id==="nyfed"?nyfedUrl(month):fedUrl(month),page=await get(url,state,force);
      // 304: unchanged since the last read (its stored events stand); 404: a month not posted yet.
      if(page.status!==200)continue;
      const out=id==="nyfed"?parseNyFed(page.text):parseFedCalendar(page.text,url);
      if(out.month!==month)throw new Error(`${url} shows ${out.month}, not ${month}.`);
      events.push(...out.events);months.push(month);
    }
    return {events,scope:{months}};
  }
  if(id==="eia"){
    // No validator: the stored events are regenerated from the schedule on each read.
    const r=await fetch(EIA_SCHEDULE,{headers:{"User-Agent":UA},signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw new Error(`EIA answered HTTP ${r.status}.`);
    const from=addDays(today,-PAST_DAYS),to=addDays(today,AHEAD_DAYS+7);
    return {events:wpsrEvents(parseEiaSchedule(await r.text()),from,to),scope:{from,to}};
  }
  const page=await get(TREASURY_DOCS,state,force);
  return page.status===200?{events:parseTreasury(page.text),scope:"all"}:null;
}

// Each figure source: the releases it read (replace: ids whose stored figures these complete).
type FigureRead={releases:Release[];replace:string[]};
async function readFigures(id:FigureSource,state:SourceState,stored:Release[],now:Date,force:boolean):Promise<FigureRead>{
  const seenAt=now.toISOString();
  if(id==="bls"){
    // One request: the dozen series behind the jobs report, CPI, PPI, JOLTS and import prices, this year and last.
    const year=Number(newYorkDay(now).slice(0,4));
    const r=await fetch(BLS_URL,{method:"POST",headers:{"User-Agent":UA,"Content-Type":"application/json"},body:JSON.stringify({seriesid:BLS_ECON_IDS,startyear:String(year-1),endyear:String(year)}),signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw new Error(`BLS answered HTTP ${r.status}.`);
    return {releases:blsReleases(parseBls(await r.json()).series,seenAt),replace:[]};
  }
  if(id==="census"){const page=await get(CENSUS_FEED,state,force);return {releases:page.status===200?parseCensusRss(page.text,seenAt):[],replace:[]};}
  if(id==="wpsr"){const page=await get(WPSR_TABLE,state,force);const w=page.status===200?parseWpsr(page.text,seenAt):null;return {releases:w?[w]:[],replace:[]};}
  if(id==="bea"){
    const page=await get(BEA_FEED,state,force),out=page.status===200?parseBeaRss(page.text,seenAt):{releases:[],pages:[]};
    // The newest Personal Income release, within three weeks of coming out, gets its PCE price figures from the release page.
    const all=mergeReleases(stored,out.releases,now),pce=all.filter(r=>r.key==="pce").sort((a,b)=>b.period.localeCompare(a.period))[0];
    const link=pce&&out.pages.find(p=>p.id===pce.id)?.url||pce?.url;
    if(pce&&link&&!pce.figures.some(f=>f.label==="PCE prices")&&now.getTime()-Date.parse(pce.at??pce.seenAt)<21*86400_000){
      const r=await fetch(link,{headers:{"User-Agent":UA},signal:AbortSignal.timeout(30000)});
      const full=r.ok?parseBeaIncomePage(await r.text(),pce.period):null;
      if(full)return {releases:[...out.releases.filter(x=>x.id!==pce.id),{...pce,figures:full.figures,read:full.read}],replace:[pce.id]};
    }
    return {releases:out.releases,replace:[]};
  }
  // FOMC: the newest statements not yet stored (from the last two months), each read once.
  const page=await get(FED_PRESS_FEED,state,force),have=new Set(stored.map(r=>r.id)),today=newYorkDay(now),releases:Release[]=[];
  if(page.status===200)for(const s of fomcStatements(page.text).filter(s=>!have.has(`fomc:${s.day}`)&&s.day>=addDays(today,-60)).slice(0,2)){
    const r=await fetch(s.url,{headers:{"User-Agent":UA},signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw new Error(`The Fed answered HTTP ${r.status} for its FOMC statement.`);
    const rel=parseFomcStatement(await r.text(),s.day,s.url,seenAt);
    if(!rel)throw new Error(`The FOMC statement of ${s.day} did not state a target range in the usual words.`);
    releases.push(rel);
  }
  return {releases,replace:[]};
}

export async function econData(now=new Date()):Promise<EconView>{
  const s=await readEcon();
  return econView(s.events,s.releases,s.status,now,busy);
}

// Read what is due (force: every source) and store it; calendars first, so a release scheduled today is looked for at once.
export async function refreshEcon(force:boolean,now=new Date()):Promise<EconView&{ran:EconSourceId[];failed:EconSourceId[]}>{
  if(busy)return {...await econData(now),ran:[],failed:[]};
  busy=true;
  try{
    const state:EconState=await readEcon(),at=now.toISOString(),ran:EconSourceId[]=[],failed:EconSourceId[]=[];
    const run=async<T,>(id:EconSourceId,work:(s:SourceState)=>Promise<T>):Promise<T|null>=>{
      const s:SourceState={...emptyState(),...state.status[id],validators:{...state.status[id]?.validators}};
      ran.push(id);
      try{const out=await work(s);state.status[id]={...s,fetchedAt:at,attemptedAt:at,error:null};return out;}
      catch(e){failed.push(id);state.status[id]={...s,validators:state.status[id]?.validators??{},attemptedAt:at,error:e instanceof Error?e.message:String(e)};return null;}
    };
    const due=dueSources(state.status,state.events,state.releases,now,force),today=newYorkDay(now);
    const calendars=await Promise.all(CALENDARS.filter(id=>due.includes(id)).map(async id=>[id,await run(id,s=>readCalendar(id,s,now,force))] as const));
    for(const [id,read] of calendars)if(read)state.events=mergeEvents(state.events,id,read.events,read.scope,today);
    // With the calendars current, figures due now (a release scheduled since the last read) are added to those due before.
    const figuresDue=dueSources(state.status,state.events,state.releases,now,force).filter((id):id is FigureSource=>!CALENDARS.includes(id as CalendarId));
    const figures=await Promise.all(figuresDue.map(async id=>{
      const first=!state.status[id]?.fetchedAt;
      const read=await run(id,s=>readFigures(id,s,state.releases,now,force));
      return read?{...read,releases:read.releases.map(r=>({...r,initial:first}))}:null;
    }));
    for(const f of figures)if(f)state.releases=mergeReleases(state.releases,f.releases,now,f.replace);
    if(ran.length)await writeEcon(state);
    return {...econView(state.events,state.releases,state.status,now,false),ran,failed};
  }finally{busy=false;}
}
