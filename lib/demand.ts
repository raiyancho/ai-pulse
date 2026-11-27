import { addDays, type Series } from "./series";
import { OTHERS, weekComplete, type Region, type Snapshot } from "./openrouter";
import type { EconCompany } from "./tracker/types";
import { KINDS, type Domain, type Kind, type Milestone } from "./milestones/types";

// The Demand page: is AI usage growing? OpenRouter's weekly token volumes (complete weeks only for every comparison), broken
// down by lab and by where the lab is based, beside the usage the companies themselves report (Epoch AI's usage records).
// Pure functions only.
export type WeekPoint={date:string;value:number;complete:boolean};
export const weekPoints=(s:Series|undefined,today:string):WeekPoint[]=>s?s.dates.map((date,i)=>({date,value:s.values[i],complete:weekComplete(date,today)})):[];

const mean=(xs:number[])=>xs.reduce((a,x)=>a+x,0)/xs.length;
export type Trend={lastFull:WeekPoint|null;current:WeekPoint|null;avg4:number|null;prior4:number|null;growth4:number|null;
  quarter:{from:string;change:number}|null;year:{from:string;multiple:number;weeks:number}|null;verdict:"Rising"|"Flat"|"Falling"|null};
// The latest complete week; the last four complete weeks' average against the four before (weekly noise smoothed); the
// latest complete week against 13 weeks earlier; and against a year earlier, or the earliest complete week when the history
// is shorter. Rising or falling means the four-week average moved more than 5%.
export function trend(ws:WeekPoint[]):Trend{
  const full=ws.filter(w=>w.complete),last=full.at(-1)??null,current=ws.at(-1)&&!ws.at(-1)!.complete?ws.at(-1)!:null;
  const at=(date:string)=>full.find(w=>w.date===date)??null;
  const avg4=full.length>=4?mean(full.slice(-4).map(w=>w.value)):null,prior4=full.length>=8?mean(full.slice(-8,-4).map(w=>w.value)):null;
  const growth4=avg4!=null&&prior4?avg4/prior4-1:null;
  const q=last?at(addDays(last.date,-91)):null,y=last?at(addDays(last.date,-364))??full[0]:null;
  return {lastFull:last,current,avg4,prior4,growth4,quarter:last&&q?{from:q.date,change:last.value/q.value-1}:null,
    year:last&&y&&y.date<last.date?{from:y.date,multiple:last.value/y.value,weeks:Math.round((Date.parse(last.date)-Date.parse(y.date))/(7*864e5))}:null,
    verdict:growth4==null?null:growth4>0.05?"Rising":growth4<-0.05?"Falling":"Flat"};
}

// The weekly totals split into groups: the named labs (the rest, and everything outside each week's top 9 models, as
// "other"), or the labs' regions. lab series: OpenRouter's per-lab series, keyed by lab id, with meta.region.
export type Split="lab"|"region";
// The seven labs with the most OpenRouter tokens over the year to Oct 2026, named in the chart (a fixed list, so a lab keeps its
// colour); Google, xAI and the rest are small there and sit with "other".
export const COLORED_LABS=["anthropic","openai","tencent","z-ai","xiaomi","minimax","deepseek"];
export const REGION_KEYS=["us","china","other"];
export function splitWeeks(total:WeekPoint[],labs:Record<string,Series>,split:Split):Record<string,number|string>[]{
  return total.filter(w=>w.complete).map(w=>{
    const row:Record<string,number|string>={date:w.date};
    for(const [id,s] of Object.entries(labs)){
      const i=s.dates.indexOf(w.date);if(i<0)continue;
      const region=(s.meta?.region as Region|undefined)??"Other";
      const key=split==="lab"?(COLORED_LABS.includes(id)?id:"other"):id===OTHERS?"other":region==="US"?"us":region==="China"?"china":"other";
      row[key]=((row[key] as number|undefined)??0)+s.values[i];
    }
    return row;
  });
}

// The trailing week's tokens by region, from every model OpenRouter served (not only the top 9).
export function regionShares(snapshot:Snapshot|null|undefined):{region:Region;tokens:number;share:number}[]{
  if(!snapshot?.total)return [];
  const by=new Map<Region,number>();
  for(const l of snapshot.labs)by.set(l.region,(by.get(l.region)??0)+l.tokens);
  return [...by.entries()].map(([region,tokens])=>({region,tokens,share:tokens/snapshot.total})).sort((a,b)=>b.tokens-a.tokens);
}

// What the companies report (Epoch AI's usage records): each company, product and measure with its points, the latest
// against the one before.
export const USAGE_METRICS=["Weekly active users","Monthly active users","Daily active users","Daily tokens","Daily messages"];
export type Reported={key:string;company:string;metric:string;definition:string;unit:string;points:{date:string;value:number;url:string}[];
  latest:{date:string;value:number;url:string};previous:{date:string;value:number}|null;change:number|null};
export function reportedUsage(rows:EconCompany[]):Reported[]{
  const by=new Map<string,EconCompany[]>();
  for(const r of rows)if(USAGE_METRICS.includes(r.metric)){const k=`${r.company}|${r.metric}|${r.definition}`;by.set(k,[...(by.get(k)??[]),r]);}
  return [...by.entries()].map(([key,rs])=>{
    const points=rs.sort((a,b)=>a.date.localeCompare(b.date)).map(r=>({date:r.date,value:r.value,url:r.url})),latest=points.at(-1)!,prev=points.at(-2)??null;
    return {key,company:rs[0].company,metric:rs[0].metric,definition:rs[0].definition,unit:rs[0].unit,points,latest,
      previous:prev&&{date:prev.date,value:prev.value},change:prev&&prev.value?latest.value/prev.value-1:null};
  }).sort((a,b)=>USAGE_METRICS.indexOf(a.metric)-USAGE_METRICS.indexOf(b.metric)||b.latest.value-a.latest.value);
}

// Token counts the way people say them: 188T, 4.6B.
export function tokens(n:number|null|undefined,digits=1){
  if(n==null||!Number.isFinite(n))return "—";
  const a=Math.abs(n);
  return a>=1e15?`${(n/1e15).toFixed(digits)}Q`:a>=1e12?`${(n/1e12).toFixed(digits)}T`:a>=1e9?`${(n/1e9).toFixed(digits)}B`:a>=1e6?`${(n/1e6).toFixed(digits)}M`:a>=1e3?`${(n/1e3).toFixed(digits)}K`:`${Math.round(n)}`;
}

// Business adoption (Census BTOS, Ramp): a share series' latest point against the one a year earlier, or its first when the
// series is shorter, in percentage points.
export type Shift={latest:{date:string;value:number};base:{date:string;value:number};pp:number;yearAgo:boolean};
export function shift(s:Series|undefined):Shift|null{
  if(!s?.dates.length)return null;
  const i=s.dates.length-1,target=addDays(s.dates[i],-365);
  let j=-1;for(let k=0;k<i;k++)if(s.dates[k]<=target)j=k;
  const b=j<0?0:j;if(b===i)return null;
  return {latest:{date:s.dates[i],value:s.values[i]},base:{date:s.dates[b],value:s.values[b]},pp:s.values[i]-s.values[b],yearAgo:j>=0};
}
// The Census sectors, latest share using AI and expecting to, with each one's change since the start of its series.
export type SectorRow={code:string;name:string;use:number;expect:number|null;since:Shift|null};
export function sectorRows(series:Record<string,Series>,names:Record<string,string>):SectorRow[]{
  return Object.entries(names).flatMap(([code,name])=>{
    const use=series[`census:ai-use:${code.toLowerCase()}`],expect=series[`census:ai-expect:${code.toLowerCase()}`];
    return use?.values.length?[{code,name,use:use.values.at(-1)!,expect:expect?.values.at(-1)??null,since:shift(use)}]:[];
  }).sort((a,b)=>b.use-a.use);
}

// AI milestones (lib/milestones/): how strong each entry's evidence is, the table's filters, and where each sits on the
// timeline. Strength: peer-reviewed above independently checked above a preprint above the company's own claim, a randomized
// design half a step up within each; a withdrawn result drops to the bottom.
const BASE={"peer-reviewed":{label:"Peer-reviewed",rank:4},independent:{label:"Independently checked",rank:3},preprint:{label:"Preprint",rank:2},company:{label:"Company claim",rank:1}};
export function strength(m:Pick<Milestone,"evidence"|"randomized"|"status">):{label:string;rank:number}{
  const b=BASE[m.evidence];
  return {label:b.label,rank:m.status==="withdrawn"?0:b.rank+(m.randomized?0.5:0)};
}
export const EVIDENCE_PICKS={all:"Any evidence",reviewed:"Peer-reviewed",randomized:"Randomized",independent:"Independently checked",claims:"Company claims",
  contested:"Disputed, withdrawn or unconfirmed"} as const;
export type EvidencePick=keyof typeof EVIDENCE_PICKS;
export type MilestoneFilter={kind:Kind|"all";domain:Domain|"all";evidence:EvidencePick;q:string};
export const ALL_MILESTONES:MilestoneFilter={kind:"all",domain:"all",evidence:"all",q:""};
const picks:Record<EvidencePick,(m:Milestone)=>boolean>={all:()=>true,reviewed:m=>m.evidence==="peer-reviewed",randomized:m=>m.randomized,
  independent:m=>m.evidence==="independent",claims:m=>m.evidence==="company",contested:m=>["disputed","withdrawn","unconfirmed"].includes(m.status)};
// Every word of the search must appear somewhere in the entry (headline, what was measured, who, domain, venue, figure).
export function filterMilestones(rows:Milestone[],f:MilestoneFilter):Milestone[]{
  const words=f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(m=>(f.kind==="all"||m.kind===f.kind)&&(f.domain==="all"||m.domain===f.domain)&&picks[f.evidence](m)&&
    words.every(w=>[m.headline,m.measured,m.who,m.domain,m.source.venue,m.figure].join(" ").toLowerCase().includes(w)));
}
// Each value's count, largest first (A–Z among ties).
export function countBy<K extends "kind"|"domain">(rows:Milestone[],key:K):{value:Milestone[K];count:number}[]{
  const by=new Map<Milestone[K],number>();
  for(const m of rows)by.set(m[key],(by.get(m[key])??0)+1);
  return [...by.entries()].map(([value,count])=>({value,count})).sort((a,b)=>b.count-a.count||String(a.value).localeCompare(String(b.value)));
}
// The timeline: one lane per kind, in date order. Entries closer than gapDays in a lane move to the next free row above or
// below it (0, then +offset, then −offset), so dots don't hide one another; a lane's rows are reused once the gap has passed.
export type TimelinePoint={t:number;y:number;m:Milestone};
export function timelinePoints(rows:Milestone[],gapDays=45,offset=0.28):TimelinePoint[]{
  const last=new Map<string,number>(),slots=[0,offset,-offset];
  return [...rows].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(m=>{
    const t=Date.parse(m.date+"T00:00:00Z"),lane=KINDS.indexOf(m.kind);
    const slot=slots.find(s=>{const prev=last.get(`${lane}:${s}`);return prev===undefined||t-prev>=gapDays*864e5;})??0;
    last.set(`${lane}:${slot}`,t);
    return {t,y:lane+slot,m};
  });
}
// The list in a line: how many entries of each kind, how many peer-reviewed and randomized, how many contested.
export function milestoneSummary(rows:Milestone[]){
  const dates=rows.map(m=>m.date).sort();
  return {count:rows.length,first:dates[0]??null,last:dates.at(-1)??null,kinds:countBy(rows,"kind"),reviewed:rows.filter(m=>m.evidence==="peer-reviewed").length,
    randomized:rows.filter(m=>m.randomized).length,claims:rows.filter(m=>m.evidence==="company").length,contested:rows.filter(picks.contested).length};
}
