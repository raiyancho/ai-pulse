import "./power.css";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { ModelTable, fmt } from "@/components/us-model";
import { useTracker } from "@/hooks/use-tracker";
import { COLS, COL_NAMES, GEV_SHIPPED, GEV_TOTAL, calendarQuarter, dealTotals, findings, latestOf, lbnlBuild, makerStatements, makersBuild, mixRows, monthLabel, pipelineBuild, queueBuild, stateRows, type PowerView, type StateRow } from "@/lib/power/view";
import { FUEL_COLORS, STATES } from "@/lib/power/fuels";
import { BUILDING, type Status } from "@/lib/power/eia";
import { dayName } from "@/lib/format";
import type { Deal, Hurdle, Stance } from "@/lib/power/types";
import type { UsGrid } from "@/lib/tracker/types";

// Power: can the grid keep up with AI data centers? EIA's monthly list of planned generators (with a year-on check of what
// came online), the five ISO queues that publish open files, LBNL's national queue study, the turbine makers' backlogs,
// on-site power deals and the state actions on data centers, as spreadsheet builds and tables (lib/power/view.ts).
const gw=(v:number|null|undefined,d=1)=>v==null||!Number.isFinite(v)?"—":`${fmt(v,d)} GW`;
const pct=(v:number|null|undefined)=>v==null||!Number.isFinite(v)?"—":`${Math.round(v*100)}%`;
// A date, or a month where the source gives only a month.
const when=(d:string)=>d.length===7?monthLabel(`${d}-01`):dayName(d);
const Src=({url,children}:{url:string|null|undefined;children:React.ReactNode})=>url?<a href={url} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>;
const STANCE_NAMES:Record<Stance,string>={pushback:"Pushback",enabling:"Enabling",mixed:"Mixed"};
const StanceTag=({s}:{s:Stance})=><span className={`stance stance-${s}`}>{STANCE_NAMES[s]}</span>;

export function PowerPage({stamp}:{stamp:string|null}){
  const [view,setView]=useState<PowerView|null>(null),[error,setError]=useState("");
  const tracker=useTracker();
  useEffect(()=>{
    let live=true;
    fetch("/api/power",{cache:"no-store",headers:{"X-Pulse-Request":"1"}}).then(async r=>{const d=await r.json() as PowerView&{error?:string};if(!r.ok)throw new Error(d.error||"The request failed.");return d;})
      .then(d=>{if(live)setView(d);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the stored data.");});
    return ()=>{live=false;};
  },[stamp]);
  const studies=tracker.data?.datasets.us_studies,grid=tracker.data?.datasets.us_grid??[];
  const found=useMemo(()=>view?findings(view,studies):[],[view,studies]);
  if(!view)return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Loading the power data…</div>;
  const e=view.eia,qs=view.queues,s=view.seed;
  return <div className="power">
    <p className="lede-text">Can the grid keep up with AI data centers? Three records answer it: EIA&apos;s monthly list of every planned US generator (and what became of last year&apos;s), the interconnection queues where projects wait to connect, and what regulators and the equipment makers are doing. Each figure links to its source.</p>
    {!e&&<div className="note">EIA&apos;s Form 860M isn&apos;t stored yet: it arrives with the next refresh (weekdays from 10:00, or Refresh data above).</div>}
    {!qs.length&&<div className="note">The ISO queue files aren&apos;t stored yet: they arrive with the next refresh (weekdays from 12:00, or Refresh data above).</div>}
    <Headline v={view}/>
    {found.length>0&&<Box title="What the numbers say" note="Each line is computed from the tables below">
      <ul className="box-body writeup power-findings">{found.map(f=><li key={f.label}><strong>{f.label}.</strong> {f.detail}</li>)}</ul>
    </Box>}
    {e&&<Box title="Build P · Planned generators, from permit to power" note={`EIA Form 860M, ${monthLabel(e.edition)} · GW of nameplate capacity by fuel`}>
      <ModelTable build={pipelineBuild(e)} caption="Planned generators by stage, built and retired, and a year-on check"/>
      <div className="box-foot model-notes"><span className="m-key m-key-result">Boxed</span> the share on time · {pipelineBuild(e).notes.join(" ")} <Src url={e.url}>EIA&apos;s workbook</Src>{e.slip?.fromUrl&&<> and <Src url={e.slip.fromUrl}>a year earlier</Src></>}.</div>
    </Box>}
    {e&&<MixBox v={view}/>}
    <QueuesBox v={view}/>
    <LbnlBox v={view}/>
    <FiguresBox v={view} grid={grid}/>
    <StatesBox v={view}/>
    <PushbackBox v={view}/>
    <MakersBox v={view}/>
    <OnsiteBox v={view}/>
    <HurdlesBox rows={s.hurdles}/>
    <HowBox/>
    <SourcesBox v={view}/>
  </div>;
}

function Headline({v}:{v:PowerView}){
  const e=v.eia,qs=v.queues,waiting=qs.reduce((a,q)=>a+q.stats.mw,0)/1000;
  const planned=e?e.planned.reduce((a,c)=>a+c.mw,0)/1000:null,building=e?e.planned.filter(c=>BUILDING.includes(c.status as Status)).reduce((a,c)=>a+c.mw,0)/1000:null,pending=e?e.planned.filter(c=>c.status==="L").reduce((a,c)=>a+c.mw,0)/1000:null;
  const due=e?.slip?.cells.filter(c=>c.due)??[],dueGw=due.reduce((a,c)=>a+c.mw,0)/1000,onTime=due.filter(c=>c.outcome==="online").reduce((a,c)=>a+c.mw,0)/1000;
  const gev=latestOf(v.seed.makers,"GE Vernova",GEV_TOTAL);
  const lb=v.seed.lbnl.history.filter(h=>h.type==="total").sort((a,b)=>b.year-a.year)[0];
  return <div className="metrics four">
    <Metric label={`Waiting in ${qs.length} ISO queues`} value={qs.length?gw(waiting,0):"—"} note={lb?`LBNL, every US queue: ${gw(lb.gw,0)} at end-${lb.year}`:"Generation and storage asking to connect"}/>
    <Metric label="Planned generators (EIA)" value={gw(planned,0)} note={e?`${gw(building,0)} being built; ${gw(pending,0)} awaiting approvals`:"Form 860M not stored yet"}/>
    <Metric label="Came online on time" value={dueGw?pct(onTime/dueGw):"—"} note={e?.slip?`Of ${gw(dueGw,0)} due by ${monthLabel(e.edition)} on the list a year earlier`:"Needs two editions a year apart"}/>
    <Metric label="Gas-turbine backlog (GE Vernova)" value={gev?gw(gev.value,0):"—"} note={gev?`Backlog and slot reservations, ${gev.period}`:"From its earnings materials"}/>
  </div>;
}

// The energy mix by year: built (EIA's operating and retired units by first year) and planned, stacked by fuel.
function MixBox({v}:{v:PowerView}){
  const e=v.eia!,year=Number(e.edition.slice(0,4)),[mode,setMode]=useState<"Built and planned"|"Planned only">("Built and planned");
  const rows=mixRows(e,year-8).filter(r=>mode==="Built and planned"||r.kind==="planned");
  const data=rows.map(r=>({label:`${r.year}${r.kind==="planned"?(r.year===year?" rest":" plan"):""}`,...r.gw}));
  const lines:LineSpec[]=COLS.map(c=>({key:c,name:COL_NAMES[c],color:FUEL_COLORS[c]}));
  return <Box title="The energy mix of new capacity" note="GW added each year, then GW planned to start (EIA Form 860M)" action={<Segmented options={["Built and planned","Planned only"] as const} value={mode} onChange={setMode} label="Years shown"/>}>
    <div className="box-body"><ChartKey lines={lines}/><div className="chart-frame" style={{height:280}}><ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis dataKey="label" interval={0} {...axis}/>
        <YAxis width={40} {...axis}/>
        <Tooltip formatter={(x,name)=>[`${Number(x).toFixed(1)} GW`,COL_NAMES[name as keyof typeof COL_NAMES]??String(name)]} {...tip}/>
        {COLS.map(c=><Bar key={c} dataKey={c} stackId="a" fill={FUEL_COLORS[c]} isAnimationActive={false}/>)}
      </BarChart></ResponsiveContainer></div></div>
    <p className="box-foot">Built: nameplate GW by the year each generator first ran, including units since retired. {year} rest: planned to start between {monthLabel(e.edition)} and December. Planned years are what developers report now; the year-on check in Build P shows how many arrive on time.</p>
  </Box>;
}

function QueuesBox({v}:{v:PowerView}){
  const b=queueBuild(v.queues);if(!b)return null;
  const ercot=v.queues.find(q=>q.iso==="ERCOT"),trend=ercot?.byFuel??[];
  const keys=[...new Set(trend.flatMap(t=>Object.keys(t.gw)))];
  const COLORS:Record<string,string>={"Natural Gas":FUEL_COLORS.gas,Nuclear:FUEL_COLORS.nuclear,Coal:FUEL_COLORS.coal,Wind:FUEL_COLORS.wind,Solar:FUEL_COLORS.solar,Biomass:FUEL_COLORS.other,Battery:FUEL_COLORS.storage,Other:FUEL_COLORS.hydro};
  const lines:LineSpec[]=keys.map(k=>({key:k,name:k,color:COLORS[k]??"var(--muted)"}));
  return <Box title="Build Q · The interconnection queues, side by side" note="The five ISOs that publish their queues as open files, read each weekday">
    <ModelTable build={b} caption="Interconnection queues by ISO"/>
    <div className="box-foot model-notes">{b.notes.join(" ")} {v.queues.map((q,i)=><Fragment key={q.iso}>{i?" · ":"Files: "}<Src url={q.url}>{q.iso}</Src> ({q.region}, {dayName(q.asOf)})</Fragment>)}. CAISO&apos;s public report lists clusters up to 14 (requests through 2021); Cluster 15&apos;s requests are not in it. PJM and ISO-NE need an account to download their queues and the Southeast and most of the West have no ISO: LBNL&apos;s count below covers them.</div>
    {trend.length>1&&<div className="box-body"><h3 className="sub-head">ERCOT: GW under study by fuel, month by month (its GIS report)</h3><ChartKey lines={lines}/>
      <div className="chart-frame" style={{height:220}}><ResponsiveContainer width="100%" height="100%"><LineChart data={trend.map(t=>({date:t.month,...t.gw}))} margin={{top:6,right:8,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis dataKey="date" tickFormatter={d=>String(d).slice(0,7)} minTickGap={40} {...axis}/>
        <YAxis width={40} {...axis}/>
        <Tooltip formatter={(x,name)=>[`${Number(x).toFixed(1)} GW`,String(name)]} labelFormatter={d=>dayName(String(d))} {...tip}/>
        {keys.map(k=><Line key={k} dataKey={k} stroke={COLORS[k]??"var(--muted)"} strokeWidth={2} dot={false} isAnimationActive={false}/>)}
      </LineChart></ResponsiveContainer></div></div>}
  </Box>;
}

function LbnlBox({v}:{v:PowerView}){
  const l=v.seed.lbnl,b=lbnlBuild(l);
  if(!b&&!l.stats.length)return null;
  return <Box title="Build L · Every US queue (LBNL's Queued Up)" note={`${l.edition}, data through ${dayName(l.through)} · GW`}>
    {b&&<ModelTable build={b} caption="Active queue capacity at each year's end"/>}
    {l.stats.length>0&&<div className="table-wrap"><table className="tbl"><thead><tr><th>Measure</th><th className="number">Value</th><th>As LBNL puts it</th></tr></thead><tbody>
      {l.stats.map(x=><tr key={x.id}><td>{x.label}</td><td className="number nowrap"><strong>{fmt(x.value,x.value%1?1:0)}</strong>{x.unit==="%"?"%":` ${x.unit}`}</td><td className="wide-text muted small-text">&ldquo;{x.quote}&rdquo;{x.page?` (${x.page})`:""}</td></tr>)}
    </tbody></table></div>}
    {l.regions.length>0&&<div className="table-wrap"><table className="tbl"><thead><tr><th>Region</th><th className="number">Active at end-{l.through.slice(0,4)}, GW</th><th className="number" title="Share of the capacity requested in 2000–2020 that reached commercial operation">Requests built (2000–2020)</th><th className="number">Open file here, GW now</th></tr></thead><tbody>
      {[...l.regions].sort((a,b)=>b.gw-a.gw).map(r=>{const q=v.queues.find(x=>r.region.startsWith(x.iso));return <tr key={r.region}><td>{r.region}</td><td className="number">{fmt(r.gw,0)}</td><td className="number">{pct(r.completion)}</td><td className="number">{q?fmt(q.stats.mw/1000,0):"—"}</td></tr>;})}
    </tbody></table></div>}
    <p className="box-foot">LBNL compiles every ISO&apos;s and over 40 utilities&apos; queues once a year, so it covers PJM, ISO-NE, the Southeast and the West, which the open files above do not. Its counts and the open files differ in scope (LBNL leaves out suspended projects; MISO&apos;s file counts projects with signed agreements not yet built), so the last column is a cross-check, not a correction. Hybrids are counted by component. <Src url={l.source.url}>{l.source.title}</Src>, published {when(l.published)}.</p>
  </Box>;
}

// Figures only the ISOs' and NERC's reports give (PJM's queue and auctions, ERCOT's large-load queue), and the large-load
// queue rows the US compute page keeps (us_grid), shown here rather than copied.
function FiguresBox({v,grid}:{v:PowerView;grid:UsGrid[]}){
  const rows=v.seed.figures;if(!rows.length&&!grid.length)return null;
  return <Box title="From the ISOs' and NERC's own reports" note="Queue, large-load and reliability figures the open files don't carry">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Who</th><th>Figure</th><th className="number">Value</th><th>As of</th><th>Source</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.id}><td>{r.who}</td><td className="wide-text">{r.metric}{r.note&&<div className="muted small-text">{r.note}</div>}</td><td className="number nowrap"><strong>{fmt(r.value,r.value%1?1:0)}</strong>{r.unit==="%"?"%":` ${r.unit}`}</td><td className="nowrap">{when(r.as_of)}</td>
        <td className="wide-text muted small-text"><Src url={r.source.url}>{r.source.title}</Src>: &ldquo;{r.quote}&rdquo;</td></tr>)}
      {grid.map(r=><tr key={r.id} className="subtle"><td>{r.region}</td><td className="wide-text">{r.metric}<div className="muted small-text">{r.note}</div></td><td className="number nowrap"><strong>{r.gw}</strong> GW</td><td className="nowrap">{r.as_of}</td>
        <td className="wide-text muted small-text"><Src url={r.url}>{r.source}</Src> · kept on the <a href="#us-compute">US compute</a> page</td></tr>)}
    </tbody></table></div>
    <p className="box-foot">Large-load queues count data centers (and other big users) asking to connect: requests, many duplicated across utilities or speculative, so they mark the pipeline, not demand that will arrive. The shaded rows are the US compute page&apos;s grid-queue rows, kept current by its daily research run.</p>
  </Box>;
}

function StatesBox({v}:{v:PowerView}){
  const rows=useMemo(()=>stateRows(v.eia,v.queues,v.seed.lbnl,v.seed.hurdles),[v]),[open,setOpen]=useState<string|null>(null);
  const lbnl=rows.some(r=>r.lbnl!=null),year=v.seed.lbnl.through.slice(0,4);
  // Coal gets a column only when some is planned (none is on EIA's recent lists), which keeps the actions column on screen.
  const coal=rows.some(r=>r.byCol.coal>0),STATE_COLS=COLS.filter(c=>c!=="coal"||coal);
  const cols:Column<StateRow>[]=[{key:"name",label:"State",value:r=>r.name},{key:"queue",label:"ISO files",num:true,value:r=>r.queue,title:"GW waiting in the open ISO queue files that cover the state (which ones beside it)"},
    ...(lbnl?[{key:"lbnl",label:`LBNL ${year}`,num:true,value:(r:StateRow)=>r.lbnl,title:`GW in every queue at the end of ${year}, LBNL`}]:[]),
    {key:"planned",label:"Planned",num:true,value:r=>r.planned,title:"GW on EIA's list of planned generators"},
    ...STATE_COLS.map(c=>({key:c,label:COL_NAMES[c],num:true,value:(r:StateRow)=>r.byCol[c],title:`Planned ${COL_NAMES[c].toLowerCase()}, GW`})),
    {key:"building",label:"Building",num:true,value:r=>r.building,title:"Under construction or built, not yet running"},{key:"pending",label:"Awaiting approval",num:true,value:r=>r.pending,title:"Planned GW with regulatory approvals pending"},
    {key:"onTime",label:"On time",num:true,value:r=>r.onTime,title:"Share of last year's due capacity that came online on time"},{key:"slipped",label:"Late",num:true,value:r=>r.slipped,title:"Last year's due capacity that came online late or is still waiting, GW"},
    {key:"actions",label:"Actions",num:true,value:r=>r.pushback*100+r.mixed*10+r.enabling,title:"Regulatory actions: pushback, mixed, enabling"}];
  const n=(x:number|null)=>x==null?"—":x<0.05&&x>0?"<0.1":fmt(x,1);
  return <Box title="State by state" note="GW · ISO files: the open queue files that cover the state, now · planned: EIA Form 860M · click a row for its actions">
    <div className="table-wrap power-states"><SortTable rows={rows} columns={cols} rowKey={r=>r.state} initial={{key:"planned",dir:"desc"}} row={r=>[
      <tr key="r" className="clickable" onClick={()=>setOpen(open===r.state?null:r.state)}>
        <td><button type="button" className="row-toggle" aria-expanded={open===r.state}><span className="caret">{r.hurdles.length?(open===r.state?"▾":"▸"):""}</span>{r.name}</button></td>
        <td className="number nowrap">{r.queue!=null&&<span className="muted small-text">{r.queueFrom} </span>}{n(r.queue)}</td>{lbnl&&<td className="number">{n(r.lbnl)}</td>}<td className="number"><strong>{n(r.planned)}</strong></td>
        {STATE_COLS.map(c=><td key={c} className="number">{r.byCol[c]?n(r.byCol[c]):""}</td>)}
        <td className="number">{n(r.building)}</td><td className="number">{r.pending?n(r.pending):""}</td><td className="number">{pct(r.onTime)}</td><td className="number">{r.slipped?n(r.slipped):""}</td>
        <td className="number nowrap">{r.pushback>0&&<span className="stance stance-pushback">{r.pushback}</span>}{r.mixed>0&&<span className="stance stance-mixed">{r.mixed}</span>}{r.enabling>0&&<span className="stance stance-enabling">{r.enabling}</span>}</td>
      </tr>,
      ...(open===r.state&&r.hurdles.length?[<tr key="d" className="detail"><td colSpan={cols.length}><HurdleList rows={r.hurdles}/></td></tr>]:[]),
    ]}/></div>
    <p className="box-foot">Planned: GW on EIA&apos;s list, by fuel{coal?"":" (no coal is planned, so it has no column)"}; building: under construction or built, not yet running. ISO files: GW waiting in the open queue files of ERCOT, MISO, SPP, CAISO and NYISO, which ones beside it; a state split with PJM, ISO-NE or utilities outside the ISOs shows only that part{lbnl?`, so LBNL's count of every queue at the end of ${year} is beside it`:""}. On time: of the capacity EIA&apos;s list had starting in the state by now a year ago, the share that came online by its planned month. Late: came online later, or is still waiting. Actions: the tracker below, as pushback, mixed and enabling.</p>
  </Box>;
}
const HurdleList=({rows}:{rows:Hurdle[]})=><ul className="hurdle-list">{rows.map(h=><li key={h.id}><StanceTag s={h.stance}/> <strong>{dayName(h.date)}</strong> · {h.body}{h.place?` (${h.place})`:""} · <Src url={h.source.url}>{h.title}</Src> — {h.what} <span className="muted">{h.status}{h.reference?`, ${h.reference}`:""}</span></li>)}</ul>;

// States with many plans that also have pushback on file: planned GW against the pushback actions.
function PushbackBox({v}:{v:PowerView}){
  const rows=useMemo(()=>stateRows(v.eia,v.queues,v.seed.lbnl,v.seed.hurdles).filter(r=>r.pushback>0),[v]);
  if(!rows.length)return null;
  return <Box title="Many plans, and pushback" note="States with pushback on file, largest EIA pipelines first">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>State</th><th className="number">Planned, GW</th><th className="number">Approvals pending, GW</th><th className="number">In queues, GW</th><th>Pushback</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.state}><td>{r.name}</td><td className="number"><strong>{fmt(r.planned,1)}</strong></td><td className="number">{fmt(r.pending,1)}</td><td className="number nowrap">{r.lbnl!=null?<>{fmt(r.lbnl,1)} <span className="muted small-text">LBNL</span></>:r.queue!=null?<>{fmt(r.queue,1)} <span className="muted small-text">{r.queueFrom}</span></>:"—"}</td>
        <td className="name wide">{r.hurdles.filter(h=>h.stance==="pushback").map((h,i)=><div key={h.id}>{i>0&&""}<Src url={h.source.url}>{h.title}</Src> <span className="muted small-text">({dayName(h.date)}, {h.status.toLowerCase()})</span></div>)}</td></tr>)}
    </tbody></table></div>
    <p className="box-foot">Pushback here is what the state, its commission or a county did to restrict, delay or charge data centers and large loads (moratoria, denials, tariffs with long minimum terms and collateral). It is not a measure of how hard projects are to build in general.</p>
  </Box>;
}

const GEV_CHART=["Gas Power equipment backlog","Gas Power slot reservation agreements (not yet in backlog)",GEV_TOTAL,"Gas turbine orders",GEV_SHIPPED];
const GEV_NAMES:Record<string,string>={"Gas Power equipment backlog":"Backlog","Gas Power slot reservation agreements (not yet in backlog)":"Slot reservations",[GEV_TOTAL]:"Backlog + slot reservations","Gas turbine orders":"Ordered in the quarter",[GEV_SHIPPED]:"Shipped in the quarter"};
function MakersBox({v}:{v:PowerView}){
  const rows=v.seed.makers,b=makersBuild(rows);if(!b)return null;
  const gev=rows.filter(r=>r.company==="GE Vernova"&&r.unit==="GW"&&GEV_CHART.includes(r.metric)),from=gev.filter(r=>r.metric===GEV_TOTAL).map(r=>r.period_end).sort()[0]??"";
  const qs=[...new Set(gev.map(r=>r.period_end))].filter(d=>d>=from).sort(),data=qs.map(d=>({date:d,...Object.fromEntries(GEV_CHART.map(m=>[m,gev.find(r=>r.period_end===d&&r.metric===m)?.value??null]))}));
  const palette=["#2a78d6","#eda100","var(--ink)","#1baf7a","#e34948"],lines:LineSpec[]=GEV_CHART.map((m,i)=>({key:m,name:GEV_NAMES[m],color:palette[i],dashed:i>2}));
  const latest=[...new Set(rows.map(r=>r.company))].map(c=>rows.filter(x=>x.company===c).sort((a,b)=>b.published.localeCompare(a.published))[0]);
  return <Box title="Build T · The gas-turbine makers" note="Backlog, slot reservations, orders and deliveries, from each company's own reports">
    <ModelTable build={b} caption="Turbine makers' figures by calendar quarter"/>
    <div className="box-foot model-notes">A fiscal quarter sits under the calendar quarter it ends in (Siemens Energy&apos;s year ends in September, Mitsubishi Heavy&apos;s in March); Mitsubishi Heavy reports orders and revenue for its fiscal year to date. Currencies as reported. GW are not on one basis: GE Vernova counts gas-turbine output only, Siemens Energy&apos;s figures include steam turbines, Mitsubishi Heavy counts large frames only; Siemens Energy has also changed which GW it reports (backlog and reservations, then total commitments). Latest: {latest.map((r,i)=><Fragment key={r.company}>{i?" · ":""}<Src url={r.source.url}>{r.source.title}</Src></Fragment>)}.</div>
    {data.length>1&&<div className="box-body"><h3 className="sub-head">GE Vernova, gas power GW by quarter</h3><ChartKey lines={lines}/>
      <div className="chart-frame" style={{height:240}}><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis dataKey="date" tickFormatter={d=>calendarQuarter(String(d))} {...axis}/>
        <YAxis width={40} {...axis}/>
        <Tooltip formatter={(x,name)=>[`${Number(x).toFixed(1)} GW`,GEV_NAMES[String(name)]??String(name)]} labelFormatter={d=>calendarQuarter(String(d))} {...tip}/>
        {GEV_CHART.map((m,i)=><Line key={m} dataKey={m} stroke={palette[i]} strokeWidth={i===2?2.5:1.6} strokeDasharray={i>2?"4 3":undefined} dot={i<=2} isAnimationActive={false} connectNulls/>)}
      </LineChart></ResponsiveContainer></div>
      <p className="small-text muted">Backlog: firm orders; slot reservations: paid agreements holding a production slot, not yet orders. Dashed: turbines ordered and shipped in each quarter, for the pace of production against the pile.</p></div>}
    <RecordList rows={makerStatements(rows)} title="Lead times, capacity plans and data centers, as the companies state them"/>
  </Box>;
}
const RecordList=({rows,title}:{rows:PowerView["seed"]["makers"];title:string})=>rows.length?<div className="box-body"><h3 className="sub-head">{title}</h3><ul className="hurdle-list">{rows.map(r=><li key={r.id}><strong>{r.company}</strong>, {r.period}: {r.metric} <strong>{/year$/.test(r.unit)&&!/years/.test(r.unit)?String(r.value):`${fmt(r.value,r.value%1?1:0)}${r.unit==="%"?"%":` ${r.unit}`}`}</strong> — &ldquo;{r.quote}&rdquo; <Src url={r.source.url}>{r.source.title}</Src></li>)}</ul></div>:null;

function OnsiteBox({v}:{v:PowerView}){
  const {metrics,deals}=v.seed.onsite;if(!metrics.length&&!deals.length)return null;
  const t=dealTotals(deals);
  const cols:Column<Deal>[]=[{key:"date",label:"Date",value:r=>r.date},{key:"supplier",label:"Supplier",value:r=>r.supplier},{key:"customer",label:"For",value:r=>r.customer},{key:"state",label:"Where",value:r=>r.state},
    {key:"technology",label:"Technology",value:r=>r.technology},{key:"mw",label:"MW",num:true,value:r=>r.mw},{key:"status",label:"Status",value:r=>r.status},{key:"source",label:"Source"}];
  return <Box title="Fuel cells and other on-site power" note="Power built at or beside a data center, from the suppliers' filings and announcements">
    {metrics.length>0&&<div className="table-wrap"><table className="tbl"><thead><tr><th>Company</th><th>Measure</th><th className="number">Value</th><th>Period</th><th>Source</th></tr></thead><tbody>
      {[...metrics].sort((a,b)=>a.company.localeCompare(b.company)||b.period_end.localeCompare(a.period_end)).map(m=><tr key={m.id}><td className="nowrap">{m.company}</td><td className="wide-text">{m.metric}{m.note&&<div className="muted small-text">{m.note}</div>}</td><td className="number nowrap"><strong>{fmt(m.value,m.value%1?1:0)}</strong>{m.unit==="%"?"%":` ${m.unit}`}</td><td className="nowrap">{m.period}</td>
        <td className="wide-text muted small-text" title={`“${m.quote}”`}><Src url={m.source.url}>{m.source.title}</Src></td></tr>)}
    </tbody></table></div>}
    {deals.length>0&&<><div className="table-wrap"><SortTable rows={deals} columns={cols} rowKey={r=>r.id} initial={{key:"mw",dir:"desc"}} row={r=><tr>
      <td className="nowrap">{when(r.date)}</td><td className="wrap">{r.supplier}</td><td className="wrap">{r.customer}{r.end_user&&<div className="muted small-text">{r.end_user}</div>}</td><td className="wrap">{r.state?STATES[r.state]:""}{r.site&&<div className="muted small-text">{r.site}</div>}</td>
      <td className="wrap">{r.technology}</td><td className="number nowrap" title={r.mw_note||undefined}>{r.mw==null?"—":fmt(r.mw,0)}{r.counted_mw!=null&&r.counted_mw!==r.mw&&<div className="muted small-text">counted {fmt(r.counted_mw,0)}</div>}</td><td>{r.status}</td>
      <td className="wide-text muted small-text" title={`“${r.quote}”`}><Src url={r.source.url}>{r.source.title}</Src>{r.note&&<div>{r.note}</div>}</td></tr>}/></div>
      <div className="table-wrap"><table className="model"><thead><tr><th className="label">Status</th><th className="number">Deals</th><th className="number">Fuel cells<span className="col-sub">GW</span></th><th className="number">Gas turbines and engines<span className="col-sub">GW</span></th><th className="number">Nuclear<span className="col-sub">GW</span></th><th className="number">Total<span className="col-sub">GW</span></th></tr></thead><tbody>
        {t.map(x=><tr key={x.status} className="m-data"><td className="label">{x.status}{x.unsized>0&&<span className="muted"> ({x.unsized} without a size)</span>}</td><td className="number">{x.n}</td><td className="number">{fmt(x.fuelCell/1000,2)}</td><td className="number">{fmt(x.gas/1000,2)}</td><td className="number">{fmt(x.nuclear/1000,2)}</td><td className="number">{fmt(x.total/1000,2)}</td></tr>)}
        <tr className="m-total"><td className="label">All deals, each counted once</td><td className="number">{deals.length}</td><td className="number">{fmt(t.reduce((a,x)=>a+x.fuelCell,0)/1000,2)}</td><td className="number">{fmt(t.reduce((a,x)=>a+x.gas,0)/1000,2)}</td><td className="number">{fmt(t.reduce((a,x)=>a+x.nuclear,0)/1000,2)}</td><td className="number">{fmt(t.reduce((a,x)=>a+x.total,0)/1000,2)}</td></tr>
      </tbody></table></div></>}
    <p className="box-foot">Hover a source for the words it was read from. A framework agreement is an option to buy up to the stated size, not an order. Where one deal sits inside another (a framework&apos;s contracted part, a deal later restructured) the totals count it once, as its note says; equipment orders (engines, turbines) may still supply the same projects as the developers&apos; power deals. Talen&apos;s nuclear deal with Amazon moved in front of the meter, so it is shown but not counted. On-site units bridge the wait for a grid connection, or run alongside it; the gas ones need air permits.</p>
  </Box>;
}

function HurdlesBox({rows}:{rows:Hurdle[]}){
  const [stance,setStance]=useState<"All"|"Pushback"|"Mixed"|"Enabling">("All");
  if(!rows.length)return null;
  const shown=stance==="All"?rows:rows.filter(h=>STANCE_NAMES[h.stance]===stance);
  const cols:Column<Hurdle>[]=[{key:"date",label:"Date",value:r=>r.date},{key:"state",label:"Where",value:r=>r.state==="US"?"United States":STATES[r.state]},{key:"body",label:"Who",value:r=>r.body},
    {key:"kind",label:"Kind",value:r=>r.kind},{key:"stance",label:"Stance",value:r=>r.stance},{key:"title",label:"What"},{key:"status",label:"Status",value:r=>r.status}];
  return <Box title="Regulatory hurdles and pushback" note={`${rows.length} actions by states, counties, ISOs and federal agencies · each links to its record`} action={<Segmented options={["All","Pushback","Mixed","Enabling"] as const} value={stance} onChange={setStance} label="Stance"/>}>
    <div className="table-wrap tracker-scroll"><SortTable rows={shown} columns={cols} rowKey={r=>r.id} initial={{key:"date",dir:"desc"}} row={r=><tr>
      <td className="nowrap">{dayName(r.date)}</td><td className="wrap">{r.state==="US"?"Federal":STATES[r.state]}{r.place&&<div className="muted small-text">{r.place}</div>}</td><td>{r.body}</td><td>{r.kind}</td><td><StanceTag s={r.stance}/></td>
      <td className="wide-text" title={`“${r.quote}”`}><Src url={r.source.url}>{r.title}</Src><div className="muted small-text">{r.what}{r.reference?` (${r.reference})`:""}</div></td><td>{r.status}</td></tr>}/></div>
    <p className="box-foot">Hover an action for the words it was read from. Pushback restricts, delays or adds costs or conditions for data centers and large loads (or denies them); enabling speeds or approves them; mixed does both (a tariff that protects other customers while giving a path to connect). Tariff terms are the commission&apos;s; the descriptions are summaries, so read the record for the details.</p>
  </Box>;
}

function HowBox(){
  return <Box title="How to read it">
    <div className="box-body methodology-text">
      <p><b>Two pipelines.</b> An interconnection queue holds every request to connect, most of them speculative (LBNL&apos;s completion rates, in Build L, show how few reach operation). EIA&apos;s list holds generators a developer has reported to EIA as planned, a much firmer set. The queues answer how much wants in; EIA&apos;s list how much is on its way.</p>
      <p><b>Delays.</b> Three measures: EIA&apos;s year-on check (each generator on last year&apos;s list matched with this year&apos;s, so slips show by fuel and state); the queues&apos; own dates (how long projects have waited, how many are past the date they expected to run, and, in CAISO&apos;s file, how far the current date is from the one asked for); and LBNL&apos;s national durations from request to operation.</p>
      <p><b>Regulatory hurdles.</b> On EIA&apos;s list, a developer reports whether approvals are pending; the tracker adds what states, counties, ISOs and federal agencies did about data centers and large loads, each linked to its order, bill or filing.</p>
      <p><b>Units.</b> Nameplate GW for generators (a battery&apos;s power, not its energy); MW as each ISO counts it for queues. Nameplate is not what a plant delivers at peak: a GW of solar adds far less firm capacity than a GW of gas.</p>
      <p><b>Not here.</b> Transmission lines, transformers and switchgear (lead times of years), and gas pipelines, which also limit how fast load can connect.</p>
    </div>
  </Box>;
}

function SourcesBox({v}:{v:PowerView}){
  const s=v.seed,e=v.eia;
  return <Box title="Sources" note={`Curated figures checked ${dayName(s.updated)}`}>
    <ul className="box-body writeup">
      <li><strong>EIA Form 860M</strong> (monthly generator inventory): {e?<><Src url={e.url}>{monthLabel(e.edition)}</Src>{e.slip?.fromUrl&&<> and <Src url={e.slip.fromUrl}>{monthLabel(e.slip.from)}</Src></>}</>:"not stored yet"}{v.fetched.eia?`, read ${dayName(v.fetched.eia.slice(0,10))}`:""}.</li>
      <li><strong>ISO queue files</strong>: {v.queues.map((q,i)=><Fragment key={q.iso}>{i?", ":""}<Src url={q.url}>{q.iso}</Src> ({dayName(q.asOf)})</Fragment>)}{v.fetched.queues?`, read ${dayName(v.fetched.queues.slice(0,10))}`:""}.</li>
      <li><strong>LBNL</strong>: <Src url={s.lbnl.source.url}>{s.lbnl.source.title}</Src>.</li>
      <li><strong>Curated</strong> (lib/power/seed.json): {s.figures.length} ISO and NERC figures, {s.makers.length} turbine-maker figures, {s.onsite.metrics.length+s.onsite.deals.length} on-site power entries and {s.hurdles.length} regulatory actions, each from the company&apos;s, agency&apos;s or legislature&apos;s own record with the quote it was read from.</li>
    </ul>
  </Box>;
}
