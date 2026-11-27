import { RefreshCw } from "lucide-react";
import { dayName, monthName, stamp } from "@/lib/format";
import type { ExtraSource, SourceView } from "@/lib/view";
import type { SourceId } from "@/lib/series";

// Each source's freshness: the side column's short list (compact) or the Pulse page's full table. BLS data is monthly, so
// its latest observation shows as a month.
const latest=(s:SourceView)=>!s.latest?"—":s.id==="bls"?monthName(s.latest):dayName(s.latest);
const state=(s:SourceView,refreshing:SourceId[])=>refreshing.includes(s.id)||s.busy?{text:"Refreshing",cls:"pending"}
  :s.setup?{text:"Needs setup",cls:"pending"}:s.error?{text:"Failed",cls:"failed"}:s.due?{text:"Due",cls:"pending"}:s.fetchedAt?{text:"Current",cls:"ok"}:{text:"Not fetched",cls:"pending"};

// extra: sources outside the release schedules (the compute tracker's Epoch AI download and daily research run), after the rest.
export function SourceList({sources,extra=[],refreshing,compact=false}:{sources:SourceView[];extra?:ExtraSource[];refreshing:SourceId[];compact?:boolean}){
  const link=(x:ExtraSource)=><a href={x.url} target={x.url.startsWith("#")?undefined:"_blank"} rel="noreferrer">{x.name}</a>;
  if(compact)return <table className="kv"><tbody>{sources.map(s=>{const st=state(s,refreshing);return <tr key={s.id} title={s.error??s.setup??`Fetched ${stamp(s.fetchedAt)}`}>
    <th>{s.short}</th><td>{st.cls==="ok"?<span className="muted">{latest(s)}</span>:<span className={`status ${st.cls}`}>{st.text==="Refreshing"&&<RefreshCw size={10} className="spin" style={{display:"inline",marginRight:3}}/>}{st.text}</span>}</td></tr>;})}
    {extra.map(x=><tr key={x.id} title={x.note??`Fetched ${stamp(x.fetchedAt)}`}><th>{x.short}</th><td>{x.state.cls==="ok"?<span className="muted">{dayName(x.latest)}</span>:<span className={`status ${x.state.cls}`}>{x.state.text}</span>}</td></tr>)}</tbody></table>;
  return <div className="table-wrap"><table className="tbl"><thead><tr><th>Source</th><th>Release cadence</th><th>Latest data</th><th>Fetched</th><th>Next check</th><th>Status</th></tr></thead><tbody>
    {sources.map(s=>{const st=state(s,refreshing);return <tr key={s.id}>
      <td><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></td><td>{s.cadence}</td><td>{latest(s)}</td><td>{stamp(s.fetchedAt)}</td><td>{s.setup?"—":stamp(s.nextCheck)}</td>
      <td className="notes" title={s.error??s.setup??s.warnings.join(" ")}><span className={`status ${st.cls}`}>{st.text}</span>{(s.error??s.setup??s.warnings[0])&&<span className="muted"> {s.error??s.setup??s.warnings[0]}</span>}</td>
    </tr>;})}
    {extra.map(x=><tr key={x.id}><td>{link(x)}</td><td>{x.cadence}</td><td>{dayName(x.latest)}</td><td>{stamp(x.fetchedAt)}</td><td>{x.nextCheck?stamp(x.nextCheck):"—"}</td>
      <td className="notes" title={x.note??undefined}><span className={`status ${x.state.cls}`}>{x.state.text}</span>{x.note&&<span className="muted"> {x.note}</span>}</td></tr>)}
  </tbody></table></div>;
}
