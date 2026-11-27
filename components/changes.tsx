import "./changes.css";
import { useState } from "react";
import { Box } from "@/components/dashboard";
import { revealRow } from "@/hooks/use-changes";
import { addDays } from "@/lib/series";
import { dayName, stamp } from "@/lib/format";
import type { ChangesView, Item } from "@/lib/changes";

// What changed since the previous New York day (lib/changes.ts), at the top of Pulse: new releases and guidance first, then
// list entries, refits and notable moves, then the minor ones; sources refreshed with nothing new share the last line.
const SHOWN=8;
const when=(at:string|null)=>!at?"":at.length>10?stamp(at):dayName(at).replace(/, \d{4}$/,"");
export function ChangesBox({view,error}:{view:ChangesView|null;error:string}){
  const [all,setAll]=useState(false);
  if(!view)return <Box title="What changed" className="changes-box"><div className="small-empty">{error||"Comparing with yesterday…"}</div></Box>;
  const items=all?view.items:view.items.slice(0,SHOWN),yesterday=view.since?.day===addDays(view.day,-1);
  const since=view.since?`Since ${yesterday?"yesterday":dayName(view.since.day)}, last looked at ${stamp(view.since.at)}`:"First day: today's figures are the baseline";
  return <Box title="What changed" note={since} className="changes-box">
    {view.items.length?<ul className="changes">{items.map(i=><Line key={i.key} i={i}/>)}</ul>
      :<div className="small-empty">{view.since?`Nothing new since ${yesterday?"yesterday":dayName(view.since.day)}.`:"Nothing to compare with yet: changes are listed from tomorrow, against today's figures."}</div>}
    {(view.items.length>SHOWN||view.routine.length>0)&&<div className="box-foot changes-foot">
      {view.items.length>SHOWN&&<button className="link" onClick={()=>setAll(!all)}>{all?"Show fewer":`Show ${view.items.length-SHOWN} more`}</button>}
      {view.routine.length>0&&<span>Refreshed, nothing new: {view.routine.map(r=>`${r.source} (${when(r.at)})`).join(" · ")}</span>}
    </div>}
  </Box>;
}
function Line({i}:{i:Item}){
  // The same address again (the row was already opened) fires no hashchange, so the row is revealed here.
  const open=(e:React.MouseEvent)=>{if(window.location.hash===i.href){e.preventDefault();revealRow();}};
  return <li className={`change tier-${i.tier}`}>
    <span className="change-src">{i.source}<span className="muted">{when(i.at)}</span></span>
    <span className="change-what"><a href={i.href} onClick={open}>{i.text}</a>{i.was?<span className="change-was">was {i.was}</span>:i.added&&<span className="tag">New</span>}</span>
  </li>;
}
