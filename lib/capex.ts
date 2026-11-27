import { calendarQuarter, fiscalLabel } from "./sec";
import { ratio, type Series } from "./series";
import { secSeriesId, type Company } from "./sources";

// Hyperscaler capex by calendar quarter, from the stored SEC series (USD). Pure functions only.
// Each company's fiscal quarter is counted in the calendar quarter holding most of it (Oracle's June–August is Q3).
export type CapexQuarter={quarter:string;byCompany:Record<string,number|null>;total:number;reported:number;complete:boolean;
  yoy:number|null;ttm:number|null;ttmYoy:number|null};
// The calendar quarter n quarters before another ("2025Q1", 1 → "2024Q4").
export const quarterBack=(q:string,n:number)=>{const y=Number(q.slice(0,4)),k=Number(q.slice(5))-1-n,yy=y+Math.floor(k/4);return `${yy}Q${((k%4)+4)%4+1}`;};

// Oldest first. total: the companies that have reported that quarter; complete: all of them have. yoy: like for like (only the
// companies reported in both quarters). ttm: the four quarters to this one, when all four are complete; ttmYoy against the
// four before.
// idOf: the series behind each company (capex by default; supplier revenue reuses these with revenueSeriesId).
export function capexQuarters(series:Record<string,Series>,companies:Company[],idOf:(ticker:string)=>string=secSeriesId):CapexQuarter[]{
  const by=new Map<string,Record<string,number>>();
  for(const c of companies){
    const s=series[idOf(c.ticker)];if(!s)continue;
    s.dates.forEach((end,i)=>{const q=calendarQuarter(end),row=by.get(q)??{};row[c.ticker]=s.values[i];by.set(q,row);});
  }
  const quarters=[...by.keys()].sort(),tickers=companies.map(c=>c.ticker),out=new Map<string,CapexQuarter>();
  for(const q of quarters){
    const row=by.get(q)!,present=tickers.filter(t=>row[t]!=null),total=present.reduce((s,t)=>s+row[t],0);
    const prior=by.get(quarterBack(q,4)),both=prior?present.filter(t=>prior[t]!=null):[];
    const yoy=both.length?ratio(both.reduce((s,t)=>s+row[t],0),both.reduce((s,t)=>s+prior![t],0)):null;
    out.set(q,{quarter:q,byCompany:Object.fromEntries(tickers.map(t=>[t,row[t]??null])),total,reported:present.length,complete:present.length===tickers.length,yoy,ttm:null,ttmYoy:null});
  }
  const ttmOf=(q:string)=>{const four=[0,1,2,3].map(n=>out.get(quarterBack(q,n)));return four.every(x=>x?.complete)?four.reduce((s,x)=>s+x!.total,0):null;};
  for(const row of out.values()){row.ttm=ttmOf(row.quarter);const before=ttmOf(quarterBack(row.quarter,4));row.ttmYoy=ratio(row.ttm,before);}
  return [...out.values()];
}
// The latest quarter every company has reported.
export const latestComplete=(rows:CapexQuarter[])=>[...rows].reverse().find(r=>r.complete)??null;

// Per company: its latest reported quarter, that quarter's growth on a year earlier, and its trailing four quarters.
// qoq: against the calendar quarter before.
export type CompanyCapex={ticker:string;name:string;end:string;quarter:string;fiscal:string;value:number;qoq:number|null;yoy:number|null;ttm:number|null;ttmYoy:number|null;filed:string|null;concept:string|null};
export function companyCapex(series:Record<string,Series>,companies:Company[],idOf:(ticker:string)=>string=secSeriesId):CompanyCapex[]{
  const out:CompanyCapex[]=[];
  for(const c of companies){
    const s=series[idOf(c.ticker)];if(!s?.dates.length)continue;
    const byQ=new Map(s.dates.map((d,i)=>[calendarQuarter(d),s.values[i]])),i=s.dates.length-1,q=calendarQuarter(s.dates[i]);
    const sum=(from:string)=>{const v=[0,1,2,3].map(n=>byQ.get(quarterBack(from,n)));return v.every(x=>x!=null)?v.reduce((a,b)=>a+b!,0):null;};
    const ttm=sum(q),filed=(s.meta?.filed as string[]|undefined)?.[i]??null;
    out.push({ticker:c.ticker,name:c.name,end:s.dates[i],quarter:q,fiscal:fiscalLabel(s.dates[i],c.fyEnd),value:s.values[i],qoq:ratio(s.values[i],byQ.get(quarterBack(q,1))),yoy:ratio(s.values[i],byQ.get(quarterBack(q,4))),
      ttm,ttmYoy:ratio(ttm,sum(quarterBack(q,4))),filed,concept:(s.meta?.concept as string|undefined)??null});
  }
  return out;
}
export const quarterLabel=(q:string)=>`Q${q.slice(5)} ${q.slice(0,4)}`;
