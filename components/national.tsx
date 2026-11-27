import "./tracker.css";
import { useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric } from "@/components/dashboard";
import { ChartKey, axis, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { SourcesBox } from "@/components/tracker";
import { useTracker } from "@/hooks/use-tracker";
import { PROJECTION_GROUPS, beyond, chipsPath, coverageOf, pacePerYear, projections, spread, studyGw, triangulate, type ProjectionGroup, type Range, type Triangulation } from "@/lib/tracker/national";
import { newYorkDay } from "@/lib/schedule";
import { dayName, monthName } from "@/lib/format";
import type { DatasetId, UsDisclosure, UsGrid, UsParam, UsStudy } from "@/lib/tracker/types";
import { UsModel, fmt } from "@/components/us-model";
import { withDefaults } from "@/lib/tracker/us-model";

// US compute: how much AI data-center IT power runs in the US, from Epoch AI's tracked sites (a floor), every AI accelerator
// shipped (turned into power), and the hyperscalers' spend, laid out as a spreadsheet build (components/us-model.tsx) and
// compared with their own disclosures and the national studies.
const gw=(v:number|null|undefined,d=1)=>v==null||!Number.isFinite(v)?"—":`${v.toFixed(d)} GW`;
const span=(r:Range|null|undefined,d=1)=>r?`${r.low.toFixed(d)}–${r.high.toFixed(d)} GW`:"—";
const Link=({url,children}:{url:string|null|undefined;children:React.ReactNode})=>url?<a href={url} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>;
const SOURCES:DatasetId[]=["econ_dc_all","econ_dc_us_steps","econ_chips","us_params","us_disclosures","us_studies","us_grid"];
const C={band:"var(--chart-line)",tracked:"var(--chart-alt)",study:"var(--faint)"};

export function NationalPage(){
  const {data,error}=useTracker();
  const today=data?newYorkDay(new Date(data.now)):"";
  const t=useMemo(()=>data?triangulate(data.datasets,data.capex,today):null,[data,today]);
  if(!data||!t)return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Loading the US compute estimates…</div>;
  const d=data.datasets,empty=!d.econ_dc_all.length;
  return <>
    {empty&&<div className="note">Epoch AI&apos;s site list isn&apos;t stored yet; it arrives with the next Epoch refresh (AI economy page, Refresh now).</div>}
    <div className="metrics four">
      <Metric label="US AI IT power running" value={gw(t.best.mid)} note={`Range ${span(t.best)}, by ${dayName(t.asOf)}`}/>
      <Metric label="Tracked floor (Epoch AI)" value={gw(t.epoch.floor)} note={`${t.epoch.sites} US sites, ${t.best.mid?Math.round(t.epoch.floor/t.best.mid*100):0}% of the estimate`}/>
      <Metric label="Added in a year" value={gw(t.added.chips?.mid)} note={`Shipments; capex ${gw(t.added.spend?.mid)}, tracked sites ${gw(t.added.epoch)}`}/>
      <Metric label="Tracked sites, end-2027" value={gw(t.epoch.projected[1]?.gw)} note={`Epoch's projection (end-2026: ${gw(t.epoch.projected[0]?.gw)})`}/>
    </div>
    <UsModel d={d} capex={data.capex} t={t}/>
    <Box title="US AI IT power over time" note="Shipments method (band: low–high) against the sites Epoch tracks, with Epoch's projections">
      <div className="box-body"><PathChart data={data} t={t}/></div>
      <p className="box-foot">The band widens with the assumptions (energizing lag, server overhead, US share); its mid line uses the central values. Tracked sites: each Epoch US site at its latest observed IT power on each date; the dashed points are Epoch&apos;s own projections for the same sites.</p>
    </Box>
    <ProjectionsBox studies={d.us_studies} t={t}/>
    <Box title="Added in a year" note="GW of capacity added, by method">
      <div className="table-wrap"><table className="tbl"><thead><tr><th>Method</th><th className="number">GW added</th><th>Period</th><th>Covers</th></tr></thead><tbody>
        {t.added.chips&&<tr><td>Shipments → power</td><td className="number"><strong>{t.added.chips.mid.toFixed(1)}</strong> <span className="muted">({span(t.added.chips)})</span></td><td>Year to {dayName(t.added.chips.to)}</td><td className="name wide muted">Every accelerator shipped (Chinese designers aside), all buyers.</td></tr>}
        {t.added.spend&&<tr><td>Capex → capacity</td><td className="number"><strong>{t.added.spend.mid.toFixed(1)}</strong> <span className="muted">({span(t.added.spend)})</span></td><td>{t.added.spend.from}–{t.added.spend.to}</td><td className="name wide muted">${Math.round(t.added.spend.capex_b)}B of capex at Microsoft, Alphabet, Amazon, Meta and Oracle × the US AI share ÷ cost per GW. Other buyers (neoclouds, labs, sovereigns) are not in it.</td></tr>}
        {t.added.epoch!=null&&<tr><td>Tracked sites (Epoch AI)</td><td className="number"><strong>{t.added.epoch.toFixed(1)}</strong></td><td>Last 12 months</td><td className="name wide muted">Growth at the US sites Epoch tracks: part of the total.</td></tr>}
        {t.added.disclosed.map(x=><tr key={x.id}><td>{x.company} (own figure)</td><td className="number"><strong>{x.gw!.toFixed(2)}</strong></td><td>{x.period}</td><td className="name wide muted"><Link url={x.url}>{x.source}</Link>. {x.basis}, {x.scope.toLowerCase()}. {x.note}</td></tr>)}
      </tbody></table></div>
    </Box>
    <Box title="Checks" note="Where the methods agree, and where they don't">
      <ul className="box-body writeup writeup-checks">{t.checks.map(c=><li key={c.label} className={c.ok?"ok":"bad"}><strong>{c.ok?"✓":"!"} {c.label}.</strong> {c.detail}</li>)}</ul>
    </Box>
    <StudiesBox rows={d.us_studies}/>
    <DisclosuresBox rows={d.us_disclosures}/>
    <GridBox rows={d.us_grid}/>
    <ParamsBox rows={withDefaults(d.us_params)}/>
    <Box title="How it works">
      <div className="box-body methodology-text">
        <p><b>Tracked sites (a floor).</b> Epoch AI tracks the largest AI data centers, with dated IT power from satellite imagery, permits and filings. The US sites&apos; current IT power is a floor: it misses smaller sites and capacity inside general cloud regions.</p>
        <p><b>The model.</b> Builds A, B and C lay each method out line by line, as in a spreadsheet: every line has a reference, a unit, its values by period and the formula that makes it from the lines above, and the assumptions are blue inputs. The scenario switch takes every assumption at its low, central or high end (each in the direction that lowers or raises the result), so the low and high columns of the summary are the model run end to end, not a band drawn around it.</p>
        <p><b>Shipments → power.</b> Epoch&apos;s chip-sales data counts every AI accelerator shipped since 2022 (Nvidia, Google TPUs, AMD, Amazon Trainium) with its rated power. Chips from Chinese designers are left out (they stay in China); the rest is summed as it ships, counted as running a quarter later, multiplied by the server overhead (CPUs, memory, networking on top of the accelerators) and by the US share. Nothing is retired yet: almost all of it is under four years old. Chips shipped before 2022 are not in Epoch&apos;s data, a small understatement.</p>
        <p><b>Facility power.</b> IT power times PUE (power usage effectiveness: cooling and power-conversion losses on top of the IT load) gives what the sites draw from the grid, the quantity grid planners and most studies count.</p>
        <p><b>Capex → capacity.</b> The last four quarters of capex at the five hyperscalers (from their 10-Qs and 10-Ks), times the share that buys US AI capacity, divided by an all-in cost per GW. It covers only these five, so it should come in below the shipments method, which includes every buyer.</p>
        <p><b>The companies&apos; own figures and the studies</b> are checks rather than inputs: the hyperscalers report GW only now and then, company-wide and often as facility power; the national studies count every data center in a past year. Grid queues are requests, mostly speculative, so they mark the pipeline only.</p>
        <p><b>Units.</b> GW of IT power unless a row says otherwise; facility power runs 20–40% higher with cooling, and electricity use (TWh) over the 8,760 hours of a year gives average power.</p>
      </div>
    </Box>
    <SourcesBox data={data} ids={SOURCES}/>
  </>;
}

function PathChart({data,t}:{data:NonNullable<ReturnType<typeof useTracker>["data"]>;t:ReturnType<typeof triangulate>}){
  const ts=(d:string)=>Date.parse(d+"T00:00:00Z"),rows=new Map<number,Record<string,number|[number,number]>>();
  const put=(d:string,k:string,v:number|[number,number])=>{const x=ts(d),r=rows.get(x)??{t:x};r[k]=v;rows.set(x,r);};
  chipsPath(data.datasets.econ_chips,data.datasets.us_params).forEach(p=>{put(p.quarter_end,"band",[p.low,p.high]);put(p.quarter_end,"mid",p.mid);});
  t.epoch.path.forEach(p=>put(p.date,"tracked",p.gw));
  t.epoch.projected.forEach(p=>put(p.date,"projected",p.gw));
  const chart=[...rows.values()].sort((a,b)=>(a.t as number)-(b.t as number));
  const lines:LineSpec[]=[{key:"mid",name:"Shipments → power (mid; band: range)",color:C.band},{key:"tracked",name:"Tracked sites (Epoch AI)",color:C.tracked},{key:"projected",name:"Epoch's projections, tracked sites",color:C.tracked,dashed:true}];
  return <><ChartKey lines={lines}/><div className="chart-frame" style={{height:300}}><ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={chart} margin={{top:6,right:12,left:0,bottom:0}}>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
      <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]} tickFormatter={v=>monthName(new Date(Number(v)).toISOString())} minTickGap={50} {...axis}/>
      <YAxis width={40} tickFormatter={v=>`${v}`} {...axis}/>
      <Tooltip labelFormatter={v=>dayName(new Date(Number(v)).toISOString())} formatter={(v,name)=>[Array.isArray(v)?`${Number(v[0]).toFixed(1)}–${Number(v[1]).toFixed(1)} GW`:`${Number(v).toFixed(1)} GW`,name==="band"?"Shipments range":lines.find(l=>l.key===name)?.name??String(name)]} {...tip}/>
      <Area dataKey="band" stroke="none" fill={C.band} fillOpacity={0.15} connectNulls isAnimationActive={false}/>
      <Line dataKey="mid" stroke={C.band} strokeWidth={2} dot={false} connectNulls isAnimationActive={false}/>
      <Line dataKey="tracked" type="stepAfter" stroke={C.tracked} strokeWidth={2} dot={false} connectNulls isAnimationActive={false}/>
      <Scatter dataKey="projected" fill="var(--bg)" stroke={C.tracked} strokeDasharray="2 2" isAnimationActive={false}/>
    </ComposedChart></ResponsiveContainer></div></>;
}

const GROUP_TITLES:Record<ProjectionGroup,string>={"Electricity use":"All US data centers: electricity use, as average GW","Power demand":"All US data centers: power demand, GW",
  "AI only":"AI data centers only, GW","Load growth":"Growth by then, GW added"};
const pct=(x:number)=>`${Math.round(x*100)}%`;
const both=(a:number,b:number,f:(x:number)=>string)=>a===b?f(a):`${f(a)}–${f(b)}`;
type ProjRow={key:string;label:string;url?:string|null;year:number|null;published:string;as:string;r:Range;vs:string;growth:string;now?:boolean};
// The studies' projections to 2030 as a table, group by group, each group led by where it stands now (the latest actual
// figures for all data centers, this page's estimate for AI) and closed by the group's spread.
function ProjectionsBox({studies,t}:{studies:UsStudy[];t:Triangulation}){
  const ps=projections(studies);if(!ps.length)return null;
  const latest=(metric:UsStudy["metric"])=>{const a=studies.filter(s=>s.kind==="Actual"&&s.metric===metric&&coverageOf(s)==="All data centers"),y=Math.max(...a.map(s=>s.year));return a.filter(s=>s.year===y);};
  const now=(g:ProjectionGroup):ProjRow|null=>{
    if(g==="AI only")return {key:"now-ai",label:"Now: US AI IT power (this page's best estimate)",year:null,published:dayName(t.asOf),as:"IT power",r:t.best,vs:"",growth:"",now:true};
    if(g==="Load growth")return null;
    const a=latest(g),gs=a.map(studyGw);if(!a.length)return null;
    const low=Math.min(...gs.map(x=>x.low)),high=Math.max(...gs.map(x=>x.high??x.low));
    return {key:`now-${g}`,label:`Now: ${a[0].year} actual`,year:a[0].year,published:"",as:a.map(s=>`${s.publisher} ${s.low}${s.high?`–${s.high}`:""} ${s.unit}`).join("; "),r:{low,mid:(low+high)/2,high},vs:"",growth:"",now:true};
  };
  const groups=PROJECTION_GROUPS.map(g=>{const rows=ps.filter(p=>p.group===g);return {g,rows,spread:spread(rows),now:now(g)};}).filter(x=>x.rows.length);
  const ai=groups.find(x=>x.g==="AI only")?.spread,pace=ai?pacePerYear(t.best.mid,t.asOf,ai.mid,2030):null,added=t.added.chips?.mid,later=beyond(studies);
  const row=(p:ReturnType<typeof projections>[number]):ProjRow=>{const s=p.study,b=p.base;
    return {key:s.id,label:s.publisher,url:s.url,year:s.year,published:s.published,as:`${s.low}${s.high!=null?`–${s.high}`:""} ${s.unit}${s.unit==="TWh"?" a year":""}${s.central!=null?` (central ${s.central})`:""}, ${s.scope.replace(/^All US data centers,?\s*/,"").replace(/^\((.*)\)$/,"$1")||"all US data centers"}`,
      r:p.gw,vs:b?`${both(b.multiple.low,b.multiple.high,x=>`${x}×`)} its ${b.year}`:"",growth:b?both(b.growth.low,b.growth.high,pct):""};};
  return <Box title="Projections to 2030" note="What the major studies project for US data centers, as GW">
    <div className="table-wrap"><table className="model"><thead><tr><th className="label">Study</th><th className="number">Year</th><th className="label">As published</th>
      <th className="number">Low<span className="col-sub">GW</span></th><th className="number">Central<span className="col-sub">GW</span></th><th className="number">High<span className="col-sub">GW</span></th>
      <th className="number">× its latest actual</th><th className="number">Growth a year</th></tr></thead>
      <tbody>{groups.map(x=>[
        <tr key={`h-${x.g}`} className="m-head"><td className="label" colSpan={3}>{GROUP_TITLES[x.g]}</td><td colSpan={5}/></tr>,
        ...(x.now?[x.now]:[]).concat(x.rows.map(row)).map(r=><tr key={r.key} className={r.now?"m-memo":"m-data"}>
          <td className="label">{r.url?<a href={r.url} target="_blank" rel="noreferrer">{r.label}</a>:r.label}{r.published&&!r.now&&<span className="muted small-text"> · {r.published}</span>}</td>
          <td className="number">{r.year??""}</td><td className="unit" style={{whiteSpace:"normal",minWidth:220}}>{r.as}</td>
          <td className="number">{fmt(r.r.low,1)}</td><td className="number">{fmt(r.r.mid,1)}</td><td className="number">{fmt(r.r.high,1)}</td>
          <td className="number">{r.vs}</td><td className="number">{r.growth}</td></tr>),
        ...(x.spread&&x.rows.length>1?[<tr key={`s-${x.g}`} className="m-total"><td className="label" colSpan={3}>{x.rows.length} studies: lowest, median, highest</td>
          <td className="number">{fmt(x.spread.low,1)}</td><td className="number">{fmt(x.spread.mid,1)}</td><td className="number">{fmt(x.spread.high,1)}</td><td/><td/></tr>]:[]),
      ])}</tbody></table></div>
    <p className="box-foot">Not one quantity: electricity use over a year&apos;s 8,760 hours is average draw, below the peak demand and capacity the power-demand figures count; the studies count facility power (cooling included) where Build A&apos;s line J counts IT power (line L adds the PUE); and GW added by 2030 is growth, not a level. Each multiple compares a projection with the same publisher&apos;s own latest actual figure, so differences in scope cancel out.{pace!=null&&added!=null?` Reaching the AI-only median (${gw(ai!.mid)}) by the end of 2030 from this page's ${gw(t.best.mid)} takes about ${gw(pace)} a year, against ${gw(added)} added in the latest year by shipments${pace<added?": at that pace the AI-only projections, most of them from 2025, are passed before 2030":""}.`:""} Each publisher shows its latest edition only (earlier ones are in the studies table); a study that stops before 2030 shows its last year{later.length?`; ${later.join(", ")} gives only later years`:""}.</p>
  </Box>;
}

function StudiesBox({rows}:{rows:UsStudy[]}){
  const cols:Column<UsStudy>[]=[{key:"publisher",label:"Study",value:r=>r.publisher},{key:"year",label:"Year",num:true,value:r=>r.year},{key:"kind",label:"Kind",value:r=>r.kind},
    {key:"value",label:"Figure",num:true,value:r=>r.low},{key:"gw",label:"Average GW",num:true,value:r=>studyGw(r).low},{key:"scope",label:"Scope"},{key:"note",label:"Note"}];
  return <Box title="What the studies say" note="Published national estimates, actual and projected">
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.id} initial={{key:"year",dir:"asc"}} row={r=>{const g=studyGw(r);return <tr>
      <td><Link url={r.url}>{r.publisher}</Link><div className="muted small-text">{r.title} · {r.published}</div></td><td className="number">{r.year}</td><td>{r.kind}</td>
      <td className="number nowrap">{r.low}{r.high!=null?`–${r.high}`:""} {r.unit} <span className="muted small-text">{r.metric.toLowerCase()}</span></td>
      <td className="number nowrap">{r.unit==="TWh"?`${g.low}${g.high!=null?`–${g.high}`:""}`:"—"}</td><td className="name wide muted">{r.scope}</td><td className="name wide muted">{r.note}</td></tr>;}}/></div>
    <p className="box-foot">Electricity use (TWh a year) over 8,760 hours is average power, below the capacity it runs on. The EIA&apos;s monthly outlook does not break data centers out: it reports record commercial electricity sales and credits data centers for much of the growth. BloombergNEF&apos;s 2035 forecasts (78, 106, then 194 GW in fifteen months) show how fast the outlook has been revised. Goldman Sachs is left out: its figures could not be confirmed from a source.</p>
  </Box>;
}

function DisclosuresBox({rows}:{rows:UsDisclosure[]}){
  const cols:Column<UsDisclosure>[]=[{key:"date",label:"Date",value:r=>r.date},{key:"company",label:"Company",value:r=>r.company},{key:"metric",label:"Kind",value:r=>r.metric},
    {key:"gw",label:"GW",num:true,value:r=>r.gw},{key:"period",label:"Period"},{key:"basis",label:"Basis"},{key:"note",label:"Note"}];
  return <Box title="What the hyperscalers say" note="Their own capacity figures, from earnings calls and posts">
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.id} initial={{key:"date",dir:"desc"}} row={r=><tr>
      <td className="nowrap">{dayName(r.date)}</td><td>{r.company}</td><td>{r.metric}{r.status==="Press report"&&<span className="tag tag-warn">Press</span>}</td><td className="number">{r.gw??"—"}</td>
      <td>{r.period}</td><td className="muted">{r.basis}, {r.scope.toLowerCase()}</td><td className="name wide muted"><Link url={r.url}>{r.source}</Link>. {r.note}</td></tr>}/></div>
    <p className="box-foot">None of them report capacity in their filings; these come from earnings calls and posts, company-wide (not only AI, not only the US) and usually as facility power. Alphabet and Oracle give capex guidance rather than GW.</p>
  </Box>;
}

function GridBox({rows}:{rows:UsGrid[]}){
  return <Box title="Grid queues" note="Requests to connect large loads: a pipeline signal, not running capacity">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Where</th><th>What</th><th className="number">GW</th><th>As of</th><th>Note</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.id}><td><Link url={r.url}>{r.region}</Link></td><td>{r.metric}</td><td className="number">{r.gw}</td><td>{r.as_of}</td><td className="name wide muted">{r.note}</td></tr>)}
    </tbody></table></div>
    <p className="box-foot">Queues count every request, many of them duplicates or speculative; they run to several times what can be built. Useful for direction and geography, not for capacity.</p>
  </Box>;
}

function ParamsBox({rows}:{rows:UsParam[]}){
  return <Box title="Assumptions" note="What the computed methods use; low and high give the ranges">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Assumption</th><th className="number">Value</th><th className="number">Range</th><th>Why</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.id}><td>{r.label}<div className="muted small-text">{r.unit}</div></td><td className="number"><strong>{r.value}</strong></td><td className="number nowrap">{r.low}–{r.high}</td>
        <td className="name wide muted">{r.rationale} <Link url={r.url}>{r.source}</Link></td></tr>)}
    </tbody></table></div>
    <p className="box-foot">The daily research run changes an assumption only with a stated source, and logs it.</p>
  </Box>;
}
