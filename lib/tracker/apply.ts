import { z } from "zod";
import raw from "./seed.json";
import { checkTracker, checkUs, summaryLines, withHouse } from "./calc";
import { isDue, newYorkDay, nextRelease, type Schedule } from "../schedule";
import type { ExtraSource } from "../view";
import { DATASET_IDS, ECON_IDS, SCHEMAS, TRACKER_IDS, historySchema, parseDatasets, stampSchema, type Change, type DatasetId, type Datasets, type EpochStatus, type HistoryRow, type LabRevenue, type Stamp } from "./types";

// How the tracker's data changes, without the database: the import from the claude.ai dashboard (lib/tracker/seed.json),
// a daily research run's edits (checked, then applied), and the Epoch AI refresh. Pure functions only.
const seedSchema=z.object({about:z.string(),exported:z.string(),updated:z.record(z.string(),stampSchema),datasets:z.record(z.string(),z.array(z.unknown())),history:z.array(historySchema)});
export const SEED=seedSchema.parse(raw);
export type Stored={rows:unknown[];updated:Stamp};
// Seed datasets the store lacks: those added to the seed after it was first loaded (the US compute datasets), loaded once.
export function missingSeedSets(stored:Partial<Record<DatasetId,unknown>>):Partial<Record<DatasetId,Stored>>{
  const all=seedSets();
  return Object.fromEntries(DATASET_IDS.filter(id=>!stored[id]&&SEED.datasets[id]!==undefined).map(id=>[id,all[id]]));
}
// The seed's datasets as stored documents, each with the stamp it had on the dashboard.
export function seedSets():Record<DatasetId,Stored>{
  return Object.fromEntries(DATASET_IDS.map(id=>[id,{rows:z.array(SCHEMAS[id] as z.ZodTypeAny).parse(SEED.datasets[id]??[]),updated:SEED.updated[id]??{at:SEED.exported,by:"Import from the AI Compute Tracker"}}])) as Record<DatasetId,Stored>;
}

type State={datasets:Partial<Datasets>;history:HistoryRow[]};
export type ApplyInput={datasets:Record<string,unknown>;by?:string;checked?:string[]};
// revenue: each lab's run-rate per basis from Frontier labs, for the summary lines.
export type ApplyPlan={problems:string[];sets:Partial<Record<DatasetId,Stored>>;history:HistoryRow[];changed:DatasetId[];checked:DatasetId[];summary:string[]};
// Rows compared by content, whatever order their fields were written in.
const canon=(x:unknown):string=>Array.isArray(x)?`[${x.map(canon).join(",")}]`:x&&typeof x==="object"?`{${Object.keys(x).sort().map(k=>`${JSON.stringify(k)}:${canon((x as Record<string,unknown>)[k])}`).join(",")}}`:JSON.stringify(x)??"null";
// Datasets compared as sets of rows: a new order alone is not a change.
const same=(a:unknown[]|undefined,b:unknown[]|undefined)=>(a??[]).length===(b??[]).length&&canon((a??[]).map(canon).sort())===canon((b??[]).map(canon).sort());
// Rows by id: a row with a stored id replaces it in place, a new one is added at the end. The changelog is only ever added
// to, so a run never drops an entry the app wrote meanwhile (an Epoch refresh).
export function upsert<T extends {id:string}>(stored:T[],rows:T[]):T[]{
  const byId=new Map(rows.map(r=>[r.id,r]));
  return [...stored.map(r=>byId.get(r.id)??r),...rows.filter(r=>!stored.some(s=>s.id===r.id))];
}

// A daily run's edits: the tracker datasets it sends (whole, except the changelog, which is merged by id), checked as the run
// checked them; nothing is written when a check fails. Datasets sent unchanged, or named in checked, get a "checked, no
// change" stamp; the house estimate goes into the history under its as_of day.
export function planApply(state:State,input:ApplyInput,now:Date,revenue:LabRevenue[]=[]):ApplyPlan{
  const by=input.by?.trim()||"Daily tracker run",{data,problems}=parseDatasets(input.datasets);
  for(const id of ECON_IDS)if(input.datasets[id]!==undefined)problems.push(`${id}: built by the app from Epoch AI; leave it out`);
  if(input.datasets.arr!==undefined)problems.push("arr: run-rate revenue lives in Frontier labs now; send new figures with npm run tracker -- revenue");
  const sent=TRACKER_IDS.filter(id=>data[id]!==undefined);
  const merged=Object.fromEntries(TRACKER_IDS.map(id=>[id,id==="changes"&&data.changes?upsert(state.datasets.changes??[],data.changes):data[id]??state.datasets[id]])) as Pick<Datasets,typeof TRACKER_IDS[number]>;
  for(const id of TRACKER_IDS)if(!merged[id])problems.push(`${id}: nothing stored or sent`);
  for(const c of input.checked??[])if(!(TRACKER_IDS as readonly string[]).includes(c))problems.push(`checked: ${c} is not a tracker dataset`);
  if(!problems.length)problems.push(...checkTracker(merged,state.datasets),...checkUs(merged,state.datasets));
  if(problems.length)return {problems,sets:{},history:state.history,changed:[],checked:[],summary:[]};
  const at=now.toISOString(),sets:Partial<Record<DatasetId,Stored>>={},changed:DatasetId[]=[],checked:DatasetId[]=[];
  for(const id of TRACKER_IDS){
    if(!sent.includes(id)&&!input.checked?.includes(id))continue;
    const moved=!same(merged[id],state.datasets[id]);
    (moved?changed:checked).push(id);
    sets[id]={rows:merged[id],updated:{at,by:moved?by:`${by} (checked, no change)`}};
  }
  return {problems:[],sets,history:withHouse(state.history,merged.house),changed,checked,summary:summaryLines(merged,revenue)};
}

// Epoch AI publishes irregularly; the files are checked once a day after 7:00 New York time, on the first page load (or the
// daily run's `npm run tracker -- epoch`), and Refresh on the AI economy page fetches them at once.
export const EPOCH_SCHEDULE:Schedule={time:"07:00",days:[0,1,2,3,4,5,6]};
export const epochDue=(status:EpochStatus,now:Date)=>isDue(status,EPOCH_SCHEDULE,now);
// A row's identity for counting what an Epoch refresh added, dropped or revised.
type Keyed={id?:string;rank?:number;site?:string};
const ECON_NAMES:Record<typeof ECON_IDS[number],string>={econ_companies:"companies",econ_chips:"chip sales",econ_dc:"site timelines",econ_dc_sites:"largest sites",econ_dc_all:"all sites",econ_dc_us_steps:"US site timelines"};
// What an Epoch refresh writes: each rebuilt dataset (stamped as changed or checked), and, when any changed, one changelog
// entry for the AI economy tab saying which and how.
export function planEpoch(state:State,built:Partial<Pick<Datasets,typeof ECON_IDS[number]>>,now:Date):{sets:Partial<Record<DatasetId,Stored>>;changed:DatasetId[]}{
  const at=now.toISOString(),sets:Partial<Record<DatasetId,Stored>>={},changed:DatasetId[]=[],notes:string[]=[];
  for(const id of ECON_IDS){
    const rows=built[id] as Keyed[]|undefined;if(!rows)continue;
    const old=(state.datasets[id]??[]) as Keyed[],moved=!same(rows,old);
    sets[id]={rows,updated:{at,by:moved?"Epoch AI refresh":"Epoch AI refresh (checked, no change)"}};
    if(!moved)continue;
    changed.push(id);
    const key=(r:Keyed)=>String(r.id??r.rank??r.site),before=new Map(old.map(r=>[key(r),canon(r)]));
    const added=rows.filter(r=>!before.has(key(r))).length,removed=old.length-(rows.length-added),revised=rows.filter(r=>before.has(key(r))&&before.get(key(r))!==canon(r)).length;
    notes.push(`${ECON_NAMES[id]} (${[added&&`${added} new`,removed>0&&`${removed} dropped`,revised&&`${revised} revised`].filter(Boolean).join(", ")})`);
  }
  if(changed.length){
    const day=newYorkDay(now),log=state.datasets.changes??[],base=`${day}-ai-economy`;
    let id=base;for(let k=2;log.some(c=>c.id===id);k++)id=`${base}-${k}`;
    const entry:Change={id,date:day,lab:"Both",item:"AI economy tab",change:`Refreshed from Epoch AI: ${notes.join("; ")}.`,source:"Epoch AI",url:"https://epoch.ai/data"};
    sets.changes={rows:[...log,entry],updated:{at,by:"Epoch AI refresh"}};
  }
  return {sets,changed};
}

// The tracker's two sources for the Pulse page's Data sources and the side column. Epoch AI: when its files were last
// downloaded, the last day they changed anything, and whether a download is due or failed. The daily research run: when it
// last finished (the house estimate's stamp: it is reviewed every run) and the day it describes; stale after 48 hours, when
// the scheduled task has stopped.
export function trackerSources(s:{updated:Partial<Record<DatasetId,Stamp>>;houseAsOf:string|null;epoch:EpochStatus},now:Date):ExtraSource[]{
  const e=s.epoch,changed=ECON_IDS.map(id=>s.updated[id]).filter(u=>u&&u.by==="Epoch AI refresh").map(u=>u!.at).sort().at(-1)??null,due=epochDue(e,now);
  const run=s.updated.house,stale=!run||now.getTime()-Date.parse(run.at)>48*3600_000;
  return [
    {id:"epoch",name:"Epoch AI · companies, chips, data centers",short:"Epoch",cadence:"Daily after 7:00 ET (Epoch updates irregularly)",url:"https://epoch.ai/data",
      latest:changed?newYorkDay(new Date(changed)):null,fetchedAt:e.fetchedAt,nextCheck:due?now.toISOString():nextRelease(EPOCH_SCHEDULE,now).toISOString(),
      state:e.error?{text:"Failed",cls:"failed"}:due?{text:"Due",cls:"pending"}:e.fetchedAt?{text:"Current",cls:"ok"}:{text:"Not fetched",cls:"pending"},note:e.error??e.warnings[0]??null},
    {id:"tracker-run",name:"Compute tracker · daily research run",short:"Tracker",cadence:"Daily, 6:50 AM (scheduled task on this Mac)",url:"#compute-tracker",
      latest:s.houseAsOf,fetchedAt:run?.at??null,nextCheck:null,
      state:!run?{text:"Not run",cls:"pending"}:stale?{text:"Stale",cls:"pending"}:{text:"Current",cls:"ok"},
      note:run&&stale?"No run in two days: check the scheduled task.":run?.by??null},
  ];
}
