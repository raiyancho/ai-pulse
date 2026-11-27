import { env } from "cloudflare:workers";
import { z } from "zod";
import { DATASET_IDS, SCHEMAS, epochStatusSchema, historySchema, stampSchema, type DatasetId, type Datasets, type EpochStatus, type HistoryRow, type Stamp } from "./types";
import type { Stored } from "./apply";
import { seriesSchema, type Series } from "../series";

// The compute tracker in the local documents table (the same table as the series): tracker:set:<id> holds one dataset's
// rows and when it was last changed or checked, tracker:history the house estimate by day, tracker:epoch the Epoch AI
// refresh's status, tracker:seed when the import from the claude.ai dashboard was loaded.
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
export type TrackerState={datasets:Partial<Datasets>;updated:Partial<Record<DatasetId,Stamp>>;history:HistoryRow[];epoch:EpochStatus;seed:{loadedAt:string}|null};
export const emptyEpoch=():EpochStatus=>({fetchedAt:null,attemptedAt:null,error:null,warnings:[]});
const setSchema=z.object({rows:z.array(z.unknown()),updated:stampSchema});

export async function readTracker():Promise<TrackerState>{
  const {results}=await db().prepare("SELECT key,value FROM documents WHERE key LIKE 'tracker:%'").all<{key:string;value:string}>();
  const state:TrackerState={datasets:{},updated:{},history:[],epoch:emptyEpoch(),seed:null};
  for(const r of results){
    let value:unknown;try{value=JSON.parse(r.value);}catch{continue;}
    if(r.key.startsWith("tracker:set:")){
      const id=r.key.slice(12) as DatasetId,set=setSchema.safeParse(value);
      if(!DATASET_IDS.includes(id)||!set.success)continue;
      const rows=z.array(SCHEMAS[id] as z.ZodTypeAny).safeParse(set.data.rows);
      if(rows.success){(state.datasets as Record<string,unknown>)[id]=rows.data;state.updated[id]=set.data.updated;}
    }
    else if(r.key==="tracker:history"){const p=z.array(historySchema).safeParse(value);if(p.success)state.history=p.data;}
    else if(r.key==="tracker:epoch"){const p=epochStatusSchema.safeParse(value);if(p.success)state.epoch=p.data;}
    else if(r.key==="tracker:seed"&&value&&typeof value==="object")state.seed=value as {loadedAt:string};
  }
  return state;
}
// Datasets (rows and stamp; a dataset checked but unchanged is rewritten with its new stamp), the history, the Epoch status and
// the seed marker, written together.
export async function writeTracker(w:{sets?:Partial<Record<DatasetId,Stored>>;history?:HistoryRow[];epoch?:EpochStatus;seed?:{loadedAt:string}}){
  const at=new Date().toISOString(),d=db(),put=(key:string,v:unknown)=>d.prepare(UPSERT).bind(key,JSON.stringify(v),at);
  await d.batch([
    ...Object.entries(w.sets??{}).map(([id,s])=>put(`tracker:set:${id}`,s)),
    ...(w.history?[put("tracker:history",w.history)]:[]),
    ...(w.epoch?[put("tracker:epoch",w.epoch)]:[]),
    ...(w.seed?[put("tracker:seed",w.seed)]:[]),
  ]);
}
// One dataset's rows and stamp, without the rest (Frontier labs reads Epoch's company records this way).
export async function readDataset(id:DatasetId):Promise<{rows:unknown[];updated:Stamp}|null>{
  const r=await db().prepare("SELECT value FROM documents WHERE key=?").bind(`tracker:set:${id}`).first<{value:string}>();
  if(!r)return null;
  try{const p=setSchema.safeParse(JSON.parse(r.value));return p.success?p.data:null;}catch{return null;}
}
// The tracker's freshness without its rows (for the Pulse page's Data sources): each dataset's stamp, the house estimate's
// as_of, and the Epoch AI status.
export type TrackerStatus={updated:Partial<Record<DatasetId,Stamp>>;houseAsOf:string|null;epoch:EpochStatus};
export async function readTrackerStatus():Promise<TrackerStatus>{
  const {results}=await db().prepare("SELECT key,json_extract(value,'$.updated') AS updated,CASE WHEN key='tracker:set:house' THEN json_extract(value,'$.rows[0].as_of') END AS as_of,CASE WHEN key='tracker:epoch' THEN value END AS epoch FROM documents WHERE key LIKE 'tracker:set:%' OR key='tracker:epoch'")
    .all<{key:string;updated:string|null;as_of:string|null;epoch:string|null}>();
  const out:TrackerStatus={updated:{},houseAsOf:null,epoch:emptyEpoch()};
  for(const r of results){
    if(r.key==="tracker:epoch"){try{const p=epochStatusSchema.safeParse(JSON.parse(r.epoch??""));if(p.success)out.epoch=p.data;}catch{/* kept empty */}continue;}
    const id=r.key.slice(12) as DatasetId;
    if(!DATASET_IDS.includes(id))continue;
    try{const p=stampSchema.safeParse(JSON.parse(r.updated??""));if(p.success)out.updated[id]=p.data;}catch{/* no stamp */}
    if(id==="house"&&r.as_of)out.houseAsOf=r.as_of;
  }
  return out;
}
// The SEC capex series (series:sec:<ticker>) alone, for the US compute page.
export async function readCapexSeries():Promise<Record<string,Series>>{
  const {results}=await db().prepare("SELECT value FROM documents WHERE key LIKE 'series:sec:%'").all<{value:string}>();
  const out:Record<string,Series>={};
  for(const r of results){try{const p=seriesSchema.safeParse(JSON.parse(r.value));if(p.success)out[p.data.id]=p.data;}catch{/* skipped */}}
  return out;
}
