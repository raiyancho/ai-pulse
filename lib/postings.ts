import { addDays, lastPoint, ratio, valueOnOrBefore, type Series } from "./series";

// Indeed job postings indexes (Feb 1 2020 = 100) compared with all postings. Pure functions only.
export type PostingsRow={id:string;title:string;date:string;index:number;relative:number|null;ch3:number|null;ch12:number|null;relativeYearAgo:number|null};
// One row per series: the latest index, its level relative to all postings (software 60 vs all 100 → 0.6), its 3- and
// 12-month changes, and the relative level a year earlier.
export function postingsRow(s:Series,total:Series|undefined):PostingsRow|null{
  const last=lastPoint(s);if(!last)return null;
  const at=(days:number)=>valueOnOrBefore(s,addDays(last.date,-days))?.value??null;
  const totalNow=total?valueOnOrBefore(total,last.date)?.value??null:null,yearAgo=at(365),totalYearAgo=total?valueOnOrBefore(total,addDays(last.date,-365))?.value??null:null;
  return {id:s.id,title:s.title.replace(/ job postings$/,""),date:last.date,index:last.value,relative:totalNow?last.value/totalNow:null,
    ch3:ratio(last.value,at(91)),ch12:ratio(last.value,yearAgo),relativeYearAgo:yearAgo!=null&&totalYearAgo?yearAgo/totalYearAgo:null};
}
// Weekly chart rows (Fridays' values, or the latest day of each week) from a start day, to keep the chart light.
export function weeklyRows(list:Series[],from:string):Record<string,number|string>[]{
  const rows=new Map<string,Record<string,number|string>>();
  for(const s of list)s.dates.forEach((d,i)=>{
    if(d<from)return;
    const day=new Date(d+"T00:00:00Z").getUTCDay(),isLast=i===s.dates.length-1;
    if(day!==5&&!isLast)return;
    const row=rows.get(d)??{date:d};row[s.id]=s.values[i];rows.set(d,row);
  });
  return [...rows.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
