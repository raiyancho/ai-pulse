import { BUILDING, EIA_IDS, STATUS_NAMES, type BuiltCell, type PlannedCell, type SlipCell, type Status } from "./eia";
import { ISOS, QUEUE_FILES, STAGES, STAGE_NAMES, queueSeriesId, type Iso, type QueueCell, type QueueStats } from "./queues";
import { FUEL_NAMES, STATES, sum, type Fuel } from "./fuels";
import type { Seed } from "./seed";
import type { Deal, Hurdle, MakerMetric } from "./types";
import type { Build, Line } from "../tracker/us-model";
import type { Series } from "../series";
import { dayName } from "../format";

// The Power page, from the stored EIA and ISO series and the curated seed: spreadsheet-style builds (the same table as the
// US compute page's), the state table, the chart rows and the findings. GW throughout unless a line says otherwise. Pure.
export type EiaData={edition:string;url:string;planned:PlannedCell[];built:BuiltCell[];slip:{from:string;fromUrl:string|null;cells:SlipCell[]}|null};
export type QueueData={iso:Iso;asOf:string;url:string;region:string;stats:QueueStats;cells:QueueCell[];history:{date:string;mw:number}[];
  byFuel:{month:string;gw:Record<string,number>}[];loads:{mw:number;n:number}|null;report:string|null};
export type PowerView={now:string;eia:EiaData|null;queues:QueueData[];seed:Seed;fetched:{eia:string|null;queues:string|null}};

export function readStored(series:Record<string,Series>):{eia:EiaData|null;queues:QueueData[]}{
  const p=series[EIA_IDS.planned],b=series[EIA_IDS.built],s=series[EIA_IDS.slip];
  const eia:EiaData|null=p&&b?{edition:String(p.meta?.edition),url:String(p.meta?.url),planned:p.meta?.cells as PlannedCell[],built:b.meta?.cells as BuiltCell[],
    slip:s&&s.meta?.edition===p.meta?.edition?{from:String(s.meta?.from),fromUrl:(s.meta?.fromUrl as string|null)??null,cells:s.meta?.cells as SlipCell[]}:null}:null;
  const queues=ISOS.flatMap(iso=>{
    const q=series[queueSeriesId(iso)];if(!q?.meta)return [];
    const m=q.meta;
    return [{iso,asOf:String(m.asOf),url:String(m.url??QUEUE_FILES[iso].page),region:QUEUE_FILES[iso].region,stats:m.stats as QueueStats,cells:m.cells as QueueCell[],
      history:q.dates.map((date,i)=>({date,mw:q.values[i]})),byFuel:(m.byFuel as QueueData["byFuel"])??[],loads:(m.loads as QueueData["loads"])??null,report:(m.report as string)??null}];
  });
  return {eia,queues};
}

// The columns the builds use: the fuels that matter for the question (coal for its retirements), the rest as Other.
export const COLS=["solar","storage","wind","gas","nuclear","coal","other"] as const;
export type Col=typeof COLS[number];
export const COL_NAMES:Record<Col,string>={solar:"Solar",storage:"Storage",wind:"Wind",gas:"Gas",nuclear:"Nuclear",coal:"Coal",other:"Other"};
export const colOf=(f:Fuel):Col=>(COLS as readonly string[]).includes(f)?f as Col:"other";
const gw=(mw:number)=>mw/1000;
// One value per column plus the total, from cells filtered by `keep`.
function byCol<T extends {fuel:Fuel;mw:number}>(cells:T[],keep:(c:T)=>boolean):number[]{
  const v=COLS.map(col=>gw(sum(cells.filter(c=>keep(c)&&colOf(c.fuel)===col).map(c=>c.mw))));
  return [...v,sum(v)];
}
const MONTH_NAMES=["January","February","March","April","May","June","July","August","September","October","November","December"];
export const monthLabel=(d:string)=>`${MONTH_NAMES[Number(d.slice(5,7))-1]} ${d.slice(0,4)}`;
const shortMonth=(d:string)=>`${MONTH_NAMES[Number(d.slice(5,7))-1].slice(0,3)} ${d.slice(0,4)}`;
const line=(ref:string,label:string,cells:(number|null)[],o:Partial<Line>={}):Line=>({ref,label,unit:"GW",kind:"data",op:"",formula:"",cells,digits:1,...o});
const head=(label:string,n:number,texts?:string[]):Line=>({ref:"",label,unit:"",kind:"head",op:"",formula:"",cells:Array(n).fill(null),digits:0,...(texts?{texts}:{})});
const ratio=(a:number[],b:number[])=>a.map((x,i)=>b[i]>0?x/b[i]:null);

// Build P: EIA's list of planned generators, by stage and by year; what was built and retired; and, against the list a year
// earlier, what became of the generators due by now.
export function pipelineBuild(e:EiaData):Build{
  const n=COLS.length+1,year=Number(e.edition.slice(0,4)),month=Number(e.edition.slice(5,7)),columns=[...COLS.map(c=>({label:COL_NAMES[c],sub:"GW"})),{label:"Total",sub:"GW"}];
  const status=(ss:Status[])=>byCol(e.planned,c=>ss.includes(c.status as Status)),other=byCol(e.planned,c=>!c.status||c.status==="OT");
  const stages:[string,string,Status[]][]=[["P1",STATUS_NAMES.P,["P"]],["P2",STATUS_NAMES.L,["L"]],["P3",STATUS_NAMES.T,["T"]],["P4","Under construction",["U","V"]],["P5",STATUS_NAMES.TS,["TS"]]];
  const total=byCol(e.planned,()=>true),building=status(BUILDING);
  const years=[...new Set(e.planned.map(c=>c.year))].sort(),last=year+4;
  const yearLines=[...years.filter(y=>y<=last).map((y,i)=>line(`Y${i+1}`,y===year?`Planned to start in the rest of ${y}`:y<year?`Planned for ${y} (overdue)`:`Planned to start in ${y}`,byCol(e.planned,c=>c.year===y))),
    ...(years.some(y=>y>last)?[line(`Y${years.filter(y=>y<=last).length+1}`,`Planned to start after ${last}`,byCol(e.planned,c=>c.year>last))]:[])];
  const added=(y:number)=>byCol(e.built,c=>c.kind==="added"&&c.year===y),retired=(y:number)=>byCol(e.built,c=>c.kind==="retired"&&c.year===y);
  const retiring=byCol(e.built,c=>c.kind==="retiring"&&c.year<=year+3);
  const lines:Line[]=[
    head(`Planned generators by stage, ${monthLabel(e.edition)}`,n),
    ...stages.map(([ref,label,ss],i)=>line(ref,label,status(ss),{op:i?"+":""})),
    ...(other[n-1]>0?[line("P6","Other or not stated",other)]:[]),
    line("P","Planned generators",total,{kind:"total",op:"=",formula:other[n-1]>0?"Σ P1…P6":"Σ P1…P5"}),
    line("","Memo: being built or built (P4 + P5) as a share of P",ratio(building,total),{kind:"memo",unit:"%",percent:true,digits:0,formula:"(P4 + P5) ÷ P"}),
    line("","Memo: approvals pending (P2) as a share of P",ratio(status(["L"]),total),{kind:"memo",unit:"%",percent:true,digits:0,formula:"P2 ÷ P"}),
    head("The same generators by the year they plan to start",n),
    ...yearLines,
    line("Y","Planned generators",total,{kind:"total",op:"=",formula:`Σ Y1…Y${yearLines.length} = P`}),
    head("Built and retired",n),
    line("B1",`Added in ${year-1}`,added(year-1)),
    line("B2",`Added in ${year}, January to ${MONTH_NAMES[month-1]}`,added(year)),
    line("R1",`Retired in ${year-1}`,retired(year-1)),
    line("R2",`Retired in ${year}, January to ${MONTH_NAMES[month-1]}`,retired(year)),
    line("R3",`Planned retirements, ${year} to ${year+3}`,retiring,{formula:"operating units' planned dates"}),
    line("","Memo: net added in "+(year-1),added(year-1).map((v,i)=>v-retired(year-1)[i]),{kind:"memo",formula:"B1 − R1"}),
  ];
  const notes=[`Nameplate capacity of every generator of 1 MW or more on EIA's ${monthLabel(e.edition)} Form 860M; batteries count their power (MW), not their energy (MWh). Nameplate is not firm capacity: solar and wind deliver a fraction of it at peak.`,
    "Stages are as developers report them to EIA each month. P2 is the clearest sign of permitting and approvals holding a project up; P1 projects have not started them."];
  if(e.slip){
    const s=e.slip.cells,due=(o:SlipCell["outcome"][])=>byCol(s,c=>c.due&&o.includes(c.outcome)),later=(o:SlipCell["outcome"][])=>byCol(s,c=>!c.due&&o.includes(c.outcome));
    const all=due(["online","late","slipped","same","canceled","dropped"]),onTime=due(["online"]);
    const avg=COLS.map(col=>{const x=s.filter(c=>c.due&&(c.outcome==="late"||c.outcome==="slipped")&&colOf(c.fuel)===col);const k=sum(x.map(c=>c.n));return k?sum(x.map(c=>c.months))/k:null;});
    const xs=s.filter(c=>c.due&&(c.outcome==="late"||c.outcome==="slipped")),k=sum(xs.map(c=>c.n));
    const laterAll=later(["online","late","slipped","same","canceled","dropped"]);
    lines.push(
      head(`A year on: the ${monthLabel(e.slip.from)} list's generators due by ${monthLabel(e.edition)}`,n),
      line("S1",`Due to start by ${shortMonth(e.edition)}`,all,{formula:`${shortMonth(e.slip.from)} list`}),
      line("S2","Came online on time",onTime),
      line("S3","Came online, but later than planned",due(["late"]),{op:"+"}),
      line("S4","Still planned, pushed to a later date",due(["slipped"]),{op:"+"}),
      line("S5","Still planned, same date (due this month)",due(["same"]),{op:"+"}),
      line("S6","Canceled or postponed indefinitely",due(["canceled"]),{op:"+"}),
      line("S7","No longer on the list",due(["dropped"]),{op:"+"}),
      line("S","Came online on time, as a share of S1",ratio(onTime,all),{kind:"result",unit:"%",percent:true,digits:0,op:"=",formula:"S2 ÷ S1"}),
      line("","Memo: average delay, late or pushed back",[...avg,k?sum(xs.map(c=>c.months))/k:null],{kind:"memo",unit:"months",formula:"per generator"}),
      head(`The rest of the ${monthLabel(e.slip.from)} list (due after ${shortMonth(e.edition)})`,n),
      line("T1","Planned to start later",laterAll),
      line("T2","Pushed to a later date since",later(["slipped"])),
      line("T3","Canceled or postponed indefinitely",later(["canceled"])),
      line("","Memo: pushed later as a share of T1",ratio(later(["slipped"]),laterAll),{kind:"memo",unit:"%",percent:true,digits:0,formula:"T2 ÷ T1"}),
    );
    notes.push(`Each generator on EIA's ${monthLabel(e.slip.from)} list is matched by plant and generator ID with the ${monthLabel(e.edition)} list: running (on time, or later than the month it planned), still planned (for a later month, or the same one), canceled, or gone (renumbered or withdrawn without notice).`);
  }
  return {columns,lines,notes};
}

// Build Q: the five ISO queues side by side, as GW waiting by fuel and stage, with how long it has waited.
export function queueBuild(qs:QueueData[]):Build|null{
  if(!qs.length)return null;
  const columns=[...qs.map(q=>({label:q.iso,sub:shortMonth(q.asOf)})),{label:"Five ISOs",sub:"total"}];
  const withTotal=(f:(q:QueueData)=>number)=>{const v=qs.map(f);return [...v,sum(v)];};
  const fuelOf=(q:QueueData,f:(fu:Fuel)=>boolean)=>gw(sum(q.cells.filter(c=>f(c.fuel)).map(c=>c.mw)));
  const FUEL_ROWS:[string,(f:Fuel)=>boolean][]=[["Solar",f=>f==="solar"],["Storage",f=>f==="storage"],["Wind",f=>f==="wind"],["Hybrid (several fuels)",f=>f==="hybrid"],
    ["Gas",f=>f==="gas"],["Nuclear",f=>f==="nuclear"],["Other",f=>["coal","hydro","other"].includes(f)],["Fuel not yet disclosed",f=>f==="unknown"]];
  const total=withTotal(q=>gw(q.stats.mw));
  const shown=FUEL_ROWS.filter(([,f])=>qs.some(q=>fuelOf(q,f)>0));
  const median=qs.map(q=>q.stats.medianYears);
  const lines:Line[]=[
    head("Waiting to connect, by fuel",columns.length),
    ...shown.map(([label,f],i)=>line(`Q${i+1}`,label,withTotal(q=>fuelOf(q,f)),{op:i?"+":""})),
    line("Q","Waiting to connect",total,{kind:"total",op:"=",formula:`Σ Q1…Q${shown.length}`}),
    head("By stage",columns.length),
    ...STAGES.map((s,i)=>line(`G${i+1}`,STAGE_NAMES[s],withTotal(q=>gw(sum(q.cells.filter(c=>c.stage===s).map(c=>c.mw)))))),
    line("","Memo: agreement signed or building, as a share of Q",ratio(withTotal(q=>gw(sum(q.cells.filter(c=>c.stage!=="study").map(c=>c.mw)))),total),{kind:"memo",unit:"%",percent:true,digits:0,formula:"(G2 + G3) ÷ Q"}),
    head("How long it waits",columns.length),
    line("W1","Median time since the request",[...median,null],{unit:"years",formula:"projects with a request date"}),
    line("W2","Waiting five years or more",withTotal(q=>gw(q.stats.over5.mw))),
    line("W3","Past the date it expected to run, still waiting",withTotal(q=>gw(q.stats.overdue.mw))),
    line("W4","Now expects a later date than it asked for",[...qs.map(q=>q.stats.slipped?gw(q.stats.slipped.mw):null),null],{formula:"CAISO keeps both dates"}),
    line("","Memo: median delay against the date asked for",[...qs.map(q=>q.stats.slipped?.medianMonths??null),null],{kind:"memo",unit:"months",digits:0}),
    line("W5","New date since the ISO's last report",[...qs.map(q=>q.stats.changed?gw(q.stats.changed.mw):null),null],{formula:"ERCOT flags changes"}),
    head("Large loads asking to connect (data centers and others)",columns.length),
    line("L1","Large-load requests in the ISO's own queue file",[...qs.map(q=>q.loads?gw(q.loads.mw):null),null],{formula:"NYISO lists them"}),
  ];
  return {columns,lines,notes:["MW as each ISO counts it (net to the grid or summer capacity); a hybrid's components are not split. In study: not yet through the ISO's studies; agreement signed: an interconnection agreement executed; under construction: as the ISO reports it (MISO, NYISO, ERCOT)."]};
}

// Build L: LBNL's national picture, the active queue at each year's end, split by when it entered, then by type.
export function lbnlBuild(l:Seed["lbnl"]):Build|null{
  const years=[...new Set(l.history.map(h=>h.year))].sort();if(!years.length)return null;
  const at=(y:number,t:string)=>l.history.find(h=>h.year===y&&h.type===t)?.gw??null,has=(t:string)=>years.some(y=>at(y,t)!=null);
  const TYPES:[string,string][]=[["solar","Solar"],["storage","Storage"],["wind","Wind"],["gas","Gas"],["nuclear","Nuclear"],["other","Other"]];
  const shown=TYPES.filter(([t])=>has(t)),split=has("earlier")&&has("new");
  const lines:Line[]=[head(`Active in queues at the end of each year (${l.edition})`,years.length),
    ...(split?[line("N1","Entered queues in an earlier year",years.map(y=>at(y,"earlier")),{digits:0}),line("N2","Entered queues in the year shown",years.map(y=>at(y,"new")),{digits:0,op:"+"})]:[]),
    line("N","All generation and storage",years.map(y=>at(y,"total")),{kind:"total",digits:0,op:split?"=":"",formula:split?"N1 + N2, as LBNL states it":"as LBNL states it"}),
    ...(shown.length?[head("By type, where LBNL gives it (a hybrid's parts in their own types)",years.length),...shown.map(([t,label],i)=>line(`T${i+1}`,label,years.map(y=>at(y,t)),{digits:t==="nuclear"?1:0}))]:[]),
    line("","Memo: change on the year before",years.map((y,i)=>{const a=at(y,"total"),b=i?at(years[i-1],"total"):null;return a!=null&&b?a/b-1:null;}),{kind:"memo",unit:"%",percent:true,digits:0,formula:"N ÷ N before − 1"})];
  return {columns:years.map(y=>({label:String(y),sub:"year end"})),lines,notes:["The types need not add to the total: LBNL counts a hybrid's parts in their own types and gives no figure for its smaller ones."]};
}

// The turbine makers' figures as a build: one line per company and metric that is an amount (GW, units, money) reported for
// two periods or more; lead times, capacity plans, shares and one-off figures are listed apart (makerStatements). Columns
// by calendar quarter (a fiscal quarter sits under the calendar quarter it ends in), the latest eight; a quarter's latest
// publication wins.
const AMOUNTS=["GW","units","$B","€B","¥B"];
const metricKey=(r:MakerMetric)=>`${r.company}|${r.metric}|${r.unit}`;
const seriesKeys=(rows:MakerMetric[])=>{const n=new Map<string,number>();for(const r of rows)if(AMOUNTS.includes(r.unit))n.set(metricKey(r),(n.get(metricKey(r))??0)+1);return new Set([...n].filter(([,k])=>k>1).map(([key])=>key));};
export const makerStatements=(rows:MakerMetric[])=>{const keys=seriesKeys(rows);return rows.filter(r=>!keys.has(metricKey(r))).sort((a,b)=>a.company.localeCompare(b.company)||a.period_end.localeCompare(b.period_end));};
export const calendarQuarter=(d:string)=>`${d.slice(0,4)} Q${Math.ceil(Number(d.slice(5,7))/3)}`;
export function makersBuild(all:MakerMetric[],quarters=8):Build|null{
  const keys=seriesKeys(all),rows=all.filter(r=>keys.has(metricKey(r)));if(!rows.length)return null;
  const cols=[...new Set(rows.map(r=>calendarQuarter(r.period_end)))].sort().slice(-quarters);
  const firsts=[...new Map(rows.map(r=>[metricKey(r),r])).values()],companies=[...new Set(firsts.map(k=>k.company))];
  const lines:Line[]=companies.flatMap(co=>[head(co,cols.length),...firsts.filter(k=>k.company===co).map((k,i)=>{
    const cells=cols.map(c=>{const r=rows.filter(x=>metricKey(x)===metricKey(k)&&calendarQuarter(x.period_end)===c).sort((a,b)=>b.published.localeCompare(a.published))[0];return r?r.value:null;});
    const digits=k.unit==="GW"||k.unit==="units"?(cells.some(v=>v!=null&&v%1!==0)?1:0):1;
    return line(`${co.slice(0,1)}${i+1}`,k.metric,cells,{unit:k.unit,digits});
  })]);
  return {columns:cols.map(c=>({label:c,sub:"calendar"})),lines,notes:[]};
}
// GE Vernova's headline line, and the lines the findings read.
export const GEV_TOTAL="Gas Power backlog + slot reservations",GEV_SHIPPED="Gas turbines shipped/sold",GEV_RATE="Annualized gas turbine production run-rate reached",
  GEV_PLAN="Production capacity target (gas turbines, 2028)",GEV_FURTHEST="Furthest delivery year with slots sold",SE_TOTAL="Gas Services total commitments (backlog + reservations)",MHI_BACKLOG="Large-frame gas turbine contract backlog";
export const latestOf=(rows:MakerMetric[],company:string,metric:string,unit="GW")=>rows.filter(r=>r.company===company&&r.metric===metric&&r.unit===unit).sort((a,b)=>b.period_end.localeCompare(a.period_end)||b.published.localeCompare(a.published))[0]??null;

// One row per state: GW in the open ISO files that cover it (queueFrom: which; a state split with PJM, ISO-NE or a utility
// outside the ISOs shows only its part in these), LBNL's all-queue count where the seed has it, EIA's planned GW by fuel and
// stage, the year-on record, and the regulatory actions on file.
export type StateRow={state:string;name:string;queue:number|null;queueFrom:string;lbnl:number|null;planned:number;byCol:Record<Col,number>;building:number;pending:number;notStarted:number;
  due:number|null;onTime:number|null;slipped:number|null;added:number;pushback:number;enabling:number;mixed:number;latest:Hurdle|null;hurdles:Hurdle[]};
export function stateRows(eia:EiaData|null,qs:QueueData[],l:Seed["lbnl"],hurdles:Hurdle[]):StateRow[]{
  const codes=new Set<string>([...(eia?.planned.map(c=>c.state)??[]),...qs.flatMap(q=>q.cells.map(c=>c.state)),...l.states.map(s=>s.state),...hurdles.map(h=>h.state)].filter(s=>STATES[s]));
  const year=eia?Number(eia.edition.slice(0,4)):0;
  return [...codes].map(st=>{
    const p=eia?.planned.filter(c=>c.state===st)??[],sl=eia?.slip?.cells.filter(c=>c.state===st&&c.due)??null;
    const iso=qs.flatMap(q=>q.cells.filter(c=>c.state===st)),lb=l.states.find(s=>s.state===st);
    const hs=hurdles.filter(h=>h.state===st).sort((a,b)=>b.date.localeCompare(a.date));
    const mw=(xs:{mw:number}[])=>gw(sum(xs.map(x=>x.mw)));
    const due=sl?mw(sl):null;
    return {state:st,name:STATES[st],queue:iso.length?mw(iso):null,queueFrom:[...new Set(qs.filter(q=>q.cells.some(c=>c.state===st)).map(q=>q.iso))].join(", "),lbnl:lb?.gw??null,
      planned:mw(p),byCol:Object.fromEntries(COLS.map(c=>[c,mw(p.filter(x=>colOf(x.fuel)===c))])) as Record<Col,number>,
      building:mw(p.filter(c=>BUILDING.includes(c.status as Status))),pending:mw(p.filter(c=>c.status==="L")),notStarted:mw(p.filter(c=>c.status==="P")),
      due:due||null,onTime:sl&&due?mw(sl.filter(c=>c.outcome==="online"))/due:null,slipped:sl?mw(sl.filter(c=>c.outcome==="late"||c.outcome==="slipped")):null,
      added:eia?mw(eia.built.filter(c=>c.kind==="added"&&c.state===st&&c.year>=year-1)):0,
      pushback:hs.filter(h=>h.stance==="pushback").length,enabling:hs.filter(h=>h.stance==="enabling").length,mixed:hs.filter(h=>h.stance==="mixed").length,latest:hs[0]??null,hurdles:hs};
  }).sort((a,b)=>b.planned-a.planned);
}

// The energy mix by year: what was built (EIA's operating and retired generators by first year) and, from the edition's
// year on, what is planned, GW by column. The edition's own year is split into built so far and planned for the rest.
export type MixRow={year:number;kind:"built"|"planned";gw:Record<Col,number>};
export function mixRows(e:EiaData,from:number):MixRow[]{
  const year=Number(e.edition.slice(0,4)),built=[...new Set(e.built.filter(c=>c.kind==="added").map(c=>c.year))].filter(y=>y>=from&&y<=year).sort();
  const planned=[...new Set(e.planned.map(c=>c.year))].filter(y=>y>=year&&y<=year+4).sort();
  const row=(cells:{fuel:Fuel;mw:number}[]):Record<Col,number>=>Object.fromEntries(COLS.map(c=>[c,gw(sum(cells.filter(x=>colOf(x.fuel)===c).map(x=>x.mw)))])) as Record<Col,number>;
  return [...built.map(y=>({year:y,kind:"built" as const,gw:row(e.built.filter(c=>c.kind==="added"&&c.year===y))})),...planned.map(y=>({year:y,kind:"planned" as const,gw:row(e.planned.filter(c=>c.year===y))}))];
}

// On-site power: each deal's counted MW (a framework's contracted part, a superseded deal: counted once) summed by status
// and by kind of technology; deals without a size are counted, not summed.
export type DealKind="fuel cell"|"gas"|"nuclear";
export const dealKind=(d:Deal):DealKind=>/fuel cell/i.test(d.technology)?"fuel cell":/nuclear/i.test(d.technology)?"nuclear":"gas";
export const countedMw=(d:Deal)=>d.counted_mw??d.mw;
export function dealTotals(deals:Deal[]){
  const order=["Operating","Delivered","Contracted","Ordered","Permitted","Framework","Proposed","Restructured","Rejected"];
  const statuses=[...new Set(deals.map(d=>d.status))].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  const mw=(ds:Deal[])=>sum(ds.map(d=>countedMw(d)??0));
  return statuses.map(status=>{const ds=deals.filter(d=>d.status===status);
    return {status,n:ds.length,unsized:ds.filter(d=>d.mw==null).length,fuelCell:mw(ds.filter(d=>dealKind(d)==="fuel cell")),gas:mw(ds.filter(d=>dealKind(d)==="gas")),nuclear:mw(ds.filter(d=>dealKind(d)==="nuclear")),total:mw(ds)};});
}

export const fuelName=(f:Fuel)=>FUEL_NAMES[f];

// What the numbers say, as sentences built from them (the page's first box). Each finding is left out when its data is.
export type Finding={label:string;detail:string};
type LoadStudy={publisher:string;year:number;kind:string;metric:string;unit:string;low:number;high:number|null;coverage?:string};
const f1=(x:number)=>x>=100?Math.round(x).toLocaleString("en-US"):x.toFixed(x>=10?0:1);
const pc=(x:number)=>`${Math.round(x*100)}%`;
export function findings(v:PowerView,studies:LoadStudy[]=[]):Finding[]{
  const out:Finding[]=[],e=v.eia,qs=v.queues,l=v.seed.lbnl;
  const lbTotal=l.history.filter(h=>h.type==="total").sort((a,b)=>b.year-a.year)[0];
  const median=l.stats.find(s=>/median/i.test(s.label)&&/operation/i.test(s.label)),built=l.stats.find(s=>s.id==="lbnl-completion-capacity");
  if(qs.length||lbTotal){
    const waiting=gw(sum(qs.map(q=>q.stats.mw))),year=e?Number(e.edition.slice(0,4))-1:null,added=e&&year?gw(sum(e.built.filter(c=>c.kind==="added"&&c.year===year).map(c=>c.mw))):null;
    out.push({label:"Asks to connect, against what gets built",detail:[qs.length?`${f1(waiting)} GW of generation and storage is waiting in the ${qs.length} ISO queues that publish open files (${qs.map(q=>q.iso).join(", ")})`:"",
      lbTotal?`LBNL counted ${f1(lbTotal.gw)} GW in every US queue at the end of ${lbTotal.year}`:"",added!=null?`the whole country added ${f1(added)} GW in ${year}`:"",
      built?`of the capacity that asked to connect in 2000–2020, ${built.value}% had reached operation by the end of ${l.through.slice(0,4)} (LBNL)`:""].filter(Boolean).join("; ")+"."});
  }
  if(e){
    const p=e.planned,t=gw(sum(p.map(c=>c.mw))),part=(f:(c:PlannedCell)=>boolean)=>gw(sum(p.filter(f).map(c=>c.mw)));
    const sunny=part(c=>c.fuel==="solar"||c.fuel==="storage"),gas=part(c=>c.fuel==="gas"),cc=part(c=>c.gas==="cc"),nuc=part(c=>c.fuel==="nuclear"),gasBuilding=part(c=>c.fuel==="gas"&&BUILDING.includes(c.status as Status));
    out.push({label:sunny/t>0.5?"What is planned is mostly solar and batteries":"What is planned",detail:`EIA's ${monthLabel(e.edition)} list holds ${f1(t)} GW of planned generators: solar and storage ${pc(sunny/t)}, gas ${f1(gas)} GW (${pc(gas/t)}; ${f1(cc)} GW of it combined cycle, ${f1(gasBuilding)} GW being built), nuclear ${f1(nuc)} GW.`});
    if(e.slip){
      const s=e.slip.cells.filter(c=>c.due),due=gw(sum(s.map(c=>c.mw))),k=(o:SlipCell["outcome"])=>gw(sum(s.filter(c=>c.outcome===o).map(c=>c.mw)));
      const late=s.filter(c=>c.outcome==="slipped"),n=sum(late.map(c=>c.n)),months=n?sum(late.map(c=>c.months))/n:0;
      out.push({label:k("online")/due<0.5?"Most planned capacity arrives late":"Most planned capacity arrives on time",detail:`Of the ${f1(due)} GW that EIA's ${monthLabel(e.slip.from)} list had starting by ${monthLabel(e.edition)}, ${pc(k("online")/due)} came online on time and ${pc(k("late")/due)} late; ${f1(k("slipped"))} GW is still waiting, pushed back ${months.toFixed(0)} months on average, and ${f1(k("canceled")+k("dropped"))} GW was canceled or dropped.`});
    }
    const pending=new Map<string,number>();for(const c of p.filter(c=>c.status==="L"))pending.set(c.state,(pending.get(c.state)??0)+c.mw);
    const top=[...pending].sort((a,b)=>b[1]-a[1]).slice(0,3);
    if(top.length)out.push({label:"Waiting on approvals",detail:`${f1(part(c=>c.status==="L"))} GW of planned generators (${pc(part(c=>c.status==="L")/t)}) is waiting on regulatory approvals, the most in ${top.map(([st,mw])=>`${STATES[st]??st} (${f1(gw(mw))} GW)`).join(", ")}; another ${f1(part(c=>c.status==="P"))} GW has not started them.`});
  }
  if(qs.length||median){
    const old=gw(sum(qs.map(q=>q.stats.over5.mw))),ca=qs.find(q=>q.stats.slipped);
    out.push({label:"Queues take years",detail:[median?`Projects built recently took a median of ${median.value} ${median.unit} from asking to connect to running (LBNL)`:"",
      qs.length?`${f1(old)} GW in the open ISO queues has waited five years or more`:"",ca?.stats.slipped?`in ${ca.iso}'s file (its clusters up to 2021) ${pc(ca.stats.slipped.n/Math.max(1,ca.stats.slipped.of))} of projects now expect a later date than they asked for, a median ${ca.stats.slipped.medianMonths} months later`:""].filter(Boolean).join("; ")+"."});
  }
  const growth=studies.filter(s=>s.kind==="Projection"&&s.metric==="Load growth"&&s.unit==="GW"&&s.year===2030&&(s.coverage??"All data centers")==="All data centers");
  if(e&&growth.length){
    const year=Number(e.edition.slice(0,4)),firm=e.planned.filter(c=>(c.fuel==="gas"||c.fuel==="nuclear")&&c.year<=2030),firmGw=gw(sum(firm.map(c=>c.mw))),firmBuilding=gw(sum(firm.filter(c=>BUILDING.includes(c.status as Status)).map(c=>c.mw)));
    const lo=Math.min(...growth.map(s=>s.low)),hi=Math.max(...growth.map(s=>s.high??s.low));
    out.push({label:"Against the demand forecasts",detail:`The national studies on the US compute page expect data centers to add ${f1(lo)}–${f1(hi)} GW of load by 2030 (${growth.map(s=>s.publisher).join(", ")}). EIA's list holds ${f1(firmGw)} GW of gas and nuclear planned to start from ${year} to 2030, ${f1(firmBuilding)} GW of it being built; solar and wind add energy, but only part of their nameplate counts toward peak demand.`});
  }
  const mk=v.seed.makers,gev=latestOf(mk,"GE Vernova",GEV_TOTAL);
  if(gev){
    const first=mk.filter(m=>m.company==="GE Vernova"&&m.metric===GEV_TOTAL).sort((a,b)=>a.period_end.localeCompare(b.period_end))[0];
    const shipped=mk.filter(m=>m.company==="GE Vernova"&&m.metric===GEV_SHIPPED&&m.unit==="GW"&&m.period_end<=gev.period_end).sort((a,b)=>b.period_end.localeCompare(a.period_end)).slice(0,4);
    const rate=latestOf(mk,"GE Vernova",GEV_RATE,"GW/yr"),plan=latestOf(mk,"GE Vernova",GEV_PLAN,"GW/yr"),out_=latestOf(mk,"GE Vernova",GEV_FURTHEST,"year");
    const se=latestOf(mk,"Siemens Energy",SE_TOTAL),mhi=latestOf(mk,"Mitsubishi Heavy Industries",MHI_BACKLOG);
    out.push({label:"Gas turbines are booked years ahead",detail:[`GE Vernova had ${f1(gev.value)} GW of gas-power backlog and slot reservations at ${gev.period}${first&&first.id!==gev.id?`, up from ${f1(first.value)} GW at ${first.period}`:""}`,
      shipped.length===4?`it shipped ${f1(sum(shipped.map(m=>m.value)))} GW in the four quarters to then`:"",rate?`says it reached a ${f1(rate.value)} GW-a-year production rate in ${rate.period}${plan?` (${f1(plan.value)} GW a year planned for 2028)`:""}`:"",
      out_?`and has sold slots for ${out_.value} delivery`:""].filter(Boolean).join("; ")+`.${se?` Siemens Energy: ${f1(se.value)} GW of commitments (${se.period}).`:""}${mhi?` Mitsubishi Heavy: ${f1(mhi.value)} GW of large-frame backlog (${mhi.period}).`:""}`});
  }
  const pb=v.seed.hurdles.filter(h=>h.stance==="pushback"&&h.state!=="US"),states=[...new Set(pb.map(h=>h.state))];
  if(pb.length){const latest=[...pb].sort((a,b)=>b.date.localeCompare(a.date))[0];out.push({label:"Pushback on file",detail:`${pb.length} pushback actions in ${states.length} states are on file (moratoria and permit holds, data-center taxes and repealed incentives, up-front payments for grid upgrades, denials); the latest: ${latest.title} (${STATES[latest.state]}, ${dayName(latest.date)}).`});}
  const deals=v.seed.onsite.deals,t=dealTotals(deals),all=sum(t.map(x=>x.total));
  if(all>0){const fc=sum(t.map(x=>x.fuelCell)),gas=sum(t.map(x=>x.gas)),running=sum(t.filter(x=>x.status==="Operating"||x.status==="Delivered").map(x=>x.total)),framework=sum(t.filter(x=>x.status==="Framework").map(x=>x.total));
    out.push({label:running/all<0.25?"On-site power is mostly still on paper":"On-site power",detail:`${f1(gw(all))} GW of on-site power for data centers is on file, each deal counted once: ${f1(gw(fc))} GW of fuel cells and ${f1(gw(gas))} GW of gas turbines and engines. ${f1(gw(running))} GW of it is running; ${f1(gw(framework))} GW is framework agreements (options, not orders), and equipment orders may supply the same projects as the power deals.`});}
  return out;
}
