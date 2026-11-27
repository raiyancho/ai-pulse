import { EPOCH_FILES, buildAllSites, buildChips, buildCompanies, buildTimelines, buildTopSites, buildUsSteps, parseCsv, type EpochFile } from "./epoch";
import { EPOCH_SCHEDULE, SEED, epochDue, missingSeedSets, planApply, planEpoch, seedSets, type ApplyInput } from "./apply";
import { readCapexSeries, readTracker, writeTracker, type TrackerState } from "./store";
import { capexQuarters, type CapexQuarter } from "../capex";
import { COMPANIES } from "../sources";
import { labRevenue, withHouse } from "./calc";
import { labPoints } from "../labs/service";
import { nextRelease, newYorkDay } from "../schedule";
import { DATASET_IDS, type Datasets, type LabRevenue, type TrackerData } from "./types";

// The compute tracker on the server: load the import from the claude.ai dashboard on first use, read everything for the
// page, apply a daily research run's edits, and refresh the AI economy datasets from Epoch AI (one refresh at a time).
let refreshing=false;
const APP_UA="AI Pulse (local dashboard)";

async function load(now:Date):Promise<TrackerState>{
  const state=await readTracker();
  if(state.seed){
    const later=missingSeedSets(state.datasets);
    if(!Object.keys(later).length)return state;
    await writeTracker({sets:later});
    return readTracker();
  }
  const sets=seedSets(),seed={loadedAt:now.toISOString()};
  // Datasets already stored (none, unless a run came first) are kept.
  for(const id of DATASET_IDS)if(state.datasets[id])delete sets[id];
  const history=state.history.length?state.history:SEED.history;
  await writeTracker({sets,history,seed});
  return readTracker();
}

// The page's data; revenue: each lab's run-rate per basis from Frontier labs.
function view(state:TrackerState,now:Date,revenue:LabRevenue[],capex:CapexQuarter[]=[]):TrackerData{
  const datasets=Object.fromEntries(DATASET_IDS.map(id=>[id,state.datasets[id]??[]])) as Datasets;
  return {now:now.toISOString(),datasets,updated:state.updated,history:withHouse(state.history,datasets.house),revenue,capex,
    epoch:{...state.epoch,due:epochDue(state.epoch,now),next:nextRelease(EPOCH_SCHEDULE,now).toISOString(),busy:refreshing},
    seed:{exported:SEED.exported,loadedAt:state.seed?.loadedAt??null}};
}

const revenueNow=async(now:Date)=>labRevenue(await labPoints(now));
const capexNow=async()=>capexQuarters(await readCapexSeries(),COMPANIES);
export async function trackerData(now=new Date()){return view(await load(now),now,await revenueNow(now),await capexNow());}

// A daily run's edits (dry: check only). Returns what failed, or what changed, with the run's summary lines.
export async function applyTracker(input:ApplyInput,dry:boolean,now=new Date()){
  const state=await load(now),revenue=await revenueNow(now),plan=planApply(state,input,now,revenue);
  if(!plan.problems.length&&!dry)await writeTracker({sets:plan.sets,history:plan.history});
  const {problems,changed,checked,summary}=plan;
  return {ok:!problems.length,dry,problems,changed,checked,summary,data:dry||problems.length?view(state,now,revenue):await trackerData(now)};
}

// Downloads Epoch's eight CSVs and rebuilds the four AI economy datasets; a dataset whose files failed keeps its stored copy.
export async function refreshEpoch(force:boolean,now=new Date()):Promise<TrackerData&{ran:boolean;changed:string[]}>{
  const state=await load(now),revenue=await revenueNow(now);
  if(refreshing||(!force&&!epochDue(state.epoch,now)))return {...view(state,now,revenue),ran:false,changed:[]};
  refreshing=true;
  const at=now.toISOString(),warnings:string[]=[];
  try{
    const files:Partial<Record<EpochFile,Record<string,string>[]>>={};
    await Promise.all((Object.keys(EPOCH_FILES) as EpochFile[]).map(async k=>{
      try{
        const r=await fetch(EPOCH_FILES[k],{headers:{"User-Agent":APP_UA,Accept:"text/csv"},signal:AbortSignal.timeout(60000)});
        if(!r.ok)throw new Error(`HTTP ${r.status}`);
        const rows=parseCsv(await r.text());
        if(!rows.length)throw new Error("no rows");
        files[k]=rows;
      }catch(e){warnings.push(`${EPOCH_FILES[k].split("/").pop()} (${e instanceof Error?e.message:String(e)})`);}
    }));
    if(!Object.keys(files).length)throw new Error(`Epoch AI: every download failed, e.g. ${warnings[0]}.`);
    const built:Partial<Datasets>={};
    if(files.revenue&&files.funding&&files.staff&&files.compute&&files.usage)built.econ_companies=buildCompanies(files);
    if(files.chips)built.econ_chips=buildChips(files.chips);
    if(files.centers){
      built.econ_dc_sites=buildTopSites(files.centers);built.econ_dc_all=buildAllSites(files.centers);
      if(files.timelines){built.econ_dc=buildTimelines(files.timelines,files.centers,newYorkDay(now));built.econ_dc_us_steps=buildUsSteps(files.timelines,files.centers,newYorkDay(now));}
    }
    const {sets,changed}=planEpoch(state,built,now);
    const epoch={fetchedAt:at,attemptedAt:at,error:null,warnings:warnings.length?[`Could not download ${warnings.join(", ")}; the stored copy is kept.`]:[]};
    await writeTracker({sets,epoch});
    // Frontier labs triangulates the new company records on its next read, so revenue is read after the write.
    return {...view(await readTracker(),now,await revenueNow(now)),ran:true,changed};
  }catch(e){
    const epoch={...state.epoch,attemptedAt:at,error:e instanceof Error?e.message:String(e)};
    await writeTracker({epoch}).catch(()=>{});
    return {...view({...state,epoch},now,revenue),ran:true,changed:[]};
  }finally{refreshing=false;}
}
