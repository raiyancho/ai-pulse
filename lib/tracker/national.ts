import type { CapexQuarter } from "../capex";
import type { EconChip, EconDcAll, EconDcUsStep, UsDisclosure, UsParam, UsStudy } from "./types";

// The US compute page: how much AI data-center IT power runs in the US, estimated several independent ways, then compared.
// Bottom-up, Epoch AI's tracked US sites (a floor: it tracks the largest sites only). Supply chain, every AI accelerator
// shipped since 2022 (Epoch's chip sales, Chinese designers aside), turned into IT power and a US share. Spend, the
// hyperscalers' capex turned into capacity added. The hyperscalers' own GW figures and the national studies sit beside them
// as checks and context. Every assumption is a us_params row with its range and source. Pure functions only.
export type Range={low:number;mid:number;high:number};
const r2=(x:number)=>Math.round(x*100)/100;
const range=(low:number,mid:number,high:number):Range=>({low:r2(low),mid:r2(mid),high:r2(high)});
// Chip designers whose accelerators stay in China.
export const CHINESE_DESIGNERS=["Huawei","Cambricon","Hygon","Moore Threads","Biren","Iluvatar","MetaX","Enflame"];

export type Param={value:number;low:number;high:number};
const DEFAULTS:Record<string,Param>={it_overhead:{value:1.65,low:1.4,high:1.9},us_share:{value:0.7,low:0.6,high:0.84},energize_lag:{value:1,low:0,high:2},
  capex_per_gw:{value:55,low:45,high:70},capex_us_ai_share:{value:0.6,low:0.45,high:0.75}};
// An assumption by id, from the us_params rows (the built-in default when the row is missing).
export function param(params:UsParam[],id:keyof typeof DEFAULTS|string):Param{
  const p=params.find(x=>x.id===id);
  return p?{value:p.value,low:p.low,high:p.high}:DEFAULTS[id]??{value:0,low:0,high:0};
}

// Quarter ends as YYYY-MM-DD, moved by whole quarters.
export function shiftQuarter(end:string,quarters:number){
  const y=Number(end.slice(0,4)),m=Number(end.slice(5,7))+quarters*3,d=new Date(Date.UTC(y,m,0));
  return d.toISOString().slice(0,10);
}
const day=(d:string)=>new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const quarterLabel=(q:string)=>`Q${q.slice(5)} ${q.slice(0,4)}`;
const quarterEndOf=(day:string)=>shiftQuarter(`${day.slice(0,4)}-${String(Math.ceil(Number(day.slice(5,7))/3)*3).padStart(2,"0")}-01`,0);

// Accelerator power shipped each quarter (the chips' rated power, GW), Chinese designers and rows Epoch flags incomplete
// left out; a row without a rated power is valued at the shipments' median watts per H100-equivalent.
export function chipPowerByQuarter(chips:EconChip[]):{quarter_end:string;gw:number}[]{
  const rows=chips.filter(c=>!c.incomplete&&!CHINESE_DESIGNERS.includes(c.designer));
  const rated=rows.filter(c=>c.tdp_w&&c.h100e),wPerH100e=rated.reduce((a,c)=>a+c.tdp_w!,0)/(rated.reduce((a,c)=>a+c.h100e!,0)||1);
  const by=new Map<string,number>();
  for(const c of rows)by.set(c.quarter_end,(by.get(c.quarter_end)??0)+(c.tdp_w??(c.h100e??0)*wPerH100e));
  return [...by.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([quarter_end,w])=>({quarter_end,gw:w/1e9}));
}

// US AI IT power running at each quarter end: the accelerator power shipped up to `lag` quarters earlier (cumulative since
// 2022; none retired yet), times the server overhead, times the US share. Low pairs the longest lag with the lowest overhead
// and share, high the shortest lag with the highest. The last point is the quarter after the latest complete shipments.
export function chipsPath(chips:EconChip[],params:UsParam[]):({quarter_end:string}&Range)[]{
  const q=chipPowerByQuarter(chips);if(!q.length)return [];
  const ov=param(params,"it_overhead"),sh=param(params,"us_share"),lag=param(params,"energize_lag");
  const cum=(end:string)=>q.filter(x=>x.quarter_end<=end).reduce((a,x)=>a+x.gw,0);
  const ends:string[]=[];for(let e=q[0].quarter_end;e<=shiftQuarter(q.at(-1)!.quarter_end,1);e=shiftQuarter(e,1))ends.push(e);
  return ends.map(e=>({quarter_end:e,...range(cum(shiftQuarter(e,-lag.high))*ov.low*sh.low,cum(shiftQuarter(e,-lag.value))*ov.value*sh.value,cum(shiftQuarter(e,-lag.low))*ov.high*sh.high)}));
}

export type EpochUs={floor:number;sites:number;usShareOfTracked:number;path:{date:string;gw:number}[];projected:{date:string;gw:number}[]};
// Epoch's US sites: the IT power they hold now, as a share of all it tracks; the observed total over time (each site at its
// latest observed entry on each date); and Epoch's own projections at the next year-ends (projected entries included).
export function epochUs(all:EconDcAll[],steps:EconDcUsStep[],today:string):EpochUs{
  const us=all.filter(s=>s.country==="United States"),total=all.reduce((a,s)=>a+s.current_mw,0),floor=us.reduce((a,s)=>a+s.current_mw,0);
  const sites=[...new Set(steps.map(s=>s.site))];
  const at=(date:string,observedOnly:boolean)=>sites.reduce((a,site)=>{
    const last=steps.filter(s=>s.site===site&&s.date<=date&&(!observedOnly||s.status==="Observed")).sort((x,y)=>x.date.localeCompare(y.date)).at(-1);
    return a+(last?.it_mw??0);
  },0)/1000;
  const first=steps.reduce<string|null>((m,s)=>!m||s.date<m?s.date:m,null);
  const path:{date:string;gw:number}[]=[];
  if(first)for(let e=quarterEndOf(first);e<today;e=shiftQuarter(e,1))path.push({date:e,gw:r2(at(e,true))});
  path.push({date:today,gw:r2(floor/1000)});
  const y=Number(today.slice(0,4)),projected=[0,1,2].map(k=>`${y+k}-12-31`).map(date=>({date,gw:r2(at(date,false))}));
  return {floor:r2(floor/1000),sites:us.length,usShareOfTracked:total?floor/total:0,path,projected};
}

// GW added over the 12 months to a date along a path (the path's value then less its value four quarters before).
export function addedOverYear(path:({quarter_end:string}&Range)[]):Range&{to:string}|null{
  const last=path.at(-1),before=last?path.find(p=>p.quarter_end===shiftQuarter(last.quarter_end,-4)):undefined;
  return last&&before?{...range(last.low-before.low,last.mid-before.mid,last.high-before.high),to:last.quarter_end}:null;
}

// Capacity the hyperscalers' capex buys in a year: the latest four complete calendar quarters of capex, times the share
// that buys US AI capacity, divided by the all-in cost per GW.
export function spendAdded(capex:CapexQuarter[],params:UsParam[]):(Range&{capex_b:number;from:string;to:string})|null{
  const done=capex.filter(c=>c.complete).slice(-4);if(done.length<4)return null;
  const usd=done.reduce((a,c)=>a+c.total,0)/1e9,share=param(params,"capex_us_ai_share"),cost=param(params,"capex_per_gw");
  return {...range(usd*share.low/cost.high,usd*share.value/cost.value,usd*share.high/cost.low),capex_b:r2(usd),from:done[0].quarter,to:done.at(-1)!.quarter};
}

// A study's figure as average GW: electricity use (TWh a year) over the hours in a year; GW figures as they are.
export const studyGw=(s:UsStudy)=>({low:s.unit==="TWh"?r2(s.low/8.76):s.low,high:s.high==null?null:s.unit==="TWh"?r2(s.high/8.76):s.high});
export const coverageOf=(s:UsStudy)=>s.coverage??"All data centers";

// A study's published date ("Dec 20, 2024", "Feb 2026", "2026") as YYYY-MM-DD, for ordering editions.
const MONTHS="JanFebMarAprMayJunJulAugSepOctNovDec";
export function publishedDay(p:string){
  const m=p.match(/(?:([A-Z][a-z]{2})[a-z]*\.?\s+)?(?:(\d{1,2}),\s*)?(\d{4})/);if(!m)return "";
  const mo=m[1]&&MONTHS.includes(m[1])?MONTHS.indexOf(m[1])/3+1:1;
  return `${m[3]}-${String(mo).padStart(2,"0")}-${String(m[2]??1).padStart(2,"0")}`;
}
// The newest of each publisher's rows by what they measure (metric and coverage): its latest edition, then its latest year.
function newest(rows:UsStudy[]){
  const key=(s:UsStudy)=>`${s.publisher}|${s.metric}|${coverageOf(s)}`,rank=(s:UsStudy)=>`${publishedDay(s.published)}|${s.year}`,best=new Map<string,string>();
  for(const s of rows)if(rank(s)>(best.get(key(s))??""))best.set(key(s),rank(s));
  return rows.filter(s=>rank(s)===best.get(key(s)));
}
// Where the studies put US data centers now: each publisher's latest actual figure (electricity use when it gives one).
export function latestActuals(studies:UsStudy[]){
  const rows=newest(studies.filter(s=>s.kind==="Actual")),by=new Map<string,UsStudy>();
  for(const s of rows){const k=`${s.publisher}|${coverageOf(s)}`,o=by.get(k);if(!o||s.year>o.year||(s.year===o.year&&s.metric==="Electricity use"&&o.metric!=="Electricity use"))by.set(k,s);}
  return [...by.values()].sort((a,b)=>b.year-a.year||a.publisher.localeCompare(b.publisher));
}

// The studies' projections, grouped by what they measure: electricity use (as average GW) and power demand for all US data
// centers, AI data centers only, and GW added by then (a different quantity, so apart). Only each publisher's newest
// projection counts (its latest edition, its latest year from–to); earlier editions stay in the studies table. Each sits
// beside its publisher's latest actual figure in the same unit and coverage (from the same report when it has one), as a
// multiple of it and the yearly growth that implies. The mid is the study's central case when it names one. from–to
// defaults to 2028–2030, since some studies stop at 2028.
export const PROJECTION_GROUPS=["Electricity use","Power demand","AI only","Load growth"] as const;
export type ProjectionGroup=typeof PROJECTION_GROUPS[number];
export type Projection={study:UsStudy;group:ProjectionGroup;gw:Range;base:{year:number;low:number;high:number|null;multiple:{low:number;high:number};growth:{low:number;high:number}}|null};
export function projections(studies:UsStudy[],from=2028,to=2030):Projection[]{
  const byYear=(a:UsStudy,b:UsStudy)=>a.year-b.year||publishedDay(a.published).localeCompare(publishedDay(b.published));
  return newest(studies.filter(s=>s.kind==="Projection"&&s.year>=from&&s.year<=to)).map(s=>{
    const g=studyGw(s),central=s.central==null?null:s.unit==="TWh"?r2(s.central/8.76):s.central;
    const gw=range(g.low,central??(g.low+(g.high??g.low))/2,g.high??g.low);
    const group:ProjectionGroup=s.metric==="Load growth"?"Load growth":coverageOf(s)==="AI only"?"AI only":s.metric;
    const actuals=s.metric==="Load growth"?[]:studies.filter(a=>a.kind==="Actual"&&a.publisher===s.publisher&&a.unit===s.unit&&a.metric===s.metric&&coverageOf(a)===coverageOf(s)&&a.year<s.year).sort(byYear);
    const b=actuals.filter(a=>a.title===s.title).at(-1)??actuals.at(-1);
    if(!b)return {study:s,group,gw,base:null};
    const mid=(b.low+(b.high??b.low))/2,years=s.year-b.year,multiple={low:r2(s.low/mid),high:r2((s.high??s.low)/mid)};
    return {study:s,group,gw,base:{year:b.year,low:b.low,high:b.high,multiple,growth:{low:Math.pow(multiple.low,1/years)-1,high:Math.pow(multiple.high,1/years)-1}}};
  }).sort((a,b)=>PROJECTION_GROUPS.indexOf(a.group)-PROJECTION_GROUPS.indexOf(b.group)||a.gw.mid-b.gw.mid);
}
// Publishers whose projections all lie beyond `to` (shown in the studies table only).
export const beyond=(studies:UsStudy[],to=2030)=>[...new Set(studies.filter(s=>s.kind==="Projection"&&s.year>to).map(s=>s.publisher))]
  .filter(p=>!studies.some(s=>s.publisher===p&&s.kind==="Projection"&&s.year<=to));
// A group's spread: the lowest low, the highest high and the median of the midpoints.
export function spread(ps:Projection[]):Range|null{
  if(!ps.length)return null;
  const mids=ps.map(p=>p.gw.mid).sort((a,b)=>a-b),m=mids.length>>1;
  return range(Math.min(...ps.map(p=>p.gw.low)),mids.length%2?mids[m]:(mids[m-1]+mids[m])/2,Math.max(...ps.map(p=>p.gw.high)));
}
// GW a year needed to go from `now` (on day `asOf`) to `target` by the end of `year`.
export function pacePerYear(now:number,asOf:string,target:number,year:number){
  const years=(Date.parse(`${year}-12-31T00:00:00Z`)-Date.parse(asOf+"T00:00:00Z"))/(365.25*864e5);
  return years>0?r2((target-now)/years):null;
}

export type Triangulation={asOf:string;epoch:EpochUs;chips:({quarter_end:string}&Range)|null;best:Range;
  added:{chips:(Range&{to:string})|null;epoch:number|null;spend:ReturnType<typeof spendAdded>;disclosed:UsDisclosure[]};checks:{label:string;ok:boolean;detail:string}[]};
// The comparison: running now (the chips estimate, never below the tracked floor), what each method says was added in a
// year, and the checks between them.
export function triangulate(d:{econ_chips:EconChip[];econ_dc_all:EconDcAll[];econ_dc_us_steps:EconDcUsStep[];us_params:UsParam[];us_disclosures:UsDisclosure[]},capex:CapexQuarter[],today:string):Triangulation{
  const epoch=epochUs(d.econ_dc_all,d.econ_dc_us_steps,today),path=chipsPath(d.econ_chips,d.us_params),chips=path.at(-1)??null;
  const floor=epoch.floor,best=chips?range(Math.max(floor,chips.low),Math.max(floor,chips.mid),Math.max(floor,chips.high)):range(floor,floor,floor);
  const yearAgo=epoch.path.filter(p=>p.date<=shiftQuarter(quarterEndOf(today),-4)).at(-1);
  const added={chips:addedOverYear(path),epoch:yearAgo?r2(floor-yearAgo.gw):null,spend:spendAdded(capex,d.us_params),
    disclosed:d.us_disclosures.filter(x=>x.metric==="Added"&&x.gw!=null).sort((a,b)=>b.date.localeCompare(a.date))};
  const checks:Triangulation["checks"]=[];
  if(chips)checks.push({label:"The supply-chain total is above the tracked floor",ok:chips.mid>=floor,
    detail:`${chips.mid} GW from shipments against ${floor} GW at Epoch's ${epoch.sites} US sites; the tracked sites hold ${Math.round(floor/chips.mid*100)}% of it${chips.mid<floor?": the shipments method is too low (check the US share and overhead)":", the rest being smaller sites and cloud regions Epoch does not track"}.`});
  if(added.chips&&added.spend){const ratio=added.chips.mid/added.spend.mid;
    checks.push({label:"Shipments and spend agree on a year's additions",ok:ratio>=0.67&&ratio<=1.5,
      detail:`Shipments say ${added.chips.mid} GW added in the year to ${day(added.chips.to)}; capex says ${added.spend.mid} GW for ${quarterLabel(added.spend.from)}–${quarterLabel(added.spend.to)} (${ratio.toFixed(2)}×). ${ratio>1.5?"Shipments run ahead of the big five's spend: other buyers (neoclouds, labs, sovereigns) or a low cost per GW.":ratio<0.67?"Spend runs ahead of shipments: capex buying buildings and power for later, or a high cost per GW.":"Within half again of each other."}`});}
  if(added.epoch!=null&&added.chips)checks.push({label:"The tracked sites grew no faster than the total",ok:added.epoch<=added.chips.high,
    detail:`Epoch's US sites added ${added.epoch} GW in a year; shipments ${added.chips.low}–${added.chips.high} GW.`});
  return {asOf:chips?.quarter_end??today,epoch,chips,best,added,checks};
}
