import "./job-headlines.css";
import { useEffect, useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { Box } from "@/components/dashboard";
import { Segmented, axis } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { dayName } from "@/lib/format";
import { SEED } from "@/lib/job-headlines/seed";
import { AI_LINKS, AI_LINK_NAMES, AI_LINK_NOTES, KINDS, KIND_NAMES, type Headline } from "@/lib/job-headlines/types";
import { ALL_HEADLINES, LANES, filterHeadlines, headlinePoints, jobsText, shareText, yearTotals, type HeadlineFilter, type HeadlinePoint } from "@/lib/job-headlines/view";

// AI job headlines on the Employment tab: Challenger's counts, the cuts tied to AI by year, a lane per kind on a time axis (a
// dot's size grows with the roles; hollow when the company said it was not about AI), then the list, filtered by kind, how
// AI was tied in, and words. A dot picks its row.
const year=(d:string)=>d.slice(0,4);
function Dot({cx,cy,r,h,picked}:{cx:number;cy:number;r:number;h:Headline;picked:boolean}){
  const c=h.kind==="reversal"?"var(--chart-alt)":"var(--chart-line)",hollow=h.aiLink==="denied"||h.kind==="warning";
  return <g style={{cursor:"pointer"}}>
    {picked&&<circle cx={cx} cy={cy} r={r+3.5} fill="none" stroke="var(--ink)" strokeWidth={1.5}/>}
    <circle cx={cx} cy={cy} r={r} fill={hollow?"var(--bg)":c} fillOpacity={hollow?1:.75} stroke={c} strokeWidth={1.2}/>
  </g>;
}

export function JobHeadlinesBox({rows=SEED.headlines,updated=SEED.updated}:{rows?:Headline[];updated?:string}){
  const [f,setF]=useState<HeadlineFilter>(ALL_HEADLINES),[picked,setPicked]=useState<string|null>(null);
  useEffect(()=>{if(picked)document.getElementById(`jobnews-${picked}`)?.scrollIntoView({block:"nearest",behavior:"smooth"});},[picked]);
  if(!rows.length)return null;
  const events=rows.filter(h=>h.kind!=="tally"),tallies=rows.filter(h=>h.kind==="tally").sort((a,b)=>b.date.localeCompare(a.date));
  const shown=filterHeadlines(rows,f),points=headlinePoints(shown),totals=yearTotals(rows);
  const dates=events.map(h=>h.date).sort(),first=dates[0]??updated,last=dates.at(-1)??updated;
  const t0=Date.UTC(Number(year(first)),0,1),t1=Date.UTC(Number(year(last))+1,0,1),ticks:number[]=[];
  for(let t=t0;t<=t1;t=Date.UTC(new Date(t).getUTCFullYear()+1,0,1))ticks.push(t);
  const kindOptions=["All",...KINDS.map(k=>KIND_NAMES[k])] as const,kindName=f.kind==="all"?"All":KIND_NAMES[f.kind];
  const set=(x:Partial<HeadlineFilter>)=>{setF({...f,...x});setPicked(null);};
  const cols:Column<Headline>[]=[{key:"date",label:"Date",value:h=>h.date},{key:"company",label:"Company",value:h=>h.company},
    {key:"headline",label:"What happened",value:h=>h.headline},{key:"kind",label:"Kind",value:h=>KIND_NAMES[h.kind]},
    {key:"jobs",label:"Jobs",num:true,value:h=>h.jobs,title:"Roles as stated: cut, frozen, planned, or (for a tally) counted"},
    {key:"share",label:"Share",num:true,value:h=>h.share,title:"Share of the company's workforce, as stated"},
    {key:"link",label:"AI's part",value:h=>AI_LINKS.indexOf(h.aiLink),title:"How the company tied it to AI, in its own words"},
    {key:"source",label:"Source",value:h=>h.source.venue}];
  return <Box title="AI and jobs: the headlines" note={`${events.length} announcements, ${year(first)}–${year(last)}, each from the company's own record or the interview it was said in`}>
    <div className="box-body">
      {tallies.length>0&&<ul className="jobnews-tallies small-text">{tallies.map(h=><li key={h.id}><strong>{jobsText(h)}</strong> {h.headline} <a href={h.source.url} target="_blank" rel="noreferrer" title={h.source.title}>{h.source.venue}</a></li>)}</ul>}
      {totals.length>0&&<p className="small-text jobnews-years"><span className="muted">Cuts companies tied to AI, roles as announced:</span>{totals.map(t=><span key={t.year}><strong>{t.year}</strong> {t.jobs.toLocaleString("en-US")} at {t.companies} {t.companies===1?"company":"companies"}</span>)}</p>}
      <div className="jobnews-filters">
        <Segmented options={kindOptions} value={kindName} onChange={v=>set({kind:KINDS.find(k=>KIND_NAMES[k]===v)??"all"})} label="Kind"/>
        <label className="inline-field small-text">AI&apos;s part<select value={f.link} onChange={e=>set({link:e.target.value as HeadlineFilter["link"]})}>
          <option value="all">Any</option>{AI_LINKS.map(l=><option key={l} value={l} title={AI_LINK_NOTES[l]}>{AI_LINK_NAMES[l]}</option>)}</select></label>
        <input type="search" className="jobnews-search" placeholder="Search" aria-label="Search the headlines" value={f.q} onChange={e=>set({q:e.target.value})}/>
        {shown.length<rows.length&&<span className="small-text muted">{shown.length} of {rows.length} <button type="button" className="link" onClick={()=>set(ALL_HEADLINES)}>Show all</button></span>}
      </div>
      {points.length>0&&<div className="chart-frame" style={{height:240}}><ResponsiveContainer width="100%" height="100%"><ScatterChart margin={{top:12,right:18,left:0,bottom:0}}>
        <CartesianGrid stroke="var(--chart-grid)"/>
        <XAxis type="number" dataKey="t" scale="time" domain={[t0,t1]} ticks={ticks} tickFormatter={v=>String(new Date(Number(v)).getUTCFullYear())} {...axis}/>
        <YAxis type="number" dataKey="y" domain={[-0.6,LANES.length-0.4]} ticks={LANES.map((_,i)=>i)} reversed interval={0} width={84} tickFormatter={v=>KIND_NAMES[LANES[Number(v)]]??""} {...axis}/>
        <Tooltip cursor={false} content={({active,payload})=>{
          const p=active?(payload?.[0]?.payload as HeadlinePoint|undefined):undefined;if(!p)return null;const h=p.h;
          return <div className="jobnews-tip">
            <div className="muted">{dayName(h.date)} · {KIND_NAMES[h.kind]} · {AI_LINK_NAMES[h.aiLink].toLowerCase()}</div>
            <div style={{fontWeight:700}}>{h.headline}</div>
            <div>{h.company}{h.jobs!=null?` · ${jobsText(h)} roles`:""}{h.share!=null?` · ${shareText(h.share)} of staff`:""}</div>
          </div>;
        }}/>
        <Scatter data={points} isAnimationActive={false} shape={(props:unknown)=>{const {cx,cy,payload}=props as {cx:number;cy:number;payload:HeadlinePoint};
          return <g onClick={()=>setPicked(payload.h.id)}><Dot cx={cx} cy={cy} r={payload.r} h={payload.h} picked={payload.h.id===picked}/></g>;}}/>
      </ScatterChart></ResponsiveContainer></div>}
      <p className="small-text muted">A dot&apos;s size grows with the roles; hollow when the company said the cuts were not about AI, or for a warning; orange for a reversal. Click a dot for its row.</p>
    </div>
    <div className="table-wrap jobnews-scroll"><SortTable className="tbl jobnews-table" rows={shown} columns={cols} rowKey={h=>h.id} initial={{key:"date",dir:"desc"}} row={h=><tr id={`jobnews-${h.id}`} className={h.id===picked?"jobnews-picked":undefined}>
      <td className="nowrap">{dayName(h.date)}</td>
      <td className="jobnews-company"><strong>{h.company}</strong></td>
      <td className="jobnews-what"><span className="jobnews-head">{h.headline}</span><span className="muted small-text">{h.detail}</span>
        {h.alsoSee&&<span className="small-text">See also: <a href={h.alsoSee.url} target="_blank" rel="noreferrer">{h.alsoSee.title}</a> <span className="muted">({h.alsoSee.venue})</span></span>}</td>
      <td className="nowrap">{KIND_NAMES[h.kind]}</td>
      <td className="number nowrap">{jobsText(h)}</td>
      <td className="number">{shareText(h.share)}</td>
      <td className="nowrap" title={AI_LINK_NOTES[h.aiLink]}>{AI_LINK_NAMES[h.aiLink]}</td>
      <td className="jobnews-source"><a href={h.source.url} target="_blank" rel="noreferrer" title={h.source.title}>{h.source.venue}</a>{h.source.type==="interview"&&<span className="tag" title="What an executive said to this outlet">Interview</span>}{h.source.type==="press"&&<span className="tag" title="A memo the company did not publish, as this outlet printed it">Via press</span>}</td>
    </tr>}/></div>
    <p className="box-foot">Announcements where the company or its chief executive tied job cuts, a hiring freeze or a plan to shrink to AI, in their own words, plus the reversals, a few prominent warnings, and Challenger, Gray &amp; Christmas&apos;s count of cuts employers attributed to AI. Jobs and shares are as the company stated them (a plan&apos;s target, not jobs gone yet); the yearly line adds up announced cuts only, so it is a floor on what was announced, not a count of jobs lost. Each entry links to the company&apos;s own record (newsroom, memo, filing) or, when the link to AI was only said aloud, the interview (tagged), or, for a memo the company never published, the outlet that printed it (tagged). Kept by hand; last updated {dayName(updated)}.</p>
  </Box>;
}
