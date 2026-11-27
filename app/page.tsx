"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Box } from "@/components/dashboard";
import { PulsePage } from "@/components/pulse";
import { EmploymentPage } from "@/components/employment";
import { CapexPage } from "@/components/capex";
import { SupplyPage } from "@/components/supply";
import { MarketsPage } from "@/components/markets";
import { LabsPage } from "@/components/labs";
import { MacroPage } from "@/components/macro";
import { DocsPage } from "@/components/docs";
import { EconomyTab, TrackerPage } from "@/components/tracker";
import { NationalPage } from "@/components/national";
import { DemandPage } from "@/components/demand";
import { SourceList } from "@/components/sources";
import { HealthPage } from "@/components/health";
import { ScalingPage } from "@/components/scaling";
import { PowerPage } from "@/components/power";
import { useTerminal } from "@/hooks/use-terminal";
import { useLabsScan } from "@/hooks/use-labs";
import { useHealth } from "@/hooks/use-health";
import { useRowAnchor } from "@/hooks/use-changes";
import type { PulseData } from "@/lib/view";
import type { NewsView } from "@/lib/news-store";
import type { SourceId } from "@/lib/series";

type Tab="Pulse"|"Employment"|"Compute & capex"|"Supply chain"|"Compute tracker"|"US compute"|"Power"|"AI economy"|"Scaling laws"|"Demand"|"Markets"|"Frontier labs"|"Macro"|"Documentation"|"Health";
const tabs:Tab[]=["Pulse","Employment","Compute & capex","Supply chain","Compute tracker","US compute","Power","AI economy","Scaling laws","Demand","Markets","Frontier labs","Macro","Documentation","Health"];
const tabTitles:Record<Tab,string>={Pulse:"Today's Gauge of AI","Employment":"Jobs by Industry & Postings","Compute & capex":"Hyperscaler Capital Spending","Supply chain":"The AI Supply Chain","Compute tracker":"Anthropic & OpenAI Compute","US compute":"US AI Compute, Triangulated",Power:"Can the Grid Keep Up?","AI economy":"The AI Buildout, Measured","Scaling laws":"How AI's Scaling Trends Are Tracking",Demand:"Is AI Usage Growing?",Markets:"AI ETFs vs the S&P 500","Frontier labs":"Anthropic & OpenAI Revenue",Macro:"Markets & Macro Heat Map",Documentation:"What Every Number Means",Health:"Servers, Data & Backups"};
const slug=(t:Tab)=>t.toLowerCase().replace(/[^a-z]+/g,"-");
const PORTFOLIO_LAB="http://127.0.0.1:5173/";
async function api<T>(path:string,method="GET",body?:unknown):Promise<T>{
 const response=await fetch(path,{method,cache:"no-store",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const data=await response.json() as T & {error?:string};if(!response.ok)throw new Error(data.error||"The request failed.");return data;
}
// The open page lives in the address (#employment), so a reload or a bookmark keeps it.
function subscribeHash(onChange:()=>void){window.addEventListener("hashchange",onChange);return ()=>window.removeEventListener("hashchange",onChange);}
// #supply: the Supply chain page's address before it was renamed.
const tabFromHash=():Tab=>{const h=window.location.hash.split("/")[0];return h==="#supply"?"Supply chain":tabs.find(t=>`#${slug(t)}`===h)??"Pulse";};

export default function Home(){
 const tab=useSyncExternalStore(subscribeHash,tabFromHash,()=>"Pulse" as Tab),[terminal,setTerminal]=useTerminal();
 const [data,setData]=useState<PulseData|null>(null),[refreshing,setRefreshing]=useState<SourceId[]>([]),[error,setError]=useState("");
 const [news,setNews]=useState<NewsView|null>(null),[scanning,setScanning]=useState(false);
 const started=useRef(false);
 useLabsScan();
 useRowAnchor();
 const health=useHealth(tab==="Health");
 const navigate=(t:Tab)=>{window.location.hash=slug(t);};
 async function refresh(ids:SourceId[],force:boolean){
  setRefreshing(ids);setError("");
  try{const d=await api<PulseData&{failed:SourceId[]}>("/api/refresh","POST",{sources:ids,force});setData(d);
   if(d.failed.length)setError(`Could not refresh ${d.failed.map(id=>d.sources.find(s=>s.id===id)?.name??id).join(", ")}. The stored data is shown; see Data sources.`);}
  catch(e){setError(e instanceof Error?e.message:"The refresh failed.");}
  finally{setRefreshing([]);}
 }
 // The capex watch: force asks Google News about every company now (Scan now); otherwise the server scans only what is due.
 async function scan(force:boolean){
  if(force)setScanning(true);
  try{setNews(await api<NewsView>("/api/news","POST",{force}));}
  catch(e){if(force)setError(e instanceof Error?e.message:"The scan failed.");}
  finally{if(force)setScanning(false);}
 }
 // Stored data first; then, once per page load, the sources whose release time has passed since they were last fetched.
 useEffect(()=>{
  if(started.current)return;started.current=true;
  api<PulseData>("/api/data").then(d=>{setData(d);const due=d.sources.filter(s=>s.due&&!s.busy).map(s=>s.id);if(due.length)void refresh(due,false);})
   .catch(e=>setError(e instanceof Error?e.message:"Could not read the stored data."));
  api<NewsView>("/api/news").then(n=>{setNews(n);if(n.due.tickers.length)void scan(false);}).catch(()=>{});
 },[]);
 // While the page is open, ask once a minute whether a scan is due (every 5 minutes in an earnings window, else once each
 // weekday evening); the server decides, and the launcher asks the same even with no page open.
 useEffect(()=>{const id=setInterval(()=>void scan(false),60_000);return ()=>clearInterval(id);},[]);
 const configured=data?.sources.filter(s=>!s.setup).map(s=>s.id)??[];
 const empty=data!==null&&Object.keys(data.series).length===0;
 return <div className="page">
  <header className="masthead">
   <h1><button className="home" onClick={()=>navigate("Pulse")}>AI Pulse</button><span className="dash"> - </span><span>{tabTitles[tab]}</span></h1>
   <nav className="masthead-links" aria-label="Data actions">
    <button className="link" disabled={!data||refreshing.length>0} title="Fetch every source now, even if it is not due" onClick={()=>void refresh(configured,true)}>{refreshing.length?"Refreshing…":"Refresh data"}</button><span>|</span>
    <a className="link" href={PORTFOLIO_LAB} target="_blank" rel="noreferrer" title="Portfolio Lab, on this Mac (port 5173)">Portfolio Lab<ArrowUpRight size={12} style={{display:"inline",verticalAlign:-1}}/></a><span>|</span>
    <button className="link" aria-pressed={terminal} title="Switch every page between the default look and a Bloomberg Terminal–style one" onClick={()=>setTerminal(!terminal)}>{terminal?"Default view":"Terminal view"}</button>
   </nav>
  </header>
  <div className="layout">
   <aside className="side">
    <Box title="Pages" className="side-nav"><nav aria-label="Main navigation">{tabs.map(name=><button key={name} className={tab===name?"side-link active":"side-link"} aria-current={tab===name?"page":undefined} onClick={()=>navigate(name)}>{name}{name==="Health"&&!!health.data?.problems.length&&<span className={`nav-count ${health.data.level==="bad"?"failed":"pending"}`} title="Checks that need attention">{health.data.problems.length}</span>}</button>)}</nav></Box>
    {data&&<Box title="Data" className="side-ws"><SourceList sources={data.sources} extra={data.extra} refreshing={refreshing} compact/></Box>}
   </aside>
   <main>
    {error&&<div className="alert" role="alert"><span>{error}</span><button className="link" onClick={()=>setError("")}>Dismiss</button></div>}
    {refreshing.length>0&&<div className="inline-status" role="status"><RefreshCw size={13} className="spin"/>Fetching {refreshing.map(id=>data?.sources.find(s=>s.id===id)?.name??id).join(", ")}…{empty&&" The first download takes a few seconds."}</div>}
    {tab==="Macro"?<MacroPage/>
     :tab==="Health"?<HealthPage data={health.data} error={health.error}/>
     :tab==="Documentation"?<DocsPage/>
     :tab==="Compute tracker"?<TrackerPage/>
     :tab==="US compute"?<NationalPage/>
     :tab==="Power"?<PowerPage stamp={[data?.sources.find(s=>s.id==="eia")?.fetchedAt,data?.sources.find(s=>s.id==="queues")?.fetchedAt].join("|")}/>
     :tab==="AI economy"?<EconomyTab/>
     :tab==="Scaling laws"?<ScalingPage stamp={data?.sources.find(s=>s.id==="scaling")?.fetchedAt??null}/>
     :!data?<div className="loading">{error?"No data.":"Loading stored data…"}</div>
     :empty&&!refreshing.length?<div className="note">Nothing is stored yet. Use Refresh data above to fetch every source.</div>
     :tab==="Pulse"?<PulsePage data={data} news={news} refreshing={refreshing} onNavigate={t=>navigate(t as Tab)}/>
     :tab==="Employment"?<EmploymentPage data={data}/>
     :tab==="Compute & capex"?<CapexPage data={data} news={news} scanning={scanning} onScan={()=>void scan(true)}/>
     :tab==="Supply chain"?<SupplyPage data={data}/>
     :tab==="Frontier labs"?<LabsPage/>
     :tab==="Demand"?<DemandPage data={data}/>
     :<MarketsPage data={data}/>}
   </main>
  </div>
  <footer><span>Public data, stored locally on this Mac and refreshed once per release.</span><span>AI Pulse v0.1</span></footer>
 </div>;
}
