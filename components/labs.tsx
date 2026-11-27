import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric, Note } from "@/components/dashboard";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, Segmented, axis, tick } from "@/components/charts";
import { useLabs } from "@/hooks/use-labs";
import { dayName, stamp } from "@/lib/format";
import { labSummary } from "@/lib/labs/triangulate";
import { LABS, LAB_IDS, OWN_BASIS, basisOf, type Confidence, type LabId, type Source } from "@/lib/labs/types";
import type { LabPoint, LabsData } from "@/lib/labs/service";

// Frontier labs: Anthropic's and OpenAI's revenue as reported over time (lib/labs/seed.json plus what the headline scan
// confirms), the latest confirmed run-rate and its growth, every data point with its sources, and figures still waiting
// for corroboration.

// $280B, $11.6B, $4.59B, $2B, $386M.
export function usd(n:number|null|undefined){
  if(n==null)return "—";
  if(n<1e9)return `$${Math.round(n/1e6)}M`;
  const b=n/1e9,scale=b>=100?1:b>=10?10:100;
  return `$${Math.round(b*scale)/scale}B`;
}
const QUALIFIER={over:"> ",about:"~",under:"< "} as const;
const shown=(p:{value:number;qualifier:keyof typeof QUALIFIER|null})=>`${p.qualifier?QUALIFIER[p.qualifier]:""}${usd(p.value)}`;
const times=(g:number|null|undefined)=>g==null?"—":`${(g+1).toFixed(g+1>=10?0:1)}×`;
const CONFIDENCE:Record<Confidence,{label:string;cls:string;title:string}>={
  confirmed:{label:"Confirmed",cls:"status ok",title:"A company, CEO or filing statement, or three independent origins"},
  likely:{label:"Likely",cls:"status pending",title:"Two independent origins"},
  single:{label:"Single",cls:"tag",title:"One origin only"},
};
const Conf=({c}:{c:Confidence})=><span className={CONFIDENCE[c].cls} title={CONFIDENCE[c].title}>{CONFIDENCE[c].label}</span>;
// What a point measures: "Run-rate", "Revenue · Q3 2026", "Target · run-rate by end-2026", "Projection · 2028 revenue".
function periodLabel(period:string|null){
  if(!period)return "";
  const [y,part]=period.split("-");
  return part?`${part} ${y}`:`FY${y}`;
}
const metricLabel=(p:Pick<LabPoint,"metric"|"period"|"projects"|"asOf">)=>p.metric==="run-rate"?"Run-rate":p.metric==="revenue"?`Revenue · ${periodLabel(p.period)}`
  :p.projects==="run-rate"?`Projection · run-rate by end-${p.asOf.slice(0,4)}`:`Projection · ${p.period??p.asOf.slice(0,4)} revenue`;
const origins=(sources:Source[])=>[...new Set(sources.map(s=>s.origin))];

function Sources({sources}:{sources:Source[]}){
  return <>{sources.map((s,i)=><span key={s.url}>{i>0&&<span className="muted"> · </span>}
    <a href={s.url} target="_blank" rel="noreferrer" title={`${s.title?`${s.title}\n`:""}${dayName(s.date)} · ${s.attribution==="company"?"company statement":s.origin===s.outlet?"own reporting":`origin: ${s.origin}`}${s.via?` · added by ${ADDED_BY[s.via]}`:""}`}>{s.outlet}</a>
    {s.origin!==s.outlet&&s.attribution!=="company"&&<span className="muted"> (via {s.origin})</span>}</span>)}</>;
}

type Dot={t:number;v:number;point:LabPoint};
const LOG_TICKS=[0.01,0.03,0.1,0.3,1,3,10,30,100,300];
type Range="All"|"Since 2024"|"12 months";
// Run-rate over time, one line per lab through its confirmed and likely points on its own basis (Anthropic gross, OpenAI
// net); single-source points, superseded reports and figures on the other basis are grey dots off the line, and run-rate
// targets (optional) hollow diamonds.
function RunRateChart({points,now}:{points:LabPoint[];now:string}){
  const [scale,setScale]=useState<"Log"|"Linear">("Log"),[range,setRange]=useState<Range>("All"),[targets,setTargets]=useState(true);
  const from=range==="All"?0:range==="Since 2024"?Date.parse("2024-01-01"):Date.parse(now)-366*86400_000;
  const dot=(p:LabPoint):Dot=>({t:Date.parse(p.asOf),v:p.value/1e9,point:p});
  const rr=points.filter(p=>p.metric==="run-rate"&&Date.parse(p.asOf)>=from);
  const onLine=(p:LabPoint)=>!p.superseded&&p.confidence!=="single"&&basisOf(p)===OWN_BASIS[p.lab];
  const lines=LAB_IDS.map(lab=>({lab,dots:rr.filter(p=>p.lab===lab&&onLine(p)).map(dot)}));
  const grey=rr.filter(p=>!onLine(p)).map(dot);
  const aims=targets?points.filter(p=>p.metric==="projection"&&p.projects==="run-rate"&&Date.parse(p.asOf)>=from).map(dot):[];
  const all=[...lines.flatMap(l=>l.dots),...grey,...aims];
  if(!all.length)return <Note>No run-rate figures in this range.</Note>;
  // Log ticks from the one below the smallest value to the one above the largest; time ticks on each year's start (and
  // mid-year when the range is short).
  const lo=Math.min(...all.map(d=>d.v)),hi=Math.max(...all.map(d=>d.v)),t0=Math.min(...all.map(d=>d.t)),t1=Math.max(...all.map(d=>d.t));
  const floor=[...LOG_TICKS].reverse().find(v=>v<=lo)??LOG_TICKS[0],ceil=LOG_TICKS.find(v=>v>=hi)??LOG_TICKS.at(-1)!;
  const logTicks=LOG_TICKS.filter(v=>v>=floor&&v<=ceil),short=t1-t0<2.5*365*86400_000;
  const timeTicks:number[]=[];
  for(let y=new Date(t0).getUTCFullYear();y<=new Date(t1).getUTCFullYear()+1;y++)for(const m of short?[0,6]:[0]){const t=Date.UTC(y,m,1);if(t>=t0&&t<=t1)timeTicks.push(t);}
  const shape=(lab:LabId|null,kind:"dot"|"grey"|"aim")=>function Shape(props:unknown){
    const {cx,cy}=props as {cx:number;cy:number;payload:Dot};const color=lab?LABS[lab].color:"var(--faint)";
    if(kind==="aim")return <path d={`M${cx},${cy-6}L${cx+6},${cy}L${cx},${cy+6}L${cx-6},${cy}Z`} fill="var(--bg)" stroke={LABS[(props as {payload:Dot}).payload.point.lab].color} strokeWidth={1.5} strokeDasharray="2 1.5"/>;
    if(kind==="grey")return <circle cx={cx} cy={cy} r={4} fill="var(--bg)" stroke="var(--faint)" strokeWidth={1.5}/>;
    const c=(props as {payload:Dot}).payload.point.confidence;
    return <circle cx={cx} cy={cy} r={c==="confirmed"?4:3.5} fill={c==="confirmed"?color:"var(--bg)"} stroke={color} strokeWidth={c==="confirmed"?0:2}/>;
  };
  return <div className="box-body">
    <div style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"center"}}>
      <ChartKey lines={[...LAB_IDS.map(l=>({key:l,name:LABS[l].name,color:LABS[l].color}))]}/>
      <span className="small-text muted">● confirmed · ○ likely · <span style={{color:"var(--faint)"}}>○</span> single, superseded or other basis{targets?" · ◇ target":""}</span>
      <span style={{marginLeft:"auto",display:"flex",gap:8,alignItems:"center"}}>
        <label className="small-text" style={{display:"flex",gap:4,alignItems:"center"}}><input type="checkbox" checked={targets} onChange={e=>setTargets(e.target.checked)}/>Targets</label>
        <Segmented options={["All","Since 2024","12 months"] as const} value={range} onChange={setRange} label="Range"/>
        <Segmented options={["Log","Linear"] as const} value={scale} onChange={setScale} label="Scale"/>
      </span>
    </div>
    <div style={{height:320}}><ResponsiveContainer width="100%" height="100%"><ScatterChart margin={{top:8,right:12,left:0,bottom:0}}>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
      <XAxis type="number" dataKey="t" scale="time" domain={[t0,t1]} ticks={timeTicks} tickFormatter={v=>{const d=new Date(Number(v));return d.getUTCMonth()===0?String(d.getUTCFullYear()):tick(d.toISOString());}} {...axis}/>
      <YAxis type="number" dataKey="v" width={52} scale={scale==="Log"?"log":"linear"} domain={scale==="Log"?[floor,ceil]:[0,"auto"]}
        ticks={scale==="Log"?logTicks:undefined} allowDataOverflow tickFormatter={v=>usd(Number(v)*1e9)} {...axis}/>
      <Tooltip cursor={false} content={({active,payload})=>{
        const d=active?(payload?.[0]?.payload as Dot|undefined):undefined;if(!d)return null;const p=d.point;
        return <div style={{border:"1px solid var(--rule)",background:"var(--bg)",padding:"4px 7px",fontSize:11,maxWidth:300}}>
          <div style={{fontWeight:700}}>{LABS[p.lab].name} · {metricLabel(p)}</div>
          <div>{shown(p)} · as of {dayName(p.asOf)}{p.superseded?" · superseded":""}{p.basis?` · ${p.basis} basis`:""}</div>
          <div className="muted">Reported {dayName(p.reported)} · {CONFIDENCE[p.confidence].label} ({p.sources.some(s=>s.attribution==="company")?"company statement":`${p.origins} origin${p.origins===1?"":"s"}`})</div>
          <div>{origins(p.sources).join(", ")}</div>
          {p.note&&<div className="muted" style={{whiteSpace:"normal"}}>{p.note}</div>}
        </div>;
      }}/>
      {lines.map(l=><Scatter key={l.lab} name={LABS[l.lab].name} data={l.dots} line={{stroke:LABS[l.lab].color,strokeWidth:2}} shape={shape(l.lab,"dot")} isAnimationActive={false}/>)}
      <Scatter name="Single, superseded or other basis" data={grey} shape={shape(null,"grey")} isAnimationActive={false}/>
      {aims.length>0&&<Scatter name="Targets" data={aims} shape={shape(null,"aim")} isAnimationActive={false}/>}
    </ScatterChart></ResponsiveContainer></div>
  </div>;
}

type MetricFilter="All"|"Run-rate"|"Revenue"|"Projections";
const ADDED_BY={scan:"the headline scan",epoch:"Epoch AI's records",run:"the compute tracker's daily run"} as const;
const ADDED_TAG={scan:"Scan",epoch:"Epoch",run:"Run"} as const;
function PointsTable({points}:{points:LabPoint[]}){
  const [lab,setLab]=useState<"All"|"Anthropic"|"OpenAI">("All"),[metric,setMetric]=useState<MetricFilter>("All");
  const rows=points.filter(p=>(lab==="All"||LABS[p.lab].name===lab)&&(metric==="All"||(metric==="Run-rate"?p.metric==="run-rate":metric==="Revenue"?p.metric==="revenue":p.metric==="projection")));
  const cols:Column<LabPoint>[]=[
    {key:"lab",label:"Lab",value:p=>LABS[p.lab].name},
    {key:"metric",label:"Metric",value:p=>metricLabel(p)},
    {key:"value",label:"Value",num:true,value:p=>p.value},
    {key:"asOf",label:"As of",value:p=>p.asOf,title:"The day the figure refers to: a run-rate's measurement day, a revenue period's last day, a projection's target"},
    {key:"reported",label:"Reported",value:p=>p.reported,title:"When the figure first became public (the table starts with the latest)"},
    {key:"conf",label:"Confidence",value:p=>({confirmed:0,likely:1,single:2})[p.confidence],title:"Confirmed: company, CEO or filing, or 3+ independent origins · Likely: 2 · Single: 1"},
    {key:"src",label:"Sources"},
  ];
  return <>
    <div className="box-body" style={{flexDirection:"row",flexWrap:"wrap",gap:8,paddingBottom:0}}>
      <Segmented options={["All","Anthropic","OpenAI"] as const} value={lab} onChange={setLab} label="Lab"/>
      <Segmented options={["All","Run-rate","Revenue","Projections"] as const} value={metric} onChange={setMetric} label="Metric"/>
      <span className="small-text muted">{rows.length} of {points.length} points</span>
    </div>
    <div className="table-wrap"><SortTable rows={rows} columns={cols} initial={{key:"reported",dir:"desc"}} rowKey={p=>p.id} row={p=><tr className={p.superseded||p.confidence==="single"?"subtle":""}>
      <td><strong style={{color:LABS[p.lab].color}}>{LABS[p.lab].name}</strong></td>
      <td>{metricLabel(p)}{p.superseded&&<span className="tag tag-warn" title={`Corrected by ${p.superseded}`}>Superseded</span>}
        {p.basis&&<span className="tag" title={p.basis==="gross"?"Gross: counts sales through cloud partners at full price (Anthropic's basis), not this lab's own":"Net: leaves out sales through cloud partners (OpenAI's basis), not this lab's own"}>{p.basis==="gross"?"Gross":"Net"}</span>}
        {p.id.startsWith("scan-")&&<span className="tag" title={`Added ${stamp(p.added)} by ${ADDED_BY[p.sources.find(x=>x.via)?.via??"scan"]}`}>{ADDED_TAG[p.sources.find(x=>x.via)?.via??"scan"]}</span>}</td>
      <td className="number" title={p.note||undefined}><strong>{shown(p)}</strong></td>
      <td>{p.metric==="revenue"?periodLabel(p.period):dayName(p.asOf)}</td>
      <td className="muted">{dayName(p.reported)}</td>
      <td><Conf c={p.confidence}/> <span className="muted small-text">{p.sources.some(s=>s.attribution==="company")?"company":`${p.origins} origin${p.origins===1?"":"s"}`}</span></td>
      <td className="notes" style={{whiteSpace:"normal",minWidth:300}}><Sources sources={p.sources}/>{p.note&&<div className="muted small-text">{p.note}</div>}</td>
    </tr>}/></div>
  </>;
}

function Pending({data}:{data:LabsData}){
  if(!data.pending.length)return <p className="box-body muted">No unconfirmed figures in the last 60 days{data.repeats?` (${data.repeats} headlines repeated figures already in the history)`:""}.</p>;
  const byId=new Map(data.points.map(p=>[p.id,p]));
  return <div className="table-wrap"><table className="tbl"><thead><tr><th>Lab</th><th>Figure</th><th>As of</th><th>Confidence</th><th>Headlines</th></tr></thead><tbody>
    {data.pending.map(c=>{const conflict=c.conflict?byId.get(c.conflict):null;return <tr key={c.id} style={c.confidence==="single"?{opacity:.55}:undefined}>
      <td><strong style={{color:LABS[c.lab].color}}>{LABS[c.lab].name}</strong></td>
      <td><strong>{shown(c)}</strong> <span className="muted">{metricLabel(c)}</span>
        {conflict&&<div className="small-text" style={{color:"var(--warn)"}}>Conflicts with the confirmed {usd(conflict.value)} as of {dayName(conflict.asOf)}</div>}</td>
      <td>{c.asOfText} <span className="muted">({c.metric==="revenue"?periodLabel(c.period):dayName(c.asOf)})</span></td>
      <td><Conf c={c.confidence}/> <span className="muted small-text">{c.origins.filter(o=>o!=="(secondary coverage)").join(", ")||"secondary coverage only"}</span></td>
      <td className="notes" style={{whiteSpace:"normal",minWidth:260}}>{c.claims.slice(0,4).map(k=><div key={k.id}><a href={k.url} target="_blank" rel="noreferrer">{k.title}</a> <span className="muted small-text">{k.outlet}, {dayName(k.published)}</span></div>)}
        {c.claims.length>4&&<div className="muted small-text">and {c.claims.length-4} more</div>}</td>
    </tr>;})}
  </tbody></table></div>;
}

export function LabsPage(){
  const {data,scanning,error,scanNow,dismiss}=useLabs();
  const summaries=useMemo(()=>data?LAB_IDS.map(l=>labSummary(data.points,l)):[],[data]);
  if(!data)return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Loading the labs history…</div>;
  const s=data.scan,busy=scanning||s.busy;
  const scanButton=<button className="link" disabled={busy} onClick={()=>void scanNow()} title="Search Google News for new revenue headlines now">{busy?"Scanning…":"Scan now"}</button>;
  return <>
    {error&&<div className="alert" role="alert"><span>{error}</span><button className="link" onClick={dismiss}>Dismiss</button></div>}
    {busy&&<div className="inline-status" role="status"><RefreshCw size={13} className="spin"/>Searching Google News for revenue headlines…</div>}
    {summaries.map(m=><div key={m.lab} className="metrics" style={{marginBottom:8}}>
      <Metric label={`${m.name} · latest confirmed run-rate`} value={m.latest?shown(m.latest):"—"}
        note={m.latest?`As of ${dayName(m.latest.asOf)} · ${m.latest.sources.some(x=>x.attribution==="company")?"company":`${m.latest.origins} origins`}`:"No confirmed run-rate yet"}/>
      <Metric label="Growth vs 6 months earlier" value={times(m.back6?.growth)} valueTone={m.back6?"pos":""}
        note={m.back6?`From ${usd(m.back6.value)} on ${dayName(m.back6.day)}${m.back6.from.id!==m.back6.to.id?", between reports":""}`:"Not enough history"}/>
      <Metric label="Growth vs 12 months earlier" value={times(m.back12?.growth)} valueTone={m.back12?"pos":""}
        note={m.back12?`From ${usd(m.back12.value)} on ${dayName(m.back12.day)}${m.back12.from.id!==m.back12.to.id?", between reports":""}`:"Not enough history"}/>
      <Metric label="Newest report, any confidence" value={m.newer?shown(m.newer):"Same"}
        note={m.newer?`As of ${dayName(m.newer.asOf)} · ${m.newer.confidence} (${m.newer.origins} origin${m.newer.origins===1?"":"s"})`:"The latest confirmed figure is also the newest"}/>
    </div>)}
    <Box title="Annualized revenue (run-rate)" note="US$ · hover a point for its sources">
      <RunRateChart points={data.points} now={data.now}/>
      <p className="box-foot">A run-rate annualizes recent revenue (Anthropic: the last 28 days of usage × 13 plus monthly subscriptions × 12; OpenAI&apos;s is reported as roughly the last month × 12). It is not revenue booked over a year, which the table lists separately. Growth compares the latest confirmed run-rate with the run-rate 6 and 12 months before, read between the nearest confirmed or likely reports on a log scale.</p>
    </Box>
    <Box title="Every data point" note={`${data.seed.points} from the historical import, ${data.points.length-data.seed.points} added since (headline scan, Epoch AI, daily run)`}>
      <PointsTable points={data.points}/>
      <p className="box-foot">Run-rate, revenue over a period and projections are kept apart; valuations, funding rounds, compute commitments and partners&apos; revenue from a lab are never recorded. Several outlets repeating one report count as one origin (shown as &ldquo;via&rdquo;). Hover a source for its headline and date. A Gross or Net tag marks a run-rate on the other basis than the lab&apos;s own (Anthropic reports gross, counting sales through cloud partners at full price; OpenAI net): it stays off the chart&apos;s line and growth, and the Compute tracker uses it for revenue per GW on that basis.</p>
    </Box>
    <Box title="Pending claims" note="Headline figures not yet confirmed: two origins are likely, one is a single source (grey)" action={scanButton}>
      <Pending data={data}/>
      <p className="box-foot">
        {s.scannedAt?`Last scan ${stamp(s.scannedAt)}`:"Not scanned yet"}{s.next&&` · next ${stamp(s.next)}`} · {s.searches.length} Google News searches every 2.5 hours while the app is open
        {s.queries.length>0&&` · ${s.queries.reduce((n,q)=>n+q.items,0)} headlines read, ${data.claims} claims kept`}
        {` · ${data.epoch.records} Epoch AI run-rate records${data.epoch.at?` (data of ${stamp(data.epoch.at)})`:""}${data.findings?` and ${data.findings} finds from the compute tracker's daily run`:""} triangulated with them`}
        {s.error&&<span style={{color:"var(--neg)"}}> · Last attempt failed: {s.error}</span>}
        {s.queries.some(q=>q.error)&&<span style={{color:"var(--warn)"}}> · {s.queries.filter(q=>q.error).map(q=>`“${q.query}” failed (${q.error})`).join("; ")}</span>}
      </p>
    </Box>
  </>;
}
