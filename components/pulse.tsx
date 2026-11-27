import { useMemo, useState } from "react";
import { Box, Metric } from "@/components/dashboard";
import { SortTable, type Column } from "@/components/sort-table";
import { ChartKey, LinesChart, Segmented, type LineSpec } from "@/components/charts";
import { CapexChart, companyLines } from "@/components/capex";
import { etfLines } from "@/components/markets";
import { SourceList } from "@/components/sources";
import { employmentRows, sumSeries, CHATGPT, type EmploymentRow } from "@/lib/employment";
import { capexQuarters, latestComplete, quarterLabel } from "@/lib/capex";
import { postingsRow, weeklyRows } from "@/lib/postings";
import { rebased, windowReturn } from "@/lib/markets";
import { divHeat, jobs, monthName, pp, signed, tone, usdB } from "@/lib/format";
import { BENCHMARK, COMPANIES, CORE_TECH, ETFS, INDEED_SOFTWARE, INDEED_TOTAL, INDUSTRIES, OPENINGS, TOTAL_NONFARM, YOUNG_UNEMPLOYMENT, blsSeriesId, yahooSeriesId } from "@/lib/sources";
import { lastPoint, monthsBack, ratio, valueOn } from "@/lib/series";
import type { PulseData } from "@/lib/view";
import type { SourceId } from "@/lib/series";
import type { NewsView } from "@/lib/news-store";
import { OutlookSummary, totalNote, totalValue } from "@/components/outlook";
import { guidanceTotal } from "@/lib/outlook";
import { docHref } from "@/lib/docs";
import { CloudSection, cloudHeadline } from "@/components/cloud";
import { capexRevenueHeadline } from "@/components/capex-revenue";
import { ChangesBox } from "@/components/changes";
import { AiPricesBox } from "@/components/ai-prices";
import { useChanges } from "@/hooks/use-changes";

const GROWTH_VIEWS=["AI-exposed","Supersectors"] as const;

// The daily read: what changed since yesterday, headline numbers from every page, then a small version of each page's main chart.
export function PulsePage({data,news,refreshing,onNavigate}:{data:PulseData;news:NewsView|null;refreshing:SourceId[];onNavigate:(tab:string)=>void}){
  const s=data.series;
  const rows=useMemo(()=>employmentRows(s,INDUSTRIES),[s]),capex=useMemo(()=>capexQuarters(s,COMPANIES),[s]),vsCloud=useMemo(()=>capexRevenueHeadline(s),[s]);
  const [growthView,setGrowthView]=useState<typeof GROWTH_VIEWS[number]>("AI-exposed");
  const changes=useChanges(`${data.now}|${news?.computedAt??""}`);
  const total=rows.find(r=>r.id===TOTAL_NONFARM);
  const core=sumSeries(CORE_TECH.map(id=>s[blsSeriesId(id)]).filter(Boolean),"core","Core tech"),coreLast=lastPoint(core);
  const coreYear=core&&coreLast?valueOn(core,monthsBack(coreLast.date,12)):null,coreThen=core?valueOn(core,CHATGPT):null;
  const software=s[INDEED_SOFTWARE]?postingsRow(s[INDEED_SOFTWARE],s[INDEED_TOTAL]):null;
  const young=s[blsSeriesId(YOUNG_UNEMPLOYMENT)],g=lastPoint(young),gYear=young&&g?valueOn(young,monthsBack(g.date,12)):null;
  const jolts=s[blsSeriesId(OPENINGS)],j=lastPoint(jolts),jYear=jolts&&j?valueOn(jolts,monthsBack(j.date,12)):null;
  const full=latestComplete(capex),newest=capex.at(-1),partial=newest&&!newest.complete?newest:null;
  const spyYtd=windowReturn(s[yahooSeriesId(BENCHMARK)],"YTD");
  const etfs=ETFS.filter(e=>e.symbol!==BENCHMARK).map(e=>({e,ytd:windowReturn(s[yahooSeriesId(e.symbol)],"YTD"),y1:windowReturn(s[yahooSeriesId(e.symbol)],"1Y")}));
  const growth=rows.filter(r=>growthView==="AI-exposed"?r.group==="ai":r.group==="supersector");
  const maxGrowth=Math.max(.01,...growth.map(r=>Math.abs(r.pct12??0)));
  const growthCols:Column<EmploymentRow>[]=[
    {key:"name",label:"Industry",value:r=>r.short},
    {key:"pct12",label:"12-mo %",num:true,value:r=>r.pct12},
    {key:"bar",label:"",className:"bar-col"},
    {key:"ch1",label:"1-mo",num:true,value:r=>r.ch1},
    {key:"since",label:"Since ChatGPT",num:true,value:r=>r.sinceChatGPT},
  ];
  const postingLines:LineSpec[]=[{key:INDEED_TOTAL,name:"All postings",color:"var(--muted)",dashed:true},{key:INDEED_SOFTWARE,name:"Software development",color:"var(--chart-line)"}];
  const postingRows=s[INDEED_TOTAL]&&s[INDEED_SOFTWARE]?weeklyRows([s[INDEED_TOTAL],s[INDEED_SOFTWARE]],"2020-02-01"):[];
  const etfRows=rebased(ETFS.map(e=>s[yahooSeriesId(e.symbol)]).filter(Boolean),"1Y");
  const cloud=cloudHeadline(data),yoy=(r:typeof cloud.aws)=>r?.yoy==null?"—":signed(r.yoy,0);
  return <>
    <ChangesBox view={changes.data} error={changes.error}/>
    <div className="metrics four">
      <Metric doc={docHref("payrolls")} label="Payrolls, last month" value={jobs(total?.ch1,true)} valueTone={tone(total?.ch1)} note={total?`${monthName(total.date)} · ${signed(total.pct12)} on a year`:"Not fetched yet"}/>
      <Metric doc={docHref("core-tech")} label="Core tech jobs, 12-mo" value={signed(ratio(coreLast?.value,coreYear))} valueTone={tone(ratio(coreLast?.value,coreYear))} note={coreLast?`${jobs(coreLast.value)} in software, hosting, search · ${signed(ratio(coreLast.value,coreThen))} since ChatGPT`:"Not fetched yet"}/>
      <Metric doc={docHref("software-postings")} label="Software postings vs all" value={software?.relative==null?"—":`${software.relative.toFixed(2)}×`} note={software?`Index ${software.index.toFixed(0)} (Feb 2020 = 100) · ${software.relativeYearAgo==null?"":`${software.relativeYearAgo.toFixed(2)}× a year ago`}`:"Not fetched yet"}/>
      <Metric doc={docHref("young-unemployment")} label="Unemployment, ages 20–24" value={g?`${g.value.toFixed(1)}%`:"—"} note={g?`${monthName(g.date)} · ${pp(gYear==null?null:g.value-gYear)} on a year`:"Not fetched yet"}/>
      <Metric doc={docHref("capex-4q")} label="Hyperscaler capex, 4Q" value={usdB(full?.ttm,0)} note={full?`MSFT, GOOGL, AMZN, META, ORCL · to ${quarterLabel(full.quarter)}`:"Needs SEC data"}/>
      <Metric doc={docHref("capex-growth")} label="Capex growth, 4Q on 4Q" value={signed(full?.ttmYoy)} valueTone={tone(full?.ttmYoy)} note={full?`Latest quarter ${usdB(full.total)}, ${signed(full.yoy)} y/y${partial?` · ${quarterLabel(partial.quarter)}: ${partial.reported}/${COMPANIES.length} in`:""}`:"Needs SEC data"}/>
      <Metric label="AWS · Azure · Google Cloud, y/y" value={cloud.aws?`${yoy(cloud.aws)} · ${yoy(cloud.azure)} · ${yoy(cloud.gcp)}`:"—"} note={cloud.aws?`Latest quarters (${cloud.aws.label}); Oracle cloud ${yoy(cloud.oracle)}`:data.sources.find(x=>x.id==="cloud")?.setup??"Needs SEC data"}/>
      <Metric label="Capex ÷ cloud revenue, 4Q" value={vsCloud?`${vsCloud.now.ratio!.toFixed(2)}×`:"—"} note={vsCloud?`All five vs the four clouds, to ${quarterLabel(vsCloud.now.quarter)}${vsCloud.then?.ratio!=null?` · ${vsCloud.then.ratio.toFixed(2)}× a year earlier`:""}`:"Needs SEC data"}/>
      <Metric doc={docHref("openings")} label="Job openings (JOLTS)" value={jobs(j?.value)} note={j?`${monthName(j.date)} · ${jobs(jYear==null?null:j.value-jYear,true)} on a year`:"Not fetched yet"}/>
      <Metric doc={docHref("spy")} label="S&P 500 (SPY), YTD" value={signed(spyYtd)} valueTone={tone(spyYtd)} note={`1Y ${signed(windowReturn(s[yahooSeriesId(BENCHMARK)],"1Y"))}`}/>
      {etfs.map(({e,ytd,y1})=><Metric key={e.symbol} doc={docHref("ai-etfs")} label={`${e.symbol}, YTD`} value={signed(ytd)} valueTone={tone(ytd)} note={`${ytd==null||spyYtd==null?"—":pp((ytd-spyYtd)*100)} vs S&P · 1Y ${signed(y1)}`}/>)}
      {news?<Metric doc={docHref("guided-capex")} label="Guided capex, this FY" value={totalValue(guidanceTotal(news.companies))} note={totalNote(guidanceTotal(news.companies),news)}/>
        :<Metric label="Last refreshed" value={refreshing.length?"Now…":data.sources.every(x=>!x.due||x.setup)?"Current":"Due"} note={`${data.sources.filter(x=>x.fetchedAt).length} of ${data.sources.length} sources stored`}/>}
    </div>
    {news&&news.companies.length>0&&<OutlookSummary news={news} onOpen={()=>onNavigate("Compute & capex")}/>}
    <div className="cols-2">
      <Box title="Payroll growth by industry" note={total?monthName(total.date):undefined} action={<Segmented options={GROWTH_VIEWS} value={growthView} onChange={setGrowthView} label="Industries"/>}>
        <div className="table-wrap"><SortTable rows={growth} columns={growthCols} rowKey={r=>r.id} initial={{key:"pct12",dir:"desc"}} row={r=><tr>
          <td className="name" title={r.title}>{r.short}</td>
          <td className={`number ${tone(r.pct12)}`}>{signed(r.pct12)}</td>
          <td className="bar-cell"><div className="growth-bar"><i style={{width:`${Math.abs(r.pct12??0)/maxGrowth*50}%`,[(r.pct12??0)<0?"right":"left"]:"50%",background:(r.pct12??0)<0?"var(--neg)":"var(--pos)"}}/></div></td>
          <td className={`number ${tone(r.ch1)}`}>{jobs(r.ch1,true)}</td>
          <td className="number heat" style={{background:divHeat(r.sinceChatGPT,.1)}}>{signed(r.sinceChatGPT)}</td>
        </tr>}/></div>
        <div className="box-links"><button className="link" onClick={()=>onNavigate("Employment")}>Every industry, over time →</button> · <a href={docHref("growth-box")}>What these mean</a></div>
      </Box>
      <Box title="Software postings vs all postings" note="Indeed, Feb 1 2020 = 100">
        <div className="box-body"><ChartKey lines={postingLines}/>{postingRows.length?<LinesChart rows={postingRows} lines={postingLines} format={v=>v.toFixed(0)} reference={100} height={230}/>:<div className="small-empty">Not fetched yet.</div>}</div>
        <div className="box-links"><button className="link" onClick={()=>onNavigate("Employment")}>Postings by occupation →</button></div>
      </Box>
    </div>
    <div className="cols-2">
      <Box title="Hyperscaler capex by quarter" note="US$ billions, by calendar quarter">
        <div className="box-body">{capex.length?<><ChartKey lines={companyLines}/><CapexChart rows={capex} height={230}/></>:<div className="small-empty">{data.sources.find(x=>x.id==="sec")?.setup??"Not fetched yet."}</div>}</div>
        <div className="box-links"><button className="link" onClick={()=>onNavigate("Compute & capex")}>Capex by company →</button></div>
      </Box>
      <Box title="AI ETFs vs the S&P 500, 1 year" note="Growth of 100">
        <div className="box-body"><ChartKey lines={etfLines}/>{etfRows.length?<LinesChart rows={etfRows} lines={etfLines} format={v=>v.toFixed(0)} reference={100} height={230}/>:<div className="small-empty">Not fetched yet.</div>}</div>
        <div className="box-links"><button className="link" onClick={()=>onNavigate("Markets")}>Returns by period →</button></div>
      </Box>
    </div>
    <AiPricesBox data={data}/>
    <CloudSection data={data}/>
    <Box title="Data sources" note="Fetched once per release, on the first page load after it; Refresh data fetches all now">
      <SourceList sources={data.sources} extra={data.extra} refreshing={refreshing}/>
    </Box>
  </>;
}
