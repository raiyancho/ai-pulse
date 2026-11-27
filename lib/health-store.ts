import { env } from "cloudflare:workers";
import { z } from "zod";
import { readMacro } from "./macro-store";
import { appendHistory, labHealthSchema, reportSchema, type Answer, type HistoryPoint, type HostReport, type LabHealth, type PulseExtras, type Storage } from "./health";

// The Health page's row in the documents table: health:host, the launcher's latest report (scripts/health.mjs) with the last
// 24 hours of its per-minute peaks. Everything else on the page is read from what the apps already store.
const KEY="health:host",UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
const historySchema=z.array(z.object({at:z.string(),pulse:z.number(),lab:z.number(),closeWait:z.number(),ephemeral:z.number()}));
const json=(s:string|undefined)=>{try{return s?JSON.parse(s) as unknown:null;}catch{return null;}};

export async function readHost():Promise<{report:HostReport|null;history:HistoryPoint[]}>{
  const row=await db().prepare("SELECT value FROM documents WHERE key = ?").bind(KEY).first<{value:string}>(),v=json(row?.value) as {report?:unknown;history?:unknown}|null;
  const r=reportSchema.safeParse(v?.report),h=historySchema.safeParse(v?.history);
  return {report:r.success?r.data:null,history:h.success?h.data:[]};
}
export async function saveHost(report:HostReport,now=new Date()){
  const {history}=await readHost();
  await db().prepare(UPSERT).bind(KEY,JSON.stringify({report,history:appendHistory(history,report.peak,now)}),now.toISOString()).run();
}

// The database's size (D1's own figure) and its rows by key family (the part before the first colon), largest first. Keys
// and sizes only, never values.
export async function storage():Promise<Storage>{
  const fam=await db().prepare("SELECT CASE WHEN instr(key,':')>0 THEN substr(key,1,instr(key,':')-1) ELSE key END AS family,count(*) AS rows,sum(length(CAST(value AS BLOB))) AS bytes FROM documents GROUP BY family ORDER BY bytes DESC").all<{family:string;rows:number;bytes:number}>();
  const largest=await db().prepare("SELECT key,length(CAST(value AS BLOB)) AS bytes FROM documents ORDER BY bytes DESC LIMIT 1").first<{key:string;bytes:number}>();
  const size=Number(fam.meta?.size_after);
  return {bytes:Number.isFinite(size)&&size>0?size:null,rows:fam.results.reduce((s,f)=>s+f.rows,0),largest:largest??null,families:fam.results};
}
// Every row, for the nightly backup (scripts/backup.mjs): one query, so the copy is consistent.
export async function allRows(){
  return (await db().prepare("SELECT key,value,updated_at FROM documents ORDER BY key").all<{key:string;value:string;updated_at:string}>()).results;
}

// The status fields of the macro import, the capex watch and the frontier labs' scan.
export async function pulseExtras():Promise<PulseExtras>{
  const {results}=await db().prepare("SELECT key,CASE key WHEN 'news:outlook' THEN json_object('computedAt',json_extract(value,'$.computedAt')) ELSE value END AS value FROM documents WHERE key IN ('news:state','news:outlook','lab:scan')").all<{key:string;value:string}>();
  const doc=(k:string)=>(json(results.find(r=>r.key===k)?.value)??null) as Record<string,unknown>|null,str=(v:unknown)=>typeof v==="string"?v:null;
  const state=doc("news:state"),outlook=doc("news:outlook"),scan=doc("lab:scan");
  let macro:PulseExtras["macro"]=null,macroError:string|null=null;
  try{const m=await readMacro();macro=m?{importedAt:m.importedAt,asof:m.asof}:null;}catch(e){macroError=e instanceof Error?e.message:"The stored heat map is unreadable.";}
  return {macro,macroError,news:state||outlook?{lastRun:str(state?.lastRun),error:str(state?.error),computedAt:str(outlook?.computedAt)}:null,
    labs:scan?{scannedAt:str(scan.scannedAt),attemptedAt:str(scan.attemptedAt),error:str(scan.error)}:null};
}

// Portfolio Lab's GET /api/health, on the port the launcher watches (5173 unless it watches a copy). answer: whether its
// server answered at all; error: why its sources can't be shown.
export async function labHealth(port:number):Promise<{health:LabHealth|null;answer:Answer;error:string|null}>{
  const t=Date.now();
  try{
    const r=await fetch(`http://127.0.0.1:${port}/api/health`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000)}),answer={ok:true,ms:Date.now()-t,error:null};
    if(!r.ok)return {health:null,answer,error:r.status===404?"Portfolio Lab's server runs code from before the Health page; restart it (npm run server:restart there).":`Portfolio Lab answered HTTP ${r.status}.`};
    const p=labHealthSchema.safeParse(await r.json());
    return p.success?{health:p.data,answer,error:null}:{health:null,answer,error:"Portfolio Lab's health report was unreadable."};
  }catch(e){
    const error=e instanceof Error&&e.name==="TimeoutError"?"Portfolio Lab didn't answer within 8 seconds.":`Nothing answers on 127.0.0.1:${port}.`;
    return {health:null,answer:{ok:false,ms:null,error},error};
  }
}
