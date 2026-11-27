import "./economy.css";
import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, Rectangle, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type BarShapeProps } from "recharts";
import { Box, Metric, Note } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tick, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { dayName, monthName, num, pct, signed } from "@/lib/format";
import { chipQuarters, type ChipQuarter } from "@/lib/tracker/calc";
import { ECON_IDS, LABS, type EconChip, type EconCompany, type EconDc, type EconDcSite, type TrackerData } from "@/lib/tracker/types";
import { LABS as LAB_INFO } from "@/lib/labs/types";

// AI economy: Epoch AI's company, data center and chip sales databases (the econ_ datasets, built by lib/tracker/epoch.ts),
// as the AI Compute Tracker's "AI economy" page showed them: company fundamentals over time, data center build timelines,
// the largest sites today and accelerator shipments by quarter.

// Line colours by slot, as on Markets. Names take slots in a fixed order of everything in the data, so a series keeps its
// colour when others are hidden.
const SLOTS=["#2a78d6","#eb6834","#1baf7a","#eda100","#e87ba4","#008300","#6250d6","#e34948"];
const GREYS=["var(--muted)","var(--faint)"];
// Anthropic and OpenAI in their lab colours (as on the Frontier labs and Compute tracker tabs); other companies from the
// slots that can't be mistaken for either (no oranges or greens).
const LAB_COLORS:Record<string,string>={Anthropic:LAB_INFO.anthropic.color,OpenAI:LAB_INFO.openai.color};
const OTHER_SLOTS=["#2a78d6","#eda100","#e87ba4","#6250d6","#e34948"];
const ANY="All definitions";
const METRICS=["Revenue","Valuation (post-money)","Funding raised","Staff","Compute spend","Weekly active users","Monthly active users","Daily active users"];
const DEF_DEFAULT:Record<string,string>={Revenue:"Annualized run rate","Compute spend":"Total"};
const DESIGNERS=["Nvidia","Google","AMD","Amazon","Huawei","Cambricon"];
const CHIP_MEASURES=["H100-equivalent compute","Chip units"] as const;
const SOURCES:{covers:string;name:string;url:string}[]=[
  {covers:"AI companies",name:"Epoch AI Companies",url:"https://epoch.ai/data/ai-companies"},
  {covers:"Data centers",name:"Epoch AI Data Centers",url:"https://epoch.ai/data/data-centers"},
  {covers:"Chip sales",name:"Epoch AI Chip Sales",url:"https://epoch.ai/data/ai-chip-sales"},
];
const DAY=86400_000;

// 1.2, 12.5, 350: one decimal below 100, trailing zero dropped.
const short=(x:number)=>String(Number(x.toFixed(x>=100?0:1)));
// 1.2T, 3.4B, 800M, 12k.
const compact=(n:number)=>{const a=Math.abs(n),s=n<0?"−":"";return a>=1e12?`${s}${short(a/1e12)}T`:a>=1e9?`${s}${short(a/1e9)}B`:a>=1e6?`${s}${short(a/1e6)}M`:a>=1e3?`${s}${short(a/1e3)}k`:num(n);};
// A company record's value by unit: $1.2B and $350M for dollars, 1.2B and 800M for users, plain numbers for staff.
const amount=(v:number|null|undefined,unit:string)=>v==null||!Number.isFinite(v)?"—":unit==="USD"?`${v<0?"−":""}$${compact(Math.abs(v))}`:unit==="users"||unit==="tokens"||unit==="messages"?compact(v):num(v);
const mw=(v:number|null|undefined)=>v==null?"—":v>=1000?`${(v/1000).toFixed(2)} GW`:`${num(v)} MW`;
const mwTick=(v:number)=>v>=1000?`${short(v/1000)} GW`:`${num(v)} MW`;
const ms=(d:string)=>Date.parse(d.slice(0,10)+"T00:00:00Z");
const host=(u:string)=>{try{return new URL(u).hostname.replace(/^www\./,"");}catch{return u;}};
const Source=({url}:{url:string})=>/^https?:\/\//.test(url)?<a href={url} target="_blank" rel="noreferrer">{host(url)}</a>:<span className="muted">—</span>;

// Time-axis ticks on each year's start, and mid-year too when the span is under three years.
function timeTicks(t0:number,t1:number){
  const out:number[]=[],half=t1-t0<3*365*DAY;
  for(let y=new Date(t0).getUTCFullYear();y<=new Date(t1).getUTCFullYear();y++)for(const m of half?[0,6]:[0]){const t=Date.UTC(y,m,1);if(t>=t0&&t<=t1)out.push(t);}
  return out.length>1?out:undefined;
}
const timeTick=(v:number)=>{const d=new Date(v);return d.getUTCMonth()===0?String(d.getUTCFullYear()):tick(d.toISOString());};
// Log-scale ticks at 1, 2 and 5 × 10ⁿ inside the domain (only the powers of ten when that makes more than seven).
function logTicks(lo:number,hi:number){
  const all:{v:number;m:number}[]=[];
  for(let e=Math.floor(Math.log10(lo));e<=Math.ceil(Math.log10(hi));e++)for(const m of [1,2,5]){const v=m*10**e;if(v>=lo&&v<=hi)all.push({v,m});}
  const out=(all.length>7?all.filter(x=>x.m===1):all).map(x=>x.v);
  return out.length>1?out:[lo,Math.sqrt(lo*hi),hi];
}

// A tooltip in the charts' style (tip in components/charts.tsx), for custom content.
function TipBox({title,children}:{title:string;children:ReactNode}){
  return <div style={{...tip.contentStyle,maxWidth:320}}><div style={tip.labelStyle}>{title}</div>{children}</div>;
}
const Swatch=({color}:{color:string})=><i className="econ-swatch" style={{background:color}}/>;
// A chart key whose entries are toggles: click one to hide it or show it again.
function ToggleKey({items,off,onToggle,label}:{items:LineSpec[];off:string[];onToggle:(key:string)=>void;label:string}){
  return <div className="chart-key econ-key small-text" role="group" aria-label={label}>{items.map(l=>{const on=!off.includes(l.key);
    return <button key={l.key} type="button" aria-pressed={on} title={on?`Hide ${l.name}`:`Show ${l.name}`} onClick={()=>onToggle(l.key)}>
      <i className={l.dashed?"dashed":""} style={l.dashed?{borderColor:l.color}:{background:l.color}}/>{l.name}</button>;})}</div>;
}
function TableButton({open,onClick}:{open:boolean;onClick:()=>void}){
  return <button type="button" className="link econ-table-button" aria-expanded={open} onClick={onClick}>{open?"Hide table":"View as table"}</button>;
}
const flip=(list:string[],key:string)=>list.includes(key)?list.filter(k=>k!==key):[...list,key];

// The latest quarter with no shipment rows flagged incomplete (the last quarter with rows when every one has some).
function completeQuarter(chips:EconChip[],quarters:ChipQuarter[]){
  const partial=new Set(chips.filter(c=>c.incomplete).map(c=>c.quarter_end)),all=quarters.filter(q=>q.designer==="All");
  return all.filter(q=>!partial.has(q.quarter_end)).at(-1)??all.at(-1)??null;
}

export function EconomyPage({data}:{data:TrackerData}){
  const d=data.datasets;
  if(ECON_IDS.every(id=>!d[id]?.length))return <Note>The AI economy datasets are empty. They are built from Epoch AI&apos;s company, data center and chip sales CSVs, which this app downloads on its schedule.</Note>;
  return <>
    <Header data={data}/>
    <Companies rows={d.econ_companies}/>
    <Timelines rows={d.econ_dc} now={data.now}/>
    <Largest rows={d.econ_dc_sites}/>
    <Chips rows={d.econ_chips}/>
  </>;
}

// The take (Anthropic's and OpenAI's latest revenue records and the latest quarter's shipments), and where each dataset
// comes from and when it was last refreshed.
function Header({data}:{data:TrackerData}){
  const d=data.datasets;
  const revenue=(c:string)=>d.econ_companies.filter(r=>r.company===c&&r.metric==="Revenue").sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
  const a=revenue("Anthropic"),o=revenue("OpenAI"),q=completeQuarter(d.econ_chips,chipQuarters(d.econ_chips));
  const take=a&&o&&q?`Epoch's latest revenue records: Anthropic ${amount(a.value,a.unit)} (${monthName(a.date)}) and OpenAI ${amount(o.value,o.unit)} (${monthName(o.date)}). Chip makers shipped about ${compact(q.h100e)} H100-equivalents in the quarter ending ${dayName(q.quarter_end)}.`
    :"Dated observations from Epoch AI's company, data center and chip sales databases.";
  return <Box className="econ" title="The AI buildout, measured" note="Dated observations from Epoch AI's company, data center and chip sales databases">
    <div className="box-body"><p className="takeaway">{take}</p></div>
    <p className="box-foot">From {SOURCES.map((x,i)=><span key={x.url}>{i>0&&" · "}<a href={x.url} target="_blank" rel="noreferrer">{x.name}</a></span>)}. Source dates and definitions are kept as Epoch records them; each dataset, its rows and when it last changed are under Sources at the bottom.</p>
  </Box>;
}

type CoPoint={t:number;v:number;r:EconCompany};
// Companies in a fixed order: Anthropic and OpenAI (in their lab colours), then the rest by how many records Epoch has for
// them, each keeping its colour when others are hidden; past the fifth, the colours repeat, dashed.
function companyStyles(rows:EconCompany[]):LineSpec[]{
  const count=new Map<string,number>();for(const r of rows)count.set(r.company,(count.get(r.company)??0)+1);
  const labs:string[]=LABS,rest=[...count.keys()].filter(c=>!labs.includes(c)).sort((a,b)=>count.get(b)!-count.get(a)!||a.localeCompare(b));
  return [...labs.map(c=>({key:c,name:c,color:LAB_COLORS[c]})),...rest.map((c,i)=>({key:c,name:c,color:OTHER_SLOTS[i%OTHER_SLOTS.length],dashed:i>=OTHER_SLOTS.length}))];
}
// Filled when Epoch rates the record Confident, hollow when Likely or Uncertain.
const companyDot=(color:string)=>function CompanyDot({cx,cy,payload}:{cx?:number;cy?:number;payload:CoPoint}){
  return cx==null||cy==null?null:<circle cx={cx} cy={cy} r={3} fill={payload.r.confidence==="Confident"?color:"var(--bg)"} stroke={color} strokeWidth={1.5}/>;
};

// Revenue, valuation, funding, staff, compute spend and users by company over time: a line per company through its records
// under the chosen metric and definition.
function Companies({rows}:{rows:EconCompany[]}){
  const [metricPick,setMetric]=useState("Revenue"),[defPick,setDef]=useState<string|null>(null),[log,setLog]=useState(true);
  const [off,setOff]=useState<string[]>([]),[table,setTable]=useState(false);
  const styles=useMemo(()=>companyStyles(rows),[rows]);
  const metrics=useMemo(()=>{const m=[...new Set(rows.map(r=>r.metric))],at=(x:string)=>METRICS.includes(x)?METRICS.indexOf(x):99;return m.sort((a,b)=>at(a)-at(b)||a.localeCompare(b));},[rows]);
  const metric=metrics.includes(metricPick)?metricPick:metrics[0]??metricPick;
  const defs=[...new Set(rows.filter(r=>r.metric===metric).map(r=>r.definition))].sort();
  const def=defPick===ANY||(defPick!=null&&defs.includes(defPick))?defPick:defs.includes(DEF_DEFAULT[metric])?DEF_DEFAULT[metric]:defs.length===1?defs[0]:ANY;
  const shown=rows.filter(r=>r.metric===metric&&(def===ANY||r.definition===def)).sort((a,b)=>a.date.localeCompare(b.date)||a.value-b.value);
  const unit=shown[0]?.unit??"USD",fmt=(v:number)=>amount(v,unit),colorOf=(c:string)=>styles.find(s=>s.key===c)?.color??"var(--faint)";
  const present=styles.filter(s=>shown.some(r=>r.company===s.key));
  const series=present.filter(s=>!off.includes(s.key)).map(s=>({...s,points:shown.filter(r=>r.company===s.key&&(!log||r.value>0)).map((r):CoPoint=>({t:ms(r.date),v:r.value,r}))})).filter(s=>s.points.length);
  const pts=series.flatMap(s=>s.points),vs=pts.map(p=>p.v),ts=pts.map(p=>p.t);
  const t0=Math.min(...ts),t1=Math.max(...ts),lo=Math.min(...vs)*.8,hi=Math.max(...vs)*1.25,single=t0===t1;
  const latest=(c:string)=>shown.filter(r=>r.company===c).at(-1);
  const cols:Column<EconCompany>[]=[
    {key:"date",label:"Date",value:r=>r.date},
    {key:"company",label:"Company",value:r=>r.company},
    {key:"metric",label:"Metric",value:r=>r.metric},
    {key:"definition",label:"Definition",value:r=>r.definition},
    {key:"value",label:"Value",num:true,value:r=>r.value},
    {key:"confidence",label:"Confidence",value:r=>r.confidence},
    {key:"evidence",label:"Evidence",value:r=>r.source_type||null},
    {key:"source",label:"Source"},
  ];
  if(!rows.length)return <Box className="econ" title="AI company fundamentals"><p className="small-empty">No Epoch AI company records stored yet.</p></Box>;
  return <Box className="econ" title="AI company fundamentals" note="How are frontier AI companies changing across revenue, funding, staff, usage and compute spend?">
    <div className="econ-bar">
      <label className="inline-field">Company metric<select value={metric} onChange={e=>{setMetric(e.target.value);setDef(null);setOff([]);}}>{metrics.map(m=><option key={m}>{m}</option>)}</select></label>
      <label className="inline-field">Definition<select value={def} onChange={e=>setDef(e.target.value)}><option>{ANY}</option>{defs.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="inline-field"><input type="checkbox" checked={log} onChange={e=>setLog(e.target.checked)}/>Log scale</label>
      <TableButton open={table} onClick={()=>setTable(t=>!t)}/>
    </div>
    <div className="metrics flush">{LABS.map(l=>{const r=latest(l);return <Metric key={l} label={`${l} · latest ${metric.toLowerCase()}`} value={r?amount(r.value,r.unit):"—"}
      note={r?`${monthName(r.date)} · ${r.definition} · ${r.confidence}`:`No record${def===ANY?"":" under this definition"}`}/>;})}</div>
    <div className="box-body">
      <ToggleKey items={present} off={off} onToggle={k=>setOff(o=>flip(o,k))} label="Companies in the chart"/>
      {series.length?<div style={{height:320}}><ResponsiveContainer width="100%" height="100%"><LineChart margin={{top:8,right:12,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis type="number" dataKey="t" scale="time" domain={single?[t0-180*DAY,t1+180*DAY]:["dataMin","dataMax"]} ticks={single?undefined:timeTicks(t0,t1)} tickFormatter={v=>timeTick(Number(v))} {...axis}/>
        <YAxis type="number" width={52} scale={log?"log":"linear"} domain={log?[lo,hi]:[0,"auto"]} ticks={log?logTicks(lo,hi):undefined} allowDataOverflow={log} tickFormatter={v=>fmt(Number(v))} {...axis}/>
        <Tooltip cursor={{stroke:"var(--faint)"}} content={({active,payload})=>{
          const hits=active?(payload??[]).map(p=>p.payload as CoPoint|undefined).filter((p):p is CoPoint=>!!p?.r):[];
          if(!hits.length)return null;
          return <TipBox title={dayName(hits[0].r.date)}>{hits.map(p=><div key={p.r.id}><Swatch color={colorOf(p.r.company)}/><strong>{p.r.company}</strong> {amount(p.r.value,p.r.unit)}
            <div className="muted">{def===ANY?`${p.r.definition} · `:""}{p.r.confidence||"Confidence n/a"}{p.r.source_type?` · ${p.r.source_type}`:""}</div></div>)}</TipBox>;
        }}/>
        {series.map(s=><Line key={s.key} data={s.points} dataKey="v" name={s.name} type="linear" stroke={s.color} strokeWidth={LABS.includes(s.key as typeof LABS[number])?2:1.5}
          strokeDasharray={s.dashed?"4 3":undefined} dot={companyDot(s.color)} activeDot={{r:4}} isAnimationActive={false}/>)}
      </LineChart></ResponsiveContainer></div>
      :<p className="small-empty">{present.length?"Every company is hidden; click one above to show it.":`No ${metric.toLowerCase()} records${def===ANY?"":" under this definition"}.`}</p>}
    </div>
    {table&&<div className="table-wrap econ-scroll"><SortTable rows={[...shown].reverse()} columns={cols} rowKey={r=>r.id} row={r=><tr>
      <td>{dayName(r.date)}</td><td><strong>{r.company}</strong></td><td>{r.metric}</td><td>{r.definition}</td>
      <td className="number">{amount(r.value,r.unit)}</td><td>{r.confidence||"—"}</td><td className="muted">{r.source_type||"—"}</td><td><Source url={r.url}/></td>
    </tr>}/></div>}
    <p className="box-foot">Each marker is one Epoch record (filled: Epoch rates it Confident; hollow: Likely or Uncertain). Lines join the records for one company under the selected definition. Hover a marker for its confidence and evidence type. Click a company in the legend to hide or show it.{log&&" Log scale: equal steps are equal multiples."}</p>
  </Box>;
}

type DcPoint={t:number;v:number;r:EconDc|null};
type DcSite={site:string;observed:EconDc[];projected:EconDc[];cur:EconDc|null};
const dcDot=(color:string)=>function DcDot({cx,cy,payload}:{cx?:number;cy?:number;payload:DcPoint}){
  return cx==null||cy==null||!payload.r?null:<circle cx={cx} cy={cy} r={3} fill={payload.r.status==="Projected"?"var(--bg)":color} stroke={color} strokeWidth={1.5}/>;
};

// IT power over time at Epoch's major sites, as steps on the dates Epoch gives: observed entries carried to today, and
// (ticked) Epoch's projections dashed beyond. Sites take colours largest first; past the eighth they are greys.
function Timelines({rows,now}:{rows:EconDc[];now:string}){
  const [off,setOff]=useState<string[]>([]),[future,setFuture]=useState(false),[table,setTable]=useState(false);
  const sites=useMemo(()=>{
    const by=new Map<string,EconDc[]>();for(const r of rows)by.set(r.site,[...(by.get(r.site)??[]),r]);
    return [...by.entries()].map(([site,list]):DcSite=>{const sorted=[...list].sort((a,b)=>a.date.localeCompare(b.date)),observed=sorted.filter(r=>r.status==="Observed");
      return {site,observed,projected:sorted.filter(r=>r.status==="Projected"),cur:observed.at(-1)??null};})
      .sort((a,b)=>(b.cur?.it_mw??0)-(a.cur?.it_mw??0)||a.site.localeCompare(b.site));
  },[rows]);
  const keys:LineSpec[]=sites.map((s,i)=>({key:s.site,name:s.site,color:SLOTS[i]??GREYS[(i-SLOTS.length)%GREYS.length]}));
  const colorOf=(site:string)=>keys.find(k=>k.key===site)?.color??"var(--faint)",today=ms(now);
  const shown=sites.filter(s=>!off.includes(s.site));
  const lines=shown.flatMap(s=>{
    const pt=(r:EconDc):DcPoint=>({t:ms(r.date),v:r.it_mw,r}),last=s.cur?pt(s.cur):null,color=colorOf(s.site);
    const solid=last?[...s.observed.map(pt),...(today>last.t?[{t:today,v:last.v,r:null}]:[])]:[];
    const dashed=future&&s.projected.length?[...(last?[{...last,r:null}]:[]),...s.projected.map(pt)]:[];
    return [...(solid.length?[{key:s.site,name:s.site,color,points:solid,dashed:false}]:[]),...(dashed.length?[{key:`${s.site} (projected)`,name:s.site,color,points:dashed,dashed:true}]:[])];
  });
  const ts=lines.flatMap(l=>l.points.map(p=>p.t)),t0=Math.min(...ts),t1=Math.max(...ts);
  const withCur=shown.filter(s=>s.cur),top=withCur[0],total=withCur.reduce((a,s)=>a+s.cur!.it_mw,0);
  const tableRows=rows.filter(r=>!off.includes(r.site)).sort((a,b)=>a.site.localeCompare(b.site)||a.date.localeCompare(b.date));
  const cols:Column<EconDc>[]=[
    {key:"site",label:"Site",value:r=>r.site},
    {key:"date",label:"Date",value:r=>r.date},
    {key:"mw",label:"IT MW",num:true,value:r=>r.it_mw},
    {key:"status",label:"Epoch label",value:r=>r.status},
    {key:"owner",label:"Owner",value:r=>r.owner},
    {key:"users",label:"Users",value:r=>r.users},
    {key:"country",label:"Country",value:r=>r.country},
  ];
  if(!rows.length)return <Box className="econ" title="Major AI data center construction timelines"><p className="small-empty">No Epoch AI data center timelines stored yet.</p></Box>;
  return <Box className="econ" title="Major AI data center construction timelines" note="How quickly is frontier compute capacity coming online, site by site? IT power, not total facility power.">
    <div className="econ-bar">
      <label className="inline-field"><input type="checkbox" checked={future} onChange={e=>setFuture(e.target.checked)}/>Include future timeline estimates</label>
      <TableButton open={table} onClick={()=>setTable(t=>!t)}/>
    </div>
    <div className="metrics flush">
      <Metric label="Largest site now" value={mw(top?.cur?.it_mw)} note={top?.cur?`${top.site} · ${dayName(top.cur.date)}`:"No observed entries for the shown sites"}/>
      <Metric label={`${shown.length} shown site${shown.length===1?"":"s"}, combined`} value={withCur.length?mw(total):"—"} note="IT power at each site's latest observed Epoch entry"/>
    </div>
    <div className="box-body">
      <ToggleKey items={keys} off={off} onToggle={k=>setOff(o=>flip(o,k))} label="Facilities in the chart"/>
      {lines.length?<div style={{height:320}}><ResponsiveContainer width="100%" height="100%"><LineChart margin={{top:12,right:12,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis type="number" dataKey="t" scale="time" domain={t0===t1?[t0-90*DAY,t1+90*DAY]:["dataMin","dataMax"]} ticks={t0===t1?undefined:timeTicks(t0,t1)} tickFormatter={v=>timeTick(Number(v))} {...axis}/>
        <YAxis type="number" width={52} domain={[0,"auto"]} tickFormatter={v=>mwTick(Number(v))} {...axis}/>
        <ReferenceLine x={today} stroke="var(--faint)" strokeDasharray="3 3" label={{value:"Today",position:"insideTopRight",fill:"var(--muted)",fontSize:10}}/>
        <Tooltip cursor={{stroke:"var(--faint)"}} content={({active,payload})=>{
          const hits=active?(payload??[]).map(p=>(p.payload as DcPoint|undefined)?.r).filter((r):r is EconDc=>!!r):[];
          if(!hits.length)return null;
          return <TipBox title={dayName(hits[0].date)}>{hits.map(r=><div key={r.id}><Swatch color={colorOf(r.site)}/><strong>{r.site}</strong> {num(r.it_mw)} MW IT
            <div className="muted">{r.status==="Projected"?"Epoch projection":"Epoch estimate"} · {r.owner}; users: {r.users}</div></div>)}</TipBox>;
        }}/>
        {lines.map(l=><Line key={l.key} data={l.points} dataKey="v" name={l.name} type="stepAfter" stroke={l.color} strokeWidth={2} strokeDasharray={l.dashed?"5 4":undefined}
          dot={dcDot(l.color)} activeDot={false} isAnimationActive={false}/>)}
      </LineChart></ResponsiveContainer></div>
      :<p className="small-empty">{shown.length?"No observed entries for the shown sites; tick the box above for Epoch's projections.":"Every site is hidden; click one above to show it."}</p>}
    </div>
    {table&&<div className="table-wrap econ-scroll"><SortTable rows={tableRows} columns={cols} rowKey={r=>r.id} row={r=><tr className={r.status==="Projected"?"subtle":""}>
      <td><Swatch color={colorOf(r.site)}/><strong>{r.site}</strong></td><td>{dayName(r.date)}</td><td className="number">{num(r.it_mw)}</td>
      <td>{r.status}</td><td>{r.owner}</td><td className="name">{r.users}</td><td>{r.country}</td>
    </tr>}/></div>}
    <p className="box-foot">Steps change on the date Epoch dates each estimate. Solid: Epoch&apos;s observed entries, carried to today. Dashed (with future estimates ticked): Epoch&apos;s projections; hollow markers. Coverage is major facilities only. Click a site above to hide or show it.</p>
  </Box>;
}

type UserGroup="Anthropic"|"OpenAI"|"Both"|"Neither";
const userGroup=(users:string):UserGroup=>{const a=/Anthropic/.test(users),o=/OpenAI/.test(users);return a&&o?"Both":a?"Anthropic":o?"OpenAI":"Neither";};
// Lab colours as in the company chart; a site listing both labs in violet, the rest grey.
const USER_KEY:(LineSpec&{key:UserGroup})[]=[{key:"Anthropic",name:"Anthropic",color:LAB_COLORS.Anthropic},{key:"OpenAI",name:"OpenAI",color:LAB_COLORS.OpenAI},
  {key:"Both",name:"Anthropic and OpenAI",color:SLOTS[6]},{key:"Neither",name:"Other or undisclosed users",color:"var(--faint)"}];
const userColor=(users:string)=>USER_KEY.find(k=>k.key===userGroup(users))!.color;

// A site name on one line (Recharts wraps tick text it measures at the page's font size, not the tick's).
const SiteTick=({x,y,payload}:{x?:number|string;y?:number|string;payload?:{value?:unknown}})=><text x={x} y={y} dy="0.32em" textAnchor="end" fill="var(--ink)" fontSize={10}>{String(payload?.value??"")}</text>;

// Epoch's 25 largest sites by current IT power, coloured by whether Anthropic or OpenAI is a listed user.
function Largest({rows}:{rows:EconDcSite[]}){
  const data=[...rows].sort((a,b)=>b.current_mw-a.current_mw).slice(0,25);
  const label=Math.min(190,Math.max(0,...data.map(r=>r.site.length))*5.6+14);
  if(!data.length)return <Box className="econ" title="Largest AI data centers today"><p className="small-empty">No Epoch AI site list stored yet.</p></Box>;
  return <Box className="econ" title="Largest AI data centers today" note="Epoch's current power for its 25 largest tracked sites. Colored where Anthropic or OpenAI is a listed user.">
    <div className="box-body">
      <ChartKey lines={USER_KEY.filter(k=>data.some(r=>userGroup(r.users)===k.key))}/>
      <div style={{height:28+20*data.length}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{top:0,right:40,left:0,bottom:0}} barCategoryGap={4}>
        <CartesianGrid horizontal={false} stroke="var(--chart-grid)"/>
        <XAxis type="number" tickFormatter={v=>mwTick(Number(v))} {...axis}/>
        <YAxis type="category" dataKey="site" width={label} interval={0} {...axis} tick={SiteTick}/>
        <Tooltip cursor={{fill:"var(--hover)"}} content={({active,payload})=>{
          const r=active?(payload?.[0]?.payload as EconDcSite|undefined):undefined;if(!r)return null;
          return <TipBox title={r.site}><div>{num(r.current_mw)} MW IT · {r.country}</div><div className="muted">Owner: {r.owner||"n/a"} · users: {r.users}</div></TipBox>;
        }}/>
        <Bar dataKey="current_mw" isAnimationActive={false} shape={(p:BarShapeProps)=><Rectangle x={p.x} y={p.y} width={p.width} height={p.height} fill={userColor((p.payload as EconDcSite).users)}/>}>
          <LabelList dataKey="current_mw" position="right" formatter={v=>num(Number(v))} fill="var(--muted)" fontSize={10}/>
        </Bar>
      </BarChart></ResponsiveContainer></div>
    </div>
    <p className="box-foot">Critical IT power in MW at each site&apos;s latest Epoch estimate. Users are as Epoch lists them; hover a bar for the owner, users and country.</p>
  </Box>;
}

// Accelerator shipments by quarter, stacked by designer (median estimates, incomplete rows left out), in H100 equivalents or
// chip units. Designers keep their colours in a fixed order: Nvidia, Google, AMD, Amazon, Huawei, Cambricon, then any other.
function Chips({rows}:{rows:EconChip[]}){
  const [measure,setMeasure]=useState<typeof CHIP_MEASURES[number]>("H100-equivalent compute"),[table,setTable]=useState(false);
  const quarters=useMemo(()=>chipQuarters(rows),[rows]);
  const field=measure==="Chip units"?"units":"h100e",unit=field==="units"?"units":"H100e";
  const keys:LineSpec[]=useMemo(()=>{const extra=[...new Set(quarters.map(q=>q.designer))].filter(d=>d!=="All"&&!DESIGNERS.includes(d)).sort();
    return [...DESIGNERS,...extra].map((d,i)=>({key:d,name:d,color:SLOTS[i%SLOTS.length]})).filter(k=>quarters.some(q=>q.designer===k.key));},[quarters]);
  const byKey=new Map(quarters.map(q=>[q.key,q])),get=(qe:string,d:string)=>byKey.get(`${qe}|${d}`)?.[field]??0;
  const ends=[...new Set(quarters.map(q=>q.quarter_end))].sort();
  const data=ends.map(qe=>({quarter:byKey.get(`${qe}|All`)?.quarter??qe,quarter_end:qe,...Object.fromEntries(keys.map(k=>[k.key,get(qe,k.key)||null]))}));
  const last=completeQuarter(rows,quarters),prev=last?ends[ends.indexOf(last.quarter_end)-1]:undefined;
  const total=last?get(last.quarter_end,"All"):0,before=prev?get(prev,"All"):0,nvidia=last?get(last.quarter_end,"Nvidia"):0;
  const cols:Column<EconChip>[]=[
    {key:"q",label:"Quarter end",value:r=>r.quarter_end},
    {key:"designer",label:"Designer",value:r=>r.designer},
    {key:"chip",label:"Chip",value:r=>r.chip},
    {key:"units",label:"Units",num:true,value:r=>r.units},
    {key:"h100e",label:"H100e",num:true,value:r=>r.h100e},
    {key:"incomplete",label:"Incomplete",value:r=>r.incomplete?"Yes":null},
  ];
  if(!rows.length)return <Box className="econ" title="AI accelerator supply"><p className="small-empty">No Epoch AI chip sales stored yet.</p></Box>;
  return <Box className="econ" title="AI accelerator supply" note="How much AI compute is being shipped each quarter, and by whom?" action={<Segmented options={CHIP_MEASURES} value={measure} onChange={setMeasure} label="Shipment measure"/>}>
    <div className="econ-bar"><span className="muted">Median estimates by quarter, stacked by designer</span><TableButton open={table} onClick={()=>setTable(t=>!t)}/></div>
    <div className="metrics flush">
      <Metric label={`Latest complete quarter${last?` · ${last.quarter}`:""}`} value={last?`${compact(total)} ${unit}`:"—"}
        note={last?`All designers · ${before?`${signed(total/before-1,0)} on the quarter before`:"no earlier quarter"}`:"No complete quarter yet"}/>
      <Metric label="Nvidia share" value={total?pct(nvidia/total,0):"—"} note={last?`${compact(nvidia)} ${unit} in ${last.quarter}`:"—"}/>
    </div>
    <div className="box-body">
      <ChartKey lines={keys}/>
      <div style={{height:300}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis dataKey="quarter" minTickGap={8} tickFormatter={v=>`${String(v).slice(0,2)} '${String(v).slice(-2)}`} {...axis}/>
        <YAxis width={44} tickFormatter={v=>compact(Number(v))} {...axis}/>
        <Tooltip cursor={{fill:"var(--hover)"}} content={({active,payload,label})=>{
          const qe=active?(payload?.[0]?.payload as {quarter_end?:string}|undefined)?.quarter_end:undefined;if(!qe)return null;
          const parts=[...(payload??[])].filter(p=>typeof p.value==="number"&&p.value>0).reverse();
          return <TipBox title={`${label} · ${compact(get(qe,"All"))} ${unit}`}>{parts.map(p=><div key={String(p.dataKey)}><Swatch color={String(p.color)}/>{p.name}: {compact(Number(p.value))}</div>)}</TipBox>;
        }}/>
        {keys.map(k=><Bar key={k.key} dataKey={k.key} name={k.name} stackId="chips" fill={k.color} isAnimationActive={false}/>)}
      </BarChart></ResponsiveContainer></div>
    </div>
    {table&&<div className="table-wrap econ-scroll"><SortTable rows={[...rows].sort((a,b)=>b.quarter_end.localeCompare(a.quarter_end)||a.designer.localeCompare(b.designer))} columns={cols} rowKey={r=>r.id} row={r=><tr className={r.incomplete?"subtle":""}>
      <td>{dayName(r.quarter_end)} <span className="muted">· {r.quarter}</span></td><td>{r.designer}</td><td>{r.chip}</td>
      <td className="number">{num(r.units)}</td><td className="number">{num(r.h100e)}</td><td>{r.incomplete?<span className="tag tag-warn">Incomplete</span>:""}</td>
    </tr>}/></div>}
    <p className="box-foot">Quarterly Epoch shipment estimates (median), leaving out records Epoch flags incomplete, such as the partial current quarter. H100 equivalents use Epoch&apos;s 8-bit peak operations convention. Shipments are not the same as deployed capacity.</p>
  </Box>;
}
