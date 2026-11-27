import { SEED_VERSION, mergeSeed } from "./seed";
import { readLabs, writeLabs, type LabsState } from "./store";
import { QUERIES, nextScan, rebuild, reparse, scan, scanDue } from "./scan";
import { clusterClaims, confidence, originCount, pending, type Cluster } from "./triangulate";
import { epochClaims, type EpochRevenue } from "./epoch";
import { findingClaim, type Finding } from "./findings";
import { addDays } from "../series";
import { readDataset } from "../tracker/store";
import type { Claim, Confidence, Point, ScanStatus } from "./types";

// The Frontier labs routine on the server: load the seed when it changed, triangulate Epoch AI's revenue records whenever
// the AI economy data changes, read everything for the page, run the scan (one at a time; a second request while one runs is
// answered with the stored data), and take the compute tracker run's revenue finds.
export type LabPoint=Point&{confidence:Confidence;origins:number};
export type LabsData={now:string;points:LabPoint[];pending:(Cluster&{conflict:string|null})[];repeats:number;claims:number;
  scan:ScanStatus&{due:boolean;next:string|null;busy:boolean;searches:string[]};seed:{version:string;loadedAt:string|null;points:number};
  epoch:{records:number;at:string|null};findings:number};
let scanning=false;
const KEEP_DAYS=180;

// Epoch's run-rate records for the two labs, as claims, and the stamp of the data they came from.
async function epochExtra():Promise<{claims:Claim[];stamp:string|null}>{
  const set=await readDataset("econ_companies");
  return set?{claims:epochClaims(set.rows as EpochRevenue[],set.updated.at),stamp:set.updated.at}:{claims:[],stamp:null};
}
// The history derived again from every claim held (headlines, Epoch records, the run's finds), written with what changed.
async function retriangulate(state:LabsState,extra:Claim[],now:Date,also:{epoch?:string;findings?:Claim[]}={}):Promise<LabsState>{
  const out=rebuild(state.points,[...reparse(state.claims),...extra],now,[...state.claims.map(c=>c.url),...extra.map(c=>c.url)]);
  const touched=new Set([...out.added,...out.changed]);
  await writeLabs({points:out.points.filter(p=>touched.has(p.id)),removed:out.removed,...also});
  return {...state,points:out.points,...(also.findings?{findings:also.findings}:{}),...(also.epoch?{epoch:also.epoch}:{})};
}

async function load(now:Date):Promise<{state:LabsState;extra:Claim[]}>{
  let state=await readLabs();
  const epoch=await epochExtra(),fresh=state.seed?.version!==SEED_VERSION;
  if(fresh){
    const {points,removed}=mergeSeed(state.points),seed={version:SEED_VERSION,loadedAt:now.toISOString()};
    await writeLabs({points,removed,seed});
    state={...state,points,seed};
  }
  if(fresh||(epoch.stamp&&epoch.stamp!==state.epoch))state=await retriangulate(state,[...epoch.claims,...state.findings],now,{epoch:epoch.stamp??undefined});
  return {state,extra:[...epoch.claims,...state.findings]};
}

function view(state:LabsState,extra:Claim[],now:Date):LabsData{
  const claims=[...reparse(state.claims),...extra],clusters=clusterClaims(claims,state.points);
  return {now:now.toISOString(),
    points:state.points.map(p=>({...p,confidence:confidence(p.sources),origins:originCount(p.sources)})).sort((a,b)=>a.asOf.localeCompare(b.asOf)||a.lab.localeCompare(b.lab)),
    pending:pending(clusters,state.points,now),repeats:clusters.filter(c=>c.match).reduce((n,c)=>n+c.claims.length,0),claims:claims.length,
    scan:{...state.scan,due:scanDue(state.scan,now),next:nextScan(state.scan),busy:scanning,searches:QUERIES},
    seed:{version:SEED_VERSION,loadedAt:state.seed?.loadedAt??null,points:state.points.filter(p=>!p.id.startsWith("scan-")).length},
    epoch:{records:extra.filter(c=>c.id.startsWith("epoch:")).length,at:state.epoch},findings:state.findings.length};
}

export async function labsData(now=new Date()){const {state,extra}=await load(now);return view(state,extra,now);}
// The history alone (the compute tracker reads each lab's run-rate per basis from it).
export async function labPoints(now=new Date()){return (await load(now)).state.points;}

export async function scanLabs(force:boolean,now=new Date()):Promise<LabsData&{ran:boolean;added:string[];error:string|null}>{
  const {state,extra}=await load(now);
  if(scanning||(!force&&!scanDue(state.scan,now)))return {...view(state,extra,now),ran:false,added:[],error:null};
  scanning=true;
  const at=now.toISOString();
  let next:LabsState=state,added:string[]=[],error:string|null=null;
  try{
    const out=await scan({fetch:(url,init)=>fetch(url,init),now,points:state.points,claims:state.claims,status:state.scan,extra});
    const status:ScanStatus={scannedAt:at,attemptedAt:at,error:null,queries:out.queries,added:[...out.added,...state.scan.added].slice(0,50)};
    const touched=new Set([...out.added,...out.changed]);
    await writeLabs({points:out.points.filter(p=>touched.has(p.id)),removed:out.removed,claims:out.claims,scan:status});
    next={...state,points:out.points,claims:out.claims,scan:status};added=out.added;
  }catch(e){
    error=e instanceof Error?e.message:String(e);
    next={...state,scan:{...state.scan,attemptedAt:at,error}};
    await writeLabs({scan:next.scan}).catch(()=>{});
  }finally{scanning=false;}
  return {...view(next,extra,now),ran:true,added,error};
}

// The run's finds: kept 180 days (by publication), triangulated with everything else at once. Each find's outcome: the
// history point it is (matched or newly confirmed), or how far it is from confirmed.
export async function addFindings(findings:Finding[],now=new Date()):Promise<LabsData&{results:{url:string;value:number;outcome:string}[]}>{
  const {state}=await load(now),at=now.toISOString(),since=addDays(at.slice(0,10),-KEEP_DAYS);
  const sent=findings.map(f=>findingClaim(f,at)),byId=new Map([...state.findings,...sent].map(c=>[c.id,c]));
  const kept=[...byId.values()].filter(c=>c.published>=since),epoch=await epochExtra();
  const next=await retriangulate(state,[...epoch.claims,...kept],now,{findings:kept});
  const extra=[...epoch.claims,...kept],clusters=clusterClaims([...reparse(next.claims),...extra],next.points);
  const results=sent.map(c=>{const k=clusters.find(x=>x.claims.some(y=>y.id===c.id));
    return {url:c.url,value:c.value,outcome:k?.match?`in the history as ${k.match}`:`waiting for corroboration (${k?.confidence??"single"}: ${k?.origins.length??1} origin${(k?.origins.length??1)===1?"":"s"})`};});
  return {...view(next,extra,now),results};
}
