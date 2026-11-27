import { z } from "zod";

// A stored series: one document per series in the documents table (key series:<id>), replaced whole on each refresh that
// brought new data. Dates are ISO days (YYYY-MM-DD; a week is its Monday, a two-week survey period its last
// day of collection, a month its first day, a quarter its last); values
// line up with them; irregular: points at their own dates (a chip's release, a model's publication).
export const SOURCE_IDS=["bls","indeed","sec","yahoo","twse","sia","chain","openrouter","census","ramp","cloud","radar","scaling","eia","queues","charts"] as const;
export type SourceId=typeof SOURCE_IDS[number];
export const seriesSchema=z.object({
  id:z.string(),source:z.enum(SOURCE_IDS),title:z.string(),unit:z.string(),
  frequency:z.enum(["daily","weekly","biweekly","monthly","quarterly","irregular"]),fetchedAt:z.string(),
  dates:z.array(z.string()),values:z.array(z.number()),
  meta:z.record(z.string(),z.unknown()).optional(),
});
export type Series=z.infer<typeof seriesSchema>;
// One document per source (key source:<id>): when it last brought data, when it was last tried, and what went wrong.
// etags: the content tag of each large download, so an unchanged file is not downloaded again.
export const statusSchema=z.object({
  source:z.enum(SOURCE_IDS),fetchedAt:z.string().nullable(),attemptedAt:z.string().nullable(),
  error:z.string().nullable(),warnings:z.array(z.string()).default([]),
  etags:z.record(z.string(),z.string()).default({}),
});
export type SourceStatus=z.infer<typeof statusSchema>;
export const emptyStatus=(source:SourceId):SourceStatus=>({source,fetchedAt:null,attemptedAt:null,error:null,warnings:[],etags:{}});

export type Point={date:string;value:number};
export const lastPoint=(s:Series|undefined|null):Point|null=>s&&s.dates.length?{date:s.dates.at(-1)!,value:s.values.at(-1)!}:null;
// The value on a date, exactly (monthly and quarterly series).
export function valueOn(s:Series,date:string):number|null{const i=s.dates.lastIndexOf(date);return i<0?null:s.values[i];}
// The latest value on or before a date (daily series, where weekends and holidays have none). Null before the first.
export function valueOnOrBefore(s:Series,date:string):Point|null{
  let lo=0,hi=s.dates.length-1,found=-1;
  while(lo<=hi){const mid=(lo+hi)>>1;if(s.dates[mid]<=date){found=mid;lo=mid+1;}else hi=mid-1;}
  return found<0?null:{date:s.dates[found],value:s.values[found]};
}
// A month's first day, n months before (or after, negative n) another month's first day.
export function monthsBack(date:string,n:number){
  const y=Number(date.slice(0,4)),m=Number(date.slice(5,7))-1-n,d=new Date(Date.UTC(y,m,1));
  return d.toISOString().slice(0,10);
}
// A calendar day shifted by days (negative: earlier).
export function addDays(date:string,days:number){return new Date(Date.parse(date+"T00:00:00Z")+days*86400_000).toISOString().slice(0,10);}
// The same calendar day n months earlier, clamped to the month's end (Mar 31 → Feb 28).
export function sameDayMonthsBack(date:string,n:number){
  const y=Number(date.slice(0,4)),m=Number(date.slice(5,7))-1-n,d=Number(date.slice(8,10));
  const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  return new Date(Date.UTC(y,m,Math.min(d,last))).toISOString().slice(0,10);
}
export const ratio=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null||b===0?null:a/b-1;
