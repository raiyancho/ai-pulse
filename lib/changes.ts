import { z } from "zod";
import { capexQuarters, companyCapex, latestComplete, quarterLabel } from "./capex";
import { BACKLOG_LINES, backlogSeriesId, cloudRows, cloudSeriesId } from "./cloud";
import { tokens } from "./demand";
import { sumSeries } from "./employment";
import { MARKET_SYMBOLS, fundName } from "./etfs";
import { dayName, jobs, monthName, pp, signed, usdB } from "./format";
import { periodKey } from "./news";
import { weekComplete } from "./openrouter";
import { postingsRow } from "./postings";
import { newYorkDay } from "./schedule";
import { SCALING_IDS, rateText, scalingView } from "./scaling";
import { SIA_SALES } from "./sia";
import { COMPANIES, CORE_TECH, INDEED_SOFTWARE, INDEED_TOTAL, OPENINGS, SERVER_MAKERS, SOURCES, SUPPLIERS, TAIWAN, TOTAL_NONFARM, YOUNG_UNEMPLOYMENT,
  blsSeriesId, revenueSeriesId, secSeriesId, twseSeriesId, yahooSeriesId } from "./sources";
import { SOURCE_IDS, addDays, monthsBack, ratio, valueOn, type Series, type SourceId, type SourceStatus } from "./series";
import type { HistoryEntry } from "./outlook";
import type { Change, House } from "./tracker/types";
import type { Point } from "./labs/types";
import type { Milestone } from "./milestones/types";
import type { Headline } from "./job-headlines/types";

// What changed since the previous New York day, for the top of the Pulse page. Each day keeps one small digest of every
// source's headline figures and the ids in its lists (documents row pulse:digest:<day>, rewritten on each look that day,
// kept KEEP_DAYS days); today's figures are compared with the latest digest from an earlier day. Sources that keep their own
// history (the capex watch's guidance changes, the compute tracker's changelog, the milestone and job lists, the frontier labs'
// points) are read from it: an entry is new when the previous digest did not list it. Pure: lib/changes-store.ts reads the rows.
export const DIGEST_PREFIX="pulse:digest:",KEEP_DAYS=30,DIGEST_VERSION=1,SIGMA=2,MAX_PER_LIST=3;
// A figure: the period it describes (a month, a quarter's end, a day; for a fingerprint, any text that changes with the data),
// its value, the period before and that period's value now (so a release can say the one before was revised), a range (lo, hi),
// and a as-of day where d is not one.
const figSchema=z.object({d:z.string(),v:z.number(),p:z.string().optional(),pv:z.number().optional(),lo:z.number().optional(),hi:z.number().optional(),a:z.string().optional()});
export type Fig=z.infer<typeof figSchema>;
export const digestSchema=z.object({v:z.number(),day:z.string(),at:z.string(),figs:z.record(z.string(),figSchema),sets:z.record(z.string(),z.array(z.string()))});
export type Digest=z.infer<typeof digestSchema>;

// 1: new releases, guidance and estimate changes; 2: updates (list entries, revisions, refits, notable moves); 3: minor (the
// heat map's import, partial filings). Sources refreshed with nothing new are listed apart (routine).
export type Tier=1|2|3;
// added: a new entry in a list (no old value to show).
export type Item={key:string;tier:Tier;src:string;source:string;at:string|null;text:string;was:string|null;href:string;added:boolean};
export type Routine={src:string;source:string;at:string};
export type ChangesView={now:string;day:string;since:{day:string;at:string}|null;items:Item[];routine:Routine[]};

// What the store reads: the stored series and source states, and each history-keeping source's entries.
export type GuidanceNow={ticker:string;low:number|null;high:number|null};
export type QualityRow={indicator_id:string;label:string;status:string};
export type ChangesInput={now:Date;series:Record<string,Series>;status:Partial<Record<SourceId,SourceStatus>>;
  guidance:{history:HistoryEntry[];current:GuidanceNow[]}|null;tracker:{changes:Change[];house:House[];at:string|null}|null;
  labs:Point[]|null;macro:{importedAt:string;asof:string|null;quality:QualityRow[]}|null;milestones:Milestone[];jobs:Headline[]};

const TAB={pulse:"#pulse",employment:"#employment",capex:"#compute-capex",supply:"#supply-chain",tracker:"#compute-tracker",scaling:"#scaling-laws",
  demand:"#demand",markets:"#markets",labs:"#frontier-labs",macro:"#macro"};
const LABEL:Record<string,string>={...Object.fromEntries(SOURCE_IDS.map(id=>[id,SOURCES[id].short])),yahoo:"Markets",scaling:"Epoch AI",news:"Capex watch",
  tracker:"Compute tracker",labs:"Frontier labs",milestones:"AI milestones",jobs:"AI job headlines",macro:"Macro heat map"};
// Within a tier, sources in this order: guidance and payrolls first, the heat map last.
const ORDER=["news","bls","sec","cloud","tracker","labs","twse","sia","indeed","census","ramp","openrouter","scaling","milestones","jobs","yahoo","macro"];
const dayOf=(at:string)=>at.length>10?newYorkDay(new Date(at)):at;
const clip=(s:string,n=220)=>s.length>n?`${s.slice(0,n-1).trimEnd()}…`:s;
const bn=(n:number)=>Number.isInteger(n)?String(n):n.toFixed(1);
const range=(lo:number,hi:number)=>lo===hi?`$${bn(lo)}B`:`$${bn(lo)}–${bn(hi)}B`;
const ntd=(thousands:number)=>`NT$${(thousands/1e6).toFixed(1)}B`;
const quarterTo=(d:string)=>`quarter to ${monthName(d)}`;
const onYear=(g:number|null|undefined)=>g==null?undefined:`${signed(g)} on a year`;
// A series' latest point, with the point before.
function latest(s:Series|undefined|null):Fig|null{
  const n=s?.dates.length??0;if(!s||!n)return null;
  return {d:s.dates[n-1],v:s.values[n-1],...(n>1?{p:s.dates[n-2],pv:s.values[n-2]}:{})};
}
// A cheap fingerprint of series' points (FNV-1a), so an edited record counts as a change even when the count is the same.
function fingerprint(list:Series[]){
  let h=0x811c9dc5;
  for(const s of list)for(const c of `${s.id}|${s.dates.join()}|${s.values.join()}`){h^=c.charCodeAt(0);h=Math.imul(h,0x01000193)>>>0;}
  return h.toString(16);
}

// A tracked figure and how to describe it. release: a later period is a new release, and a new value for the same period a
// revision (one tier lower; revise false: ignored); level: any change in the value as shown; mark: d is a fingerprint or a time,
// so a new d is a change.
type FigSpec={key:string;src:string;kind:"release"|"level"|"mark";tier:Tier;label:string;href:string;fig:Fig;value:(f:Fig)=>string;
  period?:(d:string)=>string;note?:string;revise?:boolean;revised?:string;at?:string|null};
function figSpecs(x:ChangesInput,today:string):FigSpec[]{
  const s=x.series,out:FigSpec[]=[];
  const add=(spec:Omit<FigSpec,"fig">,fig:Fig|null|undefined)=>{if(fig&&Number.isFinite(fig.v))out.push({...spec,fig});};
  const yearBack=(ser:Series|undefined,f:Fig|null)=>ser&&f?valueOn(ser,monthsBack(f.d,12)):null;
  // BLS: payrolls (the month's change), unemployment at 20–24, job openings, and the four core tech industries.
  const nf=s[blsSeriesId(TOTAL_NONFARM)];
  if(nf&&nf.dates.length>=3){
    const n=nf.dates.length,v=nf.values;
    add({key:"bls:payrolls",src:"bls",kind:"release",tier:1,label:"Payrolls",href:`${TAB.employment}/emp-${TOTAL_NONFARM}`,period:monthName,value:f=>jobs(f.v,true),
      note:onYear(ratio(v[n-1],valueOn(nf,monthsBack(nf.dates[n-1],12))))},{d:nf.dates[n-1],v:v[n-1]-v[n-2],p:nf.dates[n-2],pv:v[n-2]-v[n-3]});
  }
  const young=s[blsSeriesId(YOUNG_UNEMPLOYMENT)],yl=latest(young),yy=yearBack(young,yl);
  add({key:"bls:young",src:"bls",kind:"release",tier:1,label:"Unemployment, ages 20–24",href:TAB.employment,period:monthName,value:f=>`${f.v.toFixed(1)}%`,
    note:yl&&yy!=null?`${pp(yl.v-yy)} on a year`:undefined},yl);
  const core=sumSeries(CORE_TECH.map(id=>s[blsSeriesId(id)]).filter(Boolean),"core","Core tech"),cl=latest(core);
  add({key:"bls:core",src:"bls",kind:"release",tier:1,label:"Core tech jobs",href:TAB.employment,period:monthName,value:f=>jobs(f.v),
    note:core&&cl?onYear(ratio(cl.v,yearBack(core,cl))):undefined},cl);
  const open=s[blsSeriesId(OPENINGS)],ol=latest(open),oy=yearBack(open,ol);
  add({key:"bls:jolts",src:"bls",kind:"release",tier:1,label:"Job openings (JOLTS)",href:TAB.employment,period:monthName,value:f=>jobs(f.v),
    note:ol&&oy!=null?`${jobs(ol.v-oy,true)} on a year`:undefined},ol);
  // SEC: each hyperscaler's capex, the five's trailing four quarters once all have reported, and the chip suppliers' revenue.
  for(const c of companyCapex(s,COMPANIES))add({key:`sec:${c.ticker}`,src:"sec",kind:"release",tier:1,label:`${c.name} capex`,href:`${TAB.capex}/capex-${c.ticker}`,
    period:quarterTo,value:f=>usdB(f.v),note:[c.fiscal,onYear(c.yoy)].filter(Boolean).join(", ")},latest(s[secSeriesId(c.ticker)]));
  const full=latestComplete(capexQuarters(s,COMPANIES));
  if(full?.ttm!=null)add({key:"sec:capex-4q",src:"sec",kind:"release",tier:1,label:"Hyperscaler capex, 4Q",href:TAB.capex,period:q=>`to ${quarterLabel(q)}`,value:f=>usdB(f.v,0),
    note:full.ttmYoy==null?undefined:`${signed(full.ttmYoy)} on the four before`},{d:full.quarter,v:full.ttm});
  // The cloud lines and backlog from the same filings.
  for(const r of cloudRows(s))add({key:`cloud:${r.line.id}`,src:"cloud",kind:"release",tier:1,label:`${r.line.name} revenue`,href:`${TAB.pulse}/cloud-${r.line.id}`,
    period:quarterTo,value:f=>usdB(f.v),note:[r.label,onYear(r.yoy)].filter(Boolean).join(", ")},latest(s[cloudSeriesId(r.line.id,"revenue")]));
  for(const b of BACKLOG_LINES)add({key:`cloud:backlog:${b.id}`,src:"cloud",kind:"release",tier:1,label:`${b.name} backlog (RPO)`,href:TAB.pulse,
    period:d=>`at ${dayName(d)}`,value:f=>usdB(f.v,0)},latest(s[backlogSeriesId(b.id)]));
  for(const c of companyCapex(s,SUPPLIERS,revenueSeriesId))add({key:`sec:rev:${c.ticker}`,src:"sec",kind:"release",tier:1,label:`${c.name} revenue`,
    href:`${TAB.supply}/${c.ticker}`,period:quarterTo,value:f=>usdB(f.v),note:[c.fiscal,onYear(c.yoy)].filter(Boolean).join(", ")},latest(s[revenueSeriesId(c.ticker)]));
  // The compute tracker's house estimate (low / mid / high) per lab, and the capex watch's guided total.
  const gw=(n?:number)=>n==null?"—":n.toFixed(1);
  for(const h of x.tracker?.house??[])add({key:`tracker:house:${h.lab}`,src:"tracker",kind:"level",tier:1,label:`${h.lab} house estimate`,href:TAB.tracker,
    value:f=>`${gw(f.lo)} / ${gw(f.v)} / ${gw(f.hi)} GW`,at:x.tracker?.at??null},{d:h.as_of,v:h.mid_gw,lo:h.low_gw,hi:h.high_gw});
  const parts=(x.guidance?.current??[]).filter(c=>c.low!=null&&c.high!=null);
  if(parts.length)add({key:"news:total",src:"news",kind:"level",tier:1,label:"Guided capex, this fiscal year",href:TAB.capex,at:null,
    value:f=>`${range(f.lo!,f.hi!)} (${f.v} of ${COMPANIES.length} companies)`},{d:"",v:parts.length,lo:parts.reduce((t,c)=>t+c.low!,0),hi:parts.reduce((t,c)=>t+c.high!,0)});
  // Taiwan: how many of the tracked companies have filed the latest month, TSMC, and the four AI server makers together.
  const tw=TAIWAN.map(c=>s[twseSeriesId(c.code)]).filter(t=>t?.dates.length),month=tw.reduce((m,t)=>t.dates.at(-1)!>m?t.dates.at(-1)!:m,"");
  if(month)add({key:"twse:filed",src:"twse",kind:"release",tier:2,label:"Taiwan monthly revenue",href:`${TAB.supply}/tw-world`,period:monthName,revised:"so far",
    value:f=>`${f.v} of ${TAIWAN.length} companies filed`},{d:month,v:tw.filter(t=>t.dates.at(-1)===month).length});
  const tsmc=s[twseSeriesId("2330")],tl=latest(tsmc);
  add({key:"twse:2330",src:"twse",kind:"release",tier:1,label:"TSMC revenue",href:`${TAB.supply}/tw-2330`,period:monthName,value:f=>ntd(f.v),note:onYear(ratio(tl?.v,yearBack(tsmc,tl)))},tl);
  const servers=SERVER_MAKERS.map(c=>s[twseSeriesId(c)]);
  if(servers.every(x=>x?.dates.length)){
    const m=servers.map(x=>x.dates.at(-1)!).sort()[0],sum=(d:string)=>{const v=servers.map(x=>valueOn(x,d));return v.every(n=>n!=null)?v.reduce((a,b)=>a+b!,0):null;},now=sum(m);
    if(now!=null)add({key:"twse:servers",src:"twse",kind:"release",tier:1,label:"AI server makers' revenue",href:`${TAB.supply}/tw-${SERVER_MAKERS[0]}`,period:monthName,value:f=>ntd(f.v),
      note:["Hon Hai, Quanta, Wiwynn, Wistron",onYear(ratio(now,sum(monthsBack(m,12))))].filter(Boolean).join(", ")},{d:m,v:now});
  }
  const sia=s[SIA_SALES],sl=latest(sia);
  add({key:"sia:sales",src:"sia",kind:"release",tier:1,label:"World chip sales (3-month average)",href:`${TAB.supply}/tw-world`,period:monthName,value:f=>usdB(f.v),
    note:onYear(ratio(sl?.v,yearBack(sia,sl)))},sl);
  // Weekly and fortnightly releases: Indeed, the Census survey, Ramp, OpenRouter's complete weeks.
  const sw=s[INDEED_SOFTWARE],row=sw?postingsRow(sw,s[INDEED_TOTAL]):null;
  if(row?.relative!=null)add({key:"indeed:software",src:"indeed",kind:"release",tier:2,label:"Software postings vs all",href:TAB.employment,period:d=>`to ${dayName(d)}`,revise:false,
    value:f=>`${f.v.toFixed(2)}×`,note:`software index ${row.index.toFixed(0)} (Feb 2020 = 100)`},{d:row.date,v:row.relative});
  add({key:"census:ai-use",src:"census",kind:"release",tier:2,label:"Businesses using AI (Census)",href:TAB.demand,period:d=>`two weeks to ${dayName(d)}`,value:f=>`${f.v.toFixed(1)}%`},latest(s["census:ai-use"]));
  add({key:"ramp:adoption",src:"ramp",kind:"release",tier:2,label:"Businesses paying for AI (Ramp)",href:TAB.demand,period:monthName,value:f=>`${f.v.toFixed(1)}%`},latest(s["ramp:adoption"]));
  const or=s["openrouter:tokens"],week=or?or.dates.findLastIndex(d=>weekComplete(d,today)):-1;
  if(or&&week>=0)add({key:"openrouter:tokens",src:"openrouter",kind:"release",tier:2,label:"OpenRouter tokens",href:TAB.demand,period:d=>`week of ${dayName(d)}`,revise:false,
    value:f=>tokens(f.v)},{d:or.dates[week],v:or.values[week]});
  // Epoch AI: each file's records (a changed fingerprint is a refresh that changed something), then each trend's refitted rate.
  const EPOCH:[string,string,string[],string][]=[
    ["hardware","Epoch hardware database",[SCALING_IDS.efficiency,SCALING_IDS.bandwidth,SCALING_IDS.flops],"accelerators"],
    ["models","Epoch frontier models",[SCALING_IDS.compute,SCALING_IDS.power,SCALING_IDS.duration],"models with training compute"],
    ["chips","Epoch AI chip sales",[SCALING_IDS.chips,SCALING_IDS.quarters],"chips"],["dc","Epoch data centers",[SCALING_IDS.dcPower,SCALING_IDS.dcCompute],"records"],
    ["eci","Epoch Capabilities Index",[SCALING_IDS.eci],"models scored"],["published","Epoch's published rates",[SCALING_IDS.published],"rates"]];
  for(const [k,label,ids,unit] of EPOCH){
    const list=ids.map(id=>s[id]).filter(Boolean);if(!list.length)continue;
    const main=list[0],names=(main.meta?.names??[]) as string[],last=main.dates.length-1;
    add({key:`scaling:${k}`,src:"scaling",kind:"mark",tier:2,label,href:TAB.scaling,value:f=>`${f.v} ${unit}`,
      note:k!=="published"&&names[last]?`latest: ${names[last]} (${dayName(main.dates[last])})`:undefined},{d:fingerprint(list),v:main.dates.length});
  }
  const scaling=Object.fromEntries(Object.entries(s).filter(([,v])=>v.source==="scaling"));
  if(Object.keys(scaling).length){
    let trends:ReturnType<typeof scalingView>["trends"]|null=null;
    try{trends=scalingView(scaling,x.now,today).trends;}catch{/* no trends today */}
    for(const t of Object.values(trends??{}))if(t.fit)add({key:`scaling:trend:${t.key}`,src:"scaling",kind:"level",tier:2,label:`${t.title}, refitted`,href:TAB.scaling,
      value:f=>rateText(f.v,t.log)},{d:t.fit.to,v:t.fit.rate});
  }
  // The heat map's import: when, the day its data reaches, and how many rows are current.
  if(x.macro){
    const live=x.macro.quality.filter(q=>q.status!=="UNAVAILABLE").length;
    add({key:"macro:import",src:"macro",kind:"mark",tier:3,label:"Heat map imported",href:TAB.macro,at:x.macro.importedAt,
      value:f=>`data to ${dayName(f.a)}, ${f.v} of ${live} rows current`},{d:x.macro.importedAt,v:x.macro.quality.filter(q=>q.status==="OK").length,...(x.macro.asof?{a:x.macro.asof}:{})});
  }
  return out;
}

// A list with ids: an entry is new when the previous digest did not have it. at: the entry's own time or day; with a previous
// digest, entries older than a week before it are left out (a list rebuilt or re-read, not news), and with none (the first
// day, or a list added since) only entries dated today count.
type Entry={id:string;at:string|null;tier:Tier;text:string;was?:string|null;href:string};
type SetSpec={key:string;src:string;noun:string;href:string;entries:Entry[]};
function setSpecs(x:ChangesInput,today:string):SetSpec[]{
  const out:SetSpec[]=[];
  if(x.guidance){
    const h=x.guidance.history,id=(e:HistoryEntry)=>`${e.ticker}:${periodKey(e.period)}:${e.low}:${e.high}`;
    out.push({key:"news:history",src:"news",noun:"guidance changes",href:TAB.capex,entries:h.map(e=>{
      const name=COMPANIES.find(c=>c.ticker===e.ticker)?.name??e.ticker,before=h.filter(b=>b.ticker===e.ticker&&periodKey(b.period)===periodKey(e.period)&&b.at<e.at).at(-1);
      const verb=e.direction==="cut"?"lowered to":e.direction==="raised"?"raised to":e.direction==="reaffirmed"?"reaffirmed at":"set at";
      return {id:id(e),at:e.at,tier:1,text:`${name} ${e.label} capex guidance ${verb} ${e.bound==="about"?"~":e.bound==="over"?"over ":""}${range(e.low,e.high)} (${e.outlets} outlets)`,
        was:before?range(before.low,before.high):e.prior!=null?`$${bn(e.prior)}B`:null,href:`${TAB.capex}/outlook-${e.ticker}`};
    })});
  }
  if(x.tracker){
    const from=addDays(today,-60);
    out.push({key:"tracker:changes",src:"tracker",noun:"changelog entries",href:TAB.tracker,entries:x.tracker.changes.filter(c=>c.date>=from).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(c=>({id:c.id,at:c.date,
      tier:/^(reviewed|checked),? no change/i.test(c.change)?3:2,text:clip(`${c.lab==="Both"?"":`${c.lab}, `}${c.item}: ${c.change}`),href:`${TAB.tracker}/change-${c.id}`}))});
  }
  if(x.labs){
    const what=(p:Point)=>p.metric==="run-rate"?`run-rate ${usdB(p.value)} at ${dayName(p.asOf)}`:p.metric==="revenue"?`revenue ${usdB(p.value)}${p.period?`, ${p.period}`:""}`:`projection ${usdB(p.value)}${p.period?` for ${p.period}`:` by ${dayName(p.asOf)}`}`;
    out.push({key:"labs:points",src:"labs",noun:"revenue figures",href:TAB.labs,entries:x.labs.filter(p=>!p.superseded).map(p=>({id:p.id,at:p.added??p.reported,tier:p.metric==="projection"?2:1,
      text:`${p.lab==="anthropic"?"Anthropic":"OpenAI"} ${what(p)}${p.basis?` (${p.basis})`:""}`,href:TAB.labs}))});
  }
  out.push({key:"milestones",src:"milestones",noun:"milestones",href:TAB.demand,entries:x.milestones.map(m=>({id:m.id,at:m.checked,tier:2,text:`${m.headline} (${m.who}, ${dayName(m.date)})`,href:`${TAB.demand}/milestone-${m.id}`}))});
  out.push({key:"jobs",src:"jobs",noun:"job headlines",href:TAB.employment,entries:x.jobs.map(h=>({id:h.id,at:h.checked,tier:2,text:`${h.company}: ${h.headline}`,href:`${TAB.employment}/jobnews-${h.id}`}))});
  if(x.macro){
    const at=x.macro.importedAt;
    out.push({key:"macro:issues",src:"macro",noun:"rows with issues",href:TAB.macro,entries:x.macro.quality.filter(q=>q.status!=="OK"&&q.status!=="UNAVAILABLE").map(q=>({id:q.indicator_id,at,tier:2,
      text:`${q.label}: ${q.status.toLowerCase()}`,href:TAB.macro}))});
  }
  return out;
}

// Markets: a fund's daily move beyond SIGMA standard deviations of its daily returns over the year before, on each session since
// the previous digest (with none, the latest session), at most five sessions back. Several funds on one session are one line.
const MIN_RETURNS=60,YEAR_SESSIONS=252;
export function marketMoves(series:Record<string,Series>,after:string|null,last:string):Item[]{
  const spy=series[yahooSeriesId("SPY")],sessions=(spy?.dates??[]).filter(d=>d<=last&&(after==null?d===last:d>after)).slice(-5),out:Item[]=[];
  for(const day of sessions){
    const hits:{symbol:string;r:number;z:number;sd:number}[]=[];
    for(const symbol of MARKET_SYMBOLS){
      const s=series[yahooSeriesId(symbol)],i=s?s.dates.indexOf(day):-1;if(!s||i<MIN_RETURNS+1)continue;
      const rets:number[]=[];for(let j=Math.max(1,i-YEAR_SESSIONS);j<i;j++)rets.push(s.values[j]/s.values[j-1]-1);
      const mean=rets.reduce((a,b)=>a+b,0)/rets.length,sd=Math.sqrt(rets.reduce((a,b)=>a+(b-mean)**2,0)/(rets.length-1)),r=s.values[i]/s.values[i-1]-1,z=(r-mean)/sd;
      if(sd>0&&Math.abs(z)>=SIGMA)hits.push({symbol,r,z,sd});
    }
    hits.sort((a,b)=>Math.abs(b.z)-Math.abs(a.z));
    const one=(h:typeof hits[number])=>`${h.symbol} ${signed(h.r)}`;
    if(hits.length>3)out.push({key:`yahoo:${day}`,tier:2,src:"yahoo",source:LABEL.yahoo,at:day,was:null,added:false,href:TAB.markets,
      text:`${hits.length} of ${MARKET_SYMBOLS.length} ETFs moved more than ${SIGMA}σ on ${dayName(day)}: ${hits.slice(0,6).map(one).join(", ")}${hits.length>6?", …":""}`});
    else for(const h of hits)out.push({key:`yahoo:${day}:${h.symbol}`,tier:2,src:"yahoo",source:LABEL.yahoo,at:day,was:null,added:false,href:`${TAB.markets}/etf-${h.symbol}`,
      text:`${one(h)} on ${dayName(day)} (${fundName(h.symbol)}): a ${Math.abs(h.z).toFixed(1)}σ day, against a typical ±${(h.sd*100).toFixed(1)}%`});
  }
  return out;
}

// Today's digest and the feed against the previous one (null: none yet). Figures and lists missing today (a source not
// loaded yet) are carried over from the previous digest, so tomorrow still has them to compare with.
export function whatChanged(x:ChangesInput,base:Digest|null):{digest:Digest;view:ChangesView}{
  const day=newYorkDay(x.now),figs=figSpecs(x,day),sets=setSpecs(x,day),items:Item[]=[];
  const item=(src:string,key:string,tier:Tier,text:string,was:string|null,href:string,at:string|null,added=false)=>items.push({key,tier,src,source:LABEL[src]??src,at,text,was,href,added});
  // A list's new entries, most important and newest first; past MAX_PER_LIST, the rest are one line.
  for(const set of sets){
    const prev=base?.sets[set.key],seen=new Set(prev),from=prev&&base?addDays(base.day,-7):day;
    const fresh=set.entries.filter(e=>!seen.has(e.id)&&(e.at==null?!!prev:dayOf(e.at)>=from)).reverse().sort((a,b)=>a.tier-b.tier||(b.at??"").localeCompare(a.at??""));
    const shown=fresh.length>MAX_PER_LIST?fresh.slice(0,MAX_PER_LIST-1):fresh,rest=fresh.slice(shown.length);
    for(const e of shown)item(set.src,`${set.key}:${e.id}`,e.tier,e.text,e.was??null,e.href,e.at,e.was==null);
    if(rest.length)item(set.src,`${set.key}:more`,rest[0].tier,`${rest.length} more new ${set.noun}`,null,set.href,rest[0].at,true);
  }
  for(const f of figs){
    const prev=base?.figs[f.key],cur=f.fig;if(!prev)continue;
    const at=f.at!==undefined?f.at:x.status[f.src as SourceId]?.fetchedAt??null,period=f.period??(()=>""),note=f.note?` · ${f.note}`:"";
    if(f.kind==="release"){
      if(cur.d>prev.d){
        const revised=cur.p===prev.d&&cur.pv!=null&&f.value({...prev,v:cur.pv})!==f.value(prev)?`, revised to ${f.value({...prev,v:cur.pv!})}`:"";
        item(f.src,f.key,f.tier,`${f.label}, ${period(cur.d)}: ${f.value(cur)}${note}`,`${period(prev.d)}: ${f.value(prev)}${revised}`,f.href,at);
      }else if(cur.d===prev.d&&f.revise!==false&&f.value(cur)!==f.value(prev))
        item(f.src,f.key,Math.min(3,f.tier+1) as Tier,`${f.label}, ${period(cur.d)} ${f.revised??"revised"}: ${f.value(cur)}`,f.value(prev),f.href,at);
    }else if(f.kind==="level"?f.value(cur)!==f.value(prev):cur.d!==prev.d)item(f.src,f.key,f.tier,`${f.label}: ${f.value(cur)}${note}`,f.value(prev),f.href,at);
  }
  const lastClose=MARKET_SYMBOLS.map(m=>x.series[yahooSeriesId(m)]?.dates.at(-1)).filter((d):d is string=>!!d).sort().at(-1);
  if(lastClose)items.push(...marketMoves(x.series,base?.figs["yahoo:last"]?.d??null,lastClose));
  items.sort((a,b)=>a.tier-b.tier||ORDER.indexOf(a.src)-ORDER.indexOf(b.src));
  // Sources fetched since the previous digest (with none, today) that brought nothing listed above.
  const shown=new Set(items.map(i=>i.src)),fresh=(at:string|null|undefined):at is string=>!!at&&(base?at>base.at:dayOf(at)===day);
  const routine:Routine[]=[...SOURCE_IDS.map(id=>({src:id,at:x.status[id]?.fetchedAt})),{src:"tracker",at:x.tracker?.at}]
    .filter((r):r is {src:string;at:string}=>!shown.has(r.src)&&fresh(r.at)).map(r=>({...r,source:LABEL[r.src]??r.src})).sort((a,b)=>a.at.localeCompare(b.at));
  const digest:Digest={v:DIGEST_VERSION,day,at:x.now.toISOString(),
    figs:{...base?.figs,...Object.fromEntries(figs.map(f=>[f.key,f.fig])),...(lastClose?{"yahoo:last":{d:lastClose,v:MARKET_SYMBOLS.length}}:{})},
    sets:{...base?.sets,...Object.fromEntries(sets.map(s=>[s.key,s.entries.map(e=>e.id)]))}};
  return {digest,view:{now:x.now.toISOString(),day,since:base?{day:base.day,at:base.at}:null,items,routine}};
}

// The digest to compare with: the latest from a day before today. Rows past KEEP_DAYS go once today's is written.
export const digestKey=(day:string)=>`${DIGEST_PREFIX}${day}`;
export const previousKey=(keys:string[],today:string)=>keys.filter(k=>k.startsWith(DIGEST_PREFIX)&&k<digestKey(today)).sort().at(-1)??null;
export const expiredKeys=(keys:string[],today:string,keep=KEEP_DAYS)=>keys.filter(k=>k.startsWith(DIGEST_PREFIX)&&k<digestKey(addDays(today,-keep)));
export function parseDigest(value:string|null|undefined):Digest|null{
  if(!value)return null;
  try{const p=digestSchema.safeParse(JSON.parse(value));return p.success?p.data:null;}catch{return null;}
}
