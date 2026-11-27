import { env } from "cloudflare:workers";
import { chainView, type ChainView } from "./chain";
import { FETCHERS } from "./fetchers";
import { isDue } from "./schedule";
import { SOURCES } from "./sources";
import { readAll, save } from "./store";
import { backfillFor, sourceViews, type PulseData } from "./view";
import { readTrackerStatus } from "./tracker/store";
import { trackerSources } from "./tracker/apply";
import { emptyStatus, type SourceId } from "./series";

// The refresh routine: fetch each requested source that is due (or every requested one, from the Refresh button), and store
// its series with the source's status. A source already refreshing (another tab) is skipped rather than awaited: a Worker
// cannot wait on another request's downloads.
const busy=new Set<SourceId>();
const PAGE_ONLY:SourceId[]=["chain","scaling","eia","queues","charts"];
const secUserAgent=()=>env.SEC_USER_AGENT?.trim()||undefined;
const radarToken=()=>env.CLOUDFLARE_API_TOKEN?.trim()||undefined;

// The supply-chain stocks' closes stay on the server (GET /api/chain sends the map's figures instead), which keeps this
// payload from growing with every company added to the map; so do the scaling trends' points (GET /api/scaling) and the
// Power page's generator and queue tables (GET /api/power).
export async function pulseData(now=new Date()):Promise<PulseData>{
  const {series,status}=await readAll(),pages=Object.fromEntries(Object.entries(series).filter(([,s])=>!PAGE_ONLY.includes(s.source)));
  const extra=await readTrackerStatus().then(t=>trackerSources(t,now)).catch(()=>[]);
  return {now:now.toISOString(),series:pages,sources:sourceViews(status,series,now,{secConfigured:!!secUserAgent(),radarConfigured:!!radarToken(),busy:[...busy]}),extra};
}

// The supply-chain map from the stored closes and revenue.
export async function chainData():Promise<ChainView>{return chainView((await readAll()).series);}

export async function refresh(ids:SourceId[],force:boolean,now=new Date()):Promise<{ran:SourceId[];failed:SourceId[]}>{
  const {series,status}=await readAll(),userAgent=secUserAgent(),token=radarToken();
  const todo=[...new Set(ids)].filter(id=>!busy.has(id)&&!((id==="sec"||id==="cloud")&&!userAgent)&&!(id==="radar"&&!token)&&(force||isDue(status[id],SOURCES[id].schedule,now)||backfillFor(id,status[id],series,now)));
  const failed:SourceId[]=[];
  await Promise.all(todo.map(async id=>{
    busy.add(id);
    const prev=status[id]??emptyStatus(id),at=now.toISOString();
    try{
      const out=await FETCHERS[id]({fetch:(url,init)=>fetch(url,init),now,status:prev,stored:series,secUserAgent:userAgent,radarToken:token,force});
      await save(out.series,{...prev,fetchedAt:at,attemptedAt:at,error:null,warnings:out.warnings,etags:out.etags??prev.etags});
    }catch(e){
      failed.push(id);
      await save([],{...prev,attemptedAt:at,error:e instanceof Error?e.message:String(e)}).catch(()=>{});
    }finally{busy.delete(id);}
  }));
  return {ran:todo,failed};
}
