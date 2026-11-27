import type { CapexQuarter } from "../capex";
import { CHINESE_DESIGNERS, param, shiftQuarter, type Param } from "./national";
import type { EconChip, EconDcAll, UsParam } from "./types";

// The US compute page as a model you can follow line by line, like a spreadsheet build: every line has a reference (A, B,
// C1…), a unit, and the formula that makes it from the lines above. Build A turns Epoch AI's accelerator shipments into US AI
// IT and facility power; Build B turns the hyperscalers' capex into capacity added; Build C lists the sites behind the tracked
// floor. A scenario (low, base, high) takes every assumption at its low, central or high end, each in the direction that
// lowers or raises the result. The numbers agree with lib/tracker/national.ts (the summary metrics and the chart), which the
// tests check. Pure functions only.

export const SCENARIOS=["low","base","high"] as const;
export type Scenario=typeof SCENARIOS[number];
// An assumption's value in a scenario; up: whether a higher value gives a higher result (a longer lag or a dearer GW does not).
export const pick=(p:Param,s:Scenario,up=true)=>s==="base"?p.value:(s==="high")===up?p.high:p.low;

// Facility power over IT power (cooling and power losses). Not yet a us_params row; this default stands in until one is
// added: hyperscale fleets report about 1.1 (Google), the industry average runs about 1.5–1.6 (Uptime Institute's surveys),
// and new liquid-cooled AI halls sit near the low end.
export const PUE_DEFAULT:UsParam={id:"pue",label:"Facility power over IT power (PUE)",value:1.3,low:1.1,high:1.5,unit:"× IT power",
  rationale:"Cooling and power-conversion losses on top of the IT load. Hyperscale fleets report about 1.1 (Google's fleet average); the industry average runs about 1.5–1.6 (Uptime Institute's annual surveys); new liquid-cooled AI halls sit near the low end.",
  source:"Assumption",url:"https://www.google.com/about/datacenters/efficiency/"};
export const withDefaults=(params:UsParam[])=>params.some(p=>p.id==="pue")?params:[...params,PUE_DEFAULT];

export type Kind="head"|"data"|"input"|"calc"|"total"|"result"|"memo";
// ref: the line's letter; op: how it joins the line above (+ × ÷ − =), shown before the label; formula: how it is made, in
// terms of other refs; cells: one per column (null where it does not apply); texts: a heading line's per-column labels.
export type Line={ref:string;label:string;unit:string;kind:Kind;op:""|"+"|"×"|"÷"|"−"|"=";formula:string;cells:(number|null)[];digits:number;percent?:boolean;texts?:string[]};
export type Build={columns:{label:string;sub:string}[];lines:Line[];notes:string[]};

const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
const DESIGNER_NAMES:Record<string,string>={Nvidia:"Nvidia GPUs",Google:"Google TPUs",AMD:"AMD Instinct",Amazon:"Amazon Trainium"};
const dayLabel=(d:string)=>new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const QUARTER_NAMES=["Q1","Q2","Q3","Q4"];

// A chip row's rated power (W): its own, else its H100-equivalents at the shipments' average watts per H100e.
function powerOf(rows:EconChip[]){
  const rated=rows.filter(c=>c.tdp_w&&c.h100e),wPerH100e=sum(rated.map(c=>c.tdp_w!))/(sum(rated.map(c=>c.h100e!))||1);
  return (c:EconChip)=>c.tdp_w??(c.h100e??0)*wPerH100e;
}

// Build A: accelerators shipped → US AI power. Columns are calendar years: shipments within the year, and what is running at
// its end (the last column at the quarter after the latest shipments, as on the chart). Chips from Chinese designers stay in
// China and rows Epoch marks incomplete are left out (both shown as memo lines), as in national.ts.
export function shipmentsBuild(chips:EconChip[],paramsIn:UsParam[],scenario:Scenario,floorAt?:(date:string)=>number|null):Build|null{
  const params=withDefaults(paramsIn),kept=chips.filter(c=>!c.incomplete&&!CHINESE_DESIGNERS.includes(c.designer));
  if(!kept.length)return null;
  const power=powerOf(kept),quarters=[...new Set(kept.map(c=>c.quarter_end))].sort(),lastQ=quarters.at(-1)!,asOf=shiftQuarter(lastQ,1);
  const years=[...new Set(quarters.map(q=>q.slice(0,4)))];
  const designers=[...new Set(kept.map(c=>c.designer))].map(d=>({d,gw:sum(kept.filter(c=>c.designer===d).map(power))})).sort((a,b)=>b.gw-a.gw).map(x=>x.d);
  const inYear=(rows:EconChip[],y:string)=>rows.filter(c=>c.quarter_end.slice(0,4)===y);
  const lastMonth=Number(lastQ.slice(5,7)),partial=lastMonth<12;
  const columns=years.map((y,i)=>({label:y,sub:i===years.length-1&&partial?`${QUARTER_NAMES[0]}–${QUARTER_NAMES[lastMonth/3-1]} shipped`:"Jan–Dec"}));
  const ends=years.map((y,i)=>i===years.length-1?asOf:`${y}-12-31`);
  const lag=Math.round(pick(param(params,"energize_lag"),scenario,false)),ov=pick(param(params,"it_overhead"),scenario),sh=pick(param(params,"us_share"),scenario),pue=pick(param(params,"pue"),scenario);
  const cumTo=(date:string)=>sum(kept.filter(c=>c.quarter_end<=date).map(power))/1e9;
  const units=designers.map(d=>years.map(y=>sum(inYear(kept,y).filter(c=>c.designer===d).map(c=>c.units??0))/1e3));
  const gw=designers.map(d=>years.map(y=>sum(inYear(kept,y).filter(c=>c.designer===d).map(power))/1e9));
  const unitsTotal=years.map((_,i)=>sum(units.map(u=>u[i]))),gwTotal=years.map((_,i)=>sum(gw.map(g=>g[i])));
  const watts=(g:number,u:number)=>u>0?g*1e9/(u*1e3):null;
  const china=years.map(y=>sum(inYear(chips.filter(c=>CHINESE_DESIGNERS.includes(c.designer)),y).map(c=>c.units??0))/1e3);
  const incomplete=chips.filter(c=>c.incomplete&&!CHINESE_DESIGNERS.includes(c.designer)),incompleteUnits=years.map(y=>sum(inYear(incomplete,y).map(c=>c.units??0))/1e3);
  const cum=ends.map(cumTo),running=ends.map(e=>cumTo(shiftQuarter(e,-lag))),pending=cum.map((c,i)=>c-running[i]);
  const world=running.map(r=>r*ov),us=world.map(w=>w*sh),facility=us.map(u=>u*pue),added=us.map((u,i)=>i?u-us[i-1]:null);
  const floor=floorAt?ends.map(e=>floorAt(e)):null;
  const n=designers.length,refs=(p:string)=>designers.map((_,i)=>`${p}${i+1}`),range=(p:string)=>n>1?`${p}1…${p}${n}`:`${p}1`;
  const lines:Line[]=[
    {ref:"",label:"Accelerators shipped (Epoch AI chip sales)",unit:"",kind:"head",op:"",formula:"",cells:years.map(()=>null),digits:0},
    ...designers.map((d,i):Line=>({ref:refs("A")[i],label:DESIGNER_NAMES[d]??d,unit:"thousand",kind:"data",op:"",formula:"Epoch AI",cells:units[i],digits:0})),
    {ref:"A",label:"Accelerators shipped",unit:"thousand",kind:"total",op:"=",formula:`Σ ${range("A")}`,cells:unitsTotal,digits:0},
    {ref:"",label:"Memo: Chinese designers' accelerators, left out (stay in China)",unit:"thousand",kind:"memo",op:"",formula:"Epoch AI",cells:china,digits:0},
    ...(sum(incompleteUnits)>0?[{ref:"",label:"Memo: rows Epoch marks incomplete, left out",unit:"thousand",kind:"memo" as const,op:"" as const,formula:"Epoch AI",cells:incompleteUnits,digits:0}]:[]),
    {ref:"",label:"Rated power per accelerator",unit:"",kind:"head",op:"",formula:"",cells:years.map(()=>null),digits:0},
    ...designers.map((d,i):Line=>({ref:refs("B")[i],label:DESIGNER_NAMES[d]??d,unit:"W",kind:"data",op:"×",formula:`C${i+1} ÷ A${i+1}`,cells:years.map((_,j)=>watts(gw[i][j],units[i][j])),digits:0})),
    {ref:"B",label:"Weighted average",unit:"W",kind:"calc",op:"",formula:"C ÷ A",cells:years.map((_,j)=>watts(gwTotal[j],unitsTotal[j])),digits:0},
    {ref:"",label:"Accelerator power shipped",unit:"",kind:"head",op:"",formula:"",cells:years.map(()=>null),digits:0},
    ...designers.map((d,i):Line=>({ref:refs("C")[i],label:DESIGNER_NAMES[d]??d,unit:"GW",kind:"calc",op:"=",formula:`A${i+1} × B${i+1}`,cells:gw[i],digits:2})),
    {ref:"C",label:"Accelerator power shipped",unit:"GW",kind:"total",op:"=",formula:`Σ ${range("C")}`,cells:gwTotal,digits:2},
    {ref:"",label:"Running at the end of the period",unit:"",kind:"head",op:"",formula:"",cells:years.map(()=>null),digits:0,texts:ends.map(dayLabel)},
    {ref:"D",label:"Accelerator power shipped since 2022",unit:"GW",kind:"calc",op:"",formula:"Σ C to date",cells:cum,digits:2},
    {ref:"E",label:`Shipped in the last ${lag} quarter${lag===1?"":"s"}, not yet running`,unit:"GW",kind:"calc",op:"−",formula:`energizing lag ${lag} q`,cells:pending,digits:2},
    {ref:"F",label:"Accelerator power running",unit:"GW",kind:"calc",op:"=",formula:"D − E",cells:running,digits:2},
    {ref:"G",label:"Server overhead (CPUs, memory, networking)",unit:"× chip power",kind:"input",op:"×",formula:"assumption",cells:years.map(()=>ov),digits:2},
    {ref:"H",label:"AI IT power running, worldwide (ex-China)",unit:"GW",kind:"calc",op:"=",formula:"F × G",cells:world,digits:2},
    {ref:"I",label:"US share of accelerators",unit:"%",kind:"input",op:"×",formula:"assumption",cells:years.map(()=>sh),digits:0,percent:true},
    {ref:"J",label:"US AI IT power",unit:"GW",kind:"result",op:"=",formula:"H × I",cells:us,digits:2},
    {ref:"K",label:"PUE (cooling and power losses)",unit:"× IT power",kind:"input",op:"×",formula:"assumption",cells:years.map(()=>pue),digits:2},
    {ref:"L",label:"US AI facility power",unit:"GW",kind:"total",op:"=",formula:"J × K",cells:facility,digits:2},
    {ref:"M",label:"Memo: US AI IT power added in the period",unit:"GW",kind:"memo",op:"",formula:"J − J before",cells:added,digits:2},
    ...(floor?[{ref:"N",label:"Memo: tracked floor, Epoch AI's US sites",unit:"GW",kind:"memo" as const,op:"" as const,formula:"Build C",cells:floor,digits:2},
      {ref:"O",label:"Memo: tracked sites as a share of J",unit:"%",kind:"memo" as const,op:"" as const,formula:"N ÷ J",cells:floor.map((f,i)=>f!=null&&us[i]>0?f/us[i]:null),digits:0,percent:true}]:[]),
  ];
  const notes=[`Rated power is each chip's thermal design power as Epoch AI lists it${chips.some(c=>c.tdp_w==null)?" (a row without one is valued at the shipments' average watts per H100-equivalent)":""}; B is implied, C ÷ A.`,
    `Nothing is retired: almost every accelerator shipped since 2022 is under four years old. Chips shipped before 2022 are not in Epoch's data, a small understatement.`,
    `The last column runs to ${dayLabel(asOf)}, the quarter after the latest shipments (${dayLabel(lastQ)}).`];
  return {columns,lines,notes};
}

// US AI IT power along the shipments path at a quarter end, in a scenario (Build A's line J at any date).
export function usItAt(chips:EconChip[],paramsIn:UsParam[],scenario:Scenario){
  const params=withDefaults(paramsIn),kept=chips.filter(c=>!c.incomplete&&!CHINESE_DESIGNERS.includes(c.designer)),power=powerOf(kept);
  const lag=Math.round(pick(param(params,"energize_lag"),scenario,false)),ov=pick(param(params,"it_overhead"),scenario),sh=pick(param(params,"us_share"),scenario);
  return (end:string)=>sum(kept.filter(c=>c.quarter_end<=shiftQuarter(end,-lag)).map(power))/1e9*ov*sh;
}
// "2026Q3" → its quarter end, "2026-09-30".
export const quarterEnd=(q:string)=>shiftQuarter(`${q.slice(0,4)}-${String(Number(q.slice(5))*3).padStart(2,"0")}-01`,0);

// Build B: the hyperscalers' capex → AI capacity added, over the latest four complete calendar quarters (the same capex as the
// Compute & capex page), beside what Build A says the US added over the same quarters.
const TICKERS:[string,string][]=[["MSFT","Microsoft"],["GOOGL","Alphabet"],["AMZN","Amazon"],["META","Meta"],["ORCL","Oracle"]];
export function spendBuild(capex:CapexQuarter[],paramsIn:UsParam[],scenario:Scenario,chips:EconChip[]):Build|null{
  const params=withDefaults(paramsIn),done=capex.filter(c=>c.complete).slice(-4);if(done.length<4)return null;
  const share=pick(param(params,"capex_us_ai_share"),scenario),cost=pick(param(params,"capex_per_gw"),scenario,false);
  const col=(f:(c:CapexQuarter)=>number)=>[...done.map(f),sum(done.map(f))];
  const byCo=TICKERS.map(([t,name])=>({name,cells:col(c=>(c.byCompany[t]??0)/1e9)})),total=col(c=>c.total/1e9);
  const usAi=total.map(t=>t*share),gw=usAi.map(u=>u/cost);
  const it=usItAt(chips,params,scenario),ends=done.map(c=>quarterEnd(c.quarter));
  const shipped=[...ends.map(e=>it(e)-it(shiftQuarter(e,-1))),it(ends.at(-1)!)-it(shiftQuarter(ends.at(-1)!,-4))];
  const columns=[...done.map(c=>({label:`Q${c.quarter.slice(5)} ${c.quarter.slice(0,4)}`,sub:"calendar quarter"})),{label:"Last 4 quarters",sub:"total"}];
  const lines:Line[]=[
    {ref:"",label:"Capital expenditure (cash spent on property and equipment, from filings)",unit:"",kind:"head",op:"",formula:"",cells:columns.map(()=>null),digits:0},
    ...byCo.map((c,i):Line=>({ref:`P${i+1}`,label:c.name,unit:"$B",kind:"data",op:"",formula:"10-Q / 10-K",cells:c.cells,digits:1})),
    {ref:"P",label:"Five hyperscalers' capex",unit:"$B",kind:"total",op:"=",formula:"Σ P1…P5",cells:total,digits:1},
    {ref:"Q",label:"Share buying US AI capacity",unit:"%",kind:"input",op:"×",formula:"assumption",cells:columns.map(()=>share),digits:0,percent:true},
    {ref:"R",label:"US AI capex",unit:"$B",kind:"calc",op:"=",formula:"P × Q",cells:usAi,digits:1},
    {ref:"S",label:"All-in cost per GW of AI capacity",unit:"$B per GW",kind:"input",op:"÷",formula:"assumption",cells:columns.map(()=>cost),digits:0},
    {ref:"T",label:"AI capacity added",unit:"GW",kind:"result",op:"=",formula:"R ÷ S",cells:gw,digits:2},
    {ref:"U",label:"Memo: Build A, US AI IT power added (line J)",unit:"GW",kind:"memo",op:"",formula:"Build A",cells:shipped,digits:2},
    {ref:"V",label:"Memo: capex ÷ shipments",unit:"×",kind:"memo",op:"",formula:"T ÷ U",cells:gw.map((g,i)=>shipped[i]>0?g/shipped[i]:null),digits:2},
  ];
  return {columns,lines,notes:["Capex buys buildings, land and power ahead of the chips, and these five are not every buyer (neoclouds, labs and sovereigns are not in it), so quarter by quarter T and U need not match; over a year they should be within half again of each other."]};
}

// Build C: the sites behind the tracked floor, largest first: the top `top` US sites by IT power now, the rest summed.
export type Site={rank:number;site:string;owner:string;users:string;mw:number};
export function trackedBuild(all:EconDcAll[],top=15):{sites:Site[];rest:{count:number;mw:number};total:{count:number;mw:number}}{
  const us=all.filter(s=>s.country==="United States").sort((a,b)=>b.current_mw-a.current_mw);
  const sites=us.slice(0,top).map((s,i)=>({rank:i+1,site:s.site,owner:s.owner,users:s.users,mw:s.current_mw})),rest=us.slice(top);
  return {sites,rest:{count:rest.length,mw:sum(rest.map(s=>s.current_mw))},total:{count:us.length,mw:sum(us.map(s=>s.current_mw))}};
}

// The summary: where each method lands in each scenario, side by side.
export type SummaryRow={label:string;measures:string;cells:Record<Scenario,number|null>;kind:"data"|"result"|"memo";note:string};
export function modelSummary(chips:EconChip[],paramsIn:UsParam[],capex:CapexQuarter[],floor:number,floorAdded:number|null):{asOf:string|null;rows:SummaryRow[]}{
  const builds=Object.fromEntries(SCENARIOS.map(s=>[s,{a:shipmentsBuild(chips,paramsIn,s),b:spendBuild(capex,paramsIn,s,chips)}])) as Record<Scenario,{a:Build|null;b:Build|null}>;
  const last=(b:Build|null,ref:string)=>{const l=b?.lines.find(x=>x.ref===ref);return l?l.cells.at(-1)??null:null;};
  const by=(f:(s:Scenario)=>number|null)=>Object.fromEntries(SCENARIOS.map(s=>[s,f(s)])) as Record<Scenario,number|null>;
  const it=by(s=>last(builds[s].a,"J"));
  const rows:SummaryRow[]=[
    {label:"Tracked sites (Epoch AI)",measures:"IT power at the largest US sites: a floor",cells:by(()=>floor),kind:"data",note:"Build C"},
    {label:"Shipments build",measures:"US AI IT power running",cells:it,kind:"data",note:"Build A, line J"},
    {label:"Best estimate",measures:"US AI IT power: the shipments build, never below the floor",cells:by(s=>it[s]==null?floor:Math.max(floor,it[s]!)),kind:"result",note:"max(A·J, C)"},
    {label:"…as facility power",measures:"With cooling and power losses (× PUE)",cells:by(s=>last(builds[s].a,"L")),kind:"data",note:"Build A, line L"},
    {label:"Added in a year: shipments",measures:"US AI IT power added over the last four quarters",cells:by(s=>last(builds[s].b,"U")),kind:"memo",note:"Build B, line U"},
    {label:"Added in a year: capex",measures:"AI capacity the five hyperscalers' capex buys",cells:by(s=>last(builds[s].b,"T")),kind:"memo",note:"Build B, line T"},
    {label:"Added in a year: tracked sites",measures:"Growth at Epoch's US sites, last 12 months",cells:by(()=>floorAdded),kind:"memo",note:"Epoch AI"},
  ];
  const asOf=builds.base.a?.lines.find(l=>l.kind==="head"&&l.texts)?.texts?.at(-1)??null;
  return {asOf,rows};
}
