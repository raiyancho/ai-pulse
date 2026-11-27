import { quarterBack } from "./capex";
import { cloudSeriesId } from "./cloud";
import { calendarQuarter, fiscalLabel } from "./sec";
import { COMPANIES, secSeriesId, type Company } from "./sources";
import { ratio, type Series } from "./series";

// What the build-out spends against what it earns, by calendar quarter, from the stored SEC series. Pure functions only.
// Each company's fiscal quarter counts in the calendar quarter holding most of it (lib/sec.ts calendarQuarter: Microsoft's
// July–September is Q3, Oracle's June–August is Q3 and its December–February Q1), so a sum only adds like quarters.
// Each company's cloud is its broadest line, so nothing counts twice (Azure sits inside the Microsoft Cloud, OCI inside Oracle
// cloud). That is all cloud revenue, software included (commercial Microsoft 365, Workspace, Oracle's cloud applications),
// not AI alone. Meta sells no cloud: its capex counts with nothing against it.
export const CLOUD_OF:Record<string,string|null>={AMZN:"aws",MSFT:"microsoft-cloud",GOOGL:"google-cloud",ORCL:"oracle-cloud",META:null};
// Which companies a comparison covers. Oracle tagged its cloud lines from fiscal 2026, so its history (and the wider scopes')
// starts with its quarter to August 2024; the big three's goes back to 2023.
export const SCOPES=[
  {id:"Big three",tickers:["AMZN","MSFT","GOOGL"],note:"Amazon, Microsoft and Alphabet against AWS, the Microsoft Cloud and Google Cloud"},
  {id:"With Oracle",tickers:["AMZN","MSFT","GOOGL","ORCL"],note:"The big three and Oracle against the four clouds"},
  {id:"All five",tickers:["AMZN","MSFT","GOOGL","ORCL","META"],note:"The Pulse headline's five, Meta's capex included, against the four clouds"},
] as const;
export type ScopeId=typeof SCOPES[number]["id"];
// Operating cash flow, read beside the capex (lib/fetchers.ts sec).
export const OCF_CONCEPT="NetCashProvidedByUsedInOperatingActivities";
export const ocfSeriesId=(ticker:string)=>`sec:ocf:${ticker}`;

// A series by calendar quarter.
export function byQuarter(s:Series|undefined):Map<string,number>{const m=new Map<string,number>();s?.dates.forEach((d,i)=>m.set(calendarQuarter(d),s.values[i]));return m;}
// Several companies' quarter added up: null when any of them lacks it.
const sumOf=(maps:Map<string,number>[],q:string)=>{let t=0;for(const m of maps){const v=m.get(q);if(v==null)return null;t+=v;}return t;};
// The four quarters to q added up: null when any is missing.
export function trailing(get:(q:string)=>number|null|undefined,q:string){let t=0;for(let n=0;n<4;n++){const v=get(quarterBack(q,n));if(v==null)return null;t+=v;}return t;}
const minus=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null?null:a-b;

// One row per calendar quarter, oldest first. capex and cloud: the quarter, only once every company in the scope has reported
// it (reported: how many have, both lines where it has a cloud). capexTtm, cloudTtm: the four quarters to this one, complete
// quarters only; ratio: capex per dollar of cloud revenue over them. capexChange, cloudChange: the quarter against the same
// quarter a year earlier, in dollars; perDollar: capex added per dollar of cloud revenue added (null unless revenue grew).
export type CapexRevenueRow={quarter:string;reported:number;of:number;capex:number|null;cloud:number|null;capexTtm:number|null;cloudTtm:number|null;
  ratio:number|null;capexChange:number|null;cloudChange:number|null;perDollar:number|null};
export function capexRevenue(series:Record<string,Series>,tickers:readonly string[]):CapexRevenueRow[]{
  const capex=tickers.map(t=>byQuarter(series[secSeriesId(t)])),cloud=tickers.map(t=>CLOUD_OF[t]?byQuarter(series[cloudSeriesId(CLOUD_OF[t]!,"revenue")]):null);
  const clouds=cloud.filter((m):m is Map<string,number>=>!!m),firstCloud=clouds.map(m=>[...m.keys()].sort()[0]).sort()[0];
  if(!clouds.length||!firstCloud)return [];
  const quarters=[...new Set([...capex,...clouds].flatMap(m=>[...m.keys()]))].filter(q=>q>=firstCloud).sort();
  const capexOn=(q:string)=>sumOf(capex,q),cloudOn=(q:string)=>sumOf(clouds,q);
  return quarters.map(q=>{
    const capexTtm=trailing(capexOn,q),cloudTtm=trailing(cloudOn,q),capexChange=minus(capexOn(q),capexOn(quarterBack(q,4))),cloudChange=minus(cloudOn(q),cloudOn(quarterBack(q,4)));
    return {quarter:q,reported:tickers.filter((_,i)=>capex[i].has(q)&&(!cloud[i]||cloud[i]!.has(q))).length,of:tickers.length,capex:capexOn(q),cloud:cloudOn(q),
      capexTtm,cloudTtm,ratio:capexTtm!=null&&cloudTtm?capexTtm/cloudTtm:null,capexChange,cloudChange,perDollar:capexChange!=null&&cloudChange!=null&&cloudChange>0?capexChange/cloudChange:null};
  });
}
// The latest row with a trailing ratio, and the row a year before it.
export function latestRatio(rows:CapexRevenueRow[]){
  const now=[...rows].reverse().find(r=>r.ratio!=null)??null,then=now?rows.find(r=>r.quarter===quarterBack(now.quarter,4))??null:null;
  return now&&{now,then,capexGrowth:ratio(now.capexTtm,then?.capexTtm),cloudGrowth:ratio(now.cloudTtm,then?.cloudTtm)};
}
// The rows from the first to the last that pass, keeping any gap between them (a missing quarter stays a gap on the chart).
export function span<T>(rows:T[],keep:(r:T)=>boolean){const a=rows.findIndex(keep),b=rows.findLastIndex(keep);return a<0?[]:rows.slice(a,b+1);}

// Funding strain: one company's trailing four quarters by calendar quarter, oldest first: operating cash flow, capex, capex as
// a share of operating cash flow (null if that is not positive) and free cash flow after capex (operating cash flow − capex).
// end: the company's own last day of the quarter.
export type FundingPoint={quarter:string;end:string;ocf:number;capex:number;share:number|null;fcf:number};
export function funding(series:Record<string,Series>,ticker:string):FundingPoint[]{
  const o=series[ocfSeriesId(ticker)],ocf=byQuarter(o),capex=byQuarter(series[secSeriesId(ticker)]);
  const ends=new Map(o?.dates.map(d=>[calendarQuarter(d),d])??[]);
  return [...ocf.keys()].sort().flatMap(q=>{
    const a=trailing(x=>ocf.get(x),q),c=trailing(x=>capex.get(x),q);
    return a==null||c==null?[]:[{quarter:q,end:ends.get(q)!,ocf:a,capex:c,share:a>0?c/a:null,fcf:a-c}];
  });
}
// Per company: its latest trailing four quarters under its own fiscal label, and the same a year earlier.
export type FundingRow={company:Company;fiscal:string;latest:FundingPoint;yearAgo:FundingPoint|null};
export function fundingRows(series:Record<string,Series>,companies:Company[]=COMPANIES):FundingRow[]{
  return companies.flatMap(c=>{
    const points=funding(series,c.ticker),latest=points.at(-1);if(!latest)return [];
    return [{company:c,fiscal:fiscalLabel(latest.end,c.fyEnd),latest,yearAgo:points.find(p=>p.quarter===quarterBack(latest.quarter,4))??null}];
  });
}
// The companies together, for the latest calendar quarter all of them have (and a year earlier, when all have that too).
export type FundingTotal={quarter:string;ocf:number;capex:number;share:number|null;fcf:number};
export function fundingTotal(series:Record<string,Series>,companies:Company[]=COMPANIES):{now:FundingTotal;then:FundingTotal|null}|null{
  const by=companies.map(c=>new Map(funding(series,c.ticker).map(p=>[p.quarter,p])));
  const at=(q:string):FundingTotal|null=>{
    const p=by.map(m=>m.get(q));if(p.some(x=>!x))return null;
    const ocf=p.reduce((s,x)=>s+x!.ocf,0),capex=p.reduce((s,x)=>s+x!.capex,0);
    return {quarter:q,ocf,capex,share:ocf>0?capex/ocf:null,fcf:ocf-capex};
  };
  const q=[...new Set(by.flatMap(m=>[...m.keys()]))].sort().reverse().find(x=>at(x));
  return q?{now:at(q)!,then:at(quarterBack(q,4))}:null;
}
// Chart rows: each company's capex as a share of its operating cash flow (%), by calendar quarter.
export function fundingChart(series:Record<string,Series>,companies:Company[]=COMPANIES):Record<string,number|string|null>[]{
  const by=new Map<string,Record<string,number|string|null>>();
  for(const c of companies)for(const p of funding(series,c.ticker)){const r=by.get(p.quarter)??{quarter:p.quarter};r[c.ticker]=p.share==null?null:p.share*100;by.set(p.quarter,r);}
  return [...by.values()].sort((a,b)=>String(a.quarter).localeCompare(String(b.quarter)));
}
