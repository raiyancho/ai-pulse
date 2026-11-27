import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric, Note } from "@/components/dashboard";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, axis, tip } from "@/components/charts";
import { capexQuarters, companyCapex, latestComplete, quarterLabel, type CapexQuarter, type CompanyCapex } from "@/lib/capex";
import { dayName, signed, tone, usdB } from "@/lib/format";
import { COMPANIES } from "@/lib/sources";
import { OutlookPanel } from "@/components/outlook";
import { CapexRevenueSection } from "@/components/capex-revenue";
import type { NewsView } from "@/lib/news-store";
import type { PulseData } from "@/lib/view";

const SHOWN_QUARTERS=16;

// Capex bars by company for the last quarters (calendar), stacked; a partly reported quarter shows what is in so far.
export function CapexChart({rows,height=280}:{rows:CapexQuarter[];height?:number}){
  const data=rows.slice(-SHOWN_QUARTERS).map(r=>({quarter:r.quarter,...Object.fromEntries(COMPANIES.map(c=>[c.ticker,r.byCompany[c.ticker]==null?null:r.byCompany[c.ticker]!/1e9]))}));
  return <div style={{height}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="quarter" tickFormatter={v=>`Q${String(v).slice(5)} '${String(v).slice(2,4)}`} {...axis}/>
    <YAxis width={44} tickFormatter={v=>`$${Number(v).toFixed(0)}B`} {...axis}/>
    <Tooltip formatter={(v,name)=>[typeof v==="number"?`$${v.toFixed(1)}B`:"—",String(name)]} labelFormatter={v=>quarterLabel(String(v))} cursor={{fill:"var(--hover)"}} {...tip}/>
    {COMPANIES.map(c=><Bar key={c.ticker} dataKey={c.ticker} stackId="capex" fill={c.color} isAnimationActive={false}/>)}
  </BarChart></ResponsiveContainer></div>;
}
export const companyLines=COMPANIES.map(c=>({key:c.ticker,name:c.name,color:c.color}));

export function CapexPage({data,news,scanning,onScan}:{data:PulseData;news:NewsView|null;scanning:boolean;onScan:()=>void}){
  const rows=useMemo(()=>capexQuarters(data.series,COMPANIES),[data]),companies=useMemo(()=>companyCapex(data.series,COMPANIES),[data]);
  const source=data.sources.find(s=>s.id==="sec");
  const outlook=news&&<OutlookPanel news={news} scanning={scanning} onScan={onScan}/>;
  if(!rows.length)return <>{outlook}<Note>{source?.setup??"Capex has not been fetched yet. It comes from SEC EDGAR; see Data sources on the Pulse page."}</Note></>;
  const full=latestComplete(rows),newest=rows.at(-1)!,partial=newest.complete?null:newest;
  const quarterCols:Column<CapexQuarter>[]=[
    {key:"q",label:"Quarter",value:r=>r.quarter},
    ...COMPANIES.map(c=>({key:c.ticker,label:c.ticker,num:true,value:(r:CapexQuarter)=>r.byCompany[c.ticker],title:c.name})),
    {key:"total",label:"Total",num:true,value:r=>r.total},
    {key:"yoy",label:"Y/Y",num:true,value:r=>r.yoy,title:"Growth on the same quarter a year earlier, for the companies reported in both"},
    {key:"ttm",label:"Trailing 4Q",num:true,value:r=>r.ttm,title:"The four quarters to this one (complete quarters only)"},
    {key:"ttmYoy",label:"4Q Y/Y",num:true,value:r=>r.ttmYoy,title:"Trailing four quarters against the four before"},
  ];
  const companyCols:Column<CompanyCapex>[]=[
    {key:"t",label:"Company",value:r=>r.ticker},
    {key:"q",label:"Latest quarter",value:r=>r.end},
    {key:"v",label:"Capex",num:true,value:r=>r.value},
    {key:"yoy",label:"Y/Y",num:true,value:r=>r.yoy},
    {key:"ttm",label:"Trailing 4Q",num:true,value:r=>r.ttm},
    {key:"ttmYoy",label:"4Q Y/Y",num:true,value:r=>r.ttmYoy},
    {key:"filed",label:"Filed",value:r=>r.filed},
  ];
  return <>
    {outlook}
    <div className="metrics">
      <Metric label="Trailing four quarters" value={usdB(full?.ttm)} note={full?`${COMPANIES.length} companies, to ${quarterLabel(full.quarter)}`:"Needs four complete quarters"}/>
      <Metric label="Growth, trailing 4Q" value={signed(full?.ttmYoy)} valueTone={tone(full?.ttmYoy)} note="Against the four quarters before"/>
      <Metric label={`Latest full quarter${full?` · ${quarterLabel(full.quarter)}`:""}`} value={usdB(full?.total)} note={`${signed(full?.yoy)} on a year earlier`}/>
      <Metric label="Reporting now" value={partial?`${partial.reported} of ${COMPANIES.length}`:"All in"} note={partial?`${quarterLabel(partial.quarter)}: ${COMPANIES.filter(c=>partial.byCompany[c.ticker]!=null).map(c=>c.ticker).join(", ")} so far`:`Every company has reported ${full?quarterLabel(full.quarter):""}`}/>
    </div>
    <Box title="Quarterly capex by company" note={`Cash paid for property and equipment, by calendar quarter${partial?` · ${quarterLabel(partial.quarter)} so far: ${partial.reported} of ${COMPANIES.length} reported`:""}`}>
      <div className="box-body"><ChartKey lines={companyLines}/><CapexChart rows={rows}/></div>
    </Box>
    <Box title="By quarter" note="US$ billions">
      <div className="table-wrap"><SortTable rows={[...rows].reverse().slice(0,24)} columns={quarterCols} rowKey={r=>r.quarter} row={r=><tr className={r.complete?"":"subtle"}>
        <td><strong>{quarterLabel(r.quarter)}</strong>{!r.complete&&<span className="tag tag-warn" title="Not every company has reported this quarter yet">{r.reported}/{COMPANIES.length}</span>}</td>
        {COMPANIES.map(c=><td key={c.ticker} className="number">{r.byCompany[c.ticker]==null?"—":(r.byCompany[c.ticker]!/1e9).toFixed(1)}</td>)}
        <td className="number total">{(r.total/1e9).toFixed(1)}</td>
        <td className={`number ${tone(r.yoy)}`}>{signed(r.yoy)}</td>
        <td className="number">{r.ttm==null?"—":(r.ttm/1e9).toFixed(1)}</td>
        <td className={`number ${tone(r.ttmYoy)}`}>{signed(r.ttmYoy)}</td>
      </tr>}/></div>
      <p className="box-foot">Fiscal quarters are placed in the calendar quarter holding most of them: Microsoft&apos;s fiscal year ends in June, Oracle&apos;s in May (its June–August quarter counts as Q3). Totals and growth for a partly reported quarter cover only the companies in so far.</p>
    </Box>
    <Box title="By company" note="Each company's latest quarter">
      <div className="table-wrap"><SortTable rows={companies} columns={companyCols} rowKey={r=>r.ticker} row={r=><tr id={`capex-${r.ticker}`}>
        <td><strong>{r.ticker}</strong> <span className="muted">{r.name}</span></td>
        <td>{r.fiscal} <span className="muted">· to {dayName(r.end)}</span></td>
        <td className="number">{usdB(r.value)}</td><td className={`number ${tone(r.yoy)}`}>{signed(r.yoy)}</td>
        <td className="number">{usdB(r.ttm)}</td><td className={`number ${tone(r.ttmYoy)}`}>{signed(r.ttmYoy)}</td>
        <td className="muted" title={r.concept?`XBRL tag ${r.concept}`:undefined}>{r.filed?dayName(r.filed):"—"}</td>
      </tr>}/></div>
      <p className="box-foot">From each company&apos;s 10-Q and 10-K filings (SEC EDGAR XBRL). Cash-flow lines are filed year to date, so a quarter is the difference between two year-to-date figures (Q4 = full year − nine months). Capex here is cash paid for property and equipment; equipment taken on finance leases (large at Microsoft and Oracle) is not included. Hover a filing date for the tag used.{source?.warnings[0]?` ${source.warnings[0]}`:""}</p>
    </Box>
    <CapexRevenueSection data={data}/>
  </>;
}
