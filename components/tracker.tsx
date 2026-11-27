import "./tracker.css";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, ErrorBar, LabelList, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Note } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { EconomyPage } from "@/components/economy";
import { useTracker } from "@/hooks/use-tracker";
import { bridge, bridgeWriteup, identifiedPath, judgedGrowth, labSummary, unitEcon, type BridgeStep, type BridgeView, type LabSummary } from "@/lib/tracker/calc";
import { DATASET_SOURCES, DATASET_TITLES, ECON_IDS, LABS, TRACKER_IDS, type Change, type DatasetId, type Deal, type Estimate, type House, type Lab, type RevenueFigure, type Site, type TrackerData } from "@/lib/tracker/types";
import { dayName, monthName, pct, stamp } from "@/lib/format";
import { LABS as LAB_INFO } from "@/lib/labs/types";

// The compute tracker (moved here from the claude.ai AI Compute Tracker dashboard): how many GW of IT power Anthropic and
// OpenAI have running, contracted and planned, from Epoch AI's site data, company posts, filings and the press, updated by
// the daily research run; and the AI economy page from Epoch AI's databases.
// Each lab in its Frontier labs colour, as on the AI economy page.
export const LAB_COLOR:Record<Lab,string>={Anthropic:LAB_INFO.anthropic.color,OpenAI:LAB_INFO.openai.color};
const BASES=["Gross","Net"] as const;
type Basis=typeof BASES[number];
const VIEWS:{id:BridgeView;label:string}[]=[{id:"method",label:"From reported total"},{id:"site",label:"By site"},{id:"timeline",label:"By date"}];
const gw=(v:number|null|undefined,d=1)=>v==null||!Number.isFinite(v)?"—":`${v.toFixed(d)} GW`;
const range=(lo:number|null|undefined,hi:number|null|undefined)=>lo==null?"—":hi==null||lo===hi?gw(lo):`${lo}–${hi} GW`;
const usdB=(v:number|null|undefined,d=1)=>v==null||!Number.isFinite(v)?"—":`$${v.toFixed(d)}B`;
const Link=({url,children}:{url:string|null|undefined;children:React.ReactNode})=>url?<a href={url} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>;
// A dataset is stale when its last run (changed or checked) is two days old: the daily run has stopped.
const stale=(at:string|undefined,now:string)=>!at||Date.parse(now)-Date.parse(at)>48*3600_000;

function Loading({error}:{error:string}){return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Loading the compute tracker…</div>;}

export function TrackerPage(){
  const {data,error}=useTracker();
  const [basis,setBasis]=useState<Basis>("Gross"),[view,setView]=useState<BridgeView>("method"),[pathLab,setPathLab]=useState<Lab>("Anthropic");
  if(!data)return <Loading error={error}/>;
  const d=data.datasets,summary=labSummary(d.sites,d.estimates,d.deals),unit=unitEcon(data.revenue,d.house,summary),steps=bridge(d.sites,d.site_steps,d.house,d.estimates);
  const house=(lab:Lab)=>d.house.find(h=>h.lab===lab),s=(lab:Lab)=>summary.find(x=>x.lab===lab)!,u=(lab:Lab)=>unit.find(x=>x.lab===lab)!;
  const perGw=(lab:Lab)=>basis==="Gross"?u(lab).arr_per_gw_b:u(lab).arr_per_gw_net_b;
  const asOf=house("Anthropic")?.as_of,run=data.updated.house;
  return <>
    {error&&<div className="alert" role="alert"><span>{error}</span></div>}
    {stale(run?.at,data.now)&&<Note>The daily research run last updated the tracker {stamp(run?.at)}. It runs each morning (see the README&apos;s Compute tracker section); until it runs again these figures may be out of date.</Note>}
    <Box title="Capacity by lab" note={`GW of IT power running · house estimate as of ${dayName(asOf)}, updated ${stamp(run?.at)}`} action={<Segmented options={BASES} value={basis} onChange={setBasis} label="Revenue basis"/>}>
      <div className="lab-cards">{LABS.map(lab=><LabCard key={lab} lab={lab} house={house(lab)} summary={s(lab)} perGw={perGw(lab)} revenue={data.revenue.find(r=>r.lab===lab)?.[basis==="Gross"?"gross":"net"]??null} basis={basis}/>)}</div>
      <p className="box-foot">The bar: identified sites (solid; Epoch-tracked, a floor), the rest of the house estimate (pale) and its range, against the year-end target (the tick). Revenue per GW: {basis==="Gross"?"gross run-rate (cloud-partner sales at full price, as Anthropic reports; OpenAI disputes its ~$70B)":"net run-rate (without cloud-partner sales, as OpenAI reports; Anthropic's isn't reported)"} from the Frontier labs tab, divided by the house estimate. Pipeline: signed or reported deals not yet running, de-duplicated, talks left out.</p>
    </Box>
    <Box title="How the house estimate is built" note="From zero to the house estimate, per lab" action={<Segmented options={VIEWS.map(v=>v.label)} value={VIEWS.find(v=>v.id===view)!.label} onChange={l=>setView(VIEWS.find(v=>v.label===l)!.id)} label="Bridge view"/>}>
      <div className="cols-2 box-body">{LABS.map(lab=>{const rows=steps.filter(x=>x.lab===lab&&x.view===view).sort((a,b)=>a.order-b.order);
        return <div key={lab}><h3><span className="lab-dot" style={{background:LAB_COLOR[lab]}}/>{lab}</h3><Waterfall rows={rows} color={LAB_COLOR[lab]}/><BridgeCaption rows={rows} house={house(lab)} view={view}/></div>;})}</div>
      <p className="box-foot">{view==="method"?"From reported total: the lab's latest running total from the company or the press (analyst estimates aside), plus the capacity Epoch has seen come online at its tracked sites since. ":view==="site"?"By site: each counted Epoch-tracked site at the IT MW the lab counts, largest first. ":"By date: each dated step in which Epoch saw a counted site's capacity come online, oldest first. "}Solid: reported or tracked capacity. Pale: capacity a reported total implies outside tracked sites. Dashed: the judgment step, the only part not observed. Hover a bar for its source.</p>
      <details className="inline-details box-body"><summary>Bridge steps</summary><div className="table-wrap tracker-scroll"><BridgeTable rows={steps.filter(x=>x.view===view)}/></div></details>
    </Box>
    <WriteupBox data={data}/>
    <Box title="Capacity path" note="Running capacity in GW over time" action={<Segmented options={LABS} value={pathLab} onChange={setPathLab} label="Lab"/>}>
      <div className="box-body"><CapacityPath data={data} lab={pathLab} summary={s(pathLab)}/></div>
      <p className="box-foot">Identified sites: the IT power Epoch dates at the lab&apos;s counted sites, added up (it reaches back before the tracker started). House estimate: the tracker&apos;s judgment on each day it ran (rebuilt from its changelog before October 30, 2026). Reported: dated running totals from companies, the press and analysts (bars: the range). Dashed: the lab&apos;s own year-end targets.</p>
    </Box>
    <Box title="What changed" note="Every update the daily run makes, newest first">
      <div className="table-wrap tracker-scroll"><ChangesTable rows={d.changes}/></div>
      <p className="box-foot">Nothing new on a day means no source moved a number. &quot;Needs review&quot; rows are items the run left unchanged because the source was unclear.</p>
    </Box>
    <SitesBox sites={d.sites}/>
    <DealsBox deals={d.deals}/>
    <Box title="Reported estimates" note="Dated figures from companies, press and analysts">
      <div className="table-wrap"><EstimatesTable rows={d.estimates}/></div>
    </Box>
    <Box title="How the numbers work">
      <div className="box-body methodology-text">
        <p><b>House estimate.</b> A judgment of capacity running today, built from the latest dated estimate plus capacity disclosed as coming online since, and kept below the lab&apos;s year-end target. It is not a disclosed figure. The bridge shows the build from zero.</p>
        <p><b>Identified sites.</b> IT power at large sites Epoch AI tracks, where the lab is a confident, likely or speculative user. It misses capacity inside general cloud regions (most Google TPU and Azure capacity), so it is a floor.</p>
        <p><b>Shared sites.</b> Colossus 2 has several confident users (Anthropic, Cursor, SpaceXAI) and no disclosed split, so it is shown but not counted. Microsoft&apos;s Fairwater and Goodyear sites, and the sites where Epoch&apos;s attribution is speculative, are counted in full even though the split isn&apos;t disclosed; the Lab&apos;s share column marks each case.</p>
        <p><b>Pipeline.</b> Signed or reported deals, de-duplicated: chip-vendor aggregates and site lists that overlap other rows are left out, as are talks.</p>
        <p><b>Revenue per GW.</b> Latest annualized run-rate revenue divided by the house estimate, on the basis chosen above.</p>
        <p><b>Units.</b> GW of critical IT power (chips and servers), not total facility power, which runs 20–40% higher with cooling. A source giving only facility power is divided by 1.25, and the row says so.</p>
      </div>
    </Box>
    <SourcesBox data={data} ids={TRACKER_IDS} revenue/>
  </>;
}

// One lab at a glance: GW running and its range; a bar of identified sites, the rest of the estimate and its range against the
// year-end target; then share of target, revenue per GW and pipeline.
function LabCard({lab,house:h,summary:x,perGw,revenue:r,basis}:{lab:Lab;house:House|undefined;summary:LabSummary;perGw:number|null;revenue:RevenueFigure|null;basis:Basis}){
  const target=x.ye26_target_gw,scale=Math.max(target??0,h?.high_gw??0,x.identified_gw)*1.06||1,pc=(v:number)=>`${Math.max(0,Math.min(100,v/scale*100))}%`,c=LAB_COLOR[lab];
  return <div className="lab-card">
    <div className="lab-card-head"><span className="lab-dot" style={{background:c}}/><strong>{lab}</strong></div>
    <div><span className="metric-value">{gw(h?.mid_gw)}</span> <span className="muted">running · range {range(h?.low_gw,h?.high_gw)}</span></div>
    <div className="cap-meter" aria-hidden="true">
      <i style={{left:0,width:pc(x.identified_gw),background:c}}/>
      {h&&<i className="cap-rest" style={{left:pc(x.identified_gw),width:pc(Math.max(0,h.mid_gw-x.identified_gw)),background:c}}/>}
      {h&&<i className="cap-range" style={{left:pc(h.low_gw),width:pc(h.high_gw-h.low_gw)}}/>}
      {target!=null&&<i className="cap-target" style={{left:pc(target)}}/>}
    </div>
    <div className="cap-scale"><span>Identified sites {gw(x.identified_gw)}</span>{target!=null&&<span>Year-end target {gw(target)}</span>}</div>
    <div className="lab-card-stats">
      <div><strong>{h&&target?pct(h.mid_gw/target,0):"—"}</strong><span>of the year-end target{x.ye27_target_gw!=null?`; ${gw(x.ye27_target_gw)} by end-2027`:""}</span></div>
      <div title={r?`${r.source} · ${r.confidence} · as of ${dayName(r.as_of)}${r.newer?` · newer, ${r.newer.confidence}: $${r.newer.value_b}B (${dayName(r.newer.as_of)})`:""}`:undefined}><strong>{usdB(perGw)}</strong><span>revenue per GW ({r?`$${r.value_b.toFixed(0)}B ${basis.toLowerCase()} run-rate`:`no ${basis.toLowerCase()} figure`})</span></div>
      <div><strong>{gw(x.pipeline_gw)}</strong><span>announced pipeline</span></div>
    </div>
  </div>;
}

// The reported-total bridge written out, one lab at a time: where it starts and what that already holds, why each addition is
// new to the lab, what the judgment is and the evidence around it, the checks, and what could make it wrong.
function WriteupBox({data}:{data:TrackerData}){
  const [lab,setLab]=useState<Lab>("Anthropic");
  const w=bridgeWriteup(data.datasets,lab),g=(v:number,d=2)=>`${v.toFixed(d)} GW`;
  return <Box title="How the bridge is built, and how sure it is" note="The From reported total view, written out" action={<Segmented options={LABS} value={lab} onChange={setLab} label="Lab"/>}>
    {!w?<p className="small-empty">{lab} has no running total from the company or the press to start from.</p>:<div className="box-body writeup">
      <p>The bridge starts from a running total that was reported for {lab}, adds only capacity that is new to {lab} since that date, and leaves one step to judgment. That works if three things hold: the start total counts everything running on its date; each later step is capacity Epoch dates after that date, or a site that became {lab}&apos;s after it, so it cannot already be in the total; and the judgment covers only growth no source has observed. Below, each step with its evidence, then the checks and what could break them.</p>
      <h3>1. Start: {g(w.base.gw)} running on {dayName(w.base.date)}</h3>
      <p><Link url={w.base.url}>{w.base.source}</Link> put {lab} at {w.base.low===w.base.high?w.base.low:`${w.base.low}–${w.base.high}`} GW ({w.base.sourceType.toLowerCase()}); the bridge uses {w.base.low===w.base.high?"it":"the midpoint"}. {w.base.note}</p>
      <p>Being a total, it already holds the {g(w.base.trackedThen)} Epoch had at {lab}&apos;s tracked sites by then{w.base.trackedSites.length?` (${w.base.trackedSites.map(x=>`${x.site} ${x.gw.toFixed(2)}`).join(", ")})`:""} and {g(w.base.elsewhere)} elsewhere: cloud regions and sites Epoch does not tie to {lab}. None of that is added again.</p>
      <h3>2. Added since: +{g(w.sourced-w.base.gw)} at {w.additions.length} sites</h3>
      <div className="table-wrap"><table className="tbl"><thead><tr><th>Site</th><th className="number">GW</th><th>Dated</th><th>Why it is new to {lab}</th><th>Caveats</th></tr></thead><tbody>
        {w.additions.map(a=><tr key={a.site}><td><Link url={a.url}>{a.site}</Link><div className="muted small-text">{a.tier}</div></td><td className="number">+{a.gw.toFixed(2)}</td><td className="nowrap">{a.dates.map(x=>dayName(x)).join(", ")}</td>
          <td className="name wide">{a.why}</td><td className="name wide muted">{a.caveats.join(" ")||"None"}</td></tr>)}
      </tbody></table></div>
      <p>Start total plus these additions: <strong>{g(w.sourced)}</strong>, every part of it reported or observed.</p>
      <h3>3. Judgment: +{g(w.judgment.gw)} ({pct(w.judgment.share,0)} of the {g(w.mid,1)} estimate)</h3>
      <p>{w.judgment.what?<>Assumed to be {w.judgment.what}. </>:null}The tracker&apos;s reasoning: &ldquo;{w.judgment.basis}&rdquo;</p>
      <ul>
        {w.laterEstimates.map(e=><li key={e.date+e.source}>{e.source} ({dayName(e.date)}) put {lab} at {e.low===e.high?e.low:`${e.low}–${e.high}`} GW, when the start total plus tracked additions was {g(e.sourcedThen)}: {e.gapHigh<0?"below the sourced figure":`${Math.max(0,e.gapLow).toFixed(2)}–${e.gapHigh.toFixed(2)} GW of untracked growth by then`}.</li>)}
        {w.judgment.deals.map(x=><li key={x.partner}><Link url={x.url}>{x.partner}</Link>: {x.gw!=null?`${x.gw} GW`:"size not disclosed"}, {x.status.toLowerCase()}, {x.timing}. Context, not added: some of it may run at tracked sites already.</li>)}
        <li>The house range is {w.low}–{w.high} GW{w.judgment.target!=null?`, and the mid is kept below the ${w.judgment.target} GW year-end target`:""}.</li>
      </ul>
      <h3>Checks</h3>
      <ul className="writeup-checks">{w.checks.map(c=><li key={c.label} className={c.ok?"ok":"bad"}><strong>{c.ok?"✓":"!"} {c.label}.</strong> {c.detail}</li>)}</ul>
      <h3>What could make it wrong</h3>
      <ul>{w.risks.map(r=><li key={r}>{r}</li>)}</ul>
    </div>}
  </Box>;
}

// Under each bridge: how much of the estimate is judgment and what it is assumed to be, and where the rest comes from.
function BridgeCaption({rows,house:h,view}:{rows:BridgeStep[];house:House|undefined;view:BridgeView}){
  const j=rows.find(r=>r.kind==="Judgment"),base=rows.find(r=>r.id.endsWith("-m-base")),implied=rows.find(r=>r.kind==="Implied"),mid=h?.mid_gw;
  if(!j||!mid)return null;
  const what=judgedGrowth(h);
  return <p className="bridge-caption small-text">
    {j.gw>=0?<>Only the dashed <strong>+{j.gw.toFixed(2)} GW</strong> ({pct(j.gw/mid,0)} of the estimate) is judgment{what?<>: {what}</>:""}. </>:<>The tracked capacity is above the estimate by {Math.abs(j.gw).toFixed(2)} GW (a haircut for shared sites counted in full). </>}
    {view==="method"&&base?<>It starts from {base.gw.toFixed(2)} GW running on {dayName(base.as_of)}, reported by {base.source}, and adds the capacity Epoch saw come online at tracked sites since.</>
      :implied?<>The pale {implied.gw.toFixed(2)} GW is implied, not judged: the running total reported for {dayName(implied.as_of)}, less the capacity at tracked sites then.</>:null}
  </p>;
}

// A bridge as floating bars, top to bottom: sites in a shade of the lab's colour (implied capacity paler), subtotals and the
// total in the full colour, the judgment step outlined and dashed.
function Waterfall({rows,color}:{rows:BridgeStep[];color:string}){
  if(!rows.length)return <p className="small-empty">No steps for this view.</p>;
  const data=rows.map(r=>({...r,span:[Math.min(r.start,r.end),Math.max(r.start,r.end)] as [number,number]}));
  const fill=(k:BridgeStep["kind"])=>k==="Judgment"?"transparent":color,opacity=(k:BridgeStep["kind"])=>k==="Subtotal"||k==="Total"?1:k==="Implied"?.3:.55;
  return <div className="chart-frame" style={{height:Math.max(160,data.length*24+40)}}><ResponsiveContainer width="100%" height="100%">
    <BarChart data={data} layout="vertical" margin={{top:4,right:44,left:0,bottom:0}} barCategoryGap={3}>
      <CartesianGrid horizontal={false} stroke="var(--chart-grid)"/>
      <XAxis type="number" domain={[0,"auto"]} tickFormatter={v=>`${v}`} {...axis}/>
      <YAxis type="category" dataKey="step" width={190} interval={0} tick={{fill:"var(--ink)",fontSize:10}} axisLine={{stroke:"var(--ink)"}} tickLine={false}/>
      <Tooltip formatter={(_v,_n,item)=>{const r=item.payload as BridgeStep;return [`${r.gw>0&&r.kind!=="Subtotal"&&r.kind!=="Total"?"+":""}${r.gw.toFixed(3)} GW`,r.kind];}} {...tip}/>
      <Bar dataKey="span" isAnimationActive={false}>
        {data.map(r=><Cell key={r.id} fill={fill(r.kind)} fillOpacity={opacity(r.kind)} stroke={r.kind==="Judgment"?color:undefined} strokeDasharray={r.kind==="Judgment"?"4 3":undefined} strokeWidth={r.kind==="Judgment"?1.5:0}/>)}
        <LabelList dataKey="gw" position="right" formatter={(v:unknown)=>typeof v==="number"?v.toFixed(2):""} style={{fill:"var(--ink-2)",fontSize:10}}/>
      </Bar>
    </BarChart></ResponsiveContainer></div>;
}

function BridgeTable({rows}:{rows:BridgeStep[]}){
  const cols:Column<BridgeStep>[]=[{key:"lab",label:"Lab",value:r=>r.lab},{key:"step",label:"Step",value:r=>r.step},{key:"kind",label:"Type",value:r=>r.kind},
    {key:"gw",label:"GW",num:true,value:r=>r.gw},{key:"as_of",label:"As of",value:r=>r.as_of},{key:"basis",label:"Basis"},{key:"source",label:"Source",value:r=>r.source}];
  return <SortTable rows={rows} columns={cols} rowKey={r=>r.id} row={r=><tr><td>{r.lab}</td><td>{r.step}</td><td>{r.kind}</td><td className="number">{r.gw.toFixed(3)}</td><td>{dayName(r.as_of)}</td><td className="name wide muted">{r.basis}</td><td><Link url={r.url}>{r.source??"—"}</Link></td></tr>}/>;
}

// One lab's running capacity on a time axis: identified sites (steps), the house estimate by day, reported running totals
// with their ranges, and the lab's targets from today's house estimate.
function CapacityPath({data,lab,summary}:{data:TrackerData;lab:Lab;summary:LabSummary}){
  const d=data.datasets,t=(day:string)=>Date.parse(day+"T00:00:00Z"),rows=new Map<number,Record<string,number|[number,number]>>();
  const put=(day:string,key:string,v:number|[number,number])=>{const k=t(day),row=rows.get(k)??{t:k};row[key]=v;rows.set(k,row);};
  identifiedPath(d.site_steps,lab).forEach(p=>put(p.date,"identified",p.gw));
  data.history.filter(h=>h.lab===lab).forEach(h=>put(h.date,"house",h.mid_gw));
  d.estimates.filter(e=>e.lab===lab&&e.metric==="Operational").forEach(e=>{const lo=e.gw_low??e.gw_high,hi=e.gw_high??e.gw_low;if(lo==null||hi==null)return;const mid=(lo+hi)/2;put(e.date,"reported",mid);put(e.date,"reportedRange",[mid-lo,hi-mid]);});
  const h=d.house.find(x=>x.lab===lab);
  if(h){put(h.as_of,"target",h.mid_gw);if(summary.ye26_target_gw!=null)put("2026-12-31","target",summary.ye26_target_gw);if(summary.ye27_target_gw!=null)put("2027-12-31","target",summary.ye27_target_gw);}
  const chart=[...rows.values()].sort((a,b)=>(a.t as number)-(b.t as number)),c=LAB_COLOR[lab];
  const lines:LineSpec[]=[{key:"identified",name:"Identified sites",color:c,width:1.5},{key:"house",name:"House estimate (mid)",color:"var(--ink)"},{key:"reported",name:"Reported running",color:"var(--chart-level)"},{key:"target",name:"Lab targets",color:c,dashed:true}];
  const fmt=(v:number)=>`${v.toFixed(v<10?1:0)}`;
  return <><ChartKey lines={lines}/><div className="chart-frame" style={{height:300}}><ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={chart} margin={{top:6,right:12,left:0,bottom:0}}>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
      <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]} tickFormatter={v=>monthName(new Date(Number(v)).toISOString())} minTickGap={40} {...axis}/>
      <YAxis width={40} domain={[0,"auto"]} tickFormatter={v=>fmt(Number(v))} {...axis}/>
      <Tooltip labelFormatter={v=>dayName(new Date(Number(v)).toISOString())} formatter={(v,name)=>[Array.isArray(v)?"":`${Number(v).toFixed(2)} GW`,lines.find(l=>l.key===name)?.name??String(name)]} {...tip}/>
      <Line dataKey="identified" type="stepAfter" stroke={c} strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false}/>
      <Line dataKey="target" stroke={c} strokeWidth={1.5} strokeDasharray="5 4" dot={{r:3,fill:c}} connectNulls isAnimationActive={false}/>
      <Line dataKey="house" stroke="var(--ink)" strokeWidth={2.5} dot={{r:2}} connectNulls isAnimationActive={false}/>
      <Scatter dataKey="reported" fill="var(--chart-level)" isAnimationActive={false}><ErrorBar dataKey="reportedRange" direction="y" width={4} stroke="var(--chart-level)"/></Scatter>
    </ComposedChart></ResponsiveContainer></div></>;
}

function ChangesTable({rows}:{rows:Change[]}){
  const cols:Column<Change>[]=[{key:"date",label:"Date",value:r=>r.date},{key:"lab",label:"Lab",value:r=>r.lab},{key:"item",label:"Item",value:r=>r.item},{key:"change",label:"Change"},{key:"source",label:"Source",value:r=>r.source}];
  const sorted=[...rows].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
  return <SortTable rows={sorted} columns={cols} rowKey={r=>r.id} row={r=><tr id={`change-${r.id}`}><td className="nowrap">{dayName(r.date)}</td><td>{r.lab}</td><td>{r.item.startsWith("Needs review")?<span className="tag tag-warn">{r.item}</span>:r.item}</td><td className="name wide">{r.change}</td><td><Link url={r.url}>{r.source}</Link></td></tr>}/>;
}

const matches=(q:string,...xs:(string|null|undefined)[])=>!q||xs.some(x=>x?.toLowerCase().includes(q.toLowerCase()));
function Filter({value,onChange,label}:{value:string;onChange:(v:string)=>void;label:string}){return <input type="search" className="tracker-filter" placeholder={label} aria-label={label} value={value} onChange={e=>onChange(e.target.value)}/>;}

function SitesBox({sites}:{sites:Site[]}){
  const [q,setQ]=useState("");
  const cols:Column<Site>[]=[{key:"site",label:"Site",value:r=>r.site},{key:"lab",label:"Lab",value:r=>r.lab},{key:"tier",label:"Tier",value:r=>r.tier},
    {key:"mw",label:"Site MW now",num:true,value:r=>r.current_it_mw},{key:"alloc",label:"Lab's share",value:r=>r.allocation},{key:"lab_mw",label:"Lab MW",num:true,value:r=>r.lab_mw},
    {key:"counted",label:"Counted MW",num:true,value:r=>r.counted_mw},{key:"planned",label:"Planned MW",num:true,value:r=>r.planned_it_mw},{key:"op",label:"Operator",value:r=>r.operator},
    {key:"basis",label:"Share basis"},{key:"note",label:"Note"}];
  const shown=sites.filter(s=>matches(q,s.site,s.lab,s.operator,s.tier,s.country));
  return <Box title="Sites" note="Large AI data centers Epoch AI attributes to either lab" action={<Filter value={q} onChange={setQ} label="Filter sites"/>}>
    <div className="table-wrap"><SortTable rows={shown} columns={cols} rowKey={r=>`${r.site}|${r.lab}`} initial={{key:"counted",dir:"desc"}} row={r=><tr className={r.counted_mw>0?undefined:"subtle"}>
      <td><Link url={r.url}>{r.site}</Link></td><td>{r.lab}</td><td>{r.tier}</td><td className="number">{r.current_it_mw.toLocaleString("en-US")}</td>
      <td className="name wide">{r.allocation}</td><td className="number">{r.lab_mw?.toLocaleString("en-US")??"—"}</td><td className="number"><strong>{r.counted_mw.toLocaleString("en-US")}</strong></td>
      <td className="number">{r.planned_it_mw?.toLocaleString("en-US")??"—"}</td><td>{r.operator}</td><td className="name wide muted">{r.allocation_basis}</td><td className="name wide muted">{r.note}</td></tr>}/></div>
    <p className="box-foot">From Epoch AI&apos;s Frontier Data Centers hub. Site MW is the whole site&apos;s IT power; Lab MW is filled only where the lab&apos;s own MW is known. Counted MW feeds the identified totals, so a shared site counted in full is an upper bound for that site. Greyed: not counted (shared, or not online yet).</p>
  </Box>;
}

function DealsBox({deals}:{deals:Deal[]}){
  const [q,setQ]=useState("");
  const cols:Column<Deal>[]=[{key:"announced",label:"Announced",value:r=>r.announced},{key:"lab",label:"Lab",value:r=>r.lab},{key:"partner",label:"Partner",value:r=>r.partner},
    {key:"gw",label:"GW",num:true,value:r=>r.gw},{key:"status",label:"Status",value:r=>r.status},{key:"in",label:"In total",value:r=>r.in_pipeline_total},
    {key:"online",label:"Online",value:r=>r.online_timing},{key:"note",label:"Note"},{key:"source",label:"Source",value:r=>r.source}];
  const shown=deals.filter(x=>matches(q,x.partner,x.lab,x.status,x.chips,x.source));
  return <Box title="Deals and pipeline" note="Signed or reported capacity not yet running" action={<Filter value={q} onChange={setQ} label="Filter deals"/>}>
    <div className="table-wrap"><SortTable rows={shown} columns={cols} rowKey={r=>r.id} initial={{key:"announced",dir:"desc"}} row={r=><tr className={r.in_pipeline_total==="Yes"?undefined:"subtle"}>
      <td className="nowrap">{r.announced}</td><td>{r.lab}</td><td>{r.partner}{r.chips&&<span className="muted"> · {r.chips}</span>}</td><td className="number">{r.gw??"—"}</td><td>{r.status}</td>
      <td>{r.in_pipeline_total}</td><td>{r.online_timing}</td><td className="name wide muted">{r.overlap_note}</td><td><Link url={r.url}>{r.source}</Link></td></tr>}/></div>
    <p className="box-foot">&quot;In total&quot; marks what the de-duplicated pipeline adds up; aggregates that overlap other rows, and talks, are left out (greyed).</p>
  </Box>;
}

function EstimatesTable({rows}:{rows:Estimate[]}){
  const cols:Column<Estimate>[]=[{key:"date",label:"As of",value:r=>r.date},{key:"lab",label:"Lab",value:r=>r.lab},{key:"metric",label:"Metric",value:r=>r.metric},
    {key:"lo",label:"GW low",num:true,value:r=>r.gw_low},{key:"hi",label:"GW high",num:true,value:r=>r.gw_high},{key:"source",label:"Source",value:r=>r.source},
    {key:"type",label:"Type",value:r=>r.source_type},{key:"note",label:"Note"}];
  return <SortTable rows={rows} columns={cols} rowKey={r=>r.id} initial={{key:"date",dir:"desc"}} row={r=><tr>
    <td className="nowrap">{dayName(r.date)}</td><td>{r.lab}</td><td>{r.metric}</td><td className="number">{r.gw_low??"—"}</td><td className="number">{r.gw_high??"—"}</td>
    <td><Link url={r.url}>{r.source}</Link>{r.verified!=="Checked"&&<span className="tag tag-warn" title="The source link still needs checking">Unverified</span>}</td><td className="muted">{r.source_type}</td><td className="name wide muted">{r.period}{r.note?` · ${r.note}`:""}</td></tr>}/>;
}

// Where every number comes from, as the claude.ai tracker's Sources panel showed it: each dataset, what it is, its sources,
// how often it changes, and when it last changed or was checked, and by whom (the daily run's trail, the Epoch AI
// refresh's). Revenue: the row the Compute tracker reads from Frontier labs.
export function SourcesBox({data,ids,revenue=false}:{data:TrackerData;ids:readonly DatasetId[];revenue?:boolean}){
  const row=(key:string,title:string,description:string,from:{name:string;url:string}[],cadence:string,last:React.ReactNode,rows:string)=><tr key={key}>
    <td><strong>{title}</strong></td><td className="name wide sources-what">{description}</td>
    <td className="name wide">{from.map((f,i)=><span key={f.url+f.name}>{i>0&&", "}<a href={f.url} target={f.url.startsWith("#")?undefined:"_blank"} rel="noreferrer">{f.name}</a></span>)}</td>
    <td className="name wide">{cadence}</td><td className="nowrap">{last}</td><td className="number">{rows}</td></tr>;
  return <Box title="Sources" note="Where every number on this page comes from">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Dataset</th><th>What it is</th><th>Comes from</th><th>Updates</th><th>Last update</th><th className="number">Rows</th></tr></thead><tbody>
      {ids.map(id=>{const u=data.updated[id],src=DATASET_SOURCES[id];
        return row(id,DATASET_TITLES[id],src.description,src.from,src.cadence,<>{stamp(u?.at)}{stale(u?.at,data.now)&&<span className="tag tag-warn">Stale</span>}{u&&<div className="muted small-text">{u.by}</div>}</>,data.datasets[id].length.toLocaleString("en-US"));})}
      {revenue&&row("revenue","Run-rate revenue","Each lab's latest annualized run-rate, gross and net: the latest confirmed figure on each basis, else the latest of any confidence. Used for revenue per GW.",
        [{name:"Frontier labs tab",url:"#frontier-labs"}],"Headline scan every 2.5 hours, Epoch AI daily, the daily run's finds",
        <>{LABS.map(l=>{const r=data.revenue.find(x=>x.lab===l);return <div key={l} className="small-text">{l}: {r?.gross?`$${r.gross.value_b}B gross, ${dayName(r.gross.as_of)}`:"—"}</div>;})}</>,"—")}
    </tbody></table></div>
    <p className="box-foot">Each table row also links its own source. The tracker imported the claude.ai AI Compute Tracker as its last cloud run left it ({stamp(data.seed.exported)}){data.seed.loadedAt?`, loaded ${stamp(data.seed.loadedAt)}`:""}; since then the tracker datasets change only through the daily research run (npm run tracker; see the README), and the AI economy datasets come straight from Epoch AI&apos;s files. Epoch AI files {data.epoch.fetchedAt?`last downloaded ${stamp(data.epoch.fetchedAt)}`:"not downloaded yet"}, next check {stamp(data.epoch.next)}{data.epoch.error?` · last attempt failed: ${data.epoch.error}`:""}.</p>
  </Box>;
}

// The AI economy page with its refresh: Epoch AI's files are checked once a day on the first page load; Refresh fetches
// them now.
export function EconomyTab(){
  const {data,refreshing,error,refresh}=useTracker();
  if(!data)return <Loading error={error}/>;
  const e=data.epoch;
  return <>
    {error&&<div className="alert" role="alert"><span>{error}</span></div>}
    <div className="inline-status" role="status">{refreshing?<><RefreshCw size={13} className="spin"/>Fetching Epoch AI&apos;s files…</>
      :<>Epoch AI files {e.fetchedAt?`fetched ${stamp(e.fetchedAt)}`:"not fetched yet"}{e.error?` · last attempt failed: ${e.error}`:""}{e.warnings[0]?` · ${e.warnings[0]}`:""} · next check {stamp(e.next)} · <button className="link" onClick={()=>void refresh(true)}>Refresh now</button></>}</div>
    <EconomyPage data={data}/>
    <SourcesBox data={data} ids={ECON_IDS}/>
  </>;
}
