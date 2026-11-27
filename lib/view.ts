import { RADAR_SETUP } from "./radar";
import { CHAIN_PRICES } from "./chain";
import { ETF_PRICES, backfillDue, type PriceList } from "./etfs";
import { isDue, nextRelease } from "./schedule";
import { SOURCES } from "./sources";
import { SOURCE_IDS, emptyStatus, type Series, type SourceId, type SourceStatus } from "./series";

// What the pages receive from GET /api/data: every stored series and, per source, how fresh it is. Pure (no database).
export type SourceView={id:SourceId;name:string;short:string;cadence:string;url:string;fetchedAt:string|null;attemptedAt:string|null;error:string|null;
  warnings:string[];due:boolean;nextCheck:string;latest:string|null;series:number;setup:string|null;busy:boolean};
// Sources outside the release schedules above, shown in the same lists: the compute tracker's Epoch AI download and its daily
// research run (lib/tracker/apply.ts trackerSources).
export type ExtraSource={id:string;name:string;short:string;cadence:string;url:string;latest:string|null;fetchedAt:string|null;nextCheck:string|null;
  state:{text:string;cls:"ok"|"pending"|"failed"};note:string|null};
export type PulseData={now:string;series:Record<string,Series>;sources:SourceView[];extra:ExtraSource[]};
// The Yahoo sources, also due when a symbol on their list has no stored prices yet (see backfillDue).
const PRICE_LISTS:Partial<Record<SourceId,PriceList>>={yahoo:ETF_PRICES,chain:CHAIN_PRICES};
export const backfillFor=(id:SourceId,status:SourceStatus|undefined,series:Record<string,Series>,now:Date)=>{const list=PRICE_LISTS[id];return !!list&&backfillDue(status,series,now,list);};
export const SEC_SETUP="Add a SEC_USER_AGENT line (your name and a contact email) to .dev.vars and relaunch; see .dev.vars.example.";

export function sourceViews(status:Partial<Record<SourceId,SourceStatus>>,series:Record<string,Series>,now:Date,opts:{secConfigured:boolean;radarConfigured?:boolean;busy:SourceId[]}):SourceView[]{
  return SOURCE_IDS.map(id=>{
    const s=status[id]??emptyStatus(id),info=SOURCES[id],own=Object.values(series).filter(x=>x.source===id);
    const setup=(id==="sec"||id==="cloud")&&!opts.secConfigured?SEC_SETUP:id==="radar"&&!opts.radarConfigured?RADAR_SETUP:null;
    const latest=own.reduce<string|null>((m,x)=>{const d=x.dates.at(-1);return d&&(!m||d>m)?d:m;},null);
    return {id,name:info.name,short:info.short,cadence:info.cadence,url:info.url,fetchedAt:s.fetchedAt,attemptedAt:s.attemptedAt,error:s.error,warnings:s.warnings,
      due:!setup&&(isDue(s,info.schedule,now)||backfillFor(id,s,series,now)),nextCheck:nextRelease(info.schedule,now).toISOString(),latest,series:own.length,setup,busy:opts.busy.includes(id)};
  });
}
