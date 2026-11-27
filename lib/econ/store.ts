import { env } from "cloudflare:workers";
import { z } from "zod";
import { ECON_SOURCES, eventSchema, releaseSchema, sourceStateSchema, type EconEvent, type EconSourceId, type Release, type SourceState } from "./types";

// The economic feed's rows in the documents table: econ:events (the calendars' events from 45 days back), econ:releases (the
// figures of each release, 120 days) and econ:status (each source's last read). Three rows, together about 60 KB.
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
export type EconState={events:EconEvent[];releases:Release[];status:Partial<Record<EconSourceId,SourceState>>};
const list=<S extends z.ZodTypeAny,>(schema:S,v:unknown):z.output<S>[]=>Array.isArray(v)?v.flatMap(x=>{const p=schema.safeParse(x);return p.success?[p.data]:[];}):[];

export async function readEcon():Promise<EconState>{
  const {results}=await db().prepare("SELECT key,value FROM documents WHERE key IN ('econ:events','econ:releases','econ:status')").all<{key:string;value:string}>();
  const rows:Record<string,unknown>={};
  for(const r of results){try{rows[r.key]=JSON.parse(r.value);}catch{/* a damaged row reads as empty and is rewritten on the next read */}}
  const status:Partial<Record<EconSourceId,SourceState>>={},raw=rows["econ:status"]&&typeof rows["econ:status"]==="object"?rows["econ:status"] as Record<string,unknown>:{};
  for(const id of ECON_SOURCES){const p=sourceStateSchema.safeParse(raw[id]);if(p.success)status[id]=p.data;}
  return {events:list(eventSchema,rows["econ:events"]),releases:list(releaseSchema,rows["econ:releases"]),status};
}
// Everything at once (all or nothing).
export async function writeEcon(s:EconState){
  const at=new Date().toISOString(),d=db(),put=(key:string,v:unknown)=>d.prepare(UPSERT).bind(key,JSON.stringify(v),at);
  await d.batch([put("econ:events",s.events),put("econ:releases",s.releases),put("econ:status",s.status)]);
}
