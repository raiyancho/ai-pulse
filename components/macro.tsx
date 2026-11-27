import "./macro.css";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Box, Note } from "@/components/dashboard";
import { EconHeadlines } from "@/components/econ";
import { Segmented } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { useTerminal } from "@/hooks/use-terminal";
import { dayName, stamp } from "@/lib/format";
import { docHref } from "@/lib/docs";
import { CURVE_SPAN, cellColor, cellText, contractLabel, curveMonths, curveRule, curveScore, jumpTarget, monthStarts, newestFirst, observationDate, pctText,
  qualityTone, rowLabel, STATUS_TEXT, terminalColor, usd, visibleRows, vsSpot,
  type CellStatus, type Grid, type Indicator, type Jump, type MacroData, type Quality, type Scalar } from "@/lib/macro";

// The Macro tab: US economic releases (components/econ.tsx: just released and coming up), then the market heat map from the
// Python pipeline in macro/ (Daily, Weekly, Data quality and Sources, as in its own market_heatmap.html, plus the Compute
// curve: Polymarket's GPU rental prices by contract month), drawn from the rows last imported by `npm run macro:refresh`.
// The heat map only reads (GET /api/macro).
export function MacroPage(){return <><EconHeadlines/><HeatMap/></>;}
const VIEWS=["Daily","Weekly","Compute curve","Data quality","Sources"] as const;
type View=typeof VIEWS[number];
const JUMPS:Jump[]=["YTD","6M","3M","1M"];
const WEEKDAYS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const REFRESH="npm run macro:refresh";
type Tip={x:number;y:number;title:string;lines:string[];why:string;muted:string[]};
// The hover note sits beside the pointer, flipped to the other side near the window's edges.
function placeTip(el:HTMLElement|null,cx:number,cy:number){
  if(!el)return;
  let x=cx+14,y=cy+14;const w=el.offsetWidth,h=el.offsetHeight;
  if(x+w>window.innerWidth-8)x=cx-w-14;if(y+h>window.innerHeight-8)y=cy-h-14;
  el.style.left=`${x}px`;el.style.top=`${y}px`;
}

function HeatMap(){
  const [state,setState]=useState<{data:MacroData|null;error:string;readAt:number}|null>(null),[loading,setLoading]=useState(false);
  const [view,setView]=useState<View>("Daily"),[query,setQuery]=useState(""),[showUnavailable,setShowUnavailable]=useState(false);
  const [collapsed,setCollapsed]=useState<ReadonlySet<string>>(new Set()),[tip,setTip]=useState<Tip|null>(null);
  const [terminal]=useTerminal();
  const wrapRef=useRef<HTMLDivElement>(null),tipRef=useRef<HTMLDivElement>(null),hit=useRef<Element[]>([]);
  const read=useCallback(()=>fetch("/api/macro",{cache:"no-store"}).then(async r=>{const d=await r.json() as {macro?:MacroData|null;error?:string};
      if(!r.ok)throw new Error(d.error||"Could not read the stored heat map.");setState({data:d.macro??null,error:"",readAt:Date.now()});})
    .catch(e=>setState({data:null,error:e instanceof Error?e.message:"Could not read the stored heat map.",readAt:Date.now()}))
    .finally(()=>setLoading(false)),[]);
  useEffect(()=>{void read();},[read]);
  const load=()=>{setLoading(true);void read();};
  const data=state?.data??null,grid=view==="Weekly"?data?.weekly:data?.daily;
  const notes=useMemo(()=>Object.fromEntries((data?.daily.rows??[]).map(r=>[r.id,r.note])),[data]);
  const rows=useMemo(()=>data?visibleRows(data.indicators,notes,query,showUnavailable):[],[data,notes,query,showUnavailable]);
  const toggle=useCallback((section:string)=>setCollapsed(c=>{const n=new Set(c);if(!n.delete(section))n.add(section);return n;}),[]);
  // Grids open on the newest dates, which sit beside the indicator names.
  useLayoutEffect(()=>{const w=wrapRef.current;if(w&&data)w.scrollLeft=0;},[data,view]);

  function jump(to:Jump|"Newest"){
    const w=wrapRef.current,table=w?.querySelector("table");if(!w||!table||!grid)return;
    if(to==="Newest"){w.scrollLeft=0;return;}
    const target=jumpTarget(grid.columns,to),th=target?table.querySelector<HTMLElement>(`thead th[data-date="${target}"]`):null;
    const frozen=[...table.querySelectorAll<HTMLElement>("thead th.mh-lbl, thead th.mh-tag")].reduce((s,e)=>s+e.offsetWidth,0);
    if(th)w.scrollLeft=Math.max(0,th.offsetLeft-frozen);
  }
  // Hover: the cell, its row label and its date header light up, and a note gives the true observation date, source and method.
  function clearHit(){hit.current.forEach(e=>e.classList.remove("mh-hit","mh-hov","mh-cross"));hit.current=[];}
  function hover(e:React.MouseEvent){
    const td=(e.target as Element).closest("td.mh-c") as HTMLTableCellElement|null,tr=td?.parentElement;
    if(!td||!tr||!data||!grid){clearHit();setTip(null);return;}
    if(hit.current[0]===td)return;
    clearHit();
    const head=td.closest("table")?.tHead?.rows[0]?.cells[td.cellIndex];
    td.classList.add("mh-hit");tr.classList.add("mh-hov");head?.classList.add("mh-cross");hit.current=[td,tr,...(head?[head]:[])];
    const k=Number(td.dataset.k),id=tr.dataset.row??"",ind=data.indicators.find(i=>i.id===id),row=grid.rows.find(r=>r.id===id);
    if(!ind||!row)return;
    const column=grid.columns[k],status=row.status[k] as CellStatus,value=cellText(row,k);
    setTip({x:e.clientX,y:e.clientY,title:rowLabel(ind,row.note),
      lines:[`Column: ${column} · Value: ${value}${ind.unit&&!value.endsWith(ind.unit)?` ${ind.unit}`:""}`,`Observation date: ${observationDate(column,row.age[k])??"–"} · ${STATUS_TEXT[status]}`,
        ...(status==="c"?["Not yet published for this date; the prior observation is shown."]:[])],
      why:ind.why,muted:[`${ind.classification} · ${ind.provider||"—"}${ind.sourceSeries?` (${ind.sourceSeries})`:""}`,ind.method].filter(Boolean)});
  }
  useLayoutEffect(()=>{const el=tipRef.current;if(!el)return;el.style.display=tip?"block":"none";if(tip)placeTip(el,tip.x,tip.y);},[tip]);

  if(!state)return <div className="loading">Loading the stored heat map…</div>;
  if(state.error)return <div className="alert" role="alert"><span>{state.error}</span><button className="link" onClick={load}>Try again</button></div>;
  if(!data)return <Box title="Markets & macro heat map"><div className="box-body"><Note>Nothing is stored yet. In the ai-pulse-dashboard folder, run <code>{REFRESH}</code>: it runs the pipeline in macro/ (about two minutes) and imports the result. If the pipeline has run already (on its schedule), <code>{REFRESH} -- --import-only</code> just imports its output. Then <button className="link" onClick={load}>reload</button>.</Note></div></Box>;

  const counts=Object.entries(data.quality.reduce<Record<string,number>>((m,q)=>{m[q.status]=(m[q.status]??0)+1;return m;},{})).sort().map(([k,v])=>`${k} ${v}`).join(" · ");
  const ageDays=data.asof?Math.floor((state.readAt-Date.parse(data.asof+"T21:00:00Z"))/86400_000):0;
  const gridView=view==="Daily"||view==="Weekly";
  return <>
    {data.fixture&&<div className="alert" role="alert"><span>Fixture data, not live: this import came from the pipeline&apos;s test data.</span></div>}
    {ageDays>4&&<div className="data-warning">The heat map is as of the {dayName(data.asof)} close, {ageDays} days ago. Refresh it with <code>{REFRESH}</code>.</div>}
    <Box title="Markets & macro heat map" note={`As of the ${dayName(data.asof)} close · generated ${stamp(data.generatedAt)} · imported ${stamp(data.importedAt)}`}
      action={<button className="link" onClick={load} disabled={loading} title={`Read the stored heat map again (after ${REFRESH})`}>{loading?<RefreshCw size={12} className="spin" style={{display:"inline"}}/>:"Reload"}</button>}>
      <div className="mh-toolbar">
        <Segmented options={VIEWS} value={view} onChange={v=>{setView(v);clearHit();setTip(null);}} label="View"/>
        <input type="search" placeholder="Filter indicators…" aria-label="Filter indicators" value={query} onChange={e=>setQuery(e.target.value)}/>
        {gridView&&<label className="inline-field"><input type="checkbox" checked={showUnavailable} onChange={e=>setShowUnavailable(e.target.checked)}/>Show unavailable rows</label>}
        {gridView&&<span className="mh-jump" role="group" aria-label="Jump to date">Jump:<span className="segmented compact">{[...JUMPS,"Newest" as const].map(j=><button key={j} type="button" onClick={()=>jump(j)}>{j}</button>)}</span></span>}
        <span className="mh-counts">Indicators: {counts}</span>
      </div>
      {gridView&&grid&&<>
        <Legend data={data} terminal={terminal}/>
        <div className="mh-wrap" ref={wrapRef} onMouseOver={hover} onMouseMove={e=>placeTip(tipRef.current,e.clientX,e.clientY)} onMouseLeave={()=>{clearHit();setTip(null);}}>
          <HeatGrid data={data} grid={grid} rows={rows} collapsed={collapsed} onToggle={toggle} terminal={terminal}/>
        </div>
        <p className="box-foot">{view==="Daily"?`Every U.S. trading session since ${dayName([...grid.columns].sort()[0])}`:`Every completed U.S. trading week since ${dayName([...grid.columns].sort()[0])} (its last session)`}, newest first. Colour mode: {data.colorMode}. Refresh: <code>{REFRESH}</code> in ai-pulse-dashboard (README, Macro).</p>
      </>}
      {view==="Compute curve"&&<CurveView data={data} query={query} terminal={terminal}/>}
      {view==="Data quality"&&<QualityTable data={data} query={query}/>}
      {view==="Sources"&&<SourcesView data={data} query={query}/>}
    </Box>
    <div ref={tipRef} className="mh-tip" role="tooltip">{tip&&<><strong>{tip.title}</strong>{tip.lines.map(l=><div key={l}>{l}</div>)}{tip.why&&<div className="mh-why">Why it matters: {tip.why}</div>}{tip.muted.map(l=><div key={l} className="mh-m">{l}</div>)}</>}</div>
  </>;
}

function Legend({data,terminal}:{data:MacroData;terminal:boolean}){
  // The Terminal look fades each colour into black (its middle), as the cells do.
  const p=data.palette,ramp=(lo:string,loVar:string,hi:string,hiVar:string)=>terminal?`linear-gradient(90deg,rgb(var(${loVar})),transparent,rgb(var(${hiVar})))`:`linear-gradient(90deg,${lo},${p.mid},${hi})`;
  return <div className="mh-legend">
    <span><span className="mh-sw" style={{background:ramp(p.bad,"--heat-neg",p.good,"--heat-pos")}}/>unfavourable → favourable</span>
    <span><span className="mh-sw" style={{background:ramp(p.neutral_low,"--mh-low",p.neutral_high,"--mh-high")}}/>neutral rows: low → high</span>
    <span>† stale</span><span>◤ corner: not yet published, prior value shown</span><span>N/A: no observation</span><span>P: proxy</span>
    <span>Hover a cell for its true date, source and method</span>
    <a href={docHref("macro")}>What each row means</a>
  </div>;
}

// The grid: section headers that fold, a frozen indicator column and date header, one coloured cell per row and date. Memoised,
// so hovering (which only re-renders the tooltip) never redraws its thousands of cells.
const HeatGrid=memo(function HeatGrid({data,grid,rows,collapsed,onToggle,terminal}:{data:MacroData;grid:Grid;rows:Indicator[];
  collapsed:ReadonlySet<string>;onToggle:(section:string)=>void;terminal:boolean}){
  // Newest first: order holds the export's column indexes in display order, so cells keep their own index (data-k).
  const {order,starts}=useMemo(()=>{const order=newestFirst(grid.columns);return {order,starts:monthStarts(order.map(k=>grid.columns[k]))};},[grid]);
  const newest=grid.columns[order[0]];
  const byId=useMemo(()=>new Map(grid.rows.map(r=>[r.id,r])),[grid]);
  const sections=data.sections.map(s=>({section:s,members:rows.filter(i=>i.section===s)})).filter(s=>s.members.length);
  return <table className="mh-grid">
    <thead><tr><th className="mh-lbl">Indicator</th><th className="mh-tag" title="P = proxy, U = unavailable"/>
      {order.map(k=>{const c=grid.columns[k],d=new Date(c+"T00:00:00Z"),ms=starts.has(c);
        return <th key={c} data-date={c} className={[ms?"mh-ms":"",c===newest?"mh-newest":""].filter(Boolean).join(" ")||undefined} title={dayName(c)}>
          <small>{ms?MONTHS[d.getUTCMonth()]:grid.kind==="daily"?WEEKDAYS[d.getUTCDay()]:"Wk"}</small>{d.getUTCMonth()+1}/{d.getUTCDate()}</th>;})}
    </tr></thead>
    {sections.map(({section,members})=>{const open=!collapsed.has(section);return <tbody key={section}>
      <tr className="mh-sec"><th colSpan={2}><button type="button" className="mh-toggle" aria-expanded={open} onClick={()=>onToggle(section)}>{open?"▾":"▸"} {section}</button></th><td colSpan={grid.columns.length}/></tr>
      {open&&members.map(ind=>{const r=byId.get(ind.id);if(!r)return null;const label=rowLabel(ind,r.note);
        return <tr key={ind.id} data-row={ind.id}><th className="mh-lbl" scope="row" title={label}>{label}</th>
          <td className="mh-tag">{ind.classification==="PROXY"?"P":ind.unavailable?"U":""}</td>
          {order.map(k=>{const c=grid.columns[k],s=r.status[k] as CellStatus,blank=s==="n"||s==="u";
            const fill=blank?undefined:terminal?terminalColor(r.rule,r.score[k],data.palette):cellColor(r.rule,r.score[k]);
            const cls=["mh-c",blank?"mh-na":"",s==="s"?"mh-stale":"",s==="c"?"mh-carried":"",starts.has(c)?"mh-ms":""].filter(Boolean).join(" ");
            return <td key={c} className={cls} data-k={k} style={fill?{background:fill}:undefined}>{cellText(r,k)}</td>;})}
        </tr>;})}
    </tbody>;})}
  </table>;
});

// The compute curve: each chip's Polymarket-implied rental price (PIRP) for every contract month, as polymarket.com/compute
// shows it, beside the chip's Ornn index now and the heat map rows' 12-month point. Each cell: the price, its gap to now and
// the likely range, coloured by the gap on the "12 mo ahead vs now" rows' scale.
function CurveView({data,query,terminal}:{data:MacroData;query:string;terminal:boolean}){
  const q=query.trim().toLowerCase(),curves=data.curves.filter(c=>!q||c.chip.toLowerCase().includes(q)),months=curveMonths(curves),rule=curveRule(data.palette);
  if(!data.curves.length)return <div className="box-body"><Note>This import has no compute curve. Run <code>{REFRESH}</code> in ai-pulse-dashboard, then reload.</Note></div>;
  const taken=data.curves.map(c=>c.retrievedAt??"").sort().at(-1);
  const cell=(price:number|null,spot:number|null,lo:number|null,hi:number|null,title:string,key:string)=>{
    const pct=vsSpot(price,spot),score=curveScore(pct),fill=terminal?terminalColor(rule,score,data.palette):cellColor(rule,score);
    return <td key={key} className="number mh-cv" style={fill?{background:fill}:undefined} title={title}>
      {usd(price)}<small>{pctText(pct)}</small>{lo!=null&&hi!=null&&<small className="mh-cv-range">{lo.toFixed(2)}–{hi.toFixed(2)}</small>}</td>;
  };
  return <div className="box-body">
    <div className="table-wrap"><table className="tbl mh-curve">
      <thead><tr><th>Chip</th><th className="number">Now (Ornn)</th>{months.map(m=><th key={m} className="number">{contractLabel(m)}</th>)}<th className="number mh-cv-h">12 mo ahead</th></tr></thead>
      <tbody>{curves.map(c=>{const by=new Map(c.months.map(m=>[m.month,m]));return <tr key={c.chip}>
        <th scope="row">{c.chip}</th>
        <td className="number mh-cv" title={c.spotDate?`Ornn OCPI ${c.chip}, settled ${dayName(c.spotDate)}`:"No Ornn index stored"}>{usd(c.spot)}<small>{c.spotDate?dayName(c.spotDate).replace(/, \d{4}$/,""):""}</small></td>
        {months.map(m=>{const p=by.get(m);
          return p?cell(p.pirp,c.spot,p.p25,p.p75,`${c.chip}, ${contractLabel(m)}: traders imply a monthly average of ${usd(p.pirp)}/GPU-hr; likely range ${usd(p.p25)} to ${usd(p.p75)} (25th to 75th percentile)`,m)
            :<td key={m} className="mh-na">–</td>;})}
        {cell(c.horizon,c.spot,null,null,`${c.chip} on ${dayName(c.target)}: interpolated between the contract months around it (the heat map's "12 mo ahead" row)`,"horizon")}
      </tr>;})}</tbody></table></div>
    <p className="box-foot">Polymarket-implied rental price (PIRP), $ per GPU-hour: the average of Ornn&apos;s index that traders expect for each month, rebuilt from the odds on each month&apos;s &ldquo;Above $X&rdquo; markets as polymarket.com/compute shows it. Under each price: its gap to the Ornn index now, then the likely range (25th to 75th percentile). Colour: blue below today&apos;s price, orange above, full at ±{CURVE_SPAN}%. &ldquo;Now&rdquo; is Ornn&apos;s latest free daily settle, which can trail the site&apos;s live index by a day or two. Snapshot {stamp(taken)}; the heat map&apos;s &ldquo;12 mo ahead&rdquo; rows track the last column every day.</p>
  </div>;
}

// The data-quality report (the pipeline's data_quality_report.csv): every indicator's status, flags, latest value and source.
const num=(v:number|null|undefined)=>v==null?"":Math.abs(v)<1e5?Number(v.toPrecision(4)).toLocaleString("en-US",{maximumFractionDigits:8}):Math.round(v).toLocaleString("en-US");
const QUALITY_COLUMNS:Column<Quality>[]=[
  {key:"section",label:"Section",value:q=>q.section},{key:"label",label:"Indicator",value:q=>q.label},{key:"class",label:"Class",value:q=>q.classification},
  {key:"status",label:"Status",value:q=>q.status},{key:"flags",label:"Flags",value:q=>q.flags},{key:"latest",label:"Latest",num:true,value:q=>q.latest_value},
  {key:"unit",label:"Unit",value:q=>q.unit},{key:"obs",label:"Obs date",value:q=>q.observation_date},{key:"age",label:"Age (d)",num:true,value:q=>q.staleness_days},
  {key:"source",label:"Source",value:q=>q.provider},{key:"reason",label:"Failure / reason",value:q=>q.failure_reason},
];
function QualityTable({data,query}:{data:MacroData;query:string}){
  const shown=new Set(visibleRows(data.indicators,{},query,true).map(r=>r.id)),list=data.quality.filter(q=>shown.has(q.indicator_id));
  return <><div className="table-wrap"><SortTable rows={list} columns={QUALITY_COLUMNS} rowKey={q=>q.indicator_id} row={q=><tr>
    <td>{q.section}</td><td className="mh-mid">{q.label}</td><td>{q.classification}</td><td><span className={`status ${qualityTone(q.status)}`}>{q.status}</span></td>
    <td>{q.flags}</td><td className="number">{num(q.latest_value)}</td><td>{q.unit}</td><td>{q.observation_date}</td><td className="number">{q.staleness_days??""}</td>
    <td className="mh-mid">{q.provider}</td><td className="mh-wide">{q.failure_reason}</td></tr>}/></div>
    <p className="box-foot">OK: the latest value is within the row&apos;s freshness threshold. STALE: older (still shown, with †). UNAVAILABLE: no free, compliant source exists, so the row is never filled. Click a header to sort.</p></>;
}

// Sources: the pipeline's notes, its prediction-market contracts and every stored upstream series.
const text=(v:Scalar|undefined)=>v==null?"":typeof v==="number"?v.toLocaleString("en-US",{maximumFractionDigits:4}):String(v);
const MARKETS:[string,string,string?][]=[["platform","Platform"],["market_id","Market id"],["question","Question","mh-mid"],["outcome","Outcome"],["status","Status"],
  ["result","Result"],["close_time","Closes"],["probability_method","Probability definition","mh-wide"],["rules","Resolution rules","mh-wide"]];
type Source=Record<string,Scalar>;
const SOURCE_COLUMNS:Column<Source>[]=([["series_key","Series"],["provider_name","Provider"],["source_series_id","Source id"],["name","Name"],["unit","Unit"],
  ["frequency","Frequency"],["release_lag_days","Release lag (d)",true],["n_rows","Rows",true],["first_obs","First obs"],["last_obs","Last obs"],
  ["last_retrieved","Last retrieved"],["n_revisions","Revisions",true],["revision_policy","Revision policy"]] as [string,string,boolean?][])
  .map(([key,label,isNum])=>({key,label,num:isNum,value:s=>{const v=s[key];return typeof v==="boolean"?String(v):v;}}));
function SourcesView({data,query}:{data:MacroData;query:string}){
  const q=query.trim().toLowerCase(),match=(s:Source)=>!q||Object.values(s).some(v=>String(v??"").toLowerCase().includes(q));
  return <div className="box-body">
    <h3>Notes and method</h3><ul className="mh-notes">{data.notes.map(n=><li key={n}>{n}</li>)}</ul>
    <h3>Prediction markets</h3><p className="small-text muted">One contract per row, never merged across platforms. The rules are the platform&apos;s own resolution text.</p>
    <div className="table-wrap"><table className="tbl"><thead><tr>{MARKETS.map(([k,l])=><th key={k}>{l}</th>)}</tr></thead>
      <tbody>{data.markets.filter(match).map((m,i)=><tr key={i}>{MARKETS.map(([k,,cls])=><td key={k} className={cls}>{text(m[k])}</td>)}</tr>)}</tbody></table></div>
    <h3>Raw data series</h3><p className="small-text muted">Every stored upstream series: coverage, last retrieval (UTC) and revisions kept as separate vintages. Full history: macro/data/history/series/.</p>
    <div className="table-wrap"><SortTable rows={data.sources.filter(match)} columns={SOURCE_COLUMNS} rowKey={s=>String(s.series_key)}
      row={s=><tr>{SOURCE_COLUMNS.map(c=><td key={c.key} className={c.num?"number":c.key==="name"?"mh-mid":undefined}>{text(s[c.key])}</td>)}</tr>}/></div>
  </div>;
}
