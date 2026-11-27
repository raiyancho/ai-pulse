import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { countedSites, summaryLines } from "../lib/tracker/calc";
import { EPOCH_FILES, parseCsv, untag } from "../lib/tracker/epoch";
import { newYorkDay } from "../lib/schedule";
import { DATASET_IDS, TRACKER_IDS, parseDatasets, type Site, type TrackerData } from "../lib/tracker/types";

// npm run tracker -- <command>: the compute tracker's daily research run talks to AI Pulse through this (the app must be
// running: the login server at 127.0.0.1:5174, or --url / AI_PULSE_URL for another).
//   export <dir>             every dataset as <dir>/<id>.json (the run edits the seven tracker ones), plus the summary
//   sites <dir>              Epoch AI's latest IT power for each site in <dir>/sites.json, and Epoch sites tied to either lab
//                            that the file lacks (the mechanical part of the sites rule)
//   check <dir>              the run's checks on the edited files, against what is stored; nothing is written
//   apply <dir> [--by TEXT]  writes the edited files after the same checks (a dataset sent unchanged is stamped "checked,
//                            no change"; --checked a,b stamps datasets not sent)
//   epoch [--force]          refreshes the AI economy datasets from Epoch AI when due (force: now)
//   revenue <file>           sends run-rate revenue finds (a JSON array; see lib/labs/findings.ts) to Frontier labs, where
//                            they triangulate like headlines, and prints what became of each
const args=process.argv.slice(2),[command,dir]=args;
const flag=(name:string)=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined;};
const BASE=(flag("--url")??process.env.AI_PULSE_URL??"http://127.0.0.1:5174").replace(/\/$/,"");

async function api<T>(method:"GET"|"POST",body?:unknown):Promise<{status:number;data:T}>{
  let r:Response;
  try{r=await fetch(`${BASE}/api/tracker`,{method,headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(180000)});}
  catch{throw new Error(`AI Pulse is not answering at ${BASE}. Start it (npm run server:start, or Launch AI Pulse.command) and try again.`);}
  const data=await r.json() as T&{error?:string};
  if(!r.ok&&r.status!==422)throw new Error(data.error??`AI Pulse returned HTTP ${r.status}.`);
  return {status:r.status,data};
}
function readDir(folder:string){
  const out:Record<string,unknown>={};
  for(const id of TRACKER_IDS){const f=path.join(folder,`${id}.json`);if(existsSync(f))out[id]=JSON.parse(readFileSync(f,"utf8"));}
  if(!Object.keys(out).length)throw new Error(`No tracker files (${TRACKER_IDS.join(", ")}.json) in ${folder}.`);
  return out;
}
const need=(x:string|undefined,what:string)=>{if(!x)throw new Error(`Usage: npm run tracker -- ${what}`);return x;};

async function main(){
  switch(command){
    case "export":{
      const folder=need(dir,"export <dir>"),{data}=await api<TrackerData>("GET");
      mkdirSync(folder,{recursive:true});
      for(const id of DATASET_IDS)writeFileSync(path.join(folder,`${id}.json`),JSON.stringify(data.datasets[id],null,1)+"\n");
      writeFileSync(path.join(folder,"_updated.json"),JSON.stringify({exportedAt:data.now,updated:data.updated,history:data.history},null,1)+"\n");
      writeFileSync(path.join(folder,"_revenue.json"),JSON.stringify(data.revenue,null,1)+"\n");
      console.log(`Exported ${DATASET_IDS.length} datasets to ${folder}. Last house update: ${data.updated.house?.at??"never"} (${data.updated.house?.by??"—"}).`);
      summaryLines(data.datasets,data.revenue).forEach(l=>console.log(l));
      for(const r of data.revenue)for(const b of ["gross","net"] as const){const f=r[b];console.log(`${r.lab} ${b} run-rate (Frontier labs): ${f?`$${f.value_b}B as of ${f.as_of} (${f.confidence}; ${f.source})${f.newer?`; newer ${f.newer.confidence}: $${f.newer.value_b}B as of ${f.newer.as_of}`:""}`:"not reported"}`);}
      break;
    }
    case "check":case "apply":{
      const folder=need(dir,`${command} <dir>`),datasets=readDir(folder),checked=flag("--checked")?.split(",").map(s=>s.trim()).filter(Boolean);
      const {data}=await api<{ok:boolean;problems:string[];changed:string[];checked:string[];summary:string[]}>("POST",{action:command,datasets,by:flag("--by"),checked});
      if(!data.ok){console.error(`Not ${command==="apply"?"applied":"sound"}: ${data.problems.length} problem(s).`);data.problems.forEach(p=>console.error(`- ${p}`));process.exitCode=1;return;}
      console.log(command==="apply"?`Applied. Changed: ${data.changed.join(", ")||"none"}. Checked, no change: ${data.checked.join(", ")||"none"}.`:`Checks pass. Would change: ${data.changed.join(", ")||"nothing"}.`);
      data.summary.forEach(l=>console.log(l));
      break;
    }
    case "epoch":{
      const {data}=await api<TrackerData&{ran:boolean;changed:string[]}>("POST",{action:"epoch",force:args.includes("--force")});
      if(!data.ran)console.log(`Epoch AI: not due (last fetched ${data.epoch.fetchedAt??"never"}; next check ${data.epoch.next}).`);
      else if(data.epoch.error){console.error(`Epoch AI refresh failed: ${data.epoch.error}`);process.exitCode=1;}
      else console.log(`Epoch AI refreshed. Changed: ${data.changed.join(", ")||"none"}.${data.epoch.warnings.length?` ${data.epoch.warnings.join(" ")}`:""}`);
      break;
    }
    case "revenue":{
      const file=need(dir,"revenue <file>"),findings=JSON.parse(readFileSync(file,"utf8"));
      const r=await fetch(`${BASE}/api/labs`,{method:"POST",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},body:JSON.stringify({action:"findings",findings}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
      if(!r)throw new Error(`AI Pulse is not answering at ${BASE}. Start it (npm run server:start) and try again.`);
      const data=await r.json() as {error?:string;results?:{url:string;value:number;outcome:string}[]};
      if(!r.ok||!data.results)throw new Error(data.error??`AI Pulse returned HTTP ${r.status}.`);
      data.results.forEach(x=>console.log(`$${x.value/1e9}B ${x.url}: ${x.outcome}`));
      break;
    }
    case "sites":{
      const folder=need(dir,"sites <dir>"),{data,problems}=parseDatasets({sites:JSON.parse(readFileSync(path.join(folder,"sites.json"),"utf8"))});
      if(problems.length)throw new Error(problems.join("\n"));
      await sitesReport(data.sites!);
      break;
    }
    default:
      console.log("Usage: npm run tracker -- export <dir> | sites <dir> | check <dir> | apply <dir> [--by TEXT] [--checked a,b] | epoch [--force] | revenue <file>   (--url http://127.0.0.1:5174)");
  }
}

// Epoch's dated IT power per site (observed entries only, never projected future-dated ones) against the sites file.
async function sitesReport(sites:Site[]){
  const get=async(url:string)=>{const r=await fetch(url,{headers:{"User-Agent":"AI Pulse (local dashboard)"},signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error(`${url}: HTTP ${r.status}`);return parseCsv(await r.text());};
  const [centers,timelines]=await Promise.all([get(EPOCH_FILES.centers),get(EPOCH_FILES.timelines)]);
  const today=newYorkDay(new Date()),byName=new Map(centers.map(r=>[r.Name,r]));
  const observed=(name:string)=>timelines.filter(r=>r["Data center"]===name&&r.Date.slice(0,10)<=today&&r["IT power (MW)"]!=="").sort((a,b)=>a.Date.localeCompare(b.Date));
  console.log(`Epoch AI, ${centers.length} sites, entries dated up to ${today} (New York). For each tracked site: stored MW → Epoch's latest observed IT MW (date).`);
  const counted=new Set([...countedSites(sites,"Anthropic"),...countedSites(sites,"OpenAI")].map(s=>`${s.site}|${s.lab}`));
  for(const s of sites){
    const rows=observed(s.site),last=rows.at(-1),c=byName.get(s.site);
    if(!c&&!rows.length){console.log(`? ${s.site} (${s.lab}): not found in Epoch's files under this name`);continue;}
    const mw=last?Math.round(Number(last["IT power (MW)"])*100)/100:null,moved=mw!=null&&Math.abs(mw-s.current_it_mw)>=1;
    const recent=rows.filter(r=>r.Date.slice(0,10)>s.as_of).map(r=>`${r.Date.slice(0,10)} ${Math.round(Number(r["IT power (MW)"]))} MW`);
    console.log(`${moved?"!":" "} ${s.site} (${s.lab}, ${s.tier}${counted.has(`${s.site}|${s.lab}`)?", counted":""}): ${s.current_it_mw} → ${mw??"—"} MW${last?` (${last.Date.slice(0,10)})`:""}${recent.length?`; dated after as_of: ${recent.join(", ")}`:""} · Epoch users: ${untag(c?.Users??"")}`);
  }
  const tracked=new Set(sites.map(s=>s.site));
  const missing=centers.filter(r=>!tracked.has(r.Name)&&/\b(Anthropic|OpenAI)\b/.test(r.Users??""));
  console.log(missing.length?`Epoch sites naming Anthropic or OpenAI that the sites file lacks:`:"No Epoch site naming Anthropic or OpenAI is missing from the sites file.");
  for(const r of missing)console.log(`+ ${r.Name}: ${r["Current power (MW)"]} MW now · users ${r.Users} · owner ${untag(r.Owner??"")} · ${r.Country}`);
}

main().catch(e=>{console.error(e instanceof Error?e.message:String(e));process.exitCode=1;});
