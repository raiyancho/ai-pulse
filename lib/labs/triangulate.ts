import { addDays, sameDayMonthsBack } from "../series";
import { SECONDARY, canonicalOutlet, normalTitle } from "./claims";
import { LABS, OWN_BASIS, basisOf, type Basis, type Claim, type Confidence, type LabId, type Point, type Source } from "./types";

// Confidence and the headline triangulation (pure). A figure is confirmed by a company or CEO statement (or filing), or by
// three distinct origins; two origins make it likely; one is a single source. Distinct means independent: outlets repeating
// one report (CNBC "according to The Information") share its origin, the same headline under several outlets (syndication)
// counts once, and secondary coverage (aggregators, unnamed "reportedly") counts only when nothing else is behind a figure.
export function independent(origins:string[]){
  const named=new Set(origins.filter(o=>o!==SECONDARY));
  return named.size||(origins.length?1:0);
}
export const originCount=(sources:Pick<Source,"origin">[])=>independent(sources.map(s=>s.origin));
const grade=(company:boolean,n:number):Confidence=>company||n>=3?"confirmed":n===2?"likely":"single";
export const confidence=(sources:Pick<Source,"origin"|"attribution">[])=>grade(sources.some(s=>s.attribution==="company"),originCount(sources));

// Same figure: within 7% (headlines round: "$19B", "nearly $20B").
export const sameFigure=(a:number,b:number)=>Math.abs(a-b)/Math.max(a,b)<=0.07;
const days=(a:string,b:string)=>Math.abs(Date.parse(a)-Date.parse(b))/86400_000;
type Comparable=Pick<Point,"lab"|"metric"|"value"|"asOf"|"period"|"projects">;
// Two readings of one figure: same lab and metric, about the same value, and the same moment (run-rates within `window`
// days), period (revenue) or target year (projections).
export function sameReading(a:Comparable,b:Comparable,window=31){
  if(a.lab!==b.lab||a.metric!==b.metric||!sameFigure(a.value,b.value))return false;
  if(a.metric==="run-rate")return days(a.asOf,b.asOf)<=window;
  if(a.metric==="revenue")return a.period===b.period;
  return a.projects===b.projects&&a.asOf.slice(0,4)===b.asOf.slice(0,4);
}

// Independent origins among a cluster's headlines: claims join when they share an origin or a headline. Each group is named
// by its best claim (a company statement, then a named original reporter, then the first outlet).
export function origins(claims:Claim[]):{name:string;claims:Claim[]}[]{
  const parent=claims.map((_,i)=>i),find=(i:number):number=>parent[i]===i?i:(parent[i]=find(parent[i]));
  const byKey=new Map<string,number>();
  claims.forEach((c,i)=>{for(const key of [`o:${c.origin}`,`t:${normalTitle(c.title)}`]){const j=byKey.get(key);if(j===undefined)byKey.set(key,i);else parent[find(i)]=find(j);}});
  const groups=new Map<number,Claim[]>();
  claims.forEach((c,i)=>{const r=find(i);groups.set(r,[...(groups.get(r)??[]),c]);});
  return [...groups.values()].map(g=>{
    const best=g.find(c=>c.attribution==="company")??g.find(c=>c.origin!==SECONDARY)??g[0];
    return {name:best.origin,claims:g};
  });
}

export type Cluster={id:string;lab:LabId;metric:Claim["metric"];projects:Claim["projects"];period:string|null;value:number;qualifier:Claim["qualifier"];
  asOf:string;asOfText:string;claims:Claim[];origins:string[];confidence:Confidence;match:string|null;first:string;last:string};

// Headlines grouped into figures. Claims are taken oldest first; each joins the first group it reads the same as (against
// the group's first claim), else starts one. match: the history point the figure already is, if any.
export function clusterClaims(claims:Claim[],points:Point[]):Cluster[]{
  const groups:Claim[][]=[];
  for(const c of [...claims].sort((a,b)=>a.published.localeCompare(b.published)||a.id.localeCompare(b.id))){
    const g=groups.find(g=>sameReading(g[0],c));
    if(g)g.push(c);else groups.push([c]);
  }
  return groups.map(g=>{
    const o=origins(g),values=g.map(c=>c.value).sort((a,b)=>a-b),value=values[Math.floor((values.length-1)/2)];
    const first=g[0],conf=grade(g.some(c=>c.attribution==="company"),independent(o.map(x=>x.name)));
    const reading={lab:first.lab,metric:first.metric,value,asOf:first.asOf,period:first.period,projects:first.projects};
    // The point it repeats: a current one before a superseded one, then the closest value.
    const match=points.filter(p=>sameReading(p,reading,45)).sort((a,b)=>Number(!!a.superseded)-Number(!!b.superseded)||Math.abs(a.value-value)-Math.abs(b.value-value))[0]?.id??null;
    return {id:`${first.lab}-${first.metric}-${first.id}`,...reading,qualifier:first.qualifier,asOfText:first.asOfText,claims:g,
      origins:o.map(x=>x.name),confidence:conf,match,first:first.published,last:g.at(-1)!.published};
  });
}

// Where a claim came from: an Epoch AI record (epoch:), the compute tracker's daily run (run:), or a headline.
const viaOf=(c:Pick<Claim,"id">)=>c.id.startsWith("epoch:")?"epoch" as const:c.id.startsWith("run:")?"run" as const:"scan" as const;
const sourceOf=(c:Claim,origin=c.origin):Source=>({outlet:canonicalOutlet(c.outlet),url:c.url,date:c.published.slice(0,10),title:c.title,origin,attribution:c.attribution,via:viaOf(c)});
const MAX_SCAN_SOURCES=6;
// The history after a scan: a confirmed figure not yet in it becomes a point (one source per origin, on the basis a claim
// states, if any); headlines, Epoch records and run findings repeating a point already there add their origin to it when it
// is a new one (so a single-source point can become likely or confirmed), up to six per point.
export function promote(clusters:Cluster[],points:Point[],now:Date):{points:Point[];added:string[];changed:string[]}{
  const out=new Map(points.map(p=>[p.id,p])),added:string[]=[],changed:string[]=[];
  for(const c of clusters){
    // One headline per independent origin, the one that names it (a group can hold a syndicated copy of the same title).
    const o=origins(c.claims).filter(x=>x.name!==SECONDARY).map(x=>sourceOf(x.claims.find(k=>k.attribution==="company")??x.claims.find(k=>k.origin===x.name)??x.claims[0],x.name));
    if(c.match){
      const p=out.get(c.match)!,known=new Set(p.sources.map(s=>s.origin)),scanned=p.sources.filter(s=>s.via).length;
      const fresh=o.filter(k=>!known.has(k.origin)&&!p.sources.some(s=>s.url===k.url)).slice(0,Math.max(0,MAX_SCAN_SOURCES-scanned));
      if(fresh.length){out.set(p.id,{...p,sources:[...p.sources,...fresh]});changed.push(p.id);}
      continue;
    }
    if(c.confidence!=="confirmed")continue;
    const id=`scan-${c.lab}-${c.metric}-${c.asOf}-${Math.round(c.value/1e7)}`;
    if(out.has(id))continue;
    out.set(id,{id,lab:c.lab,metric:c.metric,value:c.value,qualifier:c.qualifier,asOf:c.asOf,period:c.period,projects:c.projects,
      reported:c.first.slice(0,10),sources:o.slice(0,MAX_SCAN_SOURCES),basis:c.claims.find(k=>k.basis)?.basis??null,
      note:c.claims.every(k=>viaOf(k)==="epoch")?"From Epoch AI's records.":c.claims.every(k=>viaOf(k)==="run")?"From the compute tracker's daily run.":`From headlines (${c.asOfText}).`,added:now.toISOString()});
    added.push(id);
  }
  return {points:[...out.values()],added,changed};
}

// Figures still waiting for corroboration: not confirmed, not already in the history, and seen in the last 60 days. conflict:
// a confirmed run-rate within 45 days that says otherwise (OpenAI "nears $70B" against the confirmed $50B a week later).
export function pending(clusters:Cluster[],points:Point[],now:Date):(Cluster&{conflict:string|null})[]{
  const since=addDays(now.toISOString().slice(0,10),-60);
  const confirmed=points.filter(p=>p.metric==="run-rate"&&!p.superseded&&basisOf(p)===OWN_BASIS[p.lab]&&confidence(p.sources)==="confirmed");
  return clusters.filter(c=>!c.match&&c.confidence!=="confirmed"&&c.last.slice(0,10)>=since).sort((a,b)=>b.last.localeCompare(a.last))
    .map(c=>({...c,conflict:c.metric==="run-rate"?confirmed.find(p=>p.lab===c.lab&&days(p.asOf,c.asOf)<=45&&!sameFigure(p.value,c.value))?.id??null:null}));
}

// A lab's run-rate points on its own basis that still stand (not superseded).
const ownRunRates=<P extends Point>(points:P[],lab:LabId)=>points.filter(p=>p.lab===lab&&p.metric==="run-rate"&&!p.superseded&&basisOf(p)===OWN_BASIS[lab]);
// A lab's run-rate on a day, from its run-rate points on its own basis (single-source ones left out): exact on a point's day,
// otherwise interpolated between the points either side on a log scale (growth is roughly exponential). Null outside the
// history.
export function runRateOn<P extends Point>(points:P[],lab:LabId,day:string){
  const rr=ownRunRates(points,lab).filter(p=>confidence(p.sources)!=="single").sort((a,b)=>a.asOf.localeCompare(b.asOf));
  const after=rr.find(p=>p.asOf>=day),before=[...rr].reverse().find(p=>p.asOf<=day);
  if(!after||!before)return null;
  if(after.asOf===day)return {value:after.value,from:after,to:after};
  const t=(Date.parse(day)-Date.parse(before.asOf))/(Date.parse(after.asOf)-Date.parse(before.asOf));
  return {value:Math.exp(Math.log(before.value)+t*(Math.log(after.value)-Math.log(before.value))),from:before,to:after};
}
// Each lab's headline, on its own basis: its latest confirmed run-rate, against the run-rate 6 and 12 months before that
// day; and the latest run-rate of any confidence when it is newer.
export function labSummary<P extends Point>(points:P[],lab:LabId){
  const rr=ownRunRates(points,lab).sort((a,b)=>a.asOf.localeCompare(b.asOf)||a.value-b.value);
  const latest=[...rr].reverse().find(p=>confidence(p.sources)==="confirmed")??null,newest=rr.at(-1)??null;
  const back=(months:number)=>{
    if(!latest)return null;
    const day=sameDayMonthsBack(latest.asOf,months),then=runRateOn(points,lab,day);
    return then?{day,...then,growth:latest.value/then.value-1}:null;
  };
  return {lab,name:LABS[lab].name,latest,newer:newest&&latest&&newest.asOf>latest.asOf?newest:null,back6:back(6),back12:back(12)};
}

// A lab's run-rate on one basis, for the compute tracker's revenue per GW: its latest confirmed figure on that basis, or,
// when none is confirmed, its latest of any confidence (marked so on the page); with the newest figure when that is newer
// and unconfirmed. Null when nothing was reported on that basis.
export function runRateOnBasis<P extends Point>(points:P[],lab:LabId,basis:Basis){
  const rr=points.filter(p=>p.lab===lab&&p.metric==="run-rate"&&!p.superseded&&basisOf(p)===basis).sort((a,b)=>a.asOf.localeCompare(b.asOf)||a.value-b.value);
  const used=[...rr].reverse().find(p=>confidence(p.sources)==="confirmed")??rr.at(-1)??null,newest=rr.at(-1)??null;
  return used?{point:used,confidence:confidence(used.sources),newer:newest&&newest.asOf>used.asOf?newest:null}:null;
}
