import { calendarQuarter, fiscalLabel, quarterly, type Fact, type Quarter } from "./sec";
import type { Series } from "./series";

// The big clouds' revenue, from the companies' own 10-Qs and 10-Ks. The SEC's company APIs leave out facts filed under a
// segment or product, so each filing's XBRL instance (<document>_htm.xml beside the filing) is read for the facts tagged
// with the cloud's member and nothing else: AWS and Google Cloud as segments (with their operating income), Azure and the
// Microsoft Cloud as products, Oracle's cloud (infrastructure plus applications) and its infrastructure (OCI) alone. A 10-Q
// repeats the year-earlier quarter, and a 10-K's full year less the nine months gives the fourth quarter (lib/sec.ts
// quarterly). Microsoft first tagged Azure alone in its September 2026 quarter, and Oracle its cloud lines in fiscal 2026;
// before that they reported broader lines, which are not mixed in. Backlog is each company's remaining performance
// obligations, company-wide (mostly the cloud), from the SEC's concept API.
export type CloudLine={id:string;ticker:string;cik:string;name:string;member:string;income?:boolean;color:string;note:string};
export const CLOUD_LINES:CloudLine[]=[
  {id:"aws",ticker:"AMZN",cik:"0001018724",name:"AWS",member:"amzn:AmazonWebServicesSegmentMember",income:true,color:"#eb6834",note:"Amazon's AWS segment"},
  {id:"azure",ticker:"MSFT",cik:"0000789019",name:"Azure",member:"msft:AzureMember",color:"#2a78d6",note:"Azure revenue, tagged alone from Microsoft's September 2026 quarter"},
  {id:"microsoft-cloud",ticker:"MSFT",cik:"0000789019",name:"Microsoft Cloud",member:"msft:MicrosoftCloudMember",color:"#2a78d6",note:"Azure, commercial Microsoft 365, Dynamics 365 and other commercial cloud"},
  {id:"google-cloud",ticker:"GOOGL",cik:"0001652044",name:"Google Cloud",member:"goog:GoogleCloudMember",income:true,color:"#1baf7a",note:"Alphabet's Google Cloud segment (GCP and Workspace)"},
  {id:"oracle-cloud",ticker:"ORCL",cik:"0001341439",name:"Oracle cloud",member:"orcl:CloudRevenuesMember",color:"#e34948",note:"Oracle's cloud infrastructure plus cloud applications"},
  {id:"oci",ticker:"ORCL",cik:"0001341439",name:"Oracle OCI",member:"orcl:CloudInfrastructureMember",color:"#e34948",note:"Oracle Cloud Infrastructure alone"},
];
export const CLOUD_COMPANIES=[...new Map(CLOUD_LINES.map(l=>[l.ticker,{ticker:l.ticker,cik:l.cik}])).values()];
export const cloudSeriesId=(line:string,measure:"revenue"|"income")=>`cloud:${line}:${measure}`;
// Backlog (remaining performance obligations): each company's total, and Google Cloud's own where Alphabet tags it. Amazon's
// total is mostly AWS and Microsoft's nearly all commercial; Oracle reports one figure.
export type BacklogLine={id:string;ticker:string;cik:string;name:string;member:string|null};
export const BACKLOG_LINES:BacklogLine[]=[{id:"amazon",ticker:"AMZN",cik:"0001018724",name:"Amazon",member:null},{id:"microsoft",ticker:"MSFT",cik:"0000789019",name:"Microsoft",member:null},
  {id:"alphabet",ticker:"GOOGL",cik:"0001652044",name:"Alphabet",member:null},{id:"google-cloud",ticker:"GOOGL",cik:"0001652044",name:"Google Cloud",member:"goog:GoogleCloudMember"},
  {id:"oracle",ticker:"ORCL",cik:"0001341439",name:"Oracle",member:null}];
export const backlogSeriesId=(id:string)=>`cloud:backlog:${id}`;
const REVENUE_TAGS=["us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax","us-gaap:Revenues"],INCOME_TAGS=["us-gaap:OperatingIncomeLoss"],RPO="us-gaap:RevenueRemainingPerformanceObligation";
// How far back the first fetch reads filings (each also carries the year-earlier quarter).
export const BACKFILL_YEARS=3;

// A filing's contexts (members and period) and the facts a cloud line needs.
type Context={members:[string,string][];start:string|null;end:string|null;instant:string|null};
export type InstanceFact={concept:string;context:string;value:number};
const WANTED=new Set([...REVENUE_TAGS,...INCOME_TAGS,RPO]);
export function parseInstance(xml:string):{contexts:Map<string,Context>;facts:InstanceFact[]}{
  const contexts=new Map<string,Context>();
  for(const m of xml.matchAll(/<(?:\w+:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?context>/g)){
    const body=m[2],members=[...body.matchAll(/<(?:\w+:)?explicitMember\b[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</g)].map(x=>[x[1],x[2]] as [string,string]);
    const start=/<(?:\w+:)?startDate>\s*([^<\s]+)/.exec(body)?.[1]??null,end=/<(?:\w+:)?endDate>\s*([^<\s]+)/.exec(body)?.[1]??null;
    contexts.set(m[1],{members,start,end,instant:/<(?:\w+:)?instant>\s*([^<\s]+)/.exec(body)?.[1]??null});
  }
  const facts:InstanceFact[]=[];
  for(const m of xml.matchAll(/<([\w-]+:[\w]+)\b([^>]*)>([^<]*)<\/\1>/g)){
    if(!WANTED.has(m[1]))continue;
    const ref=/contextRef="([^"]+)"/.exec(m[2])?.[1],value=Number(m[3].trim());
    if(ref&&m[3].trim()&&Number.isFinite(value))facts.push({concept:m[1],context:ref,value});
  }
  return {contexts,facts};
}
// A line's duration facts in one filing: tagged with its member and no other dimension (Alphabet adds "operating segments" on
// the consolidation axis to its segment income, which is the same figure), under the first revenue (or income) tag that has any.
const NEUTRAL=new Set(["us-gaap:OperatingSegmentsMember"]);
export function lineFacts(inst:ReturnType<typeof parseInstance>,member:string,measure:"revenue"|"income",filing:{form:string;filed:string}):Fact[]{
  for(const tag of measure==="revenue"?REVENUE_TAGS:INCOME_TAGS){
    const by=new Map<string,Fact>();
    for(const f of inst.facts){
      if(f.concept!==tag)continue;
      const c=inst.contexts.get(f.context);
      if(!c?.start||!c.end||!c.members.some(([,m])=>m===member)||c.members.some(([,m])=>m!==member&&!NEUTRAL.has(m)))continue;
      by.set(`${c.start}/${c.end}`,{start:c.start,end:c.end,val:f.value,form:filing.form,filed:filing.filed});
    }
    if(by.size)return [...by.values()];
  }
  return [];
}
// Facts gathered over several filings: for a period filed more than once, the latest filing's value (restatements win).
export function mergeFacts(...lists:Fact[][]):Fact[]{
  const by=new Map<string,Fact>();
  for(const f of lists.flat()){const k=`${f.start}/${f.end}`,p=by.get(k);if(!p||f.filed>=p.filed)by.set(k,f);}
  return [...by.values()].sort((a,b)=>a.end.localeCompare(b.end)||a.start.localeCompare(b.start));
}
export const cloudQuarters=(facts:Fact[]):Quarter[]=>quarterly(facts);

// The 10-Qs and 10-Ks in a company's submissions file (data.sec.gov/submissions), newest first, with their instance's URL.
export type Filing={accession:string;form:string;period:string;filed:string;url:string};
export function filings(json:unknown,cik:string,since:string):Filing[]{
  const r=(json as {filings?:{recent?:Record<string,string[]>}})?.filings?.recent;
  if(!r?.form||!r.accessionNumber||!r.primaryDocument)throw new Error("The SEC's submissions file changed shape.");
  const out:Filing[]=[];
  r.form.forEach((form,i)=>{
    const period=r.reportDate?.[i]??"",doc=r.primaryDocument[i]??"";
    if(!["10-Q","10-K","10-Q/A","10-K/A"].includes(form)||period<since||!/\.htm$/.test(doc))return;
    const acc=r.accessionNumber[i];
    out.push({accession:acc,form,period,filed:r.filingDate?.[i]??"",url:`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g,"")}/${doc.replace(/\.htm$/,"_htm.xml")}`});
  });
  return out.sort((a,b)=>b.filed.localeCompare(a.filed));
}

// Backlog figures: a date's value and the filing that gave it.
export type InstantFact={end:string;val:number;filed:string};
// A filing's backlog facts: with no dimension (the company's total) or with the line's member alone.
export function backlogFacts(inst:ReturnType<typeof parseInstance>,member:string|null,filed:string):InstantFact[]{
  const by=new Map<string,InstantFact>();
  for(const f of inst.facts){
    if(f.concept!==RPO)continue;
    const c=inst.contexts.get(f.context);
    if(!c?.instant||(member?c.members.length!==1||c.members[0][1]!==member:c.members.length>0))continue;
    by.set(c.instant,{end:c.instant,val:f.value,filed});
  }
  return [...by.values()];
}
// The company totals from the SEC's concept API (older history): the instant facts from 10-Qs and 10-Ks.
export function conceptBacklog(json:unknown):InstantFact[]{
  const units=(json as {units?:{USD?:{start?:string;end:string;val:number;form?:string;filed?:string}[]}})?.units?.USD;
  if(!Array.isArray(units))throw new Error("The SEC's backlog facts changed shape.");
  return units.filter(f=>!f.start&&["10-Q","10-K","10-Q/A","10-K/A"].includes(f.form??"")).map(f=>({end:f.end,val:f.val,filed:f.filed??""}));
}
// Backlog over several sources: for a date given more than once, the latest filing's value.
export function mergeInstants(...lists:InstantFact[][]):InstantFact[]{
  const by=new Map<string,InstantFact>();
  for(const f of lists.flat()){const p=by.get(f.end);if(!p||f.filed>=p.filed)by.set(f.end,f);}
  return [...by.values()].sort((a,b)=>a.end.localeCompare(b.end));
}

// The page's view. A quarter a year earlier: the point whose end is 365 days back, give or take a fortnight (fiscal calendars
// drift by a few days).
const DAY=864e5;
export const yearEarlier=(s:Series,i:number)=>{const t=Date.parse(s.dates[i])-365*DAY;return s.dates.findIndex(d=>Math.abs(Date.parse(d)-t)<=14*DAY);};
const FY_END:Record<string,number>={MSFT:6,GOOGL:12,AMZN:12,ORCL:5};
export type CloudRow={line:CloudLine;end:string;label:string;calendar:string;revenue:number;yoy:number|null;qoq:number|null;margin:number|null;runRate:number;
  backlog:{name:string;end:string;value:number;yoy:number|null}|null};
// Each line's latest quarter: revenue, its growth on a year and on the quarter before, operating margin where the segment
// reports income, the annual run-rate (four times the quarter) and the company's backlog.
export function cloudRows(series:Record<string,Series>):CloudRow[]{
  return CLOUD_LINES.flatMap(line=>{
    const s=series[cloudSeriesId(line.id,"revenue")];if(!s?.dates.length)return [];
    const i=s.dates.length-1,y=yearEarlier(s,i),inc=line.income?series[cloudSeriesId(line.id,"income")]:undefined,j=inc?inc.dates.indexOf(s.dates[i]):-1;
    // Google Cloud's own backlog where Alphabet tags it; otherwise the company's total.
    const blId=line.id==="google-cloud"&&series[backlogSeriesId("google-cloud")]?"google-cloud":BACKLOG_LINES.find(b=>b.ticker===line.ticker&&b.member===null)?.id;
    const bl=blId?series[backlogSeriesId(blId)]:undefined;
    const k=bl?bl.dates.length-1:-1,by=bl&&k>=0?yearEarlier(bl,k):-1;
    return [{line,end:s.dates[i],label:fiscalLabel(s.dates[i],FY_END[line.ticker]??12),calendar:calendarQuarter(s.dates[i]),revenue:s.values[i],
      yoy:y>=0?s.values[i]/s.values[y]-1:null,qoq:i>0&&Math.abs(Date.parse(s.dates[i])-Date.parse(s.dates[i-1])-91*DAY)<=14*DAY?s.values[i]/s.values[i-1]-1:null,margin:inc&&j>=0?inc.values[j]/s.values[i]:null,runRate:s.values[i]*4,
      backlog:bl&&k>=0?{name:bl.title.replace(/ backlog.*$/,""),end:bl.dates[k],value:bl.values[k],yoy:by>=0?bl.values[k]/bl.values[by]-1:null}:null}];
  });
}
// A calendar quarter ("2026Q3") as its last day, the chart's x value.
export const quarterEnd=(q:string)=>{const y=Number(q.slice(0,4)),n=Number(q.slice(5));return new Date(Date.UTC(y,n*3,0)).toISOString().slice(0,10);};
// Chart rows by calendar quarter: each line's revenue (US$ billions) or its growth on a year (%), from a given quarter on.
export function cloudChartRows(series:Record<string,Series>,ids:{key:string;id:string}[],view:"revenue"|"growth",from:string):Record<string,number|string>[]{
  const by=new Map<string,Record<string,number|string>>();
  for(const {key,id} of ids){
    const s=series[id];if(!s)continue;
    s.dates.forEach((d,i)=>{
      const q=calendarQuarter(d),date=quarterEnd(q);if(date<from)return;
      const y=yearEarlier(s,i),v=view==="revenue"?s.values[i]/1e9:y>=0?(s.values[i]/s.values[y]-1)*100:null;
      if(v==null)return;
      const r=by.get(date)??{date};r[key]=v;by.set(date,r);
    });
  }
  return [...by.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
