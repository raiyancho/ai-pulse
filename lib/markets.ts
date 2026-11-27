import { addDays, lastPoint, sameDayMonthsBack, valueOnOrBefore, type Series } from "./series";

// ETF returns, spreads and growth-of-100 lines from stored daily closes. Pure functions only.
export const WINDOWS=["1D","1W","1M","3M","6M","YTD","1Y","3Y","5Y"] as const;
export type Window=typeof WINDOWS[number];
// The day whose close a window's return starts from: the previous session for 1D, the last close of the prior year for YTD,
// otherwise the same calendar day that long ago (the close on or before it).
export function windowStart(series:Series,w:Window):string|null{
  const last=lastPoint(series);if(!last)return null;
  const d=last.date;
  switch(w){
    case "1D":return series.dates.at(-2)??null;
    case "1W":return addDays(d,-7);
    case "1M":return sameDayMonthsBack(d,1);
    case "3M":return sameDayMonthsBack(d,3);
    case "6M":return sameDayMonthsBack(d,6);
    case "YTD":return `${Number(d.slice(0,4))-1}-12-31`;
    case "1Y":return sameDayMonthsBack(d,12);
    case "3Y":return sameDayMonthsBack(d,36);
    case "5Y":return sameDayMonthsBack(d,60);
  }
}
// The return over a window: last close ÷ the close on or before the window's start − 1. Null when the series starts after
// that day (FAI before Nov 2024), so a short history is never shown as a full window.
export function windowReturn(series:Series|undefined,w:Window):number|null{
  if(!series)return null;
  const start=windowStart(series,w),last=lastPoint(series);
  if(!start||!last)return null;
  const base=valueOnOrBefore(series,start);
  return base&&base.value>0?last.value/base.value-1:null;
}
// Chart rows from a window's start: each series rebased to 100 on its first close in the window (the start day's close, or
// its first close after, for a series that begins later).
export function rebased(list:Series[],w:Window):Record<string,number|string>[]{
  const ref=list.find(s=>s.dates.length);if(!ref)return [];
  const start=windowStart(ref,w);if(!start)return [];
  const rows=new Map<string,Record<string,number|string>>();
  for(const s of list){
    const base=valueOnOrBefore(s,start)??(s.dates.length&&s.dates[0]>start?{date:s.dates[0],value:s.values[0]}:null);
    if(!base||base.value<=0)continue;
    s.dates.forEach((d,i)=>{if(d<base.date)return;const row=rows.get(d)??{date:d};row[s.id]=s.values[i]/base.value*100;rows.set(d,row);});
  }
  return [...rows.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}

// The return from the close on or before a day to the last close.
export function returnSince(series:Series|undefined,date:string):number|null{
  const last=lastPoint(series),base=series?valueOnOrBefore(series,date):null;
  return last&&base&&base.value>0?last.value/base.value-1:null;
}
// A fund younger than the longest window (5Y): its first close and its return since. Null for a fund with five years of
// closes, whose 5Y column already says it.
export function sinceListing(series:Series|undefined):{date:string;value:number}|null{
  if(!series?.dates.length)return null;
  const start=windowStart(series,"5Y");
  if(!start||series.dates[0]<=start||!(series.values[0]>0))return null;
  return {date:series.dates[0],value:series.values.at(-1)!/series.values[0]-1};
}
// A spread's return difference over a window: a's return minus b's (fractions; ×100 for percentage points). Null when either
// fund is younger than the window.
export function spreadReturn(a:Series|undefined,b:Series|undefined,w:Window):number|null{
  const x=windowReturn(a,w),y=windowReturn(b,w);
  return x==null||y==null?null:x-y;
}
// Relative strength: a's close ÷ b's on each day both have one, rebased to 100 on b's window start (the last common close on
// or before it, or the first common close after it when a is younger). A rising line means a is outperforming; its end − 100
// is a's return relative to b, (1 + a) ÷ (1 + b) − 1, close to but not the same as the return difference.
export function relativeStrength(pairs:{key:string;a:Series;b:Series}[],w:Window):Record<string,number|string>[]{
  const rows=new Map<string,Record<string,number|string>>();
  for(const {key,a,b} of pairs){
    const start=windowStart(b,w);if(!start)continue;
    const bOn=new Map(b.dates.map((d,i)=>[d,b.values[i]]));
    const both=a.dates.flatMap((d,i)=>{const y=bOn.get(d);return y&&y>0&&a.values[i]>0?[{d,r:a.values[i]/y}]:[];});
    let k=both.length?0:-1;
    for(let i=0;i<both.length&&both[i].d<=start;i++)k=i;
    if(k<0)continue;
    const base=both[k].r;
    for(const x of both.slice(k)){const row=rows.get(x.d)??{date:x.d};row[key]=x.r/base*100;rows.set(x.d,row);}
  }
  return [...rows.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
