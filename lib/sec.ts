import { z } from "zod";
import { addDays } from "./series";

// SEC EDGAR's XBRL company-concept API: every value a company has filed for one tag, e.g.
// https://data.sec.gov/api/xbrl/companyconcept/CIK0000789019/us-gaap/PaymentsToAcquirePropertyPlantAndEquipment.json
// Cash-flow lines are reported year to date (a 10-Q's Q2 figure covers six months; the 10-K's, the whole year), so a quarter is
// the difference between two year-to-date figures with the same start. Pure functions only.
export const conceptUrl=(cik:string,concept:string)=>`https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/${concept}.json`;

const factSchema=z.object({start:z.string().optional(),end:z.string(),val:z.number(),accn:z.string().optional(),form:z.string().optional(),filed:z.string().optional()}).passthrough();
const conceptSchema=z.object({tag:z.string().optional(),label:z.string().nullish(),units:z.record(z.string(),z.array(factSchema))});
export type Fact={start:string;end:string;val:number;form:string;filed:string};
export type Quarter={start:string;end:string;value:number;filed:string;derived:boolean};
const FORMS=new Set(["10-Q","10-K","10-Q/A","10-K/A","10-KT"]);

// The USD duration facts from 10-Qs and 10-Ks; for a period filed more than once (each later report repeats it as a
// comparative, sometimes restated), the latest filing's value.
export function parseConcept(json:unknown):{label:string|null;facts:Fact[]}{
  const c=conceptSchema.parse(json),latest=new Map<string,Fact>();
  for(const f of c.units.USD??[]){
    if(!f.start||!FORMS.has(f.form??""))continue;
    const fact={start:f.start,end:f.end,val:f.val,form:f.form!,filed:f.filed??""},key=`${f.start}/${f.end}`,prev=latest.get(key);
    if(!prev||fact.filed>=prev.filed)latest.set(key,fact);
  }
  return {label:c.label??null,facts:[...latest.values()].sort((a,b)=>a.end.localeCompare(b.end)||a.start.localeCompare(b.start))};
}
const days=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400_000);
const isQuarter=(n:number)=>n>=80&&n<=100;

// Quarterly values, oldest first: periods filed as a quarter, plus each year-to-date figure minus the one a quarter shorter
// with the same start (Q4 = full year − nine months). A filed quarter wins over a derived one for the same end.
export function quarterly(facts:Fact[]):Quarter[]{
  const byEnd=new Map<string,Quarter>();
  for(const f of facts)if(isQuarter(days(f.start,f.end)))byEnd.set(f.end,{start:f.start,end:f.end,value:f.val,filed:f.filed,derived:false});
  const byStart=new Map<string,Fact[]>();
  for(const f of facts){const g=byStart.get(f.start)??[];g.push(f);byStart.set(f.start,g);}
  for(const group of byStart.values()){
    group.sort((a,b)=>a.end.localeCompare(b.end));
    for(let i=1;i<group.length;i++){
      const shorter=group[i-1],longer=group[i];
      if(!isQuarter(days(shorter.end,longer.end))||byEnd.has(longer.end))continue;
      byEnd.set(longer.end,{start:addDays(shorter.end,1),end:longer.end,value:longer.val-shorter.val,filed:longer.filed,derived:true});
    }
  }
  return [...byEnd.values()].sort((a,b)=>a.end.localeCompare(b.end));
}
// The calendar quarter a fiscal quarter is counted in: the one holding most of it (Oracle's June–August quarter is Q3), found
// from the day 45 days before its end.
export function calendarQuarter(end:string){
  const mid=addDays(end,-45);
  return `${mid.slice(0,4)}Q${Math.ceil(Number(mid.slice(5,7))/3)}`;
}
// The company's own name for a quarter ("FY26 Q1" for Microsoft's July–September), from the month its fiscal year ends.
export function fiscalLabel(end:string,fyEnd:number){
  const mid=addDays(end,-45),y=Number(mid.slice(0,4)),m=Number(mid.slice(5,7));
  const fy=m>fyEnd?y+1:y,q=Math.floor(((m-fyEnd-1+12)%12)/3)+1;
  return fyEnd===12?`Q${q} ${fy}`:`FY${String(fy).slice(2)} Q${q}`;
}
