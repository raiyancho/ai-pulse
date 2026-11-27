import { useMemo, useState } from "react";
import { Box } from "@/components/dashboard";
import { ChartKey, LinesChart, type LineSpec } from "@/components/charts";
import { PALETTE } from "@/components/employment";
import { chartRows } from "@/lib/employment";
import { BLOOMBERG_NOTE, aheadOfCpi, priceRows, type PriceRow } from "@/lib/prices";
import { blsSeriesId } from "@/lib/sources";
import { divHeat, monthName, signed } from "@/lib/format";
import type { PulseData } from "@/lib/view";

// AI price pressure on the Pulse page: consumer and producer prices where AI's build-out shows up (memory-using devices, storage,
// chips, grid equipment, electricity, aluminum), against headline and core CPI, as a table of 12-month changes and a chart of
// the picked rows. Bloomberg's alternative index sits underneath for comparison.
const GROUPS:{id:PriceRow["group"];title:string}[]=[{id:"consumer",title:"Consumer prices (CPI-U, US city average)"},{id:"producer",title:"Producer prices (PPI)"}];
const DEFAULT=["CUUR0000SEEE02","CUUR0000SEEE01","PCU334112334112","CUUR0000SA0"];

export function AiPricesBox({data}:{data:PulseData}){
  const rows=useMemo(()=>priceRows(data.series),[data]);
  const [chosen,setChosen]=useState<string[]>(DEFAULT);
  if(!rows.length)return <Box title="AI price pressure"><div className="small-empty">BLS price indexes are not fetched yet; they come with the next BLS refresh.</div></Box>;
  const cpi=rows.find(r=>r.id==="CUUR0000SA0"),ahead=aheadOfCpi(rows),linked=rows.filter(r=>!r.benchmark).length;
  const toggle=(id:string)=>setChosen(c=>c.includes(id)?c.filter(x=>x!==id):[...c,id].slice(-PALETTE.length));
  const colorOf=(id:string)=>PALETTE[chosen.indexOf(id)%PALETTE.length];
  const shown=chosen.filter(id=>data.series[blsSeriesId(id)]);
  const lines:LineSpec[]=shown.map(id=>{const r=rows.find(x=>x.id===id)!;return {key:blsSeriesId(id),name:r.short,color:colorOf(id),dashed:r.benchmark,width:r.benchmark?1.4:2};});
  const chart=chartRows(shown.map(id=>data.series[blsSeriesId(id)]),"2019-01-01","yoy");
  return <Box title="AI price pressure" note={`${cpi?`${monthName(cpi.date)} · `:""}${ahead.length} of ${linked} AI-linked prices rising faster than headline CPI${cpi?.ch12!=null?` (${signed(cpi.ch12)})`:""}`}>
    <div className="table-wrap"><table className="tbl"><thead><tr><th className="swatch-col"/><th>Price index</th><th>Why it&apos;s here</th><th className="number">Month</th>
      <th className="number" title="Change on the same month a year earlier">12-mo</th><th className="number" title="The 12-month change as it stood a year earlier: is the rise speeding up?">A year earlier</th><th className="number" title="Change since November 2022, the month ChatGPT launched">Since ChatGPT</th></tr></thead>
      <tbody>{GROUPS.map(g=>[<tr key={g.id} className="total-line"><td/><td colSpan={6}><strong>{g.title}</strong></td></tr>,
        ...rows.filter(r=>r.group===g.id).map(r=>{const on=chosen.includes(r.id);return <tr key={r.id} className="clickable" onClick={()=>toggle(r.id)} title={on?"Click to remove from the chart":"Click to add to the chart"}>
          <td className="swatch" style={{background:on?colorOf(r.id):undefined}}><span className="sr-only">{on?"In chart":""}</span></td>
          <td className="name" title={`${r.title} (BLS ${r.id})`}>{r.benchmark?<span className="muted">{r.short}</span>:<strong>{r.short}</strong>}</td>
          <td className="name wide muted">{r.why}</td><td className="number nowrap" title={r.skipped?`${monthName(r.skipped)} is out but has no year-earlier month to compare (BLS published no October 2025 CPI)`:undefined}>{monthName(r.date)}{r.skipped&&"*"}</td>
          <td className="number heat" style={{background:divHeat(r.ch12,.2)}}>{signed(r.ch12)}</td>
          <td className="number muted">{signed(r.ch12Before)}</td>
          <td className="number heat" style={{background:divHeat(r.sinceChatGPT,.4)}}>{signed(r.sinceChatGPT)}</td></tr>;}),
      ])}</tbody></table></div>
    <div className="box-body"><div className="small-text muted">12-month change, %, since 2019 · click rows to chart them</div><ChartKey lines={lines}/>
      <LinesChart rows={chart} lines={lines} format={v=>`${v.toFixed(0)}%`} reference={0} height={240}/></div>
    <p className="box-foot">BLS indexes, not seasonally adjusted (as BLS publishes 12-month changes); each row shows the newest month that has a year-earlier one (BLS published no October 2025 CPI, after the government shutdown; * marks a row held back for it); consumer prices are the CPI for all urban consumers, producer prices the PPI at the factory gate. The memory and storage rows are where data centers&apos; buying of memory chips shows up first; electricity, transformers and aluminum follow the power build-out. <b>For comparison</b>, {BLOOMBERG_NOTE.venue} (&ldquo;{BLOOMBERG_NOTE.title}&rdquo;, {BLOOMBERG_NOTE.when}), an index built from scraped prices and card data on the BLS&apos;s method: {BLOOMBERG_NOTE.figures.map(f=>`${f.label} ${f.value}`).join("; ")}. Their figures are as published there, not fetched.</p>
  </Box>;
}
