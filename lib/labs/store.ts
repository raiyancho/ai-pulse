import { env } from "cloudflare:workers";
import { claimSchema, emptyScan, pointSchema, scanStatusSchema, type Claim, type Point, type ScanStatus } from "./types";

// The Frontier labs rows in the local documents table (the same table as the series): lab:point:<id> holds one data point,
// lab:claims every headline claim read in the last 180 days, lab:findings the compute tracker run's revenue finds (180 days),
// lab:scan the scan's status, lab:seed which seed file is loaded, lab:epoch which Epoch AI company data was last triangulated.
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
export type Seeded={version:string;loadedAt:string};
export type LabsState={points:Point[];claims:Claim[];findings:Claim[];scan:ScanStatus;seed:Seeded|null;epoch:string|null};

export async function readLabs():Promise<LabsState>{
  const {results}=await db().prepare("SELECT key,value FROM documents WHERE key LIKE 'lab:%'").all<{key:string;value:string}>();
  const state:LabsState={points:[],claims:[],findings:[],scan:emptyScan(),seed:null,epoch:null};
  for(const r of results){
    let value:unknown;try{value=JSON.parse(r.value);}catch{continue;}
    if(r.key.startsWith("lab:point:")){const p=pointSchema.safeParse(value);if(p.success)state.points.push(p.data);}
    else if((r.key==="lab:claims"||r.key==="lab:findings")&&Array.isArray(value))state[r.key==="lab:claims"?"claims":"findings"]=value.flatMap(c=>{const p=claimSchema.safeParse(c);return p.success?[p.data]:[];});
    else if(r.key==="lab:scan"){const p=scanStatusSchema.safeParse(value);if(p.success)state.scan=p.data;}
    else if(r.key==="lab:seed"&&value&&typeof value==="object")state.seed=value as Seeded;
    else if(r.key==="lab:epoch"&&typeof value==="string")state.epoch=value;
  }
  return state;
}
// Changed points (and removed ones), the claims, the run's finds, the scan status and the seed and Epoch markers, written
// together.
export async function writeLabs(w:{points?:Point[];removed?:string[];claims?:Claim[];findings?:Claim[];scan?:ScanStatus;seed?:Seeded;epoch?:string}){
  const at=new Date().toISOString(),d=db(),put=(key:string,v:unknown)=>d.prepare(UPSERT).bind(key,JSON.stringify(v),at);
  await d.batch([
    ...(w.points??[]).map(p=>put(`lab:point:${p.id}`,p)),
    ...(w.removed??[]).map(id=>d.prepare("DELETE FROM documents WHERE key=?").bind(`lab:point:${id}`)),
    ...(w.claims?[put("lab:claims",w.claims)]:[]),
    ...(w.findings?[put("lab:findings",w.findings)]:[]),
    ...(w.epoch?[put("lab:epoch",w.epoch)]:[]),
    ...(w.scan?[put("lab:scan",w.scan)]:[]),
    ...(w.seed?[put("lab:seed",w.seed)]:[]),
  ]);
}
