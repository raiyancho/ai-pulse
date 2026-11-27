import { env } from "cloudflare:workers";
import { seriesSchema, statusSchema, type Series, type SourceId, type SourceStatus } from "./series";

// The local documents table (key, value, updated_at), as in Portfolio Lab: series:<id> holds one series, source:<id> one
// source's status. Pages read only these rows; lib/refresh.ts is the only writer.
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}

export async function readAll():Promise<{series:Record<string,Series>;status:Partial<Record<SourceId,SourceStatus>>}>{
  const {results}=await db().prepare("SELECT key,value FROM documents WHERE key LIKE 'series:%' OR key LIKE 'source:%'").all<{key:string;value:string}>();
  const series:Record<string,Series>={},status:Partial<Record<SourceId,SourceStatus>>={};
  for(const r of results){
    let value:unknown;try{value=JSON.parse(r.value);}catch{continue;}
    if(r.key.startsWith("series:")){const p=seriesSchema.safeParse(value);if(p.success)series[p.data.id]=p.data;}
    else{const p=statusSchema.safeParse(value);if(p.success)status[p.data.source]=p.data;}
  }
  return {series,status};
}
// A refresh's new series and the source's status, written together (all or nothing).
export async function save(series:Series[],status:SourceStatus){
  const at=new Date().toISOString(),d=db();
  await d.batch([
    ...series.map(s=>d.prepare(UPSERT).bind(`series:${s.id}`,JSON.stringify(s),s.fetchedAt)),
    d.prepare(UPSERT).bind(`source:${status.source}`,JSON.stringify(status),at),
  ]);
}
