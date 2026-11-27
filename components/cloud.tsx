import { useState } from "react";
import { Box } from "@/components/dashboard";
import { ChartKey, LinesChart, Segmented, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { BACKLOG_LINES, CLOUD_LINES, backlogSeriesId, cloudChartRows, cloudRows, cloudSeriesId, type CloudRow } from "@/lib/cloud";
import { dayName, signed, tone, usdB } from "@/lib/format";
import { COMPANIES } from "@/lib/sources";
import { useTracker } from "@/hooks/use-tracker";
import type { CloudCall } from "@/lib/tracker/types";
import type { PulseData } from "@/lib/view";

// The big clouds on Pulse: AWS, Azure and the Microsoft Cloud, Google Cloud and Oracle's cloud, from the companies' own
// filings (lib/cloud.ts). Each company keeps its capex colour; Azure and OCI are dashed, as parts of a broader line.
const color=(ticker:string)=>COMPANIES.find(c=>c.ticker===ticker)?.color??"var(--chart-line)";
const DASHED=new Set(["azure","oci"]);
const LINES:LineSpec[]=CLOUD_LINES.map(l=>({key:l.id,name:l.name,color:color(l.ticker),dashed:DASHED.has(l.id)}));
const BACKLOG:LineSpec[]=BACKLOG_LINES.map(b=>({key:b.id,name:b.member?`${b.name} (its own)`:b.name,color:color(b.ticker),dashed:!!b.member}));
const VIEWS=["Revenue","Growth y/y"] as const;
const FROM="2023-03-31";

// The headline: the three largest clouds' growth on a year, for the Pulse metrics.
export function cloudHeadline(data:PulseData){
  const rows=cloudRows(data.series),g=(id:string)=>rows.find(r=>r.line.id===id);
  return {aws:g("aws"),azure:g("azure"),gcp:g("google-cloud"),oracle:g("oracle-cloud")};
}

export function CloudSection({data}:{data:PulseData}){
  const [view,setView]=useState<(typeof VIEWS)[number]>("Revenue"),{data:tracker}=useTracker(),calls=tracker?.datasets.cloud_calls??[];
  const rows=cloudRows(data.series),setup=data.sources.find(x=>x.id==="cloud")?.setup;
  if(!rows.length)return <Box title="The big clouds"><div className="small-empty">{setup??"Not fetched yet: the cloud figures arrive with the next refresh."}</div></Box>;
  const growth=view!=="Revenue";
  const chart=withAzureCalls(cloudChartRows(data.series,CLOUD_LINES.map(l=>({key:l.id,id:cloudSeriesId(l.id,"revenue")})),growth?"growth":"revenue",FROM),growth?calls:[]);
  const backlog=cloudChartRows(data.series,BACKLOG_LINES.map(b=>({key:b.id,id:backlogSeriesId(b.id)})),"revenue",FROM);
  const cols:Column<CloudRow>[]=[{key:"name",label:"Cloud",value:r=>r.line.name},{key:"quarter",label:"Quarter",value:r=>r.end},{key:"revenue",label:"Revenue",num:true,value:r=>r.revenue},
    {key:"yoy",label:"y/y",num:true,value:r=>r.yoy},{key:"qoq",label:"q/q",num:true,value:r=>r.qoq},{key:"margin",label:"Op. margin",num:true,value:r=>r.margin},
    {key:"run",label:"Run-rate",num:true,value:r=>r.runRate},{key:"backlog",label:"Backlog",num:true,value:r=>r.backlog?.value??null}];
  return <>
    <Box title="The big clouds, latest quarter" note="From each company's 10-Q or 10-K; run-rate is four times the quarter">
      <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.line.id} initial={{key:"revenue",dir:"desc"}} row={r=><tr id={`cloud-${r.line.id}`}>
        <td className="name" title={r.line.note}><i className="key-dot" style={{background:color(r.line.ticker)}}/>{r.line.name}</td>
        <td className="nowrap">{r.label} <span className="muted small-text">{dayName(r.end)}</span></td>
        <td className="number">{usdB(r.revenue)}</td><td className={`number ${tone(r.yoy)}`}>{signed(r.yoy)}</td><td className={`number ${tone(r.qoq)}`}>{signed(r.qoq)}</td>
        <td className="number">{r.margin==null?"—":`${(r.margin*100).toFixed(0)}%`}</td><td className="number">{usdB(r.runRate,0)}</td>
        <td className="number nowrap">{r.backlog?<>{usdB(r.backlog.value,0)} <span className={`small-text ${tone(r.backlog.yoy)}`}>{signed(r.backlog.yoy,0)}</span></>:"—"}</td></tr>}/></div>
      <p className="box-foot">Azure is tagged alone only from Microsoft&apos;s September 2026 quarter, on a narrower definition (GitHub cloud, Security Copilot and Healthcare cloud moved out; on the new basis the June 2026 quarter grew 42%, not the 43% first reported), so its earlier growth in the chart is Microsoft&apos;s stated &quot;Azure and other cloud services&quot;; the Microsoft Cloud (Azure, commercial Microsoft 365, Dynamics 365 and more) carries the longer history. Oracle cloud is infrastructure plus applications, OCI infrastructure alone, both from fiscal 2026 (its quarters end in August, November, February and May). Backlog is remaining performance obligations, company-wide except Google Cloud&apos;s own (mostly the cloud at each); margins only where the cloud is a reported segment.</p>
    </Box>
    <div className="cols-2">
      <Box title="Cloud revenue by quarter" note={growth?"Growth on the same quarter a year earlier, %":"US$ billions, by calendar quarter"} action={<Segmented options={VIEWS} value={view} onChange={setView} label="Cloud view"/>}>
        <div className="box-body"><ChartKey lines={LINES}/><LinesChart rows={chart} lines={LINES} format={v=>growth?`${v.toFixed(0)}%`:`$${v.toFixed(0)}B`} reference={growth?0:undefined} height={230}/></div>
      </Box>
      <Box title="Cloud backlog" note="Remaining performance obligations, US$ billions">
        <div className="box-body"><ChartKey lines={BACKLOG}/><LinesChart rows={backlog} lines={BACKLOG} format={v=>`$${v.toFixed(0)}B`} height={230}/></div>
      </Box>
    </div>
    {calls.length>0&&<CallsBox calls={calls}/>}
  </>;
}

// In the growth view, Azure's growth before Microsoft tagged Azure alone, as Microsoft stated it on each call.
function withAzureCalls(rows:Record<string,number|string>[],calls:CloudCall[]){
  const by=new Map(rows.map(r=>[String(r.date),r]));
  for(const c of calls)if(c.metric==="Azure growth"&&c.date>=FROM){const r=by.get(c.date)??{date:c.date};if(r.azure==null)r.azure=c.value;by.set(c.date,r);}
  return [...by.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}

// What the clouds say only on their calls: each company's latest figure per measure, against the one before.
const fmtCall=(c:CloudCall)=>c.unit==="%"?`${c.value}%`:c.unit==="USD"?usdB(c.value,0):`${new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(c.value)}${c.unit.startsWith("tokens")?` tokens/${c.unit.endsWith("month")?"mo":"qtr"}`:c.unit==="users"?" users":""}`;
function CallsBox({calls}:{calls:CloudCall[]}){
  const by=new Map<string,CloudCall[]>();
  for(const c of calls){const k=`${c.company}|${c.metric}`;by.set(k,[...(by.get(k)??[]),c]);}
  const rows=[...by.values()].map(list=>{const s=list.sort((a,b)=>a.date.localeCompare(b.date));return {last:s.at(-1)!,prev:s.at(-2)??null,n:s.length};}).sort((a,b)=>a.last.company.localeCompare(b.last.company)||a.last.metric.localeCompare(b.last.metric));
  return <Box title="From the earnings calls" note="What the companies state on their calls and in their releases, not in their filings">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Company</th><th>Measure</th><th className="number">Latest</th><th>Period</th><th className="number">Before</th><th>Note</th></tr></thead><tbody>
      {rows.map(({last,prev})=><tr key={last.id}><td>{last.company}</td><td>{last.metric}</td><td className="number">{last.url?<a href={last.url} target="_blank" rel="noreferrer">{fmtCall(last)}</a>:fmtCall(last)}</td>
        <td className="nowrap">{last.period}</td><td className="number muted">{prev?`${fmtCall(prev)} (${prev.period})`:"—"}</td><td className="name wide muted">{last.note}</td></tr>)}
    </tbody></table></div>
    <p className="box-foot">Kept by the daily research run after each earnings release; each figure links to its source.</p>
  </Box>;
}
