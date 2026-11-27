import "./econ.css";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Box } from "@/components/dashboard";
import { useEcon } from "@/hooks/use-econ";
import { addDays } from "@/lib/series";
import { stamp } from "@/lib/format";
import type { EconView, ReleasedItem, UpcomingItem } from "@/lib/econ/feed";

// The top of the Macro tab: US economic releases, what just came out (figures as each agency first published them, with the
// prior reading and a one-line read) and what is scheduled for the next two weeks, from the official calendars (lib/econ/).
// Like What changed on Pulse: the most important first in each day (blue bar), minor releases and research series a click away.
const SHOWN=10;
const WEEKDAY=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"],MONTH=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export const clock12=(t:string|null)=>{if(!t)return "";const [h,m]=t.split(":").map(Number);return `${h%12||12}:${String(m).padStart(2,"0")} ${h<12?"a.m.":"p.m."}`;};
const dateLabel=(day:string)=>{const d=new Date(day+"T12:00:00Z");return `${WEEKDAY[d.getUTCDay()]}, ${MONTH[d.getUTCMonth()]} ${d.getUTCDate()}`;};
export function dayLabel(day:string,today:string){
  if(day===today)return "Today";if(day===addDays(today,1))return "Tomorrow";if(day===addDays(today,-1))return "Yesterday";
  return dateLabel(day);
}

export function EconHeadlines(){
  const {data,error,checking,checkNow}=useEcon(),[minor,setMinor]=useState(false);
  const failed=data?.sources.filter(s=>s.error)??[];
  return <div className="econ">
    {error&&<div className="alert" role="alert"><span>{error}</span></div>}
    {failed.length>0&&<div className="data-warning econ-warn">Could not read {failed.map(s=>s.name).join(", ")} on the last try ({failed[0].error}); the stored entries are shown and it is tried again in an hour.</div>}
    <div className="econ-grid">
      <Released view={data} minor={minor} checking={checking} onCheck={()=>void checkNow()}/>
      <Upcoming view={data} minor={minor}/>
    </div>
    {data&&<p className="econ-toggle small-text muted">
      <label className="inline-field"><input type="checkbox" checked={minor} onChange={e=>setMinor(e.target.checked)}/>Show minor releases and research series</label>
      <span>Times are New York time. Calendars: the <a href="https://www.newyorkfed.org/research/calendars/nationalecon_cal" target="_blank" rel="noreferrer">New York Fed</a>,
        the <a href="https://www.federalreserve.gov/newsevents/calendar.htm" target="_blank" rel="noreferrer">Federal Reserve Board</a>, EIA and Treasury; dates are
        the publishers&apos; and can move.</span>
    </p>}
  </div>;
}

function Released({view,minor,checking,onCheck}:{view:EconView|null;minor:boolean;checking:boolean;onCheck:()=>void}){
  const [all,setAll]=useState(false);
  const list=(view?.released??[]).filter(i=>minor||i.tier<3),items=all?list:list.slice(0,SHOWN);
  const read=view?.sources.map(s=>s.fetchedAt).filter((x):x is string=>!!x).sort().at(-1);
  return <Box title="Just released" note="Last two weeks, newest first" className="econ-box"
    action={<button className="link" onClick={onCheck} disabled={checking||!view} title="Read every calendar and data source now">{checking?<RefreshCw size={12} className="spin" style={{display:"inline"}}/>:"Check now"}</button>}>
    {!view?<div className="small-empty">Reading the stored releases…</div>
      :!list.length?<div className="small-empty">{view.busy?"Reading the calendars…":"Nothing released in the last two weeks is stored yet."}</div>
      :<ul className="econ-feed">{items.map(i=><ReleasedLine key={i.id} i={i} today={view.today}/>)}</ul>}
    <div className="box-foot econ-foot">
      {list.length>SHOWN&&<button className="link" onClick={()=>setAll(!all)}>{all?"Show fewer":`Show ${list.length-SHOWN} more`}</button>}
      <span>Figures as each agency first published them, with the prior reading as now published. Consensus forecasts are not shown: no free, reliable source publishes them.{read?` Last read ${stamp(read)}.`:""}</span>
    </div>
  </Box>;
}
function ReleasedLine({i,today}:{i:ReleasedItem;today:string}){
  const title=`${i.title}${i.periodLabel?`, ${i.periodLabel}`:""}`;
  return <li className={`econ-rel tier-${i.tier}`}>
    <span className="econ-when">{dayLabel(i.day,today)}<span className="muted">{clock12(i.time)}</span></span>
    <span className="econ-what">
      <span className="econ-title">{i.url?<a href={i.url} target="_blank" rel="noreferrer">{title}</a>:title}<span className="muted"> · {i.agency}</span></span>
      {i.figures.length>0&&<span className="econ-figs">{i.figures.map(f=><span key={f.label} className="econ-fig"><span className="econ-fig-label">{f.label}</span> <b>{f.value}</b>
        {f.prior&&<span className="muted"> ({f.priorLabel?`${f.priorLabel} `:""}{f.prior})</span>}</span>)}</span>}
      {i.status==="figures"&&i.read&&<span className="econ-read">{i.read}</span>}
      {i.status==="pending"&&<span className="econ-read muted">Out{i.time?` at ${clock12(i.time)}`:""}; its figures have not been read yet.{i.read?` ${i.read}`:""}</span>}
      {i.status==="missed"&&<span className="econ-read muted">Its figures were not in the source when it was read (an earlier release, or one the source no longer lists); see the release.</span>}
      {i.status==="none"&&<span className="econ-read muted">{i.read?`${i.read}. `:""}No figures here: {i.why}.</span>}
    </span>
  </li>;
}

function Upcoming({view,minor}:{view:EconView|null;minor:boolean}){
  const days=(view?.upcoming??[]).map(d=>({...d,items:d.items.filter(i=>minor||i.tier<3)})).filter(d=>d.items.length);
  return <Box title="Coming up" note="Next two weeks" className="econ-box">
    {!view?<div className="small-empty">Reading the stored calendars…</div>
      :!days.length?<div className="small-empty">{view.busy?"Reading the calendars…":"No scheduled releases are stored for the next two weeks."}</div>
      :<div className="econ-days">{days.map(d=><section key={d.day} className="econ-day">
        <h3>{dayLabel(d.day,view.today)}{d.day===view.today||d.day===addDays(view.today,1)?<span className="muted"> · {dateLabel(d.day)}</span>:null}</h3>
        <ul>{d.items.map(e=><UpcomingLine key={e.id} e={e}/>)}</ul>
      </section>)}</div>}
  </Box>;
}
function UpcomingLine({e}:{e:UpcomingItem}){
  const title=`${e.title}${e.periodLabel?` (${e.periodLabel})`:""}`;
  return <li className={`econ-ev tier-${e.tier} kind-${e.kind}`}>
    <span className="econ-time">{e.time?clock12(e.time):e.kind==="holiday"?"":"—"}</span>
    <span className="econ-what">
      <span className="econ-title">{e.url?<a href={e.url} target="_blank" rel="noreferrer">{title}</a>:title}<span className="muted"> · {e.agency}</span></span>
      {e.note&&<span className="econ-note">{e.note}</span>}
    </span>
  </li>;
}
