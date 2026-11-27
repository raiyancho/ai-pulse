import "./demand.css";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric, Note } from "@/components/dashboard";
import { ChartKey, Segmented, axis, tip, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { useTracker } from "@/hooks/use-tracker";
import { useTerminal } from "@/hooks/use-terminal";
import { ALL_MILESTONES, COLORED_LABS, EVIDENCE_PICKS, REGION_KEYS, countBy, filterMilestones, milestoneSummary, regionShares, reportedUsage, sectorRows, shift, splitWeeks, strength, timelinePoints, tokens, trend, weekPoints,
  type EvidencePick, type MilestoneFilter, type Reported, type SectorRow, type Split, type TimelinePoint } from "@/lib/demand";
import { SEED } from "@/lib/milestones/seed";
import { KINDS, KIND_NAMES, type Milestone } from "@/lib/milestones/types";
import { BTOS, BTOS_SECTORS, censusId, type Period } from "@/lib/census";
import { RAMP, RAMP_ADOPTION, RAMP_SHARE, rampSizeId, rampVendorId } from "@/lib/ramp";
import { RADAR_TOTAL } from "@/lib/radar";
import { RankingsBox } from "@/components/rankings";
import { OPENROUTER, OR_TOTAL, type AppRow, type ModelRow, type Snapshot } from "@/lib/openrouter";
import { dayName, monthName, pp, signed, tone } from "@/lib/format";
import { newYorkDay } from "@/lib/schedule";
import type { Series } from "@/lib/series";
import type { PulseData } from "@/lib/view";

// Demand: is AI usage growing? OpenRouter's weekly tokens (one window on demand: developers, agents and open models), by lab
// and by region, its top models and apps, and the usage the companies report themselves (Epoch AI's records).
const NAMES:Record<string,string>={anthropic:"Anthropic",openai:"OpenAI",tencent:"Tencent","z-ai":"Z.ai",xiaomi:"Xiaomi",minimax:"MiniMax",deepseek:"DeepSeek",
  other:"Other labs, and models outside the week's top 9",us:"US labs",china:"Chinese labs"};
const REGION_OTHER="Elsewhere, and models outside the week's top 9";
// Validated with the dataviz palette check (stack order as listed; light on white, dark on the Terminal look's charcoal).
const LIGHT:Record<string,string>={anthropic:"#d4744f",openai:"#10a37f",tencent:"#2a78d6","z-ai":"#e87ba4",xiaomi:"#eda100",minimax:"#6250d6",deepseek:"#e34948",us:"#2a78d6",china:"#e34948",other:"#b4b0a8"};
const DARK:Record<string,string>={...LIGHT,tencent:"#3987e5","z-ai":"#d55181",xiaomi:"#c98500",minimax:"#9085e9",deepseek:"#e66767",us:"#3987e5",china:"#e66767",other:"#4a4845"};
const SPLITS:Record<string,Split>={"By lab":"lab","By region":"region"};
const compact=(n:number)=>new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n);
const amount=(v:number,unit:string)=>unit==="tokens"?tokens(v):compact(v);
const modelName=(slug:string)=>{const m=slug.split("/").slice(1).join("/").match(/^(.*?)(?:-(\d{8}))?$/);return {name:m?.[1]??slug,date:m?.[2]?`${m[2].slice(0,4)}-${m[2].slice(4,6)}-${m[2].slice(6)}`:null};};

export function DemandPage({data}:{data:PulseData}){
  const {data:tracker}=useTracker(),[terminal]=useTerminal();
  const today=newYorkDay(new Date(data.now)),total=data.series[OR_TOTAL];
  const ws=weekPoints(total,today),t=trend(ws),reported=tracker?reportedUsage(tracker.datasets.econ_companies):[];
  if(!total)return <div className="note">OpenRouter&apos;s token volumes aren&apos;t stored yet. Use Refresh data above to fetch them.</div>;
  const snapshot=total.meta?.snapshot as Snapshot|undefined,apps=total.meta?.apps as Record<"day"|"week"|"month",AppRow[]>|undefined;
  const labs=Object.fromEntries(Object.values(data.series).filter(s=>s.id.startsWith("openrouter:lab:")).map(s=>[s.id.slice("openrouter:lab:".length),s]));
  const chatgpt=reported.find(r=>r.company==="OpenAI"&&r.metric==="Weekly active users"&&r.definition==="ChatGPT");
  const rose=reported.filter(r=>r.change!=null),up=rose.filter(r=>r.change!>0).length,regions=regionShares(snapshot);
  const colors=terminal?DARK:LIGHT,S=data.series;
  const cUse=shift(S[censusId("use")]),rAll=shift(S[RAMP_ADOPTION]),anth=shift(S[rampVendorId("Anthropic")]),oai=shift(S[rampVendorId("OpenAI")]),share=shift(S[RAMP_SHARE]);
  const period=S[censusId("use")]?.meta?.latest as Period|undefined,since=(x:NonNullable<typeof cUse>)=>x.yearAgo?"on a year":`since ${monthName(x.base.date)}`;
  return <>
    <div className="metrics four">
      <Metric label="OpenRouter tokens, last full week" value={tokens(t.lastFull?.value)} note={t.lastFull?`Week of ${dayName(t.lastFull.date)}${t.current?`; this week so far ${tokens(t.current.value)}`:""}`:"—"}/>
      <Metric label="Last 4 weeks vs the 4 before" value={signed(t.growth4)} valueTone={tone(t.growth4)} note={t.avg4!=null?`${t.verdict}: ${tokens(t.avg4)} a week on average`:"Needs eight complete weeks"}/>
      <Metric label={t.year&&t.year.weeks>=52?"Over a year":`Over ${t.year?.weeks??0} weeks`} value={t.year?`${t.year.multiple.toFixed(1)}×`:"—"} note={t.year?`Against the week of ${dayName(t.year.from)}; 13 weeks: ${signed(t.quarter?.change)}`:"—"}/>
      <Metric label="ChatGPT weekly users" value={chatgpt?compact(chatgpt.latest.value):"—"} note={chatgpt?`${dayName(chatgpt.latest.date)}${chatgpt.previous?`; ${signed(chatgpt.change,0)} since ${monthName(chatgpt.previous.date)}`:""}`:"From Epoch AI's usage records"}/>
    </div>
    {(cUse||rAll)&&<div className="metrics four">
      <Metric label="Businesses using AI (Census)" value={cUse?`${cUse.latest.value.toFixed(1)}%`:"—"} valueTone={tone(cUse?.pp)} note={cUse?`${period?.referenceTo?`Two weeks to ${dayName(period.referenceTo)}`:dayName(cUse.latest.date)}; ${pp(cUse.pp)} ${since(cUse)}`:"From the Census Bureau's BTOS"}/>
      <Metric label="Paying for AI (Ramp)" value={rAll?`${rAll.latest.value.toFixed(1)}%`:"—"} valueTone={tone(rAll?.pp)} note={rAll?`${monthName(rAll.latest.date)}; ${pp(rAll.pp)} ${since(rAll)}`:"From Ramp's AI Index"}/>
      <Metric label="Paying for Anthropic · OpenAI" value={anth&&oai?`${anth.latest.value.toFixed(1)}% · ${oai.latest.value.toFixed(1)}%`:"—"} note={anth&&oai?`Ramp, ${monthName(anth.latest.date)}; ${pp(anth.pp)} and ${pp(oai.pp)} ${since(anth)}`:"—"}/>
      <Metric label="AI's share of business spend" value={share?`${share.latest.value.toFixed(1)}%`:"—"} valueTone={tone(share?.pp)} note={share?`Ramp card and bill spend, ${monthName(share.latest.date)}; ${pp(share.pp)} ${since(share)}`:"—"}/>
    </div>}
    {t.verdict&&<p className="takeaway">Usage on OpenRouter is <strong>{t.verdict.toLowerCase()}</strong>: the last four complete weeks averaged {tokens(t.avg4)} tokens a week, {signed(t.growth4)} on the four before{t.year?`, and the latest week is ${t.year.multiple.toFixed(1)}× the week of ${dayName(t.year.from)}`:""}.{cUse&&rAll?` Business adoption is ${cUse.pp>0&&rAll.pp>0?"rising too":cUse.pp<0&&rAll.pp<0?"falling":"mixed"}: ${cUse.latest.value.toFixed(1)}% of US businesses used AI in the latest two weeks (Census), ${pp(cUse.pp)} ${since(cUse)}, and ${rAll.latest.value.toFixed(1)}% of businesses on Ramp pay for it, ${pp(rAll.pp)} ${since(rAll)}.`:""}{rose.length?` Of the ${rose.length} usage figures the companies have reported more than once, ${up} rose at the latest report.`:""}</p>}
    <WeeklyBox ws={ws} labs={labs} colors={colors}/>
    <AdoptionBox series={S} terminal={terminal}/>
    <div className="demand-pair">
      <VendorBox series={S} terminal={terminal}/>
      <SectorBox rows={sectorRows(S,BTOS_SECTORS)}/>
    </div>
    <div className="demand-pair">
      <LabsBox snapshot={snapshot} regions={regions}/>
      <ModelsBox snapshot={snapshot}/>
    </div>
    <AppsBox apps={apps}/>
    <ReportedBox rows={reported}/>
    <RankingsBox fetched={data.sources.find(x=>x.id==="charts")?.fetchedAt??null} terminal={terminal}/>
    <RadarBox series={S} setup={data.sources.find(x=>x.id==="radar")?.setup??null} terminal={terminal}/>
    <MilestonesBox rows={SEED.milestones} updated={SEED.updated}/>
    <Box title="How it works">
      <div className="box-body methodology-text">
        <p><b>OpenRouter.</b> A router that developers and coding agents send model calls through, one API for hundreds of models. Its rankings page counts every token it routes (prompt plus completion); AI Pulse reads the same figures once a day: the weekly tokens of each week&apos;s top 9 models over the past year, every model over the trailing seven days, and the top apps. The history is kept, so it grows past the year the page shows. The week in progress fills in day by day, so every comparison uses complete weeks only.</p>
        <p><b>What it covers.</b> OpenRouter is one window on demand, not the market: it leans to developers, agents and cheaper open models (which is why Chinese labs loom large), and it sees none of ChatGPT, Claude.ai, Gemini or the labs&apos; direct API traffic. Read it for direction and mix, not for totals.</p>
        <p><b>By lab and region.</b> The weekly chart names only each week&apos;s top 9 models, so the rest of each week (about a third of tokens) sits in the grey band; the trailing-week tables count every model. Labs are grouped by the model&apos;s maker and where it is based.</p>
        <p><b>Businesses using AI (Census).</b> The Census Bureau&apos;s Business Trends and Outlook Survey asks a sample of US businesses every two weeks whether they used AI in producing goods or services in the past two weeks, and whether they expect to in the next six months; AI Pulse reads its national and sector workbooks when a new period is posted (every other Thursday). The question was reworded in November 2025 (it now says &quot;Super Intelligence or SI, formerly AI&quot;), and the workbooks carry the new wording only, so the series starts then. Each point is dated by the end of its two-week collection.</p>
        <p><b>Businesses paying for AI (Ramp).</b> Ramp&apos;s AI Index counts the share of the 85,000-plus US businesses on its cards and bill pay with a paid AI subscription or API bill each month, overall, by vendor and by size, with AI&apos;s share of all their spend. It runs well above the Census share because it counts any paid tool at firms that use a modern spend platform, a group that skews toward tech-forward companies. AI Pulse reads the data the page charts, once each weekday.</p>
        <p><b>AI crawlers (Cloudflare Radar).</b> Cloudflare serves a large share of the web and labels the AI crawlers that reach those sites (GPTBot, ClaudeBot, Meta&apos;s and Google&apos;s and others) and why they crawl: to train models, to build search indexes, or for a user action, an assistant fetching a page because a person asked. Radar publishes trends, not counts. The generative AI ranking orders services by how many people look them up through Cloudflare&apos;s 1.1.1.1 resolver. Read once a day with your own Cloudflare token, the last 52 weeks each time.</p>
        <p><b>What the companies report.</b> Epoch AI collects the usage figures labs disclose (weekly or monthly active users, tokens and messages a day), each with its source. They are irregular and not like for like, so each is compared only with its own previous figure.</p>
        <p><b>AI milestones.</b> A hand-kept list of major developments: what AI systems have done (capability and science results), and what studies find it does to productivity, cost, adoption and jobs. Each entry was read against its primary source (the paper, the journal, the working paper, the official body or the company&apos;s own announcement, never a news story) and carries what was actually measured, with its number. Evidence says who stands behind the source: a journal&apos;s referees, the authors of a working paper or preprint, a third party that checked it (competition graders, an independent evaluator), or the company alone; randomized studies are marked. A result that was later replicated, disputed or withdrawn says so and links to who said it, and a claim experts are still checking is marked unconfirmed. Headline claims with no primary source are left out.</p>
      </div>
    </Box>
  </>;
}

function WeeklyBox({ws,labs,colors}:{ws:ReturnType<typeof weekPoints>;labs:Record<string,Series>;colors:Record<string,string>}){
  const [pick,setPick]=useState<keyof typeof SPLITS>("By lab"),split=SPLITS[pick];
  const rows=splitWeeks(ws,labs,split);
  const keys=split==="lab"?[...COLORED_LABS,"other"]:REGION_KEYS,present=keys.filter(k=>rows.some(r=>typeof r[k]==="number"&&r[k]>0));
  const lines:LineSpec[]=present.map(k=>({key:k,name:split==="region"&&k==="other"?REGION_OTHER:NAMES[k],color:colors[k]}));
  return <Box title="Tokens per week on OpenRouter" note="Complete weeks, by the lab or region of each week's top 9 models" action={<Segmented options={Object.keys(SPLITS) as (keyof typeof SPLITS)[]} value={pick} onChange={setPick} label="Split"/>}>
    <div className="box-body"><ChartKey lines={lines}/><div className="chart-frame" style={{height:300}}><ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{top:6,right:12,left:0,bottom:0}} barCategoryGap={1}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
        <XAxis dataKey="date" tickFormatter={d=>monthName(String(d))} minTickGap={40} {...axis}/>
        <YAxis width={44} tickFormatter={v=>tokens(Number(v),0)} {...axis}/>
        <Tooltip cursor={{fill:"var(--hover)"}} labelFormatter={d=>{const r=rows.find(x=>x.date===d);const sum=present.reduce((a,k)=>a+(Number(r?.[k])||0),0);return `Week of ${dayName(String(d))}: ${tokens(sum)}`;}}
          formatter={(v,name)=>[tokens(Number(v)),lines.find(l=>l.key===name)?.name??String(name)]} {...tip}/>
        {lines.map(l=><Bar key={l.key} dataKey={l.key} stackId="t" fill={l.color} stroke="var(--bg)" strokeWidth={1} isAnimationActive={false}/>)}
      </BarChart></ResponsiveContainer></div></div>
    <p className="box-foot">Prompt plus completion tokens routed through OpenRouter each week (Monday to Sunday). Grey is everything outside the named labs, including the models outside each week&apos;s top 9, which OpenRouter&apos;s chart does not name.</p>
  </Box>;
}

function LabsBox({snapshot,regions}:{snapshot:Snapshot|undefined;regions:ReturnType<typeof regionShares>}){
  if(!snapshot)return <Box title="Who is served"><Note>The trailing week&apos;s model list arrives with the next refresh.</Note></Box>;
  const shown=snapshot.labs.slice(0,12),rest=snapshot.labs.slice(12).reduce((a,l)=>a+l.tokens,0),max=shown[0]?.tokens??1;
  return <Box title="Who is served" note={`Every model, the 7 days to ${dayName(snapshot.day)}`}>
    <div className="box-body">
      <p className="demand-regions">{regions.filter(r=>r.share>=0.005).map(r=><span key={r.region}><strong>{(r.share*100).toFixed(0)}%</strong> {r.region==="Other"?"elsewhere":r.region==="US"?"US labs":r.region==="China"?"Chinese labs":"European labs"}</span>)}</p>
      <table className="tbl"><thead><tr><th>Lab</th><th>Based</th><th className="number">Tokens</th><th className="number">Share</th><th className="share-col"></th></tr></thead><tbody>
        {shown.map(l=><tr key={l.id}><td>{l.name}</td><td className="muted">{l.region}</td><td className="number">{tokens(l.tokens)}</td><td className="number">{(l.tokens/snapshot.total*100).toFixed(1)}%</td>
          <td className="share-col"><i className="share-bar" style={{width:`${l.tokens/max*100}%`}}/></td></tr>)}
        {rest>0&&<tr><td className="muted">{snapshot.labs.length-12} others</td><td/><td className="number">{tokens(rest)}</td><td className="number">{(rest/snapshot.total*100).toFixed(1)}%</td><td/></tr>}
      </tbody><tfoot><tr className="total-row"><td>All {snapshot.models} models</td><td/><td className="number">{tokens(snapshot.total)}</td><td className="number">100%</td><td/></tr></tfoot></table>
    </div>
  </Box>;
}

function ModelsBox({snapshot}:{snapshot:Snapshot|undefined}){
  if(!snapshot)return null;
  const cols:Column<ModelRow>[]=[{key:"slug",label:"Model",value:r=>r.slug},{key:"lab",label:"Lab",value:r=>r.lab},{key:"tokens",label:"Tokens",num:true,value:r=>r.tokens},{key:"change",label:"vs prior week",num:true,value:r=>r.change}];
  return <Box title="Top models" note={`The 7 days to ${dayName(snapshot.day)}`}>
    <div className="table-wrap"><SortTable rows={snapshot.top} columns={cols} rowKey={r=>r.slug} initial={{key:"tokens",dir:"desc"}} row={r=>{const m=modelName(r.slug);return <tr>
      <td>{m.name}{m.date&&<span className="muted small-text"> {dayName(m.date)}</span>}</td><td className="muted">{r.lab}</td><td className="number">{tokens(r.tokens)}</td>
      <td className={`number ${tone(r.change)}`}>{signed(r.change,0)}</td></tr>;}}/></div>
    <p className="box-foot">Dated versions of the same model count separately, as OpenRouter lists them.</p>
  </Box>;
}

const PERIODS={Day:"day",Week:"week",Month:"month"} as const;
function AppsBox({apps}:{apps:Record<"day"|"week"|"month",AppRow[]>|undefined}){
  const [pick,setPick]=useState<keyof typeof PERIODS>("Week");
  if(!apps)return null;
  const rows=apps[PERIODS[pick]],cols:Column<AppRow>[]=[{key:"rank",label:"#",num:true,value:r=>r.rank},{key:"title",label:"App",value:r=>r.title},{key:"categories",label:"Kind"},
    {key:"tokens",label:"Tokens",num:true,value:r=>r.tokens},{key:"requests",label:"Requests",num:true,value:r=>r.requests}];
  return <Box title="Top apps on OpenRouter" note="The apps sending the most tokens: coding agents lead" action={<Segmented options={Object.keys(PERIODS) as (keyof typeof PERIODS)[]} value={pick} onChange={setPick} label="Period"/>}>
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>`${r.rank}-${r.title}`} initial={{key:"rank",dir:"asc"}} row={r=><tr>
      <td className="number muted">{r.rank}</td><td>{r.url?<a href={r.url} target="_blank" rel="noreferrer">{r.title}</a>:r.title}</td><td className="muted">{r.categories.join(", ").replace(/-/g," ")||"—"}</td>
      <td className="number">{tokens(r.tokens)}</td><td className="number">{compact(r.requests)}</td></tr>}/></div>
    <p className="box-foot">Apps that identify themselves to OpenRouter; the past day, 7 days or 30 days. <a href={OPENROUTER.page} target="_blank" rel="noreferrer">OpenRouter rankings</a>.</p>
  </Box>;
}

function ReportedBox({rows}:{rows:Reported[]}){
  const charted=rows.filter(r=>r.points.length>=3),[pick,setPick]=useState<string|null>(null);
  const shown=charted.find(r=>r.key===pick)??charted.find(r=>r.company==="OpenAI"&&r.metric==="Weekly active users")??charted[0];
  const label=(r:Reported)=>`${r.definition==="All products"||r.definition==="Full company"?r.company:r.definition} · ${r.metric.toLowerCase()}`;
  const cols:Column<Reported>[]=[{key:"company",label:"Company",value:r=>r.company},{key:"definition",label:"Product"},{key:"metric",label:"Measure",value:r=>r.metric},
    {key:"latest",label:"Latest",num:true,value:r=>r.latest.value},{key:"date",label:"As of",value:r=>r.latest.date},{key:"change",label:"vs previous",num:true,value:r=>r.change}];
  if(!rows.length)return <Box title="What the companies report"><Note>Epoch AI&apos;s usage records arrive with the next Epoch refresh (AI economy page).</Note></Box>;
  const ts=(d:string)=>Date.parse(d+"T00:00:00Z");
  return <Box title="What the companies report" note="Users, tokens and messages the labs disclose (Epoch AI's records)">
    {shown&&<div className="box-body">
      <label className="inline-field">Chart<select value={shown.key} onChange={e=>setPick(e.target.value)}>{charted.map(r=><option key={r.key} value={r.key}>{label(r)}</option>)}</select></label>
      <div className="chart-frame" style={{height:220}}><ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={shown.points.map(p=>({t:ts(p.date),v:p.value}))} margin={{top:6,right:12,left:0,bottom:0}}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]} tickFormatter={v=>monthName(new Date(Number(v)).toISOString())} minTickGap={50} {...axis}/>
          <YAxis width={44} tickFormatter={v=>amount(Number(v),shown.unit)} domain={[0,"auto"]} {...axis}/>
          <Tooltip labelFormatter={v=>dayName(new Date(Number(v)).toISOString())} formatter={v=>[amount(Number(v),shown.unit),label(shown)]} {...tip}/>
          <Line dataKey="v" stroke="var(--chart-line)" strokeWidth={2} dot={{r:4,fill:"var(--chart-line)",stroke:"var(--bg)",strokeWidth:2}} isAnimationActive={false}/>
        </ComposedChart></ResponsiveContainer></div>
    </div>}
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.key} initial={{key:"date",dir:"desc"}} row={r=><tr>
      <td>{r.company}</td><td className="muted">{r.definition}</td><td>{r.metric}</td><td className="number"><a href={r.latest.url} target="_blank" rel="noreferrer">{amount(r.latest.value,r.unit)}</a></td>
      <td className="nowrap">{dayName(r.latest.date)}</td><td className={`number ${tone(r.change)}`}>{r.previous?<>{signed(r.change,0)} <span className="muted small-text">since {monthName(r.previous.date)}</span></>:"—"}</td></tr>}/></div>
    <p className="box-foot">Each figure links to its source. Companies define users and tokens differently and report irregularly, so compare a row only with its own history.</p>
  </Box>;
}

// Lines on a time axis, for series dated irregularly (biweekly Census against monthly Ramp).
type TimeLine={key:string;name:string;color:string;dashed?:boolean;s:Series|undefined};
function TimeLines({lines,format,height=260}:{lines:TimeLine[];format:(v:number)=>string;height?:number}){
  const ts=(d:string)=>Date.parse(d+"T00:00:00Z"),by=new Map<number,Record<string,number>>();
  for(const l of lines)l.s?.dates.forEach((d,i)=>{const x=ts(d),r=by.get(x)??{t:x};r[l.key]=l.s!.values[i];by.set(x,r);});
  const rows=[...by.values()].sort((a,b)=>a.t-b.t),shown=lines.filter(l=>l.s?.dates.length);
  return <><ChartKey lines={shown.map(l=>({key:l.key,name:l.name,color:l.color,dashed:l.dashed}))}/><div className="chart-frame" style={{height}}><ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={rows} margin={{top:6,right:12,left:0,bottom:0}}>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
      <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]} tickFormatter={v=>monthName(new Date(Number(v)).toISOString())} minTickGap={50} {...axis}/>
      <YAxis width={40} tickFormatter={v=>format(Number(v))} domain={[0,"auto"]} {...axis}/>
      <Tooltip labelFormatter={v=>dayName(new Date(Number(v)).toISOString())} formatter={(v,name)=>[format(Number(v)),shown.find(l=>l.key===name)?.name??String(name)]} {...tip}/>
      {shown.map(l=><Line key={l.key} dataKey={l.key} stroke={l.color} strokeWidth={2} strokeDasharray={l.dashed?"5 3":undefined} dot={false} activeDot={{r:4}} connectNulls isAnimationActive={false}/>)}
    </ComposedChart></ResponsiveContainer></div></>;
}
const pctTick=(v:number)=>`${Math.round(v)}%`;

// Census against Ramp: two measures of business adoption on one axis (both a share of businesses), validated blue and pink.
function AdoptionBox({series,terminal}:{series:Record<string,Series>;terminal:boolean}){
  const blue=terminal?"#3987e5":"#2a78d6",pink=terminal?"#d55181":"#e87ba4";
  if(!series[censusId("use")]&&!series[RAMP_ADOPTION])return <Box title="Business adoption"><Note>The Census and Ramp figures arrive with the next refresh (Refresh data above).</Note></Box>;
  const sizes=["Large businesses","Medium-sized businesses","Small businesses"].map(n=>({n,s:series[rampSizeId(n)]})).filter(x=>x.s?.values.length);
  return <Box title="Business adoption" note="Share of US businesses: using AI (Census survey) and paying for AI (Ramp)">
    <div className="box-body"><TimeLines format={pctTick} lines={[
      {key:"use",name:"Used AI in the last two weeks (Census)",color:blue,s:series[censusId("use")]},
      {key:"expect",name:"Expect to within six months (Census)",color:blue,dashed:true,s:series[censusId("expect")]},
      {key:"ramp",name:"Paying for AI (Ramp)",color:pink,s:series[RAMP_ADOPTION]}]}/>
      {sizes.length>0&&<p className="small-text muted">By size, paying for AI (Ramp, {monthName(sizes[0].s!.dates.at(-1))}): {sizes.map(x=>`${x.n.replace(" businesses","").toLowerCase()} ${x.s!.values.at(-1)!.toFixed(1)}%`).join(", ")}.</p>}
    </div>
    <p className="box-foot">Not one measure: the Census asks a sample of all US businesses whether they used AI; Ramp counts businesses on its platform with a paid AI bill, a group that leans to tech-forward firms. Read each for its trend. <a href={BTOS.page} target="_blank" rel="noreferrer">Census BTOS</a> · <a href={RAMP.page} target="_blank" rel="noreferrer">Ramp AI Index</a>.</p>
  </Box>;
}

// Ramp by vendor, validated in this order (light and dark): Anthropic, OpenAI, Mistral, xAI, DeepSeek.
const VENDORS:{v:string;light:string;dark:string}[]=[{v:"Anthropic",light:"#d4744f",dark:"#d4744f"},{v:"OpenAI",light:"#10a37f",dark:"#10a37f"},
  {v:"Mistral AI",light:"#eda100",dark:"#c98500"},{v:"xAI",light:"#6250d6",dark:"#9085e9"},{v:"DeepSeek",light:"#e34948",dark:"#e66767"}];
function VendorBox({series,terminal}:{series:Record<string,Series>;terminal:boolean}){
  const lines=VENDORS.map(x=>({key:x.v,name:x.v,color:terminal?x.dark:x.light,s:series[rampVendorId(x.v)]}));
  if(!lines.some(l=>l.s))return null;
  const last=lines.filter(l=>l.s?.values.length).map(l=>({n:l.name,v:l.s!.values.at(-1)!})).sort((a,b)=>b.v-a.v);
  return <Box title="Paying for AI, by vendor" note="Share of US businesses on Ramp paying each vendor">
    <div className="box-body"><TimeLines format={pctTick} lines={lines}/>
      <p className="small-text muted">Latest: {last.map(x=>`${x.n} ${x.v.toFixed(1)}%`).join(", ")}. A business paying several vendors counts for each.</p></div>
  </Box>;
}

function SectorBox({rows}:{rows:SectorRow[]}){
  if(!rows.length)return null;
  const max=Math.max(...rows.map(r=>r.use)),first=rows.find(r=>r.since)?.since;
  const cols:Column<SectorRow>[]=[{key:"name",label:"Sector",value:r=>r.name},{key:"use",label:"Using AI",num:true,value:r=>r.use},{key:"expect",label:"Expect to",num:true,value:r=>r.expect},
    {key:"since",label:"Change",num:true,value:r=>r.since?.pp??null}];
  return <Box title="Using AI, by sector" note={`Census BTOS, latest two weeks; expect to: within six months; change${first?` since ${monthName(first.base.date)}`:""}, in points`}>
    <div className="table-wrap"><SortTable rows={rows} columns={cols} rowKey={r=>r.code} initial={{key:"use",dir:"desc"}} row={r=><tr>
      <td className="name wide">{r.name}</td><td className="number nowrap"><span className="inline-bar" style={{width:`${r.use/max*24}px`}}/>{r.use.toFixed(1)}%</td>
      <td className="number">{r.expect==null?"—":`${r.expect.toFixed(1)}%`}</td><td className={`number ${tone(r.since?.pp)}`}>{r.since?pp(r.since.pp):"—"}</td></tr>}/></div>
  </Box>;
}

// Cloudflare Radar: AI crawler traffic, why the crawlers come, each crawler's share and generative AI services' popularity
// rank. Only series from the latest read are shown (a crawler that left the top eight keeps its old series in the database).
const PURPOSES=[{match:/train/i,light:"#2a78d6",dark:"#3987e5"},{match:/search/i,light:"#eb6834",dark:"#d95926"},{match:/user/i,light:"#1baf7a",dark:"#199e70"}];
function RadarBox({series,setup,terminal}:{series:Record<string,Series>;setup:string|null;terminal:boolean}){
  const total=series[RADAR_TOTAL];
  if(!total)return <Box title="AI crawlers and assistants" note="Cloudflare Radar"><Note>{setup??"Cloudflare Radar's figures arrive with the next refresh."}</Note></Box>;
  const fresh=(prefix:string)=>Object.values(series).filter(s=>s.id.startsWith(prefix)&&s.fetchedAt===total.fetchedAt&&s.values.length);
  const purposes=fresh("radar:purpose:"),agents=fresh("radar:agent:"),ranks=fresh("radar:rank:");
  const purposeLines:TimeLine[]=purposes.map(s=>{const name=String(s.meta?.purpose??s.id),c=PURPOSES.find(p=>p.match.test(name));return {key:s.id,name,color:c?(terminal?c.dark:c.light):"var(--faint)",s};});
  const back=(s:Series,weeks:number)=>{const t=Date.parse(s.dates.at(-1)!)-weeks*7*864e5;let j=-1;s.dates.forEach((d,i)=>{if(Date.parse(d)<=t)j=i;});return j<0?null:s.values[j];};
  const agentRows=agents.map(s=>({name:String(s.meta?.agent??s.id),now:s.values.at(-1)!,before:back(s,12)})).sort((a,b)=>b.now-a.now);
  const rankRows=ranks.map(s=>({name:String(s.meta?.service??s.id),now:s.values.at(-1)!,first:s.values[0],from:s.dates[0]})).sort((a,b)=>a.now-b.now);
  return <Box title="AI crawlers and assistants" note={`Cloudflare Radar, the 52 weeks to ${dayName(total.dates.at(-1))}`}>
    <div className="box-body">
      <div className="demand-pair">
        <div><h3>AI crawler traffic (index)</h3><TimeLines height={200} format={v=>v.toFixed(0)} lines={[{key:"total",name:"All AI crawlers",color:"var(--chart-line)",s:total}]}/></div>
        <div><h3>Why they crawl (% of AI-bot requests)</h3><TimeLines height={200} format={v=>`${v.toFixed(0)}%`} lines={purposeLines}/></div>
      </div>
      <div className="demand-pair">
        <table className="tbl"><thead><tr><th>Crawler</th><th className="number">Share now</th><th className="number">12 weeks before</th></tr></thead><tbody>
          {agentRows.map(r=><tr key={r.name}><td>{r.name}</td><td className="number">{r.now.toFixed(1)}%</td><td className="number">{r.before==null?"—":`${r.before.toFixed(1)}%`}</td></tr>)}</tbody></table>
        <table className="tbl"><thead><tr><th>Generative AI service</th><th className="number">Rank now</th><th className="number">{rankRows[0]?`Rank ${monthName(rankRows[0].from)}`:"Rank before"}</th></tr></thead><tbody>
          {rankRows.map(r=><tr key={r.name}><td>{r.name}</td><td className="number">{r.now}</td><td className="number">{r.first}</td></tr>)}</tbody></table>
      </div>
    </div>
    <p className="box-foot">Radar normalizes its series, so the traffic line shows the trend, not a count. &quot;User action&quot; is an assistant fetching a page because someone asked it to: the closest Radar gets to people using AI assistants. Ranks come from DNS lookups through 1.1.1.1, among the services Radar classes as generative AI. <a href="https://radar.cloudflare.com/ai-insights" target="_blank" rel="noreferrer">Radar AI insights</a>.</p>
  </Box>;
}

// AI milestones: a lane per kind on a time axis (fill shows how strong the evidence is; a slash, that it was disputed,
// withdrawn or is unconfirmed), then the list, filtered by kind, domain, evidence and words. A dot picks its row.
const STATUS_TAGS:Record<Milestone["status"],{label:string;cls:string}|null>={standing:null,replicated:{label:"Replicated",cls:"tag"},
  disputed:{label:"Disputed",cls:"tag tag-warn"},withdrawn:{label:"Withdrawn",cls:"tag tag-warn"},unconfirmed:{label:"Unconfirmed",cls:"tag tag-warn"}};
const contested=(m:Milestone)=>m.status==="disputed"||m.status==="withdrawn"||m.status==="unconfirmed";
const year=(d:string|null)=>d?d.slice(0,4):"—";
const KEY=[{label:"peer-reviewed",m:{evidence:"peer-reviewed",status:"standing"}},{label:"preprint or independently checked",m:{evidence:"preprint",status:"standing"}},
  {label:"company claim",m:{evidence:"company",status:"standing"}},{label:"disputed, withdrawn or unconfirmed",m:{evidence:"company",status:"disputed"}}] as {label:string;m:Milestone}[];
function MilestoneDot({cx,cy,m,picked}:{cx:number;cy:number;m:Milestone;picked:boolean}){
  const c="var(--chart-line)",r=5;
  return <g style={{cursor:"pointer"}}>
    {picked&&<circle cx={cx} cy={cy} r={r+3.5} fill="none" stroke="var(--ink)" strokeWidth={1.5}/>}
    <circle cx={cx} cy={cy} r={r} fill={m.evidence==="peer-reviewed"?c:"var(--bg)"} stroke={m.evidence==="peer-reviewed"?"var(--bg)":c} strokeWidth={m.evidence==="peer-reviewed"?1:1.5}/>
    {(m.evidence==="preprint"||m.evidence==="independent")&&<path d={`M${cx},${cy-r}A${r},${r} 0 0 0 ${cx},${cy+r}Z`} fill={c}/>}
    {contested(m)&&<line x1={cx-r-1.5} y1={cy+r+1.5} x2={cx+r+1.5} y2={cy-r-1.5} stroke="var(--warn)" strokeWidth={2}/>}
  </g>;
}

function MilestonesBox({rows,updated}:{rows:Milestone[];updated:string}){
  const [f,setF]=useState<MilestoneFilter>(ALL_MILESTONES),[picked,setPicked]=useState<string|null>(null);
  useEffect(()=>{if(picked)document.getElementById(`milestone-${picked}`)?.scrollIntoView({block:"nearest",behavior:"smooth"});},[picked]);
  if(!rows.length)return null;
  const shown=filterMilestones(rows,f),all=milestoneSummary(rows),points=timelinePoints(shown);
  const kindOptions=["All",...KINDS.map(k=>KIND_NAMES[k])] as const,kindName=f.kind==="all"?"All":KIND_NAMES[f.kind];
  const domains=countBy(filterMilestones(rows,{...f,domain:"all"}),"domain");
  const t0=Date.UTC(Number(year(all.first)),0,1),t1=Date.UTC(Number(year(all.last))+1,0,1),ticks:number[]=[];
  for(let t=t0;t<=t1;t=Date.UTC(new Date(t).getUTCFullYear()+1,0,1))ticks.push(t);
  const cols:Column<Milestone>[]=[{key:"date",label:"Date",value:m=>m.date},{key:"headline",label:"Development",value:m=>m.headline},
    {key:"kind",label:"Kind",title:"Kind, and the domain below it",value:m=>KIND_NAMES[m.kind]},{key:"who",label:"Who",value:m=>m.who},{key:"figure",label:"Figure"},
    {key:"evidence",label:"Evidence",title:"Strongest first: peer-reviewed, independently checked, preprint, company claim; randomized half a step up; withdrawn last",value:m=>5-strength(m).rank},
    {key:"source",label:"Source",value:m=>m.source.venue}];
  const set=(x:Partial<MilestoneFilter>)=>{setF({...f,...x});setPicked(null);};
  return <Box title="AI milestones" note={`${all.count} developments, ${year(all.first)}–${year(all.last)}, each read from its primary source`}>
    <div className="box-body">
      <div className="milestone-filters">
        <Segmented options={kindOptions} value={kindName} onChange={v=>set({kind:KINDS.find(k=>KIND_NAMES[k]===v)??"all"})} label="Kind"/>
        <label className="inline-field small-text">Domain<select value={f.domain} onChange={e=>set({domain:e.target.value as MilestoneFilter["domain"]})}>
          <option value="all">All domains</option>{domains.map(d=><option key={d.value} value={d.value}>{d.value} ({d.count})</option>)}</select></label>
        <label className="inline-field small-text">Evidence<select value={f.evidence} onChange={e=>set({evidence:e.target.value as EvidencePick})}>
          {(Object.keys(EVIDENCE_PICKS) as EvidencePick[]).map(k=><option key={k} value={k}>{EVIDENCE_PICKS[k]}</option>)}</select></label>
        <input type="search" className="milestone-search" placeholder="Search" aria-label="Search the milestones" value={f.q} onChange={e=>set({q:e.target.value})}/>
        {shown.length<rows.length&&<span className="small-text muted">{shown.length} of {rows.length} <button type="button" className="link" onClick={()=>set(ALL_MILESTONES)}>Show all</button></span>}
      </div>
      <p className="small-text muted milestone-key">{KEY.map(k=><span key={k.label}><svg width="16" height="16" aria-hidden="true"><MilestoneDot cx={8} cy={8} m={k.m} picked={false}/></svg>{k.label}</span>)}
        <span>{all.reviewed} peer-reviewed, {all.randomized} randomized, {all.claims} company claims, {all.contested} contested · click a dot for its row</span></p>
      {points.length>0&&<div className="chart-frame" style={{height:230}}><ResponsiveContainer width="100%" height="100%"><ScatterChart margin={{top:8,right:16,left:0,bottom:0}}>
        <CartesianGrid stroke="var(--chart-grid)"/>
        <XAxis type="number" dataKey="t" scale="time" domain={[t0,t1]} ticks={ticks} tickFormatter={v=>String(new Date(Number(v)).getUTCFullYear())} {...axis}/>
        <YAxis type="number" dataKey="y" domain={[-0.5,KINDS.length-0.5]} ticks={KINDS.map((_,i)=>i)} reversed interval={0} width={78} tickFormatter={v=>KIND_NAMES[KINDS[Number(v)]]??""} {...axis}/>
        <Tooltip cursor={false} content={({active,payload})=>{
          const p=active?(payload?.[0]?.payload as TimelinePoint|undefined):undefined;if(!p)return null;const m=p.m;
          return <div style={{border:"1px solid var(--rule)",background:"var(--bg)",padding:"4px 7px",fontSize:11,maxWidth:320,whiteSpace:"normal"}}>
            <div className="muted">{dayName(m.date)} · {KIND_NAMES[m.kind]} · {m.domain}</div>
            <div style={{fontWeight:700}}>{m.headline}</div>
            <div>{m.who}{m.figure?` · ${m.figure}`:""}</div>
            <div className="muted">{strength(m).label}{m.randomized?", randomized":""}{STATUS_TAGS[m.status]?` · ${STATUS_TAGS[m.status]!.label.toLowerCase()}`:""}</div>
          </div>;
        }}/>
        <Scatter data={points} isAnimationActive={false} shape={(props:unknown)=>{const {cx,cy,payload}=props as {cx:number;cy:number;payload:TimelinePoint};
          return <g onClick={()=>setPicked(payload.m.id)}><MilestoneDot cx={cx} cy={cy} m={payload.m} picked={payload.m.id===picked}/></g>;}}/>
      </ScatterChart></ResponsiveContainer></div>}
    </div>
    <div className="table-wrap milestone-scroll"><SortTable className="tbl milestone-table" rows={shown} columns={cols} rowKey={m=>m.id} initial={{key:"date",dir:"desc"}} row={m=>{const tag=STATUS_TAGS[m.status];return <tr id={`milestone-${m.id}`} className={m.id===picked?"milestone-picked":undefined}>
      <td className="nowrap">{dayName(m.date)}</td>
      <td className="milestone-what"><span className="milestone-head">{m.headline}</span><span className="muted small-text">{m.measured}</span>
        {tag&&<span className="small-text">{tag.label}: {m.statusNote} <a href={m.statusUrl!} target="_blank" rel="noreferrer">Source</a></span>}</td>
      <td className="nowrap">{KIND_NAMES[m.kind]}<span className="muted small-text milestone-domain">{m.domain}</span></td><td className="milestone-who">{m.who}</td><td className="nowrap">{m.figure||"—"}</td>
      <td className="nowrap">{strength(m).label}{m.randomized&&<span className="tag">Randomized</span>}{tag&&<span className={tag.cls}>{tag.label}</span>}</td>
      <td className="milestone-who"><a href={m.source.url} target="_blank" rel="noreferrer" title={m.source.title}>{m.source.venue}</a></td></tr>;}}/></div>
    <p className="box-foot">Dated by when the linked source was published. A company claim is the company&apos;s own account, unchecked by anyone else; a preprint has not yet been through peer review. Disputes, replications and withdrawals link to who made them. Kept by hand and checked against each source on entry; last updated {dayName(updated)}.</p>
  </Box>;
}
