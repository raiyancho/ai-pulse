import { capexQuarters, type CapexQuarter } from "./capex";
import { ACCELERATORS, COMPANIES, SUPPLIERS, TAIWAN, revenueSeriesId, twseSeriesId, type TaiwanCompany } from "./sources";
import { lastPoint, monthsBack, ratio, valueOn, type Series } from "./series";

// The supply side of AI compute, from stored series. Pure functions only.

// The accelerator makers' revenue (Nvidia, AMD, Broadcom) by calendar quarter, like the capex table.
export const acceleratorQuarters=(series:Record<string,Series>):CapexQuarter[]=>capexQuarters(series,SUPPLIERS.filter(s=>ACCELERATORS.includes(s.ticker)),revenueSeriesId);

// Demand against supply by calendar quarter: the hyperscalers' capex and the accelerator makers' revenue, each counted only
// when every company has reported the quarter. ratio: accelerator revenue per dollar of hyperscaler capex. It is not a closed
// loop (the chips also go to other clouds, labs, sovereigns and enterprises, and capex also buys buildings and power), but its
// trend shows whether chip sales keep pace with the spending.
export type DemandSupplyRow={quarter:string;capex:number|null;accelerators:number|null;byAccelerator:Record<string,number|null>;ratio:number|null};
export function demandSupply(series:Record<string,Series>):DemandSupplyRow[]{
  const capex=new Map(capexQuarters(series,COMPANIES).map(r=>[r.quarter,r])),acc=new Map(acceleratorQuarters(series).map(r=>[r.quarter,r]));
  return [...new Set([...capex.keys(),...acc.keys()])].sort().map(quarter=>{
    const c=capex.get(quarter),a=acc.get(quarter),cv=c?.complete?c.total:null,av=a?.complete?a.total:null;
    return {quarter,capex:cv,accelerators:av,byAccelerator:a?.byCompany??{},ratio:cv&&av!=null?av/cv:null};
  });
}

// Taiwan monthly revenue per company: the latest month, its change on the month before and on a year earlier, the year to date
// against the same months a year earlier, and the latest three months against the same three a year earlier (shipments are
// lumpy month to month).
export type TaiwanRow=TaiwanCompany&{month:string;value:number;mom:number|null;yoy:number|null;ytd:number|null;threeMonth:number|null};
// One company's months added up, or several companies' one month (null when any is missing).
const sumMonths=(s:Series,months:string[])=>{const v=months.map(m=>valueOn(s,m));return v.every(x=>x!=null)?v.reduce((a,b)=>a+b!,0):null;};
const sumCompanies=(list:Series[],month:string)=>{const v=list.map(s=>valueOn(s,month));return v.every(x=>x!=null)?v.reduce((a,b)=>a+b!,0):null;};
export function taiwanRows(series:Record<string,Series>,companies:TaiwanCompany[]=TAIWAN):TaiwanRow[]{
  return companies.flatMap(c=>{
    const s=series[twseSeriesId(c.code)],last=lastPoint(s);if(!s||!last)return [];
    const back=(n:number)=>monthsBack(last.date,n),ytdMonths=Array.from({length:Number(last.date.slice(5,7))},(_,i)=>back(i)),three=[0,1,2].map(back);
    return [{...c,month:last.date,value:last.value,mom:ratio(last.value,valueOn(s,back(1))),yoy:ratio(last.value,valueOn(s,back(12))),
      ytd:ratio(sumMonths(s,ytdMonths),sumMonths(s,ytdMonths.map(m=>monthsBack(m,12)))),threeMonth:ratio(sumMonths(s,three),sumMonths(s,three.map(m=>monthsBack(m,12))))}];
  });
}
// Several companies' combined month: the latest month all of them have filed, and its growth on a year earlier (null when one
// lacks the year-earlier month).
export function combinedMonth(series:Record<string,Series>,codes:string[]):{month:string;value:number;yoy:number|null}|null{
  const list=codes.map(c=>series[twseSeriesId(c)]);if(list.some(s=>!s?.dates.length))return null;
  const month=list.map(s=>s.dates.at(-1)!).sort()[0],now=sumCompanies(list,month),before=sumCompanies(list,monthsBack(month,12));
  return now==null?null:{month,value:now,yoy:ratio(now,before)};
}
// NT$ thousands (as MOPS files them) to "NT$511.9B" or "NT$2,037.4B".
export const ntd=(thousands:number|null|undefined)=>{if(thousands==null)return "—";const d=thousands>=1e8?1:2;return `NT$${(thousands/1e6).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d})}B`;};
