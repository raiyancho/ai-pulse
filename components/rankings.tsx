import "./rankings.css";
import { useEffect, useState } from "react";
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Note } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tip } from "@/components/charts";
import { dayName, stamp } from "@/lib/format";
import { addDays } from "@/lib/series";
import { COMPANIES, TRANCO_TOP, type AppRow, type ChartsView, type Company, type Mover, type RankLine } from "@/lib/charts";

// The Demand page's rankings (lib/charts.ts, GET /api/charts): what people are picking up. The top free iPhone apps in the US
// App Store with each app's move since the last read and since a week before, AI apps' ranks over time and the week's
// climbers; and the AI sites' ranks among all websites (Tranco) with the top 1,000's climbers and new entries.

// One slot per company, in COMPANIES' order: the dataviz palette's eight hues, checked with its validator on AI Pulse's
// surfaces (light on white; dark on the Terminal look's #121212, all at least 3:1). The light hues under 3:1 are covered by
// the tables beside the charts.
const LIGHT=["#2a78d6","#eb6834","#1baf7a","#eda100","#e87ba4","#008300","#6250d6","#e34948"];
const DARK=["#3987e5","#d95926","#199e70","#c98500","#d55181","#0ca30c","#9085e9","#e66767"];
const color=(c:Company,terminal:boolean)=>(terminal?DARK:LIGHT)[COMPANIES.indexOf(c)];
const VIEWS=["iPhone apps","Websites"] as const;
type View=typeof VIEWS[number];
const short=(d:string|null|undefined)=>d?new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"}):"—";
const rank=(n:number)=>`#${n.toLocaleString("en-US")}`;
const LOG_TICKS=[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000,100000];

// A rank's move against an earlier read: up the list (a smaller number) is green. New: not in the list that day.
function Move({now,then,day,list}:{now:number;then:number|null;day:string|null;list:string}){
  if(!day)return <span className="muted">—</span>;
  if(then==null)return <span className="tag" title={`Not in the ${list} on ${dayName(day)}`}>New</span>;
  const d=then-now;
  return d===0?<span className="muted">–</span>:<span className={d>0?"pos":"neg"} title={`${rank(then)} on ${dayName(day)}`}>{d>0?"▲":"▼"}{Math.abs(d).toLocaleString("en-US")}</span>;
}

// Ranks over time, #1 at the top. Apps: a gap is a day outside the top 100. Sites: a log scale (from the hundreds to the
// thousands).
function RankChart({lines,terminal,log=false,height=220}:{lines:RankLine[];terminal:boolean;log?:boolean;height?:number}){
  const ts=(d:string)=>Date.parse(d+"T00:00:00Z"),by=new Map<number,Record<string,number>>();
  for(const l of lines)l.dates.forEach((d,i)=>{const x=ts(d),r=by.get(x)??{t:x};r[l.entity.key]=l.values[i];by.set(x,r);});
  const rows=[...by.values()].sort((a,b)=>a.t-b.t),all=lines.flatMap(l=>l.values);
  const specs=lines.map(l=>({key:l.entity.key,name:l.name,color:color(l.entity.company,terminal),dashed:l.entity.dashed}));
  const domain:[number,number]=log?[Math.max(1,Math.min(...all)*0.8),Math.max(...all)*1.25]:[1,100];
  const ticks=log?LOG_TICKS.filter(t=>t>=domain[0]&&t<=domain[1]):[1,25,50,75,100];
  return <><ChartKey lines={specs}/><div className="chart-frame" style={{height}}><ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={rows} margin={{top:6,right:12,left:0,bottom:0}}>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
      <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]} padding={rows.length<3?{left:24,right:24}:undefined}
        tickFormatter={v=>short(new Date(Number(v)).toISOString().slice(0,10))} minTickGap={40} {...axis}/>
      <YAxis width={52} reversed scale={log?"log":"linear"} domain={domain} ticks={ticks} allowDataOverflow tickFormatter={v=>rank(Math.round(Number(v)))} {...axis}/>
      <Tooltip labelFormatter={v=>dayName(new Date(Number(v)).toISOString())} formatter={(v,name)=>[rank(Number(v)),specs.find(s=>s.key===name)?.name??String(name)]} {...tip}/>
      {specs.map(s=><Line key={s.key} dataKey={s.key} name={s.key} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed?"5 3":undefined}
        dot={rows.length<3?{r:4,strokeWidth:0,fill:s.color}:false} activeDot={{r:4}} isAnimationActive={false}/>)}
    </ComposedChart></ResponsiveContainer></div></>;
}

function AppsPanel({v,terminal}:{v:ChartsView;terminal:boolean}){
  const a=v.apps,[all,setAll]=useState(false);
  if(!a.day)return <div className="box-body"><Note>Apple&apos;s chart arrives with the next refresh (daily from 6:30 p.m., or Refresh data above).</Note></div>;
  const recent=addDays(a.day,-120),rows=all?a.rows:a.rows.slice(0,25);
  const name=(r:Pick<AppRow,"name"|"url">)=>r.url?<a href={r.url} target="_blank" rel="noreferrer">{r.name}</a>:r.name;
  return <div className="box-body rk-pair">
    <div>
      <h3>Top free iPhone apps, US App Store, {dayName(a.day)}</h3>
      <div className="table-wrap"><table className="tbl rk-tbl"><thead><tr><th className="number">#</th><th>App</th>
        <th className="number">{a.prevDay?`Since ${short(a.prevDay)}`:"Since last read"}</th><th className="number">{a.weekDay?`Since ${short(a.weekDay)}`:"Over a week"}</th></tr></thead>
        <tbody>{rows.map(r=><tr key={r.id} className={r.ai?"rk-ai":undefined}>
          <td className="number">{r.rank}</td>
          <td>{name(r)}{r.ai&&<span className="tag">AI</span>}<small>{r.developer}{r.released&&r.released>=recent?` · released ${dayName(r.released)}`:""}</small></td>
          <td className="number"><Move now={r.rank} then={r.prev} day={a.prevDay} list="top 100"/></td>
          <td className="number"><Move now={r.rank} then={r.week} day={a.weekDay} list="top 100"/></td></tr>)}</tbody></table></div>
      {a.rows.length>25&&<button type="button" className="link" onClick={()=>setAll(!all)}>{all?"Show the top 25":`Show all ${a.rows.length}`}</button>}
    </div>
    <div>
      <h3>AI apps&apos; rank (top free iPhone apps)</h3>
      {a.ai.length?<RankChart lines={a.ai} terminal={terminal}/>:<Note>None of the AI apps followed is in the top 100.</Note>}
      {a.days<3&&<p className="small-text muted">Apple keeps no history, so the ranks build up one read a day from {dayName(a.ai[0]?.dates[0]??a.day)}.</p>}
      <h3>Moving since {a.weekDay?dayName(a.weekDay):"the first read"}</h3>
      {a.weekDay?<div className="rk-lists">
        <MoverList title="Climbing" items={a.climbers.map(r=>({key:r.id,label:name(r),ai:r.ai,text:`${rank(r.rank)}, up ${r.week!-r.rank}`}))}/>
        <MoverList title="New in the top 100" items={a.entrants.map(r=>({key:r.id,label:name(r),ai:r.ai,text:rank(r.rank)}))}/>
        <MoverList title="Dropped out" items={a.dropped.map(r=>({key:r.id,label:name(r),ai:r.ai,text:`was ${rank(r.was)}`}))}/>
      </div>:<Note>Climbers, new entries and drop-outs appear from the second day&apos;s read.</Note>}
    </div>
  </div>;
}

function MoverList({title,items}:{title:string;items:{key:string;label:React.ReactNode;ai?:boolean;text:string}[]}){
  return <div><h4>{title}</h4>{items.length?<ol className="rk-list">{items.map(i=><li key={i.key}><span>{i.label}{i.ai&&<span className="tag">AI</span>}</span><span className="muted">{i.text}</span></li>)}</ol>
    :<p className="small-text muted">None.</p>}</div>;
}

function SitesPanel({v,terminal}:{v:ChartsView;terminal:boolean}){
  const s=v.sites,top=s.top,site=(d:string)=><a href={`https://${d}`} target="_blank" rel="noreferrer">{d}</a>;
  if(!s.rows.length)return <div className="box-body"><Note>Tranco&apos;s ranks arrive with the next refresh (daily from 6:30 p.m., or Refresh data above).</Note></div>;
  return <div className="box-body rk-pair">
    <div>
      <h3>AI sites&apos; rank among all websites (Tranco, {dayName(s.rows[0].date)})</h3>
      <div className="table-wrap"><table className="tbl rk-tbl"><thead><tr><th>Site</th><th className="number">Rank</th><th className="number">Over a week</th><th className="number">Over 4 weeks</th></tr></thead>
        <tbody>{s.rows.map(r=><tr key={r.domain}><td>{site(r.domain)}</td><td className="number">{rank(r.rank)}</td>
          <td className="number"><Move now={r.rank} then={r.week} day={r.week==null?null:addDays(r.date,-7)} list="ranking"/></td>
          <td className="number"><Move now={r.rank} then={r.month} day={r.month==null?null:addDays(r.date,-28)} list="ranking"/></td></tr>)}</tbody></table></div>
      {s.lines.length>0&&<RankChart lines={s.lines} terminal={terminal} log/>}
    </div>
    <div>
      <h3>The web&apos;s top {TRANCO_TOP.toLocaleString("en-US")}: moving since {top?dayName(top.compared):"four weeks before"}</h3>
      {top?<div className="rk-lists">
        <MoverList title="Fastest climbers" items={top.climbers.map((m:Mover)=>({key:m.domain,label:site(m.domain),text:`${rank(m.rank)}, was ${rank(m.was!)}`}))}/>
        <MoverList title={`New in the top ${TRANCO_TOP.toLocaleString("en-US")}`} items={top.entrants.map((m:Mover)=>({key:m.domain,label:site(m.domain),text:rank(m.rank)}))}/>
      </div>:<Note>The top list arrives with the next refresh.</Note>}
    </div>
  </div>;
}

export function RankingsBox({fetched,terminal}:{fetched:string|null;terminal:boolean}){
  const [v,setV]=useState<ChartsView|null>(null),[error,setError]=useState(""),[view,setView]=useState<View>("iPhone apps");
  useEffect(()=>{
    let live=true;
    fetch("/api/charts",{cache:"no-store",headers:{"X-Pulse-Request":"1"}}).then(async r=>{const d=await r.json() as ChartsView&{error?:string};if(!r.ok)throw new Error(d.error||"The request failed.");return d;})
      .then(d=>{if(live){setV(d);setError("");}}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the stored rankings.");});
    return ()=>{live=false;};
  },[fetched]);
  return <Box title="Top apps and websites" note={v?.fetchedAt?`Apple's US App Store chart and Tranco's web ranking, read ${stamp(v.fetchedAt)}`:"Apple's US App Store chart and Tranco's web ranking"}
    action={<Segmented options={VIEWS} value={view} onChange={setView} label="Rankings"/>}>
    {error?<div className="box-body"><div className="alert" role="alert"><span>{error}</span></div></div>
      :!v?<div className="loading">Loading the rankings…</div>
      :view==="iPhone apps"?<AppsPanel v={v} terminal={terminal}/>:<SitesPanel v={v} terminal={terminal}/>}
    <p className="box-foot">A read on what people are picking up, not how much they use it. Apple&apos;s chart ranks free iPhone apps in the US by recent downloads (Apple&apos;s own formula), so a launch or a promotion can lift an app fast; Apple keeps no history, so ranks here start with the first read. Tranco ranks websites by registrable domain from five sources (Chrome&apos;s UX Report, Cloudflare Radar, Cisco Umbrella, Majestic, Farsight) over the trailing 30 days, so it moves slowly and counts Gemini and Copilot as google.com and microsoft.com; its top 1,000 includes infrastructure domains. Similarweb&apos;s ranking isn&apos;t used: its terms forbid automated collection.</p>
  </Box>;
}
