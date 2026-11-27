import { useMemo } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric, Note } from "@/components/dashboard";
import { ChainMap } from "@/components/chain";
import { TaiwanBox } from "@/components/taiwan";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, axis, tip, type LineSpec } from "@/components/charts";
import { companyCapex, quarterLabel, type CompanyCapex } from "@/lib/capex";
import { acceleratorQuarters, combinedMonth, demandSupply, ntd, taiwanRows } from "@/lib/supply";
import { dayName, divHeat, monthName, signed, tone, usdB } from "@/lib/format";
import { ACCELERATORS, SERVER_MAKERS, SUPPLIERS, revenueSeriesId, type Supplier } from "@/lib/sources";
import type { PulseData } from "@/lib/view";

// The supply side of AI compute: the map of the whole chain (components/chain.tsx), where the hyperscalers' capex goes (the chip
// and equipment makers' revenue), how it compares with the capex, and Taiwan's AI hardware chain month by month.
const SHOWN_QUARTERS=12;
const accelerators=SUPPLIERS.filter(s=>ACCELERATORS.includes(s.ticker));
const capexLine:LineSpec={key:"capex",name:"Hyperscaler capex",color:"var(--muted)"};
const ratioLine:LineSpec={key:"ratio",name:"Accelerator revenue per $ of capex (right)",color:"var(--ink)",dashed:true};

function DemandSupplyChart({series}:{series:PulseData["series"]}){
  const rows=demandSupply(series).filter(r=>r.capex!=null||r.accelerators!=null).slice(-SHOWN_QUARTERS)
    .map(r=>({quarter:r.quarter,capex:r.capex==null?null:r.capex/1e9,ratio:r.ratio,...Object.fromEntries(accelerators.map(a=>[a.ticker,r.accelerators==null?null:(r.byAccelerator[a.ticker]??0)/1e9]))}));
  return <div style={{height:280}}><ResponsiveContainer width="100%" height="100%"><ComposedChart data={rows} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="quarter" tickFormatter={v=>`Q${String(v).slice(5)} '${String(v).slice(2,4)}`} {...axis}/>
    <YAxis yAxisId="usd" width={44} tickFormatter={v=>`$${Number(v).toFixed(0)}B`} {...axis}/>
    <YAxis yAxisId="ratio" orientation="right" width={36} domain={[0,"auto"]} tickFormatter={v=>`${Number(v).toFixed(1)}×`} {...axis}/>
    <Tooltip formatter={(v,name)=>[typeof v==="number"?(name==="ratio"?`${v.toFixed(2)}×`:`$${v.toFixed(1)}B`):"—",name==="capex"?capexLine.name:name==="ratio"?"Accelerators ÷ capex":String(name)]} labelFormatter={v=>quarterLabel(String(v))} cursor={{fill:"var(--hover)"}} {...tip}/>
    <Bar yAxisId="usd" dataKey="capex" fill={capexLine.color} isAnimationActive={false}/>
    {accelerators.map(a=><Bar key={a.ticker} yAxisId="usd" dataKey={a.ticker} stackId="acc" fill={a.color} isAnimationActive={false}/>)}
    <Line yAxisId="ratio" dataKey="ratio" stroke={ratioLine.color} strokeDasharray="4 3" strokeWidth={1.5} dot={{r:2}} isAnimationActive={false} connectNulls/>
  </ComposedChart></ResponsiveContainer></div>;
}

export function SupplyPage({data}:{data:PulseData}){
  const s=data.series;
  const suppliers=useMemo(()=>companyCapex(s,SUPPLIERS,revenueSeriesId),[s]),taiwan=useMemo(()=>taiwanRows(s),[s]);
  const acc=acceleratorQuarters(s).filter(r=>r.complete).at(-1),pair=demandSupply(s).filter(r=>r.ratio!=null).at(-1);
  const tsmc=taiwan.find(r=>r.code==="2330"),servers=combinedMonth(s,SERVER_MAKERS);
  // The map is read again whenever a refresh stores new prices or revenue.
  const stamp=data.sources.filter(x=>x.id==="chain"||x.id==="sec"||x.id==="twse").map(x=>x.fetchedAt??"").join("|");
  const map=<ChainMap stamp={stamp}/>;
  if(!suppliers.length&&!taiwan.length)return <>{map}<Note>Supplier revenue comes with the next SEC refresh, and Taiwan&apos;s monthly revenue with the next MOPS check; use Refresh data to fetch them now.</Note></>;
  const group=(t:string)=>(SUPPLIERS.find(x=>x.ticker===t) as Supplier).group;
  const supplierCols:Column<CompanyCapex>[]=[
    {key:"t",label:"Company",value:r=>r.name},
    {key:"g",label:"Role",value:r=>group(r.ticker)},
    {key:"q",label:"Latest quarter",value:r=>r.end},
    {key:"v",label:"Revenue",num:true,value:r=>r.value},
    {key:"qoq",label:"Q/Q",num:true,value:r=>r.qoq},
    {key:"yoy",label:"Y/Y",num:true,value:r=>r.yoy},
    {key:"ttm",label:"Trailing 4Q",num:true,value:r=>r.ttm},
    {key:"ttmYoy",label:"4Q Y/Y",num:true,value:r=>r.ttmYoy},
  ];
  return <>
    {map}
    <div className="metrics">
      <Metric label={`Accelerator revenue${acc?` · ${quarterLabel(acc.quarter)}`:""}`} value={usdB(acc?.total)} valueTone="" note={acc?`${signed(acc.yoy)} y/y · Nvidia, AMD, Broadcom`:"Needs a quarter all three have reported"}/>
      <Metric label={`Chips per capex dollar${pair?` · ${quarterLabel(pair.quarter)}`:""}`} value={pair?.ratio==null?"—":`${pair.ratio.toFixed(2)}×`} note={pair?`${usdB(pair.accelerators,0)} accelerators vs ${usdB(pair.capex,0)} hyperscaler capex`:"Needs a quarter both sides have reported"}/>
      <Metric label={`TSMC${tsmc?` · ${monthName(tsmc.month)}`:""}`} value={ntd(tsmc?.value)} note={tsmc?`${signed(tsmc.yoy)} y/y · 3-mo ${signed(tsmc.threeMonth)} · YTD ${signed(tsmc.ytd)}`:"Not fetched yet"}/>
      <Metric label={`AI server makers${servers?` · ${monthName(servers.month)}`:""}`} value={ntd(servers?.value)} valueTone="" note={servers?`${signed(servers.yoy)} y/y · Hon Hai, Quanta, Wiwynn, Wistron`:"Not fetched yet"}/>
    </div>
    <Box title="Demand and supply by quarter" note="Hyperscaler capex against the accelerator makers' revenue, by calendar quarter">
      <div className="box-body"><ChartKey lines={[capexLine,...accelerators.map(a=>({key:a.ticker,name:a.name,color:a.color})),ratioLine]}/><DemandSupplyChart series={s}/></div>
      <p className="box-foot">Capex: Microsoft, Alphabet, Amazon, Meta and Oracle&apos;s cash paid for property and equipment. Accelerators: Nvidia, AMD and Broadcom&apos;s total revenue (most of Nvidia&apos;s is data center; about half of AMD&apos;s; Broadcom&apos;s includes VMware software). A quarter appears once every company on that side has reported it. The ratio is not a closed loop: the chips also go to other clouds, AI labs, governments and enterprises, and capex also pays for buildings, power and networking, but its trend shows whether chip sales keep pace with the spending.</p>
    </Box>
    {suppliers.length>0&&<Box title="Chip and equipment suppliers" note="Quarterly revenue from 10-Q and 10-K filings">
      <div className="table-wrap"><SortTable rows={suppliers} columns={supplierCols} rowKey={r=>r.ticker} row={r=>{const sup=SUPPLIERS.find(x=>x.ticker===r.ticker)!;return <tr title={sup.note}>
        <td><strong>{r.name}</strong> <span className="muted">{r.ticker}</span></td>
        <td className="muted">{sup.group}</td>
        <td>{r.fiscal} <span className="muted">· to {dayName(r.end)}</span></td>
        <td className="number">{usdB(r.value)}</td>
        <td className={`number ${tone(r.qoq)}`}>{signed(r.qoq)}</td>
        <td className="number heat" style={{background:divHeat(r.yoy,.6)}}>{signed(r.yoy)}</td>
        <td className="number">{usdB(r.ttm)}</td>
        <td className={`number ${tone(r.ttmYoy)}`}>{signed(r.ttmYoy)}</td>
      </tr>;}}/></div>
      <p className="box-foot">Total revenue, each company&apos;s own fiscal quarter (Nvidia&apos;s year ends in January, Broadcom&apos;s and Applied Materials&apos; around October, Micron&apos;s around August, Lam&apos;s and KLA&apos;s in June); growth compares calendar quarters. Equipment makers&apos; sales lead chip capacity by a year or more. Hover a row for what the company supplies.</p>
    </Box>}
    {taiwan.length>0&&<TaiwanBox series={s} rows={taiwan}/>}
  </>;
}
