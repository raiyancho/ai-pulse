import { lastPoint, monthsBack, ratio, valueOn, type Series } from "./series";
import { COMBINED, TOTAL_NONFARM, blsSeriesId, type Industry } from "./sources";

// Payroll decomposition from the stored BLS series (thousands of jobs). Pure functions only.
// CHATGPT: the month ChatGPT launched (Nov 30, 2022); "since ChatGPT" compares with that month's level.
export const CHATGPT="2022-11-01";
export type EmploymentRow=Industry&{date:string;level:number;ch1:number|null;ch12:number|null;pct1:number|null;pct12:number|null;
  share:number|null;contrib12:number|null;sinceChatGPT:number|null};

// One row per industry with data: the latest level, its 1- and 12-month changes (jobs and %), its share of total nonfarm, its
// contribution to total nonfarm's 12-month growth (percentage points; the supersectors' contributions add up to the total's
// growth) and its change since ChatGPT.
export function employmentRows(series:Record<string,Series>,industries:Industry[]):EmploymentRow[]{
  const total=series[blsSeriesId(TOTAL_NONFARM)],rows:EmploymentRow[]=[];
  for(const ind of industries){
    const s=series[blsSeriesId(ind.id)],last=lastPoint(s);
    if(!s||!last)continue;
    const before=(n:number)=>valueOn(s,monthsBack(last.date,n)),prev=before(1),year=before(12),then=valueOn(s,CHATGPT);
    const totalNow=total?valueOn(total,last.date):null,totalYear=total?valueOn(total,monthsBack(last.date,12)):null;
    rows.push({...ind,date:last.date,level:last.value,ch1:prev==null?null:last.value-prev,ch12:year==null?null:last.value-year,
      pct1:ratio(last.value,prev),pct12:ratio(last.value,year),share:totalNow?last.value/totalNow:null,
      contrib12:year==null||!totalYear?null:(last.value-year)/totalYear,sinceChatGPT:ratio(last.value,then)});
  }
  return rows;
}
// Several series summed month by month (only months where all of them have a value), e.g. the core tech industries.
export function sumSeries(list:Series[],id:string,title:string):Series|null{
  if(!list.length)return null;
  const maps=list.map(s=>new Map(s.dates.map((d,i)=>[d,s.values[i]]))),dates=list[0].dates.filter(d=>maps.every(m=>m.has(d)));
  return {...list[0],id,title,dates,values:dates.map(d=>maps.reduce((t,m)=>t+m.get(d)!,0))};
}

// The stored series plus the combined lines (all education), each the month-by-month sum of its parts, under its own ID.
export function withCombined(series:Record<string,Series>):Record<string,Series>{
  const out={...series};
  for(const c of COMBINED){
    const parts=c.parts.map(id=>series[blsSeriesId(id)]);
    const sum=parts.every(Boolean)?sumSeries(parts as Series[],blsSeriesId(c.id),c.title):null;
    if(sum)out[sum.id]=sum;
  }
  return out;
}
// Chart rows, one per month from `from`: each series as an index (its level in the first month = 100) or as its 12-month %
// change. A series with no value in the first month starts at its first value.
export type ChartMode="index"|"yoy"|"level";
export function chartRows(list:Series[],from:string,mode:ChartMode):Record<string,number|string>[]{
  const byDate=new Map<string,Record<string,number|string>>();
  for(const s of list){
    const values=new Map(s.dates.map((d,i)=>[d,s.values[i]]));
    let base:number|null=null;
    s.dates.forEach((d,i)=>{
      if(d<from)return;
      const v=s.values[i];let out:number|null;
      if(mode==="index"){base??=v;out=base?v/base*100:null;}
      else if(mode==="yoy"){const y=values.get(monthsBack(d,12));out=y?(v/y-1)*100:null;}
      else out=v;
      if(out==null)return;
      const row=byDate.get(d)??{date:d};row[s.id]=out;byDate.set(d,row);
    });
  }
  return [...byDate.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
