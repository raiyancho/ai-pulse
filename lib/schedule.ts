import type { SourceStatus } from "./series";

// When each source usually publishes, in New York time: a time of day on given weekdays (0 Sunday … 6 Saturday). A source is
// due once its last fetch is older than the latest such time, so it is fetched at most once per release day, on the first page
// load after the release (or from the Refresh button). Public holidays just cost one unneeded check.
export type Schedule={time:string;days:number[]};
const TZ="America/New_York";
// A failed attempt is tried again on a page load an hour later, rather than waiting for the next release.
export const RETRY_MS=3600_000;

const formatter=new Intl.DateTimeFormat("en-US",{timeZone:TZ,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
// New York wall-clock fields for an instant.
function wall(t:number){
  const p=Object.fromEntries(formatter.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
  return {y:Number(p.year),m:Number(p.month),d:Number(p.day),h:Number(p.hour),min:Number(p.minute),s:Number(p.second)};
}
// The instant when New York's clock reads this date and time (EST or EDT, whichever is in force then).
export function newYorkTime(y:number,m:number,d:number,h:number,min:number){
  const guess=Date.UTC(y,m-1,d,h,min);
  const offset=(t:number)=>{const w=wall(t);return Date.UTC(w.y,w.m-1,w.d,w.h,w.min,w.s)-t;};
  let t=guess-offset(guess);t=guess-offset(t);
  return new Date(t);
}
// New York's calendar day for an instant, as YYYY-MM-DD.
export function newYorkDay(at:Date){const w=wall(at.getTime());return `${w.y}-${String(w.m).padStart(2,"0")}-${String(w.d).padStart(2,"0")}`;}

// The latest scheduled release at or before now.
export function lastRelease(schedule:Schedule,now:Date):Date{
  const [h,min]=schedule.time.split(":").map(Number),w=wall(now.getTime());
  for(let back=0;back<8;back++){
    const day=new Date(Date.UTC(w.y,w.m-1,w.d-back)),at=newYorkTime(day.getUTCFullYear(),day.getUTCMonth()+1,day.getUTCDate(),h,min);
    if(schedule.days.includes(day.getUTCDay())&&at<=now)return at;
  }
  throw new Error("A schedule needs at least one weekday.");
}
// The next scheduled release after now.
export function nextRelease(schedule:Schedule,now:Date):Date{
  const [h,min]=schedule.time.split(":").map(Number),w=wall(now.getTime());
  for(let ahead=0;ahead<9;ahead++){
    const day=new Date(Date.UTC(w.y,w.m-1,w.d+ahead)),at=newYorkTime(day.getUTCFullYear(),day.getUTCMonth()+1,day.getUTCDate(),h,min);
    if(schedule.days.includes(day.getUTCDay())&&at>now)return at;
  }
  throw new Error("A schedule needs at least one weekday.");
}
// Whether a source should be fetched on this page load: never fetched, or its last fetch predates the latest release, unless
// it was already tried since that release (then only after a failure, an hour on).
export function isDue(status:Pick<SourceStatus,"fetchedAt"|"attemptedAt"|"error">|null|undefined,schedule:Schedule,now:Date){
  const release=lastRelease(schedule,now).getTime();
  if(status?.fetchedAt&&Date.parse(status.fetchedAt)>=release)return false;
  if(status?.attemptedAt){
    const tried=Date.parse(status.attemptedAt);
    if(tried>=release&&!(status.error&&now.getTime()-tried>=RETRY_MS))return false;
  }
  return true;
}
