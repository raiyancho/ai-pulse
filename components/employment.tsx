import { useMemo, useState } from "react";
import { Box, Note } from "@/components/dashboard";
import { JobsMap } from "@/components/jobs-map";
import { JobHeadlinesBox } from "@/components/job-headlines";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, LinesChart, Segmented, type LineSpec } from "@/components/charts";
import { CHATGPT, chartRows, employmentRows, withCombined, type EmploymentRow } from "@/lib/employment";
import { postingsRow, weeklyRows, type PostingsRow } from "@/lib/postings";
import { dayName, divHeat, jobs, monthName, num, pct, pp, signed, tone } from "@/lib/format";
import { BREAKDOWN, COMBINED, INDEED_SECTORS, INDEED_SOFTWARE, INDEED_TOTAL, INDUSTRIES, OPENINGS, OPENINGS_PBS, TOTAL_NONFARM, YOUNG_UNEMPLOYMENT, blsSeriesId, indeedSeriesId } from "@/lib/sources";
import { lastPoint, monthsBack, valueOn } from "@/lib/series";
import type { PulseData } from "@/lib/view";
import { docHref } from "@/lib/docs";

// Chart colours for chosen lines, in the order they were picked.
export const PALETTE=["var(--chart-line)","var(--chart-alt)","#2e9e5b","var(--chart-level)","#d14f8b","#b8860b","#20b2aa","#a0522d"];
const VIEWS=["AI-exposed","Supersectors","Sub-sectors","All"] as const;
// Sub-sectors: total nonfarm, then each supersector followed by the parts it is made of, then the combined lines.
const SUB_ORDER=[TOTAL_NONFARM,...INDUSTRIES.filter(i=>i.group==="supersector").flatMap(i=>[i.id,...(BREAKDOWN[i.id]??[])]),...COMBINED.map(c=>c.id)];
const ALL_ROWS=[...INDUSTRIES,...COMBINED];
const MODES=["Index","12-mo %"] as const;
const RANGES=["Since ChatGPT","5Y","10Y","Since 2005"] as const;
const within=(r:EmploymentRow)=>r.within??INDUSTRIES.find(i=>i.id===r.parent)?.short??"";

export function EmploymentPage({data}:{data:PulseData}){
  const {series,rows}=useMemo(()=>{const series=withCombined(data.series);return {series,rows:employmentRows(series,ALL_ROWS)};},[data]);
  const [view,setView]=useState<typeof VIEWS[number]>("AI-exposed");
  const [chosen,setChosen]=useState<string[]>([TOTAL_NONFARM,"CES6054150001","CES5051800001","CES5051320001"]);
  const [mode,setMode]=useState<typeof MODES[number]>("Index"),[range,setRange]=useState<typeof RANGES[number]>("Since ChatGPT");
  const total=rows.find(r=>r.id===TOTAL_NONFARM);
  if(!total)return <Note>Payroll data has not been fetched yet. It comes from BLS; see Data sources on the Pulse page.</Note>;
  const byId=new Map(rows.map(r=>[r.id,r])),sub=view==="Sub-sectors";
  const shown=sub?SUB_ORDER.map(id=>byId.get(id)).filter((r):r is EmploymentRow=>!!r)
    :rows.filter(r=>r.group==="total"?(view!=="AI-exposed"||r.id===TOTAL_NONFARM):view==="All"||(view==="AI-exposed"?r.group==="ai":r.group==="supersector"));
  const toggle=(id:string)=>setChosen(c=>c.includes(id)?c.filter(x=>x!==id):[...c,id].slice(-PALETTE.length));
  const colorOf=(id:string)=>PALETTE[chosen.indexOf(id)%PALETTE.length];
  const from=range==="Since ChatGPT"?CHATGPT:range==="5Y"?monthsBack(total.date,60):range==="10Y"?monthsBack(total.date,120):"2005-01-01";
  const list=chosen.map(id=>series[blsSeriesId(id)]).filter(Boolean);
  const chart=chartRows(list,from,mode==="Index"?"index":"yoy");
  const lines:LineSpec[]=chosen.filter(id=>series[blsSeriesId(id)]).map(id=>({key:blsSeriesId(id),name:rows.find(r=>r.id===id)?.short??id,color:colorOf(id),width:id===TOTAL_NONFARM?1.4:2,dashed:id===TOTAL_NONFARM}));
  const columns:Column<EmploymentRow>[]=[
    {key:"pick",label:"",className:"swatch-col",title:"Shown in the chart"},
    {key:"name",label:"Industry",value:r=>r.title},
    {key:"parent",label:"Within",value:r=>within(r)},
    {key:"level",label:"Jobs",num:true,value:r=>r.level,title:"Payroll jobs, seasonally adjusted"},
    {key:"ch1",label:"1-mo",num:true,value:r=>r.ch1,title:"Change on the month before, in jobs"},
    {key:"ch12",label:"12-mo",num:true,value:r=>r.ch12,title:"Change on a year earlier, in jobs"},
    {key:"pct12",label:"12-mo %",num:true,value:r=>r.pct12},
    {key:"share",label:"Share of total",num:true,value:r=>r.share,title:"Share of all nonfarm payroll jobs"},
    {key:"contrib",label:"Contribution",num:true,value:r=>r.contrib12,title:"Percentage points of total nonfarm's 12-month growth; the supersectors add up to the total"},
    {key:"since",label:"Since ChatGPT",num:true,value:r=>r.sinceChatGPT,title:"Change since November 2022, the month ChatGPT launched"},
  ];
  return <>
    <JobsMap rows={rows} date={total.date} picked={chosen} onPick={toggle}/>
    <Box title="Payroll employment by industry" note={`BLS establishment survey, seasonally adjusted · ${monthName(total.date)}`} action={<Segmented options={VIEWS} value={view} onChange={setView} label="Industries shown"/>}>
      <div className="table-wrap"><SortTable rows={shown} columns={columns} rowKey={r=>r.id} row={r=>{const on=chosen.includes(r.id);return <tr id={`emp-${r.id}`} className={`clickable${r.group==="total"||(sub&&r.group==="supersector")?" total-line":""}`} onClick={()=>toggle(r.id)} title={on?"Click to remove from the chart":"Click to add to the chart"}>
        <td className="swatch" style={{background:on?colorOf(r.id):undefined}}><span className="sr-only">{on?"In chart":""}</span></td>
        <td className="name" title={r.title} style={sub&&r.parent?{paddingLeft:22}:undefined}><strong>{r.short}</strong></td>
        <td className="muted">{within(r)}</td>
        <td className="number">{jobs(r.level)}</td>
        <td className={`number ${tone(r.ch1)}`}>{jobs(r.ch1,true)}</td>
        <td className={`number ${tone(r.ch12)}`}>{jobs(r.ch12,true)}</td>
        <td className="number heat" style={{background:divHeat(r.pct12,.05)}}>{signed(r.pct12)}</td>
        <td className="number">{pct(r.share)}</td>
        <td className={`number ${tone(r.contrib12)}`}>{r.contrib12==null?"—":pp(r.contrib12*100,2)}</td>
        <td className="number heat" style={{background:divHeat(r.sinceChatGPT,.1)}}>{signed(r.sinceChatGPT)}</td>
      </tr>;}}/></div>
      <p className="box-foot">{sub&&"Sub-sectors: each supersector, then the parts it is made of, which add up to it; government is split into federal, state and local, with education apart. All education adds private schools and colleges to state and local government education. "}Click a row to add it to the chart below or take it off. Headers sort. Payroll jobs count positions on employers&apos; books (a person with two jobs counts twice). The latest two months are preliminary and get revised; every February&apos;s benchmark revises the past year. <a href={docHref("employment-table")}>What each column means</a> · <a href={docHref("industries")}>What each industry contains</a> · <a href={docHref("reading-payrolls")}>Is more payroll growth good or bad?</a></p>
    </Box>
    <Box title="Payrolls over time" note={mode==="Index"?`${monthName(chart[0]?.date as string)} = 100`:"Change on a year earlier"} action={<><Segmented options={MODES} value={mode} onChange={setMode} label="Chart measure"/><Segmented options={RANGES} value={range} onChange={setRange} label="Chart range"/></>}>
      <div className="box-body"><ChartKey lines={lines}/><LinesChart rows={chart} lines={lines} format={v=>mode==="Index"?v.toFixed(0):`${v.toFixed(1)}%`} reference={mode==="Index"?100:0} height={300}/></div>
    </Box>
    <div className="cols-2"><Postings data={data}/><Openings data={data}/></div>
    <JobHeadlinesBox/>
  </>;
}

// Indeed postings: software development against all postings, with the other white-collar sectors a click away.
function Postings({data}:{data:PulseData}){
  const total=data.series[INDEED_TOTAL];
  const [chosen,setChosen]=useState<string[]>([INDEED_SOFTWARE]);
  const rows=INDEED_SECTORS.map(s=>data.series[indeedSeriesId(s)]).filter(Boolean).map(s=>postingsRow(s,total)).filter((r):r is PostingsRow=>!!r);
  if(!total||!rows.length)return <Box title="Job postings by occupation"><div className="small-empty">Indeed postings have not been fetched yet.</div></Box>;
  const toggle=(id:string)=>setChosen(c=>c.includes(id)?c.filter(x=>x!==id):[...c,id].slice(-(PALETTE.length-1)));
  const colorOf=(id:string)=>PALETTE[chosen.indexOf(id)%PALETTE.length];
  const lines:LineSpec[]=[{key:INDEED_TOTAL,name:"All postings",color:"var(--muted)",dashed:true},...chosen.filter(id=>data.series[id]).map(id=>({key:id,name:rows.find(r=>r.id===id)?.title??id,color:colorOf(id)}))];
  const chart=weeklyRows([total,...chosen.map(id=>data.series[id]).filter(Boolean)],"2020-02-01");
  const columns:Column<PostingsRow>[]=[
    {key:"pick",label:"",className:"swatch-col"},
    {key:"name",label:"Occupation",value:r=>r.title},
    {key:"index",label:"Index",num:true,value:r=>r.index,title:"Postings, Feb 1 2020 = 100"},
    {key:"rel",label:"vs all",num:true,value:r=>r.relative,title:"This occupation's index ÷ all postings' index: below 1 means it has fallen further since 2020"},
    {key:"ch3",label:"3-mo",num:true,value:r=>r.ch3},
    {key:"ch12",label:"12-mo",num:true,value:r=>r.ch12},
  ];
  const last=lastPoint(total);
  return <Box title="Job postings by occupation" note={`Indeed, Feb 1 2020 = 100 · to ${dayName(last?.date)}`}>
    <div className="box-body"><ChartKey lines={lines}/><LinesChart rows={chart} lines={lines} format={v=>v.toFixed(0)} reference={100} height={220}/></div>
    <div className="table-wrap"><SortTable rows={rows} columns={columns} rowKey={r=>r.id} row={r=>{const on=chosen.includes(r.id);return <tr className="clickable" onClick={()=>toggle(r.id)}>
      <td className="swatch" style={{background:on?colorOf(r.id):undefined}}/>
      <td><strong>{r.title}</strong></td><td className="number">{num(r.index,1)}</td>
      <td className="number heat" style={{background:divHeat(r.relative==null?null:r.relative-1,.5)}}>{r.relative==null?"—":`${r.relative.toFixed(2)}×`}</td>
      <td className={`number ${tone(r.ch3)}`}>{signed(r.ch3)}</td><td className={`number ${tone(r.ch12)}`}>{signed(r.ch12)}</td>
    </tr>;}} /></div>
    <p className="box-foot">Seasonally adjusted postings on Indeed, 7-day average, as an index of Feb 1, 2020. Postings measure hiring demand, not jobs. Weekly points in the chart; click a row to chart it. <a href={docHref("postings-table")}>What these mean</a></p>
  </Box>;
}

// JOLTS openings and the unemployment rate of 20–24-year-olds.
function Openings({data}:{data:PulseData}){
  const jolts=data.series[blsSeriesId(OPENINGS)],pbs=data.series[blsSeriesId(OPENINGS_PBS)],young=data.series[blsSeriesId(YOUNG_UNEMPLOYMENT)];
  if(!jolts)return <Box title="Openings and young workers"><div className="small-empty">JOLTS has not been fetched yet.</div></Box>;
  const lines:LineSpec[]=[{key:jolts.id,name:"All openings",color:"var(--chart-line)"},...(pbs?[{key:pbs.id,name:"Professional & business services",color:"var(--chart-alt)"}]:[])];
  const from="2015-01-01",openings=chartRows([jolts,...(pbs?[pbs]:[])],from,"level");
  const y=lastPoint(young),yYear=young&&y?valueOn(young,monthsBack(y.date,12)):null,j=lastPoint(jolts),jYear=j?valueOn(jolts,monthsBack(j.date,12)):null;
  return <Box title="Openings and young workers" note="JOLTS and CPS, BLS">
    <table className="kv"><tbody>
      <tr><th>Job openings</th><td>{jobs(j?.value)} in {monthName(j?.date)} <span className="muted">· {jobs(j&&jYear!=null?j.value-jYear:null,true)} on a year earlier</span></td></tr>
      {y&&<tr><th>Unemployment, ages 20–24</th><td>{y.value.toFixed(1)}% in {monthName(y.date)} <span className="muted">· {pp(yYear==null?null:y.value-yYear)} on a year earlier</span></td></tr>}
    </tbody></table>
    <div className="box-body"><ChartKey lines={lines}/><LinesChart rows={openings} lines={lines} format={v=>jobs(v)} height={200}/>
      {young&&<><div className="small-text muted">Unemployment rate, ages 20–24 (seasonally adjusted)</div><LinesChart rows={chartRows([young],from,"level")} lines={[{key:young.id,name:"Ages 20–24",color:"var(--chart-level)"}]} format={v=>`${v.toFixed(1)}%`} height={150}/></>}
    </div>
    <p className="box-foot">Openings: unfilled positions on the last business day of the month (JOLTS, seasonally adjusted), a month behind payrolls. Workers in their early twenties, new graduates among them, are often the first to feel a pullback in entry-level hiring. <a href={docHref("openings")}>Openings</a> · <a href={docHref("young-unemployment")}>Youth unemployment</a> explained.</p>
  </Box>;
}
