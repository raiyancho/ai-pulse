import { useMemo, useState } from "react";
import { Box } from "@/components/dashboard";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, LinesChart, Segmented, type LineSpec } from "@/components/charts";
import { ntd, type TaiwanRow } from "@/lib/supply";
import { TAIWAN_MODES, taiwanChart, type TaiwanMode } from "@/lib/taiwan";
import { SIA_SALES } from "@/lib/sia";
import { dayName, divHeat, monthName, signed, tone, usdB } from "@/lib/format";
import { SERVER_MAKERS, TAIWAN, twseSeriesId } from "@/lib/sources";
import { lastPoint, monthsBack, ratio, valueOn, type Series } from "@/lib/series";

// Taiwan's AI hardware chain month by month, on the Supply page: the companies picked in the table charted as growth on a year
// earlier (three months or one) or as revenue, with SIA's world chip sales beside the growth, and the table itself.
const SHOWN_MONTHS=24;
const worldLine:LineSpec={key:SIA_SALES,name:"World chip sales (SIA, 3-mo avg)",color:"var(--ink)",dashed:true};
const colorOf=(code:string)=>TAIWAN.find(c=>c.code===code)?.color??"var(--muted)";

// SIA's latest month: its sales, their growth on the month before and a year earlier, and the release they came from.
function WorldSales({s}:{s:Series|undefined}){
  const last=lastPoint(s);if(!s||!last)return null;
  const release=s.meta?.release as string|undefined,released=s.meta?.released as string|undefined;
  return <p id="tw-world" className="small-text">World chip sales (SIA from WSTS, three-month average): <strong>{usdB(last.value)}</strong> in {monthName(last.date)}, {signed(ratio(last.value,valueOn(s,monthsBack(last.date,1))))} on the month before and {signed(ratio(last.value,valueOn(s,monthsBack(last.date,12))))} on a year earlier{release?<> · <a href={release} target="_blank" rel="noreferrer">release of {dayName(released)}</a></>:null}</p>;
}

export function TaiwanBox({series,rows}:{series:Record<string,Series>;rows:TaiwanRow[]}){
  const [chosen,setChosen]=useState<string[]>(["2330",...SERVER_MAKERS]),[mode,setMode]=useState<TaiwanMode>("3-mo Y/Y");
  const world=series[SIA_SALES],latestMonth=rows.map(r=>r.month).sort().at(-1),growth=mode!=="Revenue";
  const lines:LineSpec[]=[...chosen.filter(c=>series[twseSeriesId(c)]).map(c=>({key:twseSeriesId(c),name:TAIWAN.find(x=>x.code===c)!.name,color:colorOf(c),width:c==="2330"?2.5:1.5})),...(world&&growth?[worldLine]:[])];
  const chart=useMemo(()=>latestMonth?taiwanChart(chosen.map(c=>series[twseSeriesId(c)]).filter(Boolean),monthsBack(latestMonth,SHOWN_MONTHS-1),mode,world):[],[series,chosen,mode,latestMonth,world]);
  const toggle=(code:string)=>setChosen(c=>c.includes(code)?c.filter(x=>x!==code):[...c,code]);
  const cols:Column<TaiwanRow>[]=[
    {key:"pick",label:"",className:"swatch-col",title:"Shown in the chart"},
    {key:"name",label:"Company",value:r=>r.name},
    {key:"role",label:"Role",value:r=>r.role},
    {key:"month",label:"Month",value:r=>r.month},
    {key:"v",label:"Revenue",num:true,value:r=>r.value},
    {key:"mom",label:"M/M",num:true,value:r=>r.mom},
    {key:"yoy",label:"Y/Y",num:true,value:r=>r.yoy},
    {key:"three",label:"3-mo Y/Y",num:true,value:r=>r.threeMonth,title:"The latest three months against the same three a year earlier"},
    {key:"ytd",label:"YTD Y/Y",num:true,value:r=>r.ytd,title:"The year to date against the same months a year earlier"},
  ];
  return <Box title="Taiwan's AI hardware chain, monthly" note={`${growth?"Growth on a year earlier, %":"Revenue, NT$ billions a month"} · MOPS${latestMonth?`, to ${monthName(latestMonth)}`:""}`}
    action={<Segmented options={TAIWAN_MODES} value={mode} onChange={setMode} label="Taiwan chart"/>}>
    <div className="box-body">
      <WorldSales s={world}/>
      <ChartKey lines={lines}/>
      <LinesChart rows={chart} lines={lines} format={growth?v=>`${v.toFixed(0)}%`:v=>`${v.toFixed(0)}B`} reference={growth?0:undefined} height={240}/>
    </div>
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.code} row={r=>{const on=chosen.includes(r.code);return <tr id={`tw-${r.code}`} className="clickable" onClick={()=>toggle(r.code)} title={on?"Click to remove from the chart":"Click to add to the chart"}>
      <td className="swatch" style={{background:on?colorOf(r.code):undefined}}/>
      <td><strong>{r.name}</strong> <span className="muted">{r.code}</span></td>
      <td className="muted name" title={r.role}>{r.role}</td>
      <td>{monthName(r.month)}</td>
      <td className="number">{ntd(r.value)}</td>
      <td className={`number ${tone(r.mom)}`}>{signed(r.mom)}</td>
      <td className="number heat" style={{background:divHeat(r.yoy,.6)}}>{signed(r.yoy)}</td>
      <td className="number heat" style={{background:divHeat(r.threeMonth,.6)}}>{signed(r.threeMonth)}</td>
      <td className={`number ${tone(r.ytd)}`}>{signed(r.ytd)}</td>
    </tr>;}}/></div>
    <p className="box-foot">Every Taiwan company on the supply-chain map that files on MOPS, servers and networking first, then chip design, foundries, memory, packaging and test, and substrates and wafers. Chart: the last two years of the companies picked (click a row to add it or take it off), as the latest three months against the same three a year earlier (shipments are lumpy month to month), a single month against a year earlier, or revenue. The dashed line is world chip sales on a year earlier, which SIA publishes from WSTS as a three-month average about five weeks after the month ends, some four weeks after Taiwan&apos;s filings. Revenue in New Taiwan dollars as filed (TSMC&apos;s is mostly billed in US dollars, so the exchange rate moves it too). Server makers&apos; sales show AI racks shipping months before they reach a US 10-Q; TSMC&apos;s show leading-edge output and CoWoS packaging.</p>
  </Box>;
}
