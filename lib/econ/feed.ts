import { newYorkDay, newYorkTime } from "../schedule";
import { addDays } from "../series";
import { CATALOG, keysOf, periodLabel } from "./catalog";
import { pad } from "./text";
import { CALENDARS, FIGURE_SOURCES, type CalendarId, type EconEvent, type EconSourceId, type Figure, type FigureSource, type Kind, type Release, type SourceState, type Tier } from "./types";

// The economic feed's logic (pure): keeping the stored calendars and releases, deciding which sources to read on this look, and
// building the two lists the Macro tab shows. lib/econ/service.ts does the reading and writing.
export const PAST_DAYS=14,AHEAD_DAYS=14,KEEP_EVENT_DAYS=45,KEEP_RELEASE_DAYS=120;
// A release is looked for two minutes after its scheduled time; if its figures are not in by then, again every 30 minutes for
// three hours. A failed read is retried an hour later. Each source is also read once a day (BLS once a week, since its 25
// requests a day are shared with the rest of the app) in case a release was missed from the calendars.
export const GRACE_MS=2*60_000,CHASE_MS=30*60_000,CHASE_FOR_MS=3*3600_000,RETRY_MS=3600_000;
const SAFETY_MS:Record<FigureSource,number>={bls:7*86400_000,census:86400_000,bea:86400_000,wpsr:86400_000,fomc:86400_000};
export const SOURCE_NAMES:Record<EconSourceId,{name:string;url:string}>={
  nyfed:{name:"New York Fed economic indicators calendar",url:"https://www.newyorkfed.org/research/calendars/nationalecon_cal"},
  fed:{name:"Federal Reserve Board calendar",url:"https://www.federalreserve.gov/newsevents/calendar.htm"},
  eia:{name:"EIA weekly petroleum report schedule",url:"https://www.eia.gov/petroleum/supply/weekly/schedule.php"},
  treasury:{name:"Treasury quarterly refunding documents",url:"https://home.treasury.gov/policy-issues/financing-the-government/quarterly-refunding/most-recent-quarterly-refunding-documents"},
  bls:{name:"BLS Public Data API",url:"https://www.bls.gov/developers/"},
  census:{name:"Census Bureau economic indicators feed",url:"https://www.census.gov/economic-indicators/"},
  bea:{name:"BEA news releases feed",url:"https://www.bea.gov/news/current-releases"},
  wpsr:{name:"EIA weekly petroleum status report, table 1",url:"https://www.eia.gov/petroleum/supply/weekly/"},
  fomc:{name:"Fed monetary policy press releases",url:"https://www.federalreserve.gov/newsevents/pressreleases.htm"},
};

// An event's moment: its day and time in New York (an untimed event: the start of its day).
export function eventAt(e:Pick<EconEvent,"day"|"time">):number{
  const [h,m]=(e.time??"00:00").split(":").map(Number);
  return newYorkTime(Number(e.day.slice(0,4)),Number(e.day.slice(5,7)),Number(e.day.slice(8,10)),h,m).getTime();
}
// The months a window of days touches, as "YYYY-MM".
export function monthsBetween(from:string,to:string){
  const out:string[]=[];
  for(let y=Number(from.slice(0,4)),m=Number(from.slice(5,7));`${y}-${pad(m)}`<=to.slice(0,7);m===12?(y++,m=1):m++)out.push(`${y}-${pad(m)}`);
  return out;
}
// The calendar months read on each look: the past two weeks (for Just released) and the next two (for Coming up).
export const calendarMonths=(today:string)=>monthsBetween(addDays(today,-PAST_DAYS),addDays(today,AHEAD_DAYS+2));

// A calendar's fresh events replace its stored ones over what was read (months for the monthly pages, a span of days for EIA's
// weeks, everything for Treasury's page), so a cancelled or moved release disappears; events older than 45 days are dropped.
export type Scope={months:string[]}|{from:string;to:string}|"all";
export function mergeEvents(stored:EconEvent[],source:CalendarId,fresh:EconEvent[],scope:Scope,today:string):EconEvent[]{
  const covered=(e:EconEvent)=>scope==="all"||("months" in scope?scope.months.includes(e.day.slice(0,7)):e.day>=scope.from&&e.day<=scope.to);
  const keep=stored.filter(e=>!(e.source===source&&covered(e))),cutoff=addDays(today,-KEEP_EVENT_DAYS);
  const byId=new Map([...keep,...fresh].filter(e=>e.day>=cutoff).map(e=>[e.id,e]));
  return [...byId.values()].sort((a,b)=>a.day.localeCompare(b.day)||(a.time??"").localeCompare(b.time??"")||a.id.localeCompare(b.id));
}
// New releases are added; one already stored keeps its first figures (replace: ids whose figures were completed, such as PCE
// from its release page); releases older than 120 days are dropped.
export function mergeReleases(stored:Release[],fresh:Release[],now:Date,replace:string[]=[]):Release[]{
  const byId=new Map(stored.map(r=>[r.id,r]));
  for(const r of fresh){const old=byId.get(r.id);byId.set(r.id,old&&!replace.includes(r.id)?{...old,at:old.at??r.at}:{...r,seenAt:old?.seenAt??r.seenAt,initial:old?.initial??r.initial});}
  const cutoff=now.getTime()-KEEP_RELEASE_DAYS*86400_000;
  return [...byId.values()].filter(r=>Date.parse(r.at??r.seenAt)>=cutoff).sort((a,b)=>(b.at??b.seenAt).localeCompare(a.at??a.seenAt)||a.id.localeCompare(b.id));
}

// Which sources to read now. Calendars: once a New York day. Figures: after one of their releases is scheduled (see GRACE_MS
// and CHASE_MS), and on the safety interval. force: every source (Check now).
export function dueSources(status:Partial<Record<EconSourceId,SourceState>>,events:EconEvent[],releases:Release[],now:Date,force=false):EconSourceId[]{
  const t=now.getTime(),today=newYorkDay(now),out:EconSourceId[]=[];
  const failedRecently=(s:SourceState|undefined)=>!!(s?.error&&s.attemptedAt&&t-Date.parse(s.attemptedAt)<RETRY_MS);
  for(const id of CALENDARS){
    const s=status[id];
    if(force||(!failedRecently(s)&&(!s?.fetchedAt||newYorkDay(new Date(s.fetchedAt))<today)))out.push(id);
  }
  for(const id of FIGURE_SOURCES){
    const s=status[id];
    if(force){out.push(id);continue;}
    if(failedRecently(s))continue;
    if(!s?.fetchedAt){out.push(id);continue;}
    const since=Date.parse(s.fetchedAt),tried=Date.parse(s.attemptedAt??s.fetchedAt),keys=keysOf(id);
    const scheduled=events.filter(e=>e.key&&keys.includes(e.key)&&e.time).map(e=>({e,at:eventAt(e)+GRACE_MS})).filter(x=>x.at<=t);
    const missing=(e:EconEvent)=>!releases.some(r=>r.key===e.key&&r.period===e.period);
    if(scheduled.some(x=>x.at>since)||scheduled.some(x=>t-x.at<CHASE_FOR_MS&&missing(x.e)&&t-tried>=CHASE_MS)||t-since>=SAFETY_MS[id])out.push(id);
  }
  return out;
}

// What the Macro tab shows.
export type ReleasedItem={id:string;key:string|null;title:string;periodLabel:string|null;at:string;day:string;time:string|null;agency:string;tier:Tier;kind:Kind;
  url:string|null;figures:Figure[];read:string|null;
  // figures: the release's figures are stored; pending: it is out and its source has not been read since (or is still being
  // looked for, CHASE_FOR_MS); missed: its source was read since and the figures were not there (a release from before the
  // feed's first read, or one the source no longer lists); none: no figures are carried (why).
  status:"figures"|"pending"|"missed"|"none";why:string|null};
export type UpcomingItem={id:string;key:string|null;day:string;time:string|null;title:string;periodLabel:string|null;agency:string;tier:Tier;kind:Kind;url:string|null;note:string|null};
export type SourceView={id:EconSourceId;name:string;url:string;fetchedAt:string|null;attemptedAt:string|null;error:string|null};
export type EconView={now:string;today:string;released:ReleasedItem[];upcoming:{day:string;items:UpcomingItem[]}[];sources:SourceView[];busy:boolean};
// Events that are moments rather than releases: never listed under Just released.
const NOT_RELEASES=new Set(["fomc-start","presser"]);
const nyClock=(t:number)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).format(new Date(t));

export function econView(events:EconEvent[],releases:Release[],status:Partial<Record<EconSourceId,SourceState>>,now:Date,busy=false):EconView{
  const t=now.getTime(),today=newYorkDay(now),from=addDays(today,-PAST_DAYS),to=addDays(today,AHEAD_DAYS);
  // Each release's scheduled event, preferring the calendar's own listing of it.
  const eventFor=(key:string,period:string)=>events.find(e=>e.key===key&&e.period===period);
  const released:ReleasedItem[]=[],covered=new Set<string>();
  for(const r of releases){
    const e=CATALOG[r.key],ev=eventFor(r.key,r.period);
    const at=r.at?Date.parse(r.at):ev?.time?eventAt(ev):r.initial?null:Date.parse(r.seenAt);
    if(at==null||!e)continue;
    // Covered by these figures: the event for the same period, or for the same release on the same day (should the calendar's
    // period, derived from the usual lag, differ from the one published).
    const day=newYorkDay(new Date(at));
    covered.add(`${r.key}|${r.period}`);covered.add(`${r.key}|${day}`);
    if(day<from||at>t)continue;
    released.push({id:r.id,key:r.key,title:e.title,periodLabel:periodLabel(r.period,r.key,day),at:new Date(at).toISOString(),day,
      time:r.at||ev?.time?nyClock(at):null,agency:e.agency,tier:e.tier,kind:e.kind,url:r.url,figures:r.figures,read:r.read,status:"figures",why:null});
  }
  const seen=new Set<string>();
  for(const ev of events){
    if(ev.kind==="speech"||ev.kind==="holiday"||(ev.key&&NOT_RELEASES.has(ev.key)))continue;
    const at=eventAt(ev),past=ev.time?at<=t:ev.day<today;
    if(!past||ev.day<from||(ev.key&&(covered.has(`${ev.key}|${ev.period}`)||covered.has(`${ev.key}|${ev.day}`))))continue;
    const dedupe=`${ev.key??ev.title}|${ev.day}`;if(seen.has(dedupe))continue;seen.add(dedupe);
    const e=ev.key?CATALOG[ev.key]:undefined,read=e?.figures?status[e.figures]?.fetchedAt:null;
    const state=!e?.figures?"none":!read||Date.parse(read)<at+GRACE_MS||t-at<CHASE_FOR_MS?"pending":"missed";
    released.push({id:ev.id,key:ev.key,title:ev.title,periodLabel:periodLabel(ev.period,ev.key,ev.day),at:new Date(at).toISOString(),day:ev.day,time:ev.time,
      agency:ev.agency,tier:ev.tier,kind:ev.kind,url:ev.url,figures:[],read:ev.note,status:state,why:e?.figures?null:e?.why??"not carried here; see the release"});
  }
  released.sort((a,b)=>b.at.localeCompare(a.at)||a.tier-b.tier||a.title.localeCompare(b.title));
  const ahead=events.filter(e=>(e.time?eventAt(e)>t:e.day>=today)&&e.day<=to);
  const days=[...new Set(ahead.map(e=>e.day))].sort();
  const upcoming=days.map(day=>({day,items:ahead.filter(e=>e.day===day).sort((a,b)=>(a.time??"").localeCompare(b.time??"")||a.tier-b.tier||a.title.localeCompare(b.title))
    .map(e=>({id:e.id,key:e.key,day,time:e.time,title:e.title,periodLabel:periodLabel(e.period,e.key,day),agency:e.agency,tier:e.tier,kind:e.kind,url:e.url,note:e.note}))}));
  const sources=([...CALENDARS,...FIGURE_SOURCES] as EconSourceId[]).map(id=>({id,...SOURCE_NAMES[id],fetchedAt:status[id]?.fetchedAt??null,attemptedAt:status[id]?.attemptedAt??null,error:status[id]?.error??null}));
  return {now:now.toISOString(),today,released,upcoming,sources,busy};
}
