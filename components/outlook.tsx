import { Fragment, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Box } from "@/components/dashboard";
import { periodLabel, periodSpan } from "@/lib/news";
import { guidanceTotal, superseded, totalHistory, type CompanyOutlook, type GuidanceTotal, type Group, type HistoryEntry, type Ref, type Status } from "@/lib/outlook";
import { COMPANIES } from "@/lib/sources";
import type { EventView, NewsView } from "@/lib/news-store";

// The capex outlook: guidance read from news headlines and trusted only when several outlets agree or the company is quoted.
const et=(iso:string,withDay=true)=>new Date(iso).toLocaleString("en-US",{timeZone:"America/New_York",...(withDay?{month:"short",day:"numeric"}:{}),hour:"numeric",minute:"2-digit"})+" ET";
// "17:30" → "5:30 PM".
const clock=(hhmm:string)=>{const [h,m]=hhmm.split(":").map(Number);return `${h%12||12}:${String(m).padStart(2,"0")} ${h<12?"AM":"PM"}`;};
const bn=(n:number)=>`$${Number.isInteger(n)?n:n.toFixed(1)}B`;
export function value(g:{low:number|null;high:number|null;bound:"about"|"over"|"under"|null}){
  if(g.low==null||g.high==null)return "—";
  const v=g.low===g.high?bn(g.low):`$${g.low}–${g.high}B`;
  return g.bound==="about"?`~${v}`:g.bound==="over"?`>${v}`:g.bound==="under"?`<${v}`:v;
}
const STATUS:Record<Status,{text:string;cls:string;title:string}>={
  confirmed:{text:"Confirmed",cls:"ok",title:"Three or more outlets, or two with the company quoted"},
  likely:{text:"Likely",cls:"pending",title:"Two outlets, the company not quoted"},
  single:{text:"Single",cls:"muted",title:"One outlet, quoting the company"},
  unconfirmed:{text:"Unconfirmed",cls:"muted",title:"One outlet, figure not attributed to the company"},
};
export const StatusChip=({status}:{status:Status})=><span className={`status ${STATUS[status].cls}`} title={STATUS[status].title}>{STATUS[status].text}</span>;
const verb=(g:Group)=>g.direction==="cut"?"lowered":g.direction==="raised"?"raised":g.direction==="reaffirmed"?"reaffirmed":g.direction==="increase"?"increase expected":g.direction==="decrease"?"decrease expected":null;
function Change({g}:{g:Group}){
  const v=verb(g);
  return <>{v}{g.prior!=null&&g.low!=null&&g.prior!==g.low?` from ~${bn(g.prior)}`:""}</>;
}
const sources=(g:Group)=>`${g.outlets.length} outlet${g.outlets.length===1?"":"s"}: ${g.outlets.join(", ")}`;
// One line for a secondary group: period, value or direction, status.
function Line({g,ticker,label}:{g:Group;ticker:string;label:string}){
  return <tr className={g.status==="single"||g.status==="unconfirmed"||g.measure?"dim":""}><th>{label}</th><td><strong>{periodLabel(g.period,ticker)}</strong> {g.low!=null?value(g):""} <span className="muted">{g.measure?g.measure:<><Change g={g}/>{g.speaker?` · ${g.speaker}`:""}</>}</span></td>
    <td className="number" title={sources(g)}><StatusChip status={g.status}/></td></tr>;
}
function eventLine(t:string,news:NewsView){
  const open=news.windows.find(w=>w.ticker===t),ev=news.events[t];
  if(open)return <span className="pos" title={`Polling every 5 minutes from ${et(open.start)} to ${et(open.end)}`}><RefreshCw size={10} className="spin" style={{display:"inline",marginRight:3}}/>Scanning to {et(open.end,false)}</span>;
  const next:EventView|null|undefined=ev?.next,last=ev?.last;
  if(next)return <span title={next.source}>{next.confirmed?"Reports":"Expected"} {et(next.start)}{next.confirmed?` · call ${clock(next.call)}`:" (not announced)"}</span>;
  return last?<span>Reported {et(last.start).replace(/,.*/,"")}</span>:null;
}
const tag=(r:Ref)=>r.transcript?"Call transcript":r.claim.kind==="estimate"?"Preview":r.claim.kind==="actual"?"Actual":"Guidance";
function Headlines({refs,ticker}:{refs:Ref[];ticker:string}){
  if(!refs.length)return null;
  return <details className="outlook-headlines"><summary>Headlines ({refs.length})</summary><ul>
    {refs.map((r,i)=><li key={`${r.id}-${i}`} className={r.claim.kind==="estimate"?"dim":""}>
      <span className="muted">{et(r.publishedAt)} · {r.outlet}</span> {r.link?<a href={r.link} target="_blank" rel="noreferrer">{r.title}</a>:<span>{r.title}</span>}
      <span className="tag">{tag(r)} · {periodLabel(r.claim.period,ticker)}{r.claim.low!=null?` · ${value(r.claim)}`:r.claim.direction?` · ${r.claim.direction}`:""}{r.claim.attributed?" · quoted":""}</span>
    </li>)}
  </ul></details>;
}
function History({entries}:{entries:HistoryEntry[]}){
  if(!entries.length)return null;
  return <div className="outlook-history"><div className="muted small-text">Guidance history</div>{[...entries].reverse().map((h,i)=><div key={i} className="small-text">
    {et(h.at).replace(/ ET$/,"")}: <strong>{h.label}</strong> {value(h)}{h.direction==="cut"?" (lowered":h.direction==="raised"?" (raised":h.direction==="reaffirmed"?" (reaffirmed":""}{h.prior!=null&&h.direction&&h.direction!=="reaffirmed"?` from ~${bn(h.prior)})`:h.direction?")":""} · {h.outlets} outlets</div>)}</div>;
}

// The company table: one row per company (current guidance, its change, how well it is supported, what is ahead, the next
// report); a row opens to the other claims, the guidance history and the headlines.
const COLS=7;
const colorOf=(ticker:string)=>COMPANIES.find(c=>c.ticker===ticker)?.color??"var(--muted)";
// What is ahead: a direction for next year, else guidance for a quarter still to come, else a figure for a later year.
const aheadOf=(c:CompanyOutlook)=>[...c.qualitative,...c.quarters,...c.otherYears.filter(x=>x.period.fy>c.fiscalYear)][0]??null;
function Row({c,news,total,open,onToggle}:{c:CompanyOutlook;news:NewsView;total:GuidanceTotal;open?:boolean;onToggle?:()=>void}){
  const g=c.guidance,ahead=aheadOf(c),part=total.parts.find(p=>p.ticker===c.ticker),lone=total.unconfirmed.find(p=>p.ticker===c.ticker);
  const weak=(x:Group|null)=>!!x&&(x.status==="single"||x.status==="unconfirmed");
  return <tr id={`outlook-${c.ticker}`} className={`${onToggle?"clickable ":""}outlook-row${open?" open":""}`} onClick={onToggle} title={onToggle?(open?"Collapse":"Show the other claims, history and headlines"):undefined}>
    <td className="swatch" style={{background:colorOf(c.ticker)}}/>
    <td className="name">{onToggle?<button type="button" className="row-toggle" aria-expanded={open} onClick={e=>{e.stopPropagation();onToggle();}}><span className="caret">{open?"▾":"▸"}</span><strong>{c.name}</strong></button>:<strong>{c.name}</strong>}</td>
    <td className={`number${weak(g)?" dim":""}`} title={g?`${g.label}${periodSpan(g.period,c.ticker)?` (${periodSpan(g.period,c.ticker)})`:""}`:undefined}>
      {g?<><strong>{value(g)}</strong> <span className="muted">{g.label}</span></>
        :lone?<span className="dim" title="One outlet, not attributed to the company: not counted in the total">{value(lone)} <span className="muted">{lone.label}</span></span>:<span className="muted">—</span>}</td>
    <td>{g?<Change g={g}/>:""}</td>
    <td title={g?sources(g):undefined}>{g?<><StatusChip status={g.status}/> <span className="muted small-text">{g.outlets.length}</span>{part&&part.alternatives.length>0&&<span className="warn" title={`Also reported for ${part.label}: ${part.alternatives.join("; ")}. The newest well-supported figure is used.`}> ⚠</span>}</>
      :lone?<StatusChip status="unconfirmed"/>:""}</td>
    <td className={weak(ahead)?"dim":""}>{ahead?<><strong>{ahead.label}</strong> {ahead.low!=null?value(ahead):verb(ahead)}</>:<span className="muted">—</span>}</td>
    <td className="muted small-text">{eventLine(c.ticker,news)}</td>
  </tr>;
}
function Detail({c}:{c:CompanyOutlook}){
  const g=c.guidance,lines=c.quarters.length+c.qualitative.length+c.otherYears.length+Math.min(c.actuals.length,2);
  return <tr className="outlook-detail"><td/><td colSpan={COLS-1}><div className="outlook-detail-grid">
    <div>{g&&<div className="small-text muted">{g.outlets.join(", ")}{g.speaker?` · ${g.speaker}`:""}</div>}
      {lines>0?<table className="kv outlook-lines"><tbody>
        {c.quarters.map(x=><Line key={x.id} g={x} ticker={c.ticker} label="Quarter"/>)}
        {c.qualitative.map(x=><Line key={x.id} g={x} ticker={c.ticker} label="Outlook"/>)}
        {c.otherYears.map(x=><Line key={x.id} g={x} ticker={c.ticker} label={x.period.fy!==c.fiscalYear?"Other":g&&superseded(x,g)?"Earlier":"Also"}/>)}
        {c.actuals.slice(0,2).map(x=><Line key={x.id} g={x} ticker={c.ticker} label="Reported"/>)}
      </tbody></table>:<div className="small-text muted">No other claims.</div>}</div>
    <div><History entries={c.history}/></div>
    <div><Headlines refs={c.headlines} ticker={c.ticker}/></div>
  </div></td></tr>;
}
function OutlookTable({news,isOpen,onToggle,foot}:{news:NewsView;isOpen?:(t:string)=>boolean;onToggle?:(t:string)=>void;foot?:React.ReactNode}){
  const total=guidanceTotal(news.companies);
  return <div className="table-wrap"><table className="tbl outlook-table"><thead><tr><th className="swatch-col"/><th>Company</th><th className="number">This year</th><th>Change</th><th>Support</th><th>Ahead</th><th>Earnings</th></tr></thead><tbody>
    {news.companies.map(c=>{const open=!!isOpen?.(c.ticker);return <Fragment key={c.ticker}>
      <Row c={c} news={news} total={total} open={open} onToggle={onToggle?()=>onToggle(c.ticker):undefined}/>
      {open&&<Detail c={c}/>}
    </Fragment>;})}
  </tbody>{foot}</table></div>;
}

// Which companies are open, remembered per browser. A company inside its earnings window opens on its own.
const OPEN_KEY="capex-open-cards";
const savedOpen=():string[]=>{try{const v=JSON.parse(localStorage.getItem(OPEN_KEY)??"[]");return Array.isArray(v)?v.filter((x):x is string=>typeof x==="string"):[];}catch{return [];}};

// The guided total: "$500–520B", "~$535B" when a part is "about", "≥…" when a part is "over" (then a minimum).
export function totalValue(t:GuidanceTotal){
  if(!t.parts.length)return "—";
  const r=(n:number)=>Number.isInteger(n)?String(n):n.toFixed(1);
  return `${t.floor?"≥":t.approx?"~":""}$${t.low===t.high?r(t.low):`${r(t.low)}–${r(t.high)}`}B`;
}
const missingNote=(t:string,news:NewsView)=>{const next=news.events[t]?.next;return next?.confirmed?`${t} (reports ${et(next.start).replace(/,.*/,"")})`:t;};
export const totalNote=(t:GuidanceTotal,news:NewsView)=>`${t.parts.length} of ${news.companies.length} companies${t.missing.length?` · not yet: ${t.missing.map(m=>missingNote(m,news)).join(", ")}`:""}`;
// The total on one line: the figure, the companies counted, each one's share as a bar, and how the total moved (folded).
function TotalStrip({news}:{news:NewsView}){
  const t=guidanceTotal(news.companies),steps=totalHistory(news.companies),mid=(p:{low:number;high:number})=>(p.low+p.high)/2,sum=t.parts.reduce((s,p)=>s+mid(p),0);
  return <div className="outlook-total">
    <div className="outlook-total-head">
      <span className="metric-label">Guided capex, current fiscal years</span>
      <span className="outlook-total-value">{totalValue(t)}</span>
      <span className="metric-note">{totalNote(t,news)}</span>
      {sum>0&&<div className="outlook-total-bar" aria-label="Share of the guided total by company">{t.parts.map(p=><i key={p.ticker} style={{width:`${mid(p)/sum*100}%`,background:colorOf(p.ticker)}} title={`${p.name} ${p.label}: ${value(p)} (${Math.round(mid(p)/sum*100)}%)`}/>)}</div>}
    </div>
    {steps.length>0&&<details className="outlook-headlines"><summary>How the total moved ({steps.length})</summary><ul>
      {steps.map((x,i)=><li key={i}><span className="muted">{et(x.at)}</span> <strong>{x.low===x.high?`$${x.low}B`:`$${x.low}–${x.high}B`}</strong> <span className="muted">({x.count} {x.count===1?"company":"companies"})</span> · {x.change}</li>)}
    </ul></details>}
  </div>;
}

export function OutlookPanel({news,scanning,onScan}:{news:NewsView;scanning:boolean;onScan:()=>void}){
  const s=news.state,running=scanning||news.busy;
  const [open,setOpen]=useState<string[]>(savedOpen),live=news.windows.map(w=>w.ticker);
  const save=(next:string[])=>{setOpen(next);try{localStorage.setItem(OPEN_KEY,JSON.stringify(next));}catch{/* private window: not remembered */}};
  const isOpen=(t:string)=>open.includes(t)||live.includes(t),allOpen=news.companies.every(c=>isOpen(c.ticker));
  const toggle=(t:string)=>save(isOpen(t)?open.filter(x=>x!==t):[...open,t]);
  return <Box title="Capex outlook" note="Guidance from news headlines, trusted when several outlets agree or the company is quoted" action={<>
    <button className="link" onClick={()=>save(allOpen?[]:news.companies.map(c=>c.ticker))}>{allOpen?"Collapse all":"Expand all"}</button>
    <span className="muted">{s.lastRun?`Scanned ${et(s.lastRun)} · ${s.requestsToday} request${s.requestsToday===1?"":"s"} today`:"Not scanned yet"}</span>
    <button className="button secondary" disabled={running} onClick={onScan} title="Ask Google News about every company now">{running?<><RefreshCw size={12} className="spin"/>Scanning…</>:"Scan now"}</button></>}>
    {s.error&&<div className="box-msg alert">{s.error}</div>}
    {s.warnings[0]&&<div className="box-msg data-warning">{s.warnings[0]}</div>}
    <TotalStrip news={news}/>
    <OutlookTable news={news} isOpen={isOpen} onToggle={toggle}/>
    <details className="box-foot outlook-about"><summary>How the outlook works</summary><p>The guided total adds each company&apos;s figure for its current fiscal year (ranges end to end), using the newest well-supported figure when there are several (earlier guidance is listed in the company&apos;s row details as &ldquo;Earlier&rdquo;; ⚠ marks a competing figure from the same call, listed as &ldquo;Also&rdquo;); Microsoft&apos;s and Oracle&apos;s run mid-2026 to mid-2027, so it is not exactly calendar 2026, and a company with no figure yet is listed as missing, not estimated. Headlines only (titles and links from Google News; articles are not read). After a report&apos;s window closes, and for reports before the watch began, the days around the call are searched once more. Each headline&apos;s claim is read for the figure, the period on the company&apos;s own fiscal calendar (Microsoft&apos;s FY27 runs Jul 2026–Jun 2027, however an outlet labels it), and whether it is guidance, a reported figure or a preview (previews and analysts&apos; numbers are left out). Agreeing claims count once per outlet. Confirmed: three or more outlets, or two with the company quoted; Likely: two outlets; Single and Unconfirmed (greyed): one outlet, quoting the company or not. In an earnings window (from the release to 2½ hours after the call starts) each reporting company is asked every 5 minutes; otherwise every company once each weekday evening.</p></details>
  </Box>;
}

// The Pulse page's version: the same table without the details, the total underneath.
export function OutlookSummary({news,onOpen}:{news:NewsView;onOpen:()=>void}){
  const t=guidanceTotal(news.companies);
  return <Box title="Capex guidance" note="From news headlines" action={<button className="link" onClick={onOpen}>Details →</button>}>
    <OutlookTable news={news} foot={<tfoot><tr className="total-row"><td/><td><strong>Total</strong></td><td className="number"><strong>{totalValue(t)}</strong></td><td colSpan={COLS-3} className="muted small-text">{totalNote(t,news)}</td></tr></tfoot>}/>
  </Box>;
}
