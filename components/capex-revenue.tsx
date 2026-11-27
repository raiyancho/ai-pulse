import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { quarterLabel } from "@/lib/capex";
import { SCOPES, capexRevenue, fundingChart, fundingRows, fundingTotal, latestRatio, span, type CapexRevenueRow, type FundingRow, type ScopeId } from "@/lib/capex-revenue";
import { dayName, signed, tone, usdB } from "@/lib/format";
import { COMPANIES } from "@/lib/sources";
import { labSummary } from "@/lib/labs/triangulate";
import { LAB_IDS, LABS, OWN_BASIS } from "@/lib/labs/types";
import { useLabs } from "@/hooks/use-labs";
import type { PulseData } from "@/lib/view";

// Capex against what the clouds earn (lib/capex-revenue.ts), on Compute & capex: trailing four quarters and their ratio, the
// change on a year in dollars, and capex against each company's operating cash flow. The labs' run-rates sit apart, for scale.
const SHOWN=12;
const SCOPE_IDS=SCOPES.map(s=>s.id);
const CAPEX:LineSpec={key:"capex",name:"Capex",color:"var(--muted)"},CLOUD:LineSpec={key:"cloud",name:"Cloud revenue (all cloud, not AI alone)",color:"var(--chart-line)"};
const RATIO:LineSpec={key:"ratio",name:"Capex ÷ cloud revenue (right)",color:"var(--ink)",dashed:true},PER:LineSpec={key:"per",name:"Capex added per $ of cloud revenue added (right)",color:"var(--ink)",dashed:true};
const tickQ=(v:unknown)=>`Q${String(v).slice(5)} '${String(v).slice(2,4)}`;
const times=(n:number|null|undefined,d=2)=>n==null?"—":`${n.toFixed(d)}×`;
const usd=(v:unknown)=>typeof v==="number"?`$${v.toFixed(1)}B`:"—";
// Round ticks from 0 to the first step above the largest value (Recharts' own land on 0.35× or 55%).
const ticks=(values:(number|null)[],step:(max:number)=>number)=>{const max=Math.max(0,...values.filter((v):v is number=>v!=null)),d=step(max);return Array.from({length:Math.max(1,Math.ceil(max/d))+1},(_,i)=>Math.round(i*d*100)/100);};
const ratioStep=(max:number)=>max>2?.5:.25,ratioTick=(v:unknown)=>`${Number(v).toFixed(Number.isInteger(Number(v)*2)?1:2)}×`;
const added=(n:number)=>`${n<0?"−":"+"}$${Math.abs(n/1e9).toFixed(1)}B`;

// Capex and cloud revenue over the trailing four quarters, with the ratio on the right axis.
function TrailingChart({rows}:{rows:CapexRevenueRow[]}){
  const data=rows.map(r=>({quarter:r.quarter,capex:r.capexTtm==null?null:r.capexTtm/1e9,cloud:r.cloudTtm==null?null:r.cloudTtm/1e9,ratio:r.ratio})),rt=ticks(data.map(d=>d.ratio),ratioStep);
  return <div style={{height:250}}><ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="quarter" tickFormatter={tickQ} {...axis}/>
    <YAxis yAxisId="usd" width={48} tickFormatter={v=>`$${Number(v).toFixed(0)}B`} {...axis}/>
    <YAxis yAxisId="ratio" orientation="right" width={40} domain={[0,rt.at(-1)!]} ticks={rt} tickFormatter={ratioTick} {...axis}/>
    <Tooltip formatter={(v,name)=>[name==="ratio"?times(typeof v==="number"?v:null):usd(v),name==="ratio"?"Capex ÷ cloud revenue":name==="capex"?"Capex, 4Q":"Cloud revenue, 4Q"]} labelFormatter={v=>quarterLabel(String(v))} cursor={{fill:"var(--hover)"}} {...tip}/>
    <Bar yAxisId="usd" dataKey="capex" fill={CAPEX.color} isAnimationActive={false}/>
    <Bar yAxisId="usd" dataKey="cloud" fill={CLOUD.color} isAnimationActive={false}/>
    <Line yAxisId="ratio" dataKey="ratio" stroke={RATIO.color} strokeDasharray="4 3" strokeWidth={1.5} dot={{r:2}} isAnimationActive={false}/>
  </ComposedChart></ResponsiveContainer></div>;
}
// Each quarter against the same quarter a year earlier, in dollars, with capex added per dollar of revenue added on the right.
function ChangeChart({rows}:{rows:CapexRevenueRow[]}){
  const data=rows.map(r=>({quarter:r.quarter,capex:r.capexChange==null?null:r.capexChange/1e9,cloud:r.cloudChange==null?null:r.cloudChange/1e9,per:r.perDollar})),rt=ticks(data.map(d=>d.per),ratioStep);
  return <div style={{height:250}}><ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="quarter" tickFormatter={tickQ} {...axis}/>
    <YAxis yAxisId="usd" width={48} tickFormatter={v=>`$${Number(v).toFixed(0)}B`} {...axis}/>
    <YAxis yAxisId="ratio" orientation="right" width={40} domain={[0,rt.at(-1)!]} ticks={rt} tickFormatter={ratioTick} {...axis}/>
    <ReferenceLine yAxisId="usd" y={0} stroke="var(--faint)"/>
    <Tooltip formatter={(v,name)=>[name==="per"?times(typeof v==="number"?v:null):typeof v==="number"?`${v<0?"−":"+"}$${Math.abs(v).toFixed(1)}B`:"—",name==="per"?"Capex added per $ of revenue added":name==="capex"?"Capex, change on a year":"Cloud revenue, change on a year"]} labelFormatter={v=>quarterLabel(String(v))} cursor={{fill:"var(--hover)"}} {...tip}/>
    <Bar yAxisId="usd" dataKey="capex" fill={CAPEX.color} isAnimationActive={false}/>
    <Bar yAxisId="usd" dataKey="cloud" fill={CLOUD.color} isAnimationActive={false}/>
    <Line yAxisId="ratio" dataKey="per" stroke={PER.color} strokeDasharray="4 3" strokeWidth={1.5} dot={{r:2}} isAnimationActive={false}/>
  </ComposedChart></ResponsiveContainer></div>;
}
// Each company's capex as a share of its operating cash flow (trailing four quarters); above 100% capex spends more than the
// business brings in.
const companyKey=COMPANIES.map(c=>({key:c.ticker,name:c.name,color:c.color}));
function FundingChart({data}:{data:ReturnType<typeof fundingChart>}){
  const shown=data.slice(-16),st=ticks(shown.flatMap(r=>COMPANIES.map(c=>r[c.ticker] as number|null)),max=>max>150?50:25);
  return <div style={{height:250}}><ResponsiveContainer width="100%" height="100%"><LineChart data={shown} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="quarter" tickFormatter={tickQ} {...axis}/>
    <YAxis width={44} domain={[0,st.at(-1)!]} ticks={st} tickFormatter={v=>`${Number(v).toFixed(0)}%`} {...axis}/>
    <ReferenceLine y={100} stroke="var(--faint)" strokeDasharray="4 3"/>
    <Tooltip formatter={(v,name)=>[typeof v==="number"?`${v.toFixed(0)}%`:"—",COMPANIES.find(c=>c.ticker===name)?.name??String(name)]} labelFormatter={v=>quarterLabel(String(v))} {...tip}/>
    {COMPANIES.map(c=><Line key={c.ticker} dataKey={c.ticker} stroke={c.color} strokeWidth={2} dot={false} isAnimationActive={false}/>)}
  </LineChart></ResponsiveContainer></div>;
}

// The Pulse headline: all five's capex against the four clouds' revenue, trailing four quarters.
export function capexRevenueHeadline(series:PulseData["series"]){return latestRatio(capexRevenue(series,SCOPES.find(s=>s.id==="All five")!.tickers));}

export function CapexRevenueSection({data}:{data:PulseData}){
  const [scope,setScope]=useState<ScopeId>("All five"),sc=SCOPES.find(s=>s.id===scope)!,s=data.series;
  const rows=useMemo(()=>capexRevenue(s,sc.tickers),[s,sc]),funds=useMemo(()=>fundingRows(s),[s]),total=useMemo(()=>fundingTotal(s),[s]),fundRows=useMemo(()=>fundingChart(s),[s]);
  const setup=data.sources.find(x=>x.id==="sec")?.setup??data.sources.find(x=>x.id==="cloud")?.setup;
  const head=latestRatio(rows),trailingRows=span(rows,r=>r.ratio!=null).slice(-SHOWN),changeRows=span(rows,r=>r.capexChange!=null&&r.cloudChange!=null).slice(-SHOWN);
  const change=[...changeRows].reverse().find(r=>r.capexChange!=null&&r.cloudChange!=null),last=rows.at(-1),partial=last&&last.reported<last.of&&last.quarter>(head?.now.quarter??"")?last:null;
  const scopeToggle=<Segmented options={SCOPE_IDS} value={scope} onChange={setScope} label="Companies compared"/>;
  return <>
    <Box title="Capex against cloud revenue" note={sc.note} action={scopeToggle}>
      {!head?<div className="small-empty">{setup??"Needs the SEC capex and the clouds' revenue; they arrive with the next refresh."}</div>:<>
        <div className="metrics flush">
          <Metric label="Capex, trailing 4Q" value={usdB(head.now.capexTtm,0)} note={`To ${quarterLabel(head.now.quarter)} · ${signed(head.capexGrowth)} on a year`}/>
          <Metric label="Cloud revenue, trailing 4Q" value={usdB(head.now.cloudTtm,0)} note={`All cloud, not AI alone · ${signed(head.cloudGrowth)} on a year`}/>
          <Metric label="Capex per $ of cloud revenue" value={times(head.now.ratio)} note={head.then?.ratio!=null?`${times(head.then.ratio)} a year earlier`:"No figure a year earlier"}/>
          <Metric label="Capex added per $ of revenue added" value={times(change?.perDollar)} note={change?`${quarterLabel(change.quarter)}: ${added(change.capexChange!)} capex vs ${added(change.cloudChange!)} cloud`:"Needs a year of quarters"}/>
        </div>
        <div className="box-body"><div className="cols-2">
          <div><h3>Trailing four quarters, US$ billions</h3><ChartKey lines={[CAPEX,CLOUD,RATIO]}/><TrailingChart rows={trailingRows}/></div>
          <div><h3>Change on the same quarter a year earlier, US$ billions</h3><ChartKey lines={[CAPEX,CLOUD,PER]}/><ChangeChart rows={changeRows}/></div>
        </div></div>
      </>}
      <p className="box-foot">Capex is cash paid for property and equipment (finance leases are not included). Cloud revenue is each company&apos;s broadest cloud line in its filings: AWS; the Microsoft Cloud (Azure, commercial Microsoft 365, Dynamics 365 and more); Google Cloud (GCP and Workspace); Oracle cloud (infrastructure and applications). It is all cloud revenue, software included, not AI alone; Azure and OCI sit inside these lines and are not added again. Capex also pays for more than the cloud (Amazon&apos;s warehouses, Meta&apos;s own apps), and Meta sells no cloud. Oracle&apos;s cloud line starts with its quarter to August 2024, so the wider scopes start in 2025; the big three go back to 2023. Fiscal quarters count in the calendar quarter holding most of them, and a quarter counts once every company in the scope has reported it{partial?` (${quarterLabel(partial.quarter)}: ${partial.reported} of ${partial.of} so far)`:""}.</p>
    </Box>
    <div className="cols-2 wide-left">
      <Box title="Capex as a share of operating cash flow" note="Trailing four quarters, by calendar quarter">
        <div className="box-body">{fundRows.length?<><ChartKey lines={companyKey}/><FundingChart data={fundRows}/></>:<div className="small-empty">{setup??"Operating cash flow arrives with the next SEC refresh (weekdays from 18:00), or use Refresh data."}</div>}</div>
      </Box>
      <LabsBox/>
    </div>
    {funds.length>0&&<FundingTable rows={funds} total={total}/>}
  </>;
}

// Funding strain by company: operating cash flow, capex, the share and free cash flow after capex, now and a year earlier.
function FundingTable({rows,total}:{rows:FundingRow[];total:ReturnType<typeof fundingTotal>}){
  const cols:Column<FundingRow>[]=[
    {key:"c",label:"Company",value:r=>r.company.ticker},{key:"q",label:"Trailing 4Q to",value:r=>r.latest.end},
    {key:"ocf",label:"Operating cash flow",num:true,value:r=>r.latest.ocf},{key:"capex",label:"Capex",num:true,value:r=>r.latest.capex},
    {key:"share",label:"Capex % of cash flow",num:true,value:r=>r.latest.share},{key:"shareThen",label:"A year earlier",num:true,value:r=>r.yearAgo?.share,title:"Capex as a share of operating cash flow over the four quarters a year before"},
    {key:"fcf",label:"Free cash flow after capex",num:true,value:r=>r.latest.fcf},{key:"fcfThen",label:"A year earlier",num:true,value:r=>r.yearAgo?.fcf},
  ];
  const share=(n:number|null|undefined)=>n==null?"—":`${(n*100).toFixed(0)}%`;
  return <Box title="Funding strain by company" note="Trailing four quarters, each company's latest">
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.company.ticker} initial={{key:"share",dir:"desc"}} row={r=><tr>
      <td><i className="key-dot" style={{background:r.company.color}}/><strong>{r.company.ticker}</strong> <span className="muted">{r.company.name}</span></td>
      <td>{r.fiscal} <span className="muted">· to {dayName(r.latest.end)}</span></td>
      <td className="number">{usdB(r.latest.ocf)}</td><td className="number">{usdB(r.latest.capex)}</td>
      <td className="number"><strong>{share(r.latest.share)}</strong></td><td className="number muted">{share(r.yearAgo?.share)}</td>
      <td className={`number ${tone(r.latest.fcf)}`}>{usdB(r.latest.fcf)}</td><td className="number muted">{usdB(r.yearAgo?.fcf)}</td>
    </tr>} foot={total&&<tr className="total-row">
      <td>All five</td><td>{quarterLabel(total.now.quarter)}</td><td className="number">{usdB(total.now.ocf)}</td><td className="number">{usdB(total.now.capex)}</td>
      <td className="number">{share(total.now.share)}</td><td className="number muted">{share(total.then?.share)}</td>
      <td className={`number ${tone(total.now.fcf)}`}>{usdB(total.now.fcf)}</td><td className="number muted">{usdB(total.then?.fcf)}</td></tr>}/></div>
    <p className="box-foot">From each company&apos;s 10-Q and 10-K: net cash provided by operating activities (<code>NetCashProvidedByUsedInOperatingActivities</code>) and the capex above, each quarter derived from the year-to-date figures. Free cash flow here is operating cash flow less capex; the companies&apos; own definitions differ (Amazon nets out sales of equipment and also shows a version after finance leases), and equipment on finance leases, large at Microsoft and Oracle, is left out. Above 100%, capex spends more than the business brings in and is funded by cash, debt or leases. &quot;All five&quot; is the latest calendar quarter all five have filed.</p>
  </Box>;
}

// The frontier labs' latest confirmed run-rates, apart from the clouds: a run-rate is annualized revenue at a moment, not
// revenue booked over four quarters, each lab states it on its own basis, and much of it is spent on these same clouds.
const QUALIFIER={over:"> ",about:"~",under:"< "} as const;
function LabsBox(){
  const {data}=useLabs(),summaries=data?LAB_IDS.map(l=>labSummary(data.points,l)):[];
  return <Box title="The frontier labs, for scale" note="Latest confirmed run-rate">
    {!data?<div className="small-empty">Loading…</div>:<table className="tbl"><thead><tr><th>Lab</th><th className="number">Run-rate</th><th>As of</th><th className="number">On 12 mo</th><th>Basis</th></tr></thead><tbody>
      {summaries.map(m=><tr key={m.lab}><td><i className="key-dot" style={{background:LABS[m.lab].color}}/>{m.name}</td>
        <td className="number">{m.latest?`${m.latest.qualifier?QUALIFIER[m.latest.qualifier]:""}${usdB(m.latest.value,0)}`:"—"}</td><td className="nowrap">{m.latest?dayName(m.latest.asOf):"—"}</td>
        <td className="number">{m.back12?`${(m.back12.growth+1).toFixed(1)}×`:"—"}</td><td>{OWN_BASIS[m.lab]}</td></tr>)}
    </tbody></table>}
    <p className="box-foot">Never added to the cloud revenue: a run-rate is a month&apos;s revenue annualized, Anthropic counts sales through cloud partners at full price (gross) and OpenAI does not (net), and both buy most of their compute from these clouds (Anthropic from AWS and Google, OpenAI from Microsoft and Oracle), so part of it is already in the clouds&apos; revenue. See <a href="#frontier-labs">Frontier labs</a>.</p>
  </Box>;
}
