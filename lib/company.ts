import { SEGMENTS, STAGES, chainView, twseCode, type ChainCompany, type ChainRow, type Segment } from "./chain";
import { CLOUD_LINES, cloudSeriesId, yearEarlier } from "./cloud";
import { ocfSeriesId } from "./capex-revenue";
import { companiesIn } from "./news";
import type { NewsItem } from "./outlook";
import { fiscalLabel } from "./sec";
import { monthsBack, ratio, valueOn, type Series } from "./series";
import { COMPANIES, SUPPLIERS, TAIWAN, revenueSeriesId, secSeriesId, twseSeriesId, type Company } from "./sources";
import { taiwanRows } from "./supply";
import { AI_LINK_NAMES, KIND_NAMES, type Headline } from "./job-headlines/types";
import { jobsText } from "./job-headlines/view";

// One company as AI Pulse knows it, for Portfolio Lab's ticker page (GET /api/company): its row on the supply-chain map with its
// baskets, Taiwan monthly revenue (MOPS filers), the SEC filings AI Pulse reads for it, and the stored headlines that name it
// (the capex watch's news and the job headlines). Only what is already stored; nothing is downloaded. Pure functions only.

// A class of shares the map lists under its other class.
const SHARE_CLASSES:Record<string,string>={GOOG:"GOOGL"};
// The map's company for a symbol: by the symbol itself, else by its home listing (an over-the-counter ticker's Tokyo listing,
// which Portfolio Lab sends), else by its other share class.
export function findCompany(symbol:string,listing?:string|null,segments:Segment[]=SEGMENTS):ChainCompany|null{
  const all=new Map(segments.flatMap(s=>s.companies.map(c=>[c.symbol,c] as const)));
  return all.get(symbol)??(listing?all.get(listing):undefined)??(SHARE_CLASSES[symbol]?all.get(SHARE_CLASSES[symbol]):undefined)??null;
}

// ---------- Headlines
// The names a headline may call the company by: its name on the map and any part in brackets ("Hon Hai (Foxconn)"), the SEC
// list's name, and its ticker when three letters or more (shorter ones read as words). Matched as whole words, as written or
// in capitals ("Nvidia", "NVIDIA"); the capex watch's own aliases cover the five clouds (Google, AWS, Azure, Facebook).
export function companyNames(symbol:string,name:string|null):string[]{
  const names=new Set<string>();
  if(name)for(const part of [name.replace(/\s*\(.*?\)\s*/g," ").trim(),...[...name.matchAll(/\(([^)]+)\)/g)].map(m=>m[1].trim())])if(part.length>=3)names.add(part);
  const sec=[...COMPANIES,...SUPPLIERS].find(c=>c.ticker===symbol);if(sec)names.add(sec.name);
  if(/^[A-Z]{3,5}$/.test(symbol))names.add(symbol);
  return [...names];
}
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
export function mentions(names:string[]):(text:string)=>boolean{
  const words=[...new Set(names.flatMap(n=>[n,n.toUpperCase()]))].map(v=>new RegExp(`(?<![\\w&])${escape(v)}(?![\\w&])`));
  return text=>words.some(w=>w.test(text));
}
export type CompanyNews={title:string;link:string;outlet:string;publishedAt:string};
// The capex watch's headlines naming the company, newest first, one per title.
export function newsFor(items:NewsItem[],symbol:string,names:string[],limit=12):{items:CompanyNews[];count:number}{
  const seen=new Set<string>(),out:CompanyNews[]=[],named=mentions(names);
  for(const i of [...items].sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))){
    const key=i.title.toLowerCase();
    if(seen.has(key)||!(companiesIn(i.title).includes(symbol)||named(i.title)))continue;
    seen.add(key);out.push({title:i.title,link:i.link,outlet:i.outlet,publishedAt:i.publishedAt});
  }
  return {items:out.slice(0,limit),count:out.length};
}
export type CompanyJob={id:string;date:string;company:string;kind:string;jobs:string;aiLink:string;headline:string;source:{title:string;venue:string;url:string}};
// The job headlines about the company (by its name in the list) or naming it, newest first.
export function jobsFor(headlines:Headline[],names:string[]):CompanyJob[]{
  const lower=new Set(names.map(n=>n.toLowerCase())),named=mentions(names);
  return headlines.filter(h=>lower.has(h.company.toLowerCase())||named(h.headline)).sort((a,b)=>b.date.localeCompare(a.date))
    .map(h=>({id:h.id,date:h.date,company:h.company,kind:KIND_NAMES[h.kind],jobs:jobsText(h),aiLink:AI_LINK_NAMES[h.aiLink],headline:h.headline,source:{title:h.source.title,venue:h.source.venue,url:h.source.url}}));
}

// ---------- SEC filings
// The 10-Qs and 10-Ks behind the company's stored SEC series. Each stored quarter carries the date of the latest filing that
// reported it, so the dates are the filings AI Pulse read. A filing's own quarter is the one that ended in the 120 days before
// it was filed (a year on, the next year's filing repeats that quarter as its comparative and takes over its date), else the
// latest one it reported. form: from the filing where the cloud series kept it, else 10-K for the fiscal year's fourth
// quarter. figures: what AI Pulse stores for that quarter, with its growth on a year earlier.
export type SecFiling={filed:string;end:string;fiscal:string;form:string;figures:{label:string;value:number;yoy:number|null}[]};
export type SecLine={label:string;series:Series|undefined};
export function secFilings(lines:SecLine[],fyEnd:number,limit=6):SecFiling[]{
  const own=new Map<string,{end:string;form:string|null}>();
  const note=(filed:string,end:string,form:string|null)=>{if(!filed)return;const f=own.get(filed);if(!f||end>f.end)own.set(filed,{end,form:form??f?.form??null});else if(form&&!f.form)f.form=form;};
  for(const {series:s} of lines){
    if(!s)continue;
    const filed=s.meta?.filed as string[]|undefined,facts=s.meta?.facts as {end:string;filed:string;form?:string}[]|undefined;
    if(filed)s.dates.forEach((end,i)=>note(filed[i],end,null));
    for(const f of facts??[])note(f.filed,f.end,f.form??null);
  }
  const ends=[...new Set(lines.flatMap(l=>l.series?.dates??[]))].sort(),days=(a:string,b:string)=>(Date.parse(b)-Date.parse(a))/864e5;
  return [...own].sort((a,b)=>b[0].localeCompare(a[0])).slice(0,limit).map(([filed,{end:latest,form}])=>{
    const end=ends.filter(d=>d<=filed&&days(d,filed)<=120).at(-1)??latest,fiscal=fiscalLabel(end,fyEnd);
    const figures=lines.flatMap(({label,series:s})=>{
      const i=s?s.dates.indexOf(end):-1;if(!s||i<0)return [];
      const y=yearEarlier(s,i);
      return [{label,value:s.values[i],yoy:y>=0?ratio(s.values[i],s.values[y]):null}];
    });
    return {filed,end,fiscal,form:form??(/Q4/.test(fiscal)?"10-K":"10-Q"),figures};
  });
}
// The SEC series AI Pulse keeps for a ticker: supplier revenue, the cloud lines, hyperscaler capex and operating cash flow.
export function secLines(ticker:string,series:Record<string,Series>):SecLine[]{
  return [...(SUPPLIERS.some(c=>c.ticker===ticker)?[{label:"Revenue",series:series[revenueSeriesId(ticker)]}]:[]),
    ...CLOUD_LINES.filter(l=>l.ticker===ticker).map(l=>({label:`${l.name} revenue`,series:series[cloudSeriesId(l.id,"revenue")]})),
    ...(COMPANIES.some(c=>c.ticker===ticker)?[{label:"Capex",series:series[secSeriesId(ticker)]},{label:"Operating cash flow",series:series[ocfSeriesId(ticker)]}]:[])];
}
// The stored series a company's view reads (the route asks the database for these only).
export function seriesIds(c:ChainCompany|null,symbol:string):string[]{
  const ticker=secCompany(c,symbol)?.ticker,code=c?twseCode(c):/^(\d{4})\.TWO?$/.exec(symbol)?.[1];
  return [...(c?[`chain:${c.symbol}`]:[]),...(code?[twseSeriesId(code)]:[]),
    ...(ticker?[revenueSeriesId(ticker),secSeriesId(ticker),ocfSeriesId(ticker),...CLOUD_LINES.filter(l=>l.ticker===ticker).map(l=>cloudSeriesId(l.id,"revenue"))]:[])];
}
const secCompany=(c:ChainCompany|null,symbol:string):Company|undefined=>{const t=c?.sec??c?.symbol??SHARE_CLASSES[symbol]??symbol;return [...COMPANIES,...SUPPLIERS].find(x=>x.ticker===t);};
export const edgarUrl=(cik:string)=>`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-&dateb=&owner=include&count=40`;

// ---------- The view
// company: the map's row (latest close, returns, market cap, revenue growth) and every basket it is in.
export type CompanyRow=Pick<ChainRow,"symbol"|"name"|"country"|"what"|"ai"|"close"|"currency"|"date"|"returns"|"revenue"|"marketCap"|"capAt">&{baskets:{id:string;title:string;color:string;stage:string}[]};
export type CompanyView={version:1;symbol:string;names:string[];company:CompanyRow|null;
  taiwan:{code:string;name:string;role:string;month:string;value:number;mom:number|null;yoy:number|null;ytd:number|null;threeMonth:number|null;
    months:{month:string;value:number;yoy:number|null}[]}|null;
  sec:{ticker:string;name:string;cik:string;edgar:string;filings:SecFiling[]}|null;
  news:CompanyNews[];newsCount:number;jobs:CompanyJob[]};
export function companyView(o:{symbol:string;listing?:string|null;series:Record<string,Series>;items:NewsItem[];headlines:Headline[];segments?:Segment[]}):CompanyView{
  const segments=o.segments??SEGMENTS,c=findCompany(o.symbol,o.listing,segments);
  let company:CompanyView["company"]=null;
  if(c){
    const r=chainView(o.series).segments.flatMap(s=>s.companies).find(x=>x.symbol===c.symbol),stage=(id:string)=>STAGES.find(s=>s.id===id)?.title??id;
    company={symbol:c.symbol,name:c.name,country:c.country,what:c.what,ai:c.ai,close:r?.close??null,currency:r?.currency??null,date:r?.date??null,
      returns:r?.returns??{"1D":null,"1M":null,YTD:null,"1Y":null},revenue:r?.revenue??null,marketCap:r?.marketCap??null,capAt:r?.capAt??null,
      baskets:segments.filter(s=>s.companies.some(x=>x.symbol===c.symbol)).map(s=>({id:s.id,title:s.title,color:s.color,stage:stage(s.stage)}))};
  }
  const code=c?twseCode(c):/^(\d{4})\.TWO?$/.exec(o.symbol)?.[1],tw=code?TAIWAN.find(t=>t.code===code):undefined,twRow=tw?taiwanRows(o.series,[tw])[0]:undefined;
  const twSeries=code?o.series[twseSeriesId(code)]:undefined;
  const taiwan=tw&&twRow&&twSeries?{code:tw.code,name:tw.name,role:tw.role,month:twRow.month,value:twRow.value,mom:twRow.mom,yoy:twRow.yoy,ytd:twRow.ytd,threeMonth:twRow.threeMonth,
    months:twSeries.dates.slice(-13).map(d=>({month:d,value:valueOn(twSeries,d)!,yoy:ratio(valueOn(twSeries,d),valueOn(twSeries,monthsBack(d,12)))}))}:null;
  const sc=secCompany(c,o.symbol),filings=sc?secFilings(secLines(sc.ticker,o.series),sc.fyEnd):[];
  const names=companyNames(sc?.ticker??o.symbol,c?.name??sc?.name??null),news=newsFor(o.items,sc?.ticker??o.symbol,names);
  return {version:1,symbol:o.symbol,names,company,taiwan,sec:sc&&filings.length?{ticker:sc.ticker,name:sc.name,cik:sc.cik,edgar:edgarUrl(sc.cik),filings}:null,
    news:news.items,newsCount:news.count,jobs:jobsFor(o.headlines,names)};
}
