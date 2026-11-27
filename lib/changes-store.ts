import { env } from "cloudflare:workers";
import { z } from "zod";
import { DIGEST_PREFIX, digestKey, expiredKeys, parseDigest, previousKey, whatChanged, type ChangesInput, type ChangesView, type GuidanceNow, type QualityRow } from "./changes";
import { newYorkDay } from "./schedule";
import { CORE_TECH, INDEED_SOFTWARE, INDEED_TOTAL, OPENINGS, TOTAL_NONFARM, YOUNG_UNEMPLOYMENT, blsSeriesId } from "./sources";
import { seriesSchema, statusSchema, type Series, type SourceId, type SourceStatus } from "./series";
import { changeSchema, houseSchema, stampSchema } from "./tracker/types";
import { pointSchema } from "./labs/types";
import { SEED as MILESTONES } from "./milestones/seed";
import { SEED as JOBS } from "./job-headlines/seed";
import type { HistoryEntry } from "./outlook";

// The What changed feed's rows (lib/changes.ts). It reads only what the digest uses: the headline series rather than every
// stored one (the supply-chain stocks and most BLS and Indeed series are left out), the outlook's current guidance through
// SQLite's JSON functions rather than its 700 KB of headlines, and the heat map's import time rather than its rows. record: also
// write today's digest (pulse:digest:<New York day>) and delete the expired ones.
const UPSERT="INSERT INTO documents (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at";
function db(){if(!env.DB)throw new Error("Local database is not configured.");return env.DB;}
const SERIES_KEYS=[...[TOTAL_NONFARM,YOUNG_UNEMPLOYMENT,OPENINGS,...CORE_TECH].map(blsSeriesId),INDEED_SOFTWARE,INDEED_TOTAL,"census:ai-use","ramp:adoption","openrouter:tokens"].map(id=>`series:${id}`);
const SERIES_FAMILIES=["sec","cloud","twse","sia","scaling","yahoo"].map(f=>`series:${f}:%`);
type Row={key:string;value:string};
const parse=(v:string|null|undefined):unknown=>{try{return v==null?null:JSON.parse(v);}catch{return null;}};
const setSchema=z.object({rows:z.array(z.unknown()),updated:stampSchema});

export async function changesView(record:boolean,now=new Date()):Promise<ChangesView>{
  const d=db(),q=(sql:string,...args:unknown[])=>d.prepare(sql).bind(...args);
  const [stored,history,guidance,tracker,labs,macro,keys]=(await d.batch([
    q(`SELECT key,value FROM documents WHERE key IN (${SERIES_KEYS.map(()=>"?").join(",")}) OR ${SERIES_FAMILIES.map(()=>"key LIKE ?").join(" OR ")} OR key LIKE 'source:%'`,...SERIES_KEYS,...SERIES_FAMILIES),
    q("SELECT key,value FROM documents WHERE key='news:history'"),
    q("SELECT json_extract(c.value,'$.ticker') AS ticker,json_extract(c.value,'$.guidance.low') AS low,json_extract(c.value,'$.guidance.high') AS high FROM documents d,json_each(d.value,'$.companies') c WHERE d.key='news:outlook'"),
    q("SELECT key,value FROM documents WHERE key IN ('tracker:set:changes','tracker:set:house')"),
    q("SELECT key,value FROM documents WHERE key LIKE 'lab:point:%'"),
    q("SELECT key,CASE WHEN key='macro:meta' THEN json_object('importedAt',json_extract(value,'$.importedAt'),'asof',json_extract(value,'$.asof')) ELSE value END AS value FROM documents WHERE key IN ('macro:meta','macro:quality')"),
    q("SELECT key FROM documents WHERE key LIKE ?",`${DIGEST_PREFIX}%`),
  ])).map(r=>r.results as unknown[]);
  const series:Record<string,Series>={},status:Partial<Record<SourceId,SourceStatus>>={};
  for(const r of stored as Row[]){
    if(r.key.startsWith("source:")){const p=statusSchema.safeParse(parse(r.value));if(p.success)status[p.data.source]=p.data;}
    else{const p=seriesSchema.safeParse(parse(r.value));if(p.success)series[p.data.id]=p.data;}
  }
  const entries=z.object({entries:z.array(z.any())}).safeParse(parse((history as Row[])[0]?.value));
  const sets=Object.fromEntries((tracker as Row[]).map(r=>[r.key,setSchema.safeParse(parse(r.value))]));
  const changes=sets["tracker:set:changes"],house=sets["tracker:set:house"];
  const meta=(macro as Row[]).find(r=>r.key==="macro:meta"),quality=z.array(z.object({indicator_id:z.string(),label:z.string(),status:z.string()}).passthrough())
    .safeParse(parse((macro as Row[]).find(r=>r.key==="macro:quality")?.value));
  const imported=z.object({importedAt:z.string(),asof:z.string().nullable()}).safeParse(parse(meta?.value));
  const input:ChangesInput={now,series,status,
    guidance:entries.success?{history:entries.data.entries as HistoryEntry[],current:guidance as GuidanceNow[]}:null,
    tracker:changes?.success||house?.success?{changes:changes?.success?z.array(changeSchema).catch([]).parse(changes.data.rows):[],house:house?.success?z.array(houseSchema).catch([]).parse(house.data.rows):[],
      at:[changes,house].map(s=>s?.success?s.data.updated.at:"").sort().at(-1)||null}:null,
    labs:labs.length?(labs as Row[]).flatMap(r=>{const p=pointSchema.safeParse(parse(r.value));return p.success?[p.data]:[];}):null,
    macro:imported.success?{...imported.data,quality:quality.success?quality.data as QualityRow[]:[]}:null,
    milestones:MILESTONES.milestones,jobs:JOBS.headlines};
  const all=(keys as {key:string}[]).map(k=>k.key),prev=previousKey(all,newYorkDay(now));
  const base=prev?parseDigest((await d.prepare("SELECT value FROM documents WHERE key=?").bind(prev).first<{value:string}>())?.value):null;
  const {digest,view}=whatChanged(input,base);
  if(record){
    const gone=expiredKeys(all,digest.day);
    await d.batch([d.prepare(UPSERT).bind(digestKey(digest.day),JSON.stringify(digest),digest.at),...gone.map(k=>d.prepare("DELETE FROM documents WHERE key=?").bind(k))]);
  }
  return view;
}
