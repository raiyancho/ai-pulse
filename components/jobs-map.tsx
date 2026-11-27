import "./jobs-map.css";
import { Fragment, useEffect, useRef, useState } from "react";
import { Box } from "@/components/dashboard";
import { Segmented } from "@/components/charts";
import { jobsTree, squarify, type Rect } from "@/lib/treemap";
import { divHeat, jobs, monthName, pct, signed } from "@/lib/format";
import type { EmploymentRow } from "@/lib/employment";

// Where the jobs are: a treemap of payroll employment. Each supersector is a block sized by its jobs (they add up to total
// nonfarm), split into the sub-sectors it is made of; every tile is shaded by the measure picked, green for growth and red
// for decline. AI-exposed sub-sectors have a dashed outline; a click adds the industry to the chart below.
type Metric={key:string;value:(r:EmploymentRow)=>number|null;scale:number;text:(v:number|null)=>string;about:string};
const ppText=(v:number|null)=>v==null?"—":`${signed(v*100,2,false)} pp`;
const METRICS:Metric[]=[
  {key:"12-mo %",value:r=>r.pct12,scale:.04,text:v=>signed(v),about:"change on a year earlier"},
  {key:"1-mo %",value:r=>r.pct1,scale:.005,text:v=>signed(v,2),about:"change on the month before"},
  {key:"Since ChatGPT",value:r=>r.sinceChatGPT,scale:.1,text:v=>signed(v),about:"change since November 2022"},
  {key:"Contribution",value:r=>r.contrib12,scale:.003,text:ppText,about:"share of total payroll growth over 12 months, in percentage points"},
];
const KEYS=METRICS.map(m=>m.key);
// Labels need room: a name from 46×22 px, the jobs and measure from 62×36; a supersector's header strip from 56×44.
const NAME={w:46,h:22},VALUE={w:62,h:36},HEAD={w:56,h:44,size:17};

function tip(r:EmploymentRow){
  return [`${r.title} · ${monthName(r.date)}`,`${jobs(r.level)} jobs, ${pct(r.share)} of all payrolls`,`12 months: ${jobs(r.ch12,true)} (${signed(r.pct12)}); last month: ${jobs(r.ch1,true)} (${signed(r.pct1,2)})`,
    `Since ChatGPT: ${signed(r.sinceChatGPT)} · contribution to payroll growth: ${ppText(r.contrib12)}`,r.group==="ai"?"AI-exposed industry":"","Click to add it to the chart below"].filter(Boolean).join("\n");
}

export function JobsMap({rows,date,picked,onPick}:{rows:EmploymentRow[];date:string;picked:string[];onPick:(id:string)=>void}){
  const ref=useRef<HTMLDivElement>(null),[width,setWidth]=useState(0),[key,setKey]=useState<string>(KEYS[0]);
  useEffect(()=>{
    // Measured once now (a background tab may not deliver resize callbacks until it is shown), then on every resize.
    const el=ref.current;if(!el)return;
    setWidth(Math.floor(el.getBoundingClientRect().width));
    const ro=new ResizeObserver(([e])=>setWidth(Math.floor(e.contentRect.width)));ro.observe(el);
    return ()=>ro.disconnect();
  },[]);
  const m=METRICS.find(x=>x.key===key)!,height=width<640?560:480;
  // Values within 1/50 of the full-colour scale count as no change (unshaded): 0.08% for 12-month growth, 0.006 pp for
  // contributions.
  const shade=(v:number|null)=>divHeat(v,m.scale,m.scale/50);
  const blocks=width?squarify(jobsTree(rows).map(n=>({item:n,value:n.row.level})),{x:0,y:0,w:width,h:height}):[];
  const tile=(r:EmploymentRow,rect:Rect)=>{const v=m.value(r);
    return <button key={r.id} type="button" className={`jobs-tile${r.group==="ai"?" ai":""}${picked.includes(r.id)?" picked":""}`} title={tip(r)} onClick={()=>onPick(r.id)}
      style={{left:rect.x,top:rect.y,width:rect.w,height:rect.h,background:shade(v)}}>
      {rect.w>=NAME.w&&rect.h>=NAME.h&&<span className="jobs-name">{r.short}</span>}
      {rect.w>=VALUE.w&&rect.h>=VALUE.h&&<span className="jobs-val">{jobs(r.level)} · {m.text(v)}</span>}
    </button>;};
  const steps=[-1,-.6,-.3,0,.3,.6,1];
  return <Box title="Where the jobs are" note={`Tile size: jobs · shade: ${m.about} · ${monthName(date)}`} action={<Segmented options={KEYS} value={key} onChange={setKey} label="Shade tiles by"/>}>
    <div className="box-body">
      <div ref={ref} className="jobs-map" style={{height}}>
        {blocks.map(({item:n,rect})=>{
          const head=rect.w>=HEAD.w&&rect.h>=HEAD.h?HEAD.size:0,inner={x:rect.x+1,y:rect.y+1+head,w:rect.w-2,h:rect.h-2-head},v=m.value(n.row);
          const parts=n.parts.length?squarify(n.parts.map(p=>({item:p,value:p.level})),inner):[];
          return <Fragment key={n.row.id}>
            {head>0&&<button type="button" className="jobs-head" title={tip(n.row)} onClick={()=>onPick(n.row.id)} style={{left:rect.x+1,top:rect.y+1,width:rect.w-2,height:head,background:shade(v)}}>
              <strong>{n.row.short}</strong> <span>{jobs(n.row.level)} · {m.text(v)}</span></button>}
            {parts.length?parts.map(p=>tile(p.item,p.rect)):tile(n.row,inner)}
            <div className="jobs-block" style={{left:rect.x,top:rect.y,width:rect.w,height:rect.h}} aria-hidden="true"/>
          </Fragment>;
        })}
      </div>
      <div className="jobs-legend">
        <span>{m.text(-m.scale)}</span>{steps.map(s=><i key={s} style={{background:shade(s*m.scale)??"var(--bg)"}}/>)}<span>{m.text(m.scale)}</span>
        <span className="muted">or beyond</span><span className="jobs-legend-ai">AI-exposed</span><span className="muted">Hover a tile for its numbers; click to add it to the chart below.</span>
      </div>
    </div>
  </Box>;
}
