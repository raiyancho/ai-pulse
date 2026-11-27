import type { EconChip, EconCompany, EconDc, EconDcAll, EconDcSite, EconDcUsStep } from "./types";

// The AI economy datasets from Epoch AI's public CSVs (no key), which this app downloads whole. The cloud run could only read
// them through a summarizing fetch, so it rebuilt them from page extracts; the files themselves give the same rows. Pure
// parsing only.
const DATA="https://epoch.ai/data/";
export const EPOCH_FILES={
  revenue:`${DATA}ai_companies_revenue_reports.csv`,funding:`${DATA}ai_companies_funding_rounds.csv`,staff:`${DATA}ai_companies_staff_reports.csv`,
  compute:`${DATA}ai_companies_compute_spend.csv`,usage:`${DATA}ai_companies_usage_reports.csv`,chips:`${DATA}ai_chip_sales_timelines_by_chip.csv`,
  centers:`${DATA}data_centers/data_centers.csv`,timelines:`${DATA}data_centers/data_center_timelines.csv`,
} as const;
export type EpochFile=keyof typeof EPOCH_FILES;
export const EPOCH_PAGES={companies:"https://epoch.ai/data/ai-companies",chips:"https://epoch.ai/data/ai-chip-sales",centers:"https://epoch.ai/data/data-centers"};
// The ten sites whose build timelines the AI economy page charts.
export const TIMELINE_SITES=["Colossus 2","Anthropic-Amazon New Carlisle","Microsoft Fairwater Atlanta","Microsoft Fairwater Wisconsin","OpenAI Stargate Abilene",
  "Meta Prometheus","DayOne Nusajaya","DayOne Kempas","Google Pryor (North)","Google Columbus"];

// RFC 4180 CSV (quoted fields may hold commas, quotes and line breaks) into rows keyed by the header.
export function parseCsv(text:string):Record<string,string>[]{
  const rows:string[][]=[];let row:string[]=[],field="",quoted=false,i=0;
  const src=text.charCodeAt(0)===0xfeff?text.slice(1):text;
  while(i<src.length){
    const c=src[i];
    if(quoted){if(c==='"'){if(src[i+1]==='"'){field+='"';i+=2;continue;}quoted=false;i++;continue;}field+=c;i++;continue;}
    if(c==='"'){quoted=true;i++;continue;}
    if(c===","){row.push(field);field="";i++;continue;}
    if(c==="\n"||c==="\r"){row.push(field);field="";rows.push(row);row=[];i+=c==="\r"&&src[i+1]==="\n"?2:1;continue;}
    field+=c;i++;
  }
  if(field||row.length){row.push(field);rows.push(row);}
  const [head,...body]=rows.filter(r=>r.some(x=>x.trim()));
  if(!head)return [];
  return body.map(r=>Object.fromEntries(head.map((h,j)=>[h.trim(),(r[j]??"").trim()])));
}

const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const number=(s:string|undefined)=>{if(!s)return null;const v=Number(s.replace(/,/g,""));return Number.isFinite(v)?v:null;};
const isDay=(s:string|undefined)=>!!s&&/^\d{4}-\d{2}-\d{2}/.test(s);
// "SpaceXAI #confident, Cursor #likely" → "SpaceXAI, Cursor"; blank → "Not disclosed".
export const untag=(s:string)=>s.split(",").map(x=>x.replace(/#\w+/g,"").trim()).filter(Boolean).join(", ")||"Not disclosed";
const mw=(s:string|undefined)=>{const v=number(s);return v==null?null:Math.round(v*100)/100;};
// Links lose The Information's ?rc= referral codes.
export const cleanUrl=(u:string)=>u.replace(/([?&])rc=[^&#]*(&?)/,(_,a:string,b:string)=>b?a:"").replace(/[?&]$/,"");
const firstUrl=(...xs:(string|undefined)[])=>{for(const x of xs){const m=x?.match(/https?:\/\/[^\s)\]]+/);if(m)return cleanUrl(m[0]);}return null;};
// Ids stay unique when two records share a key (a second gets -2).
function uniqueIds<T extends {id:string}>(rows:T[]):T[]{
  const seen=new Map<string,number>();
  return rows.map(r=>{const k=(seen.get(r.id)??0)+1;seen.set(r.id,k);return k===1?r:{...r,id:`${r.id}-${k}`};});
}

type Csvs=Partial<Record<EpochFile,Record<string,string>[]>>;
// Company records, one row per dated figure: revenue (full company, by annualized type), funding raised and post-money
// valuation (by round type), staff, compute spend (inference, training, total) and active users (by product).
export function buildCompanies(c:Csvs):EconCompany[]{
  // reported: when a revenue figure first became public (Frontier labs dates Epoch's records by it).
  const out:{company:string;metric:string;definition:string;date:string;value:number;unit:string;confidence:string;source_type:string;url:string;reported?:string;note?:string}[]=[],page=EPOCH_PAGES.companies;
  for(const r of c.revenue??[]){
    const value=number(r["Annualized revenue (USD)"]),type=r["Annualized revenue type"];
    if(!isDay(r.Date)||value==null||!type||r.Scope!=="Full company")continue;
    out.push({company:r.Company,metric:"Revenue",definition:type,date:r.Date.slice(0,10),value,unit:"USD",confidence:r.Confidence??"",source_type:r["Source type"]??"",url:firstUrl(r["Source 1"],r["Source 2"])??page,
      ...(isDay(r["Report date"])?{reported:r["Report date"].slice(0,10)}:{})});
  }
  for(const r of c.funding??[]){
    if(r["Exclude from graph view"]||!isDay(r["Close date"]))continue;
    const date=r["Close date"].slice(0,10),type=r.Type||"Other",equity=number(r["Funding (equity)"]),debt=number(r["Funding (debt)"]),valuation=number(r["Valuation (post-money)"]);
    const raised=equity==null&&debt==null?null:(equity??0)+(debt??0);
    if(raised!=null&&type.includes("Primary"))out.push({company:r.Company,metric:"Funding raised",definition:type,date,value:raised,unit:"USD",confidence:r.Confidence??"",source_type:"",url:page});
    if(valuation!=null)out.push({company:r.Company,metric:"Valuation (post-money)",definition:type,date,value:valuation,unit:"USD",confidence:r.Confidence??"",source_type:"",url:page});
  }
  for(const r of c.staff??[]){
    const value=number(r["Staff count"]);
    if(r["Exclude from graph view"]||!isDay(r.Date)||value==null)continue;
    const definition=r.Type==="Full company"?"Full company":r.Type==="Full AI division"?"Full AI division":null;
    if(definition)out.push({company:r.Company,metric:"Staff",definition,date:r.Date.slice(0,10),value,unit:"people",confidence:r.Confidence??"",source_type:"",url:page});
  }
  for(const r of c.compute??[]){
    if(r["Exclude from graph view"]||!isDay(r.Date))continue;
    for(const [col,definition] of [["Inference compute spend","Inference"],["R&D compute spend","Training"],["Total compute spend","Total"]] as const){
      const value=number(r[col]);
      if(value!=null)out.push({company:r.Company,metric:"Compute spend",definition,date:r.Date.slice(0,10),value,unit:"USD",confidence:r.Confidence??"",source_type:"",url:page});
    }
  }
  // Usage: active users, and the daily tokens and messages some companies report, each linked to its own source.
  for(const r of c.usage??[]){
    if(r["Exclude from graph view"]||!isDay(r.Date))continue;
    const base={company:r.Company,definition:r.Product||"All products",date:r.Date.slice(0,10),confidence:r.Confidence??"",source_type:r["Source type"]??"",
      url:firstUrl(r["Source 1"],r["Source 2"])??page,...(r["Graph note"]?{note:r["Graph note"]}:{})};
    const users=number(r["Active users"]),period=r["Active users time period"],tokens=number(r["Daily tokens"]),messages=number(r["Daily messages"]);
    if(users!=null&&["Daily","Weekly","Monthly"].includes(period))out.push({...base,metric:`${period} active users`,value:users,unit:"users"});
    if(tokens!=null)out.push({...base,metric:"Daily tokens",value:tokens,unit:"tokens"});
    if(messages!=null)out.push({...base,metric:"Daily messages",value:messages,unit:"messages"});
  }
  return uniqueIds(out.map(r=>({...r,id:`${slug(r.metric)}-${slug(r.company)}-${slug(r.definition)}-${r.date}`})))
    .sort((a,b)=>a.company.localeCompare(b.company)||a.metric.localeCompare(b.metric)||a.date.localeCompare(b.date));
}

// Shipments by chip and quarter (median units and H100 equivalents), with Epoch's incomplete flag.
export function buildChips(rows:Record<string,string>[]):EconChip[]{
  return uniqueIds(rows.flatMap(r=>{
    const end=r["End date"];if(!isDay(end))return [];
    const designer=r["Chip manufacturer"]||"Other",chip=r["Chip type"]||r.Name.split(" - ").at(-1)||r.Name,q=Math.ceil(Number(end.slice(5,7))/3);
    const flag=(r.Incomplete??"").toLowerCase();
    return [{id:`${end.slice(0,10)}-${slug(designer)}-${slug(chip)}`,quarter_end:end.slice(0,10),quarter:`Q${q} ${end.slice(0,4)}`,designer,chip,
      incomplete:!!flag&&!["false","no","0"].includes(flag),units:number(r["Number of Units"]),h100e:number(r["Compute estimate in H100e (median)"]),tdp_w:number(r["Total TDP (W)"])||null}];
  })).sort((a,b)=>a.quarter_end.localeCompare(b.quarter_end)||a.designer.localeCompare(b.designer)||a.chip.localeCompare(b.chip));
}

// The 25 largest sites by current power.
export function buildTopSites(centers:Record<string,string>[]):EconDcSite[]{
  return centers.flatMap(r=>{const now=mw(r["Current power (MW)"]);return now==null?[]:[{site:r.Name,owner:untag(r.Owner??""),users:untag(r.Users??""),country:r.Country??"",current_mw:now}];})
    .sort((a,b)=>b.current_mw-a.current_mw).slice(0,25)
    .map((r,i)=>({rank:i+1,...r,url:EPOCH_PAGES.centers}));
}

// Dated IT power at the timeline sites: Observed up to today, Projected after.
export function buildTimelines(timelines:Record<string,string>[],centers:Record<string,string>[],today:string):EconDc[]{
  const info=new Map(centers.map(r=>[r.Name,r]));
  return uniqueIds(timelines.flatMap(r=>{
    const site=r["Data center"],it=mw(r["IT power (MW)"]);
    if(!TIMELINE_SITES.includes(site)||!isDay(r.Date)||it==null)return [];
    const c=info.get(site),date=r.Date.slice(0,10);
    return [{id:`${slug(site)}-${date}`,site,owner:untag(c?.Owner??""),users:untag(c?.Users??""),country:c?.Country??"",date,it_mw:it,
      status:(date<=today?"Observed":"Projected") as EconDc["status"],url:EPOCH_PAGES.centers}];
  })).sort((a,b)=>a.site.localeCompare(b.site)||a.date.localeCompare(b.date));
}

// Every site with its current IT power and country (the US floor, and the US share of what Epoch tracks).
export function buildAllSites(centers:Record<string,string>[]):EconDcAll[]{
  return centers.flatMap(r=>{const now=mw(r["Current power (MW)"]);return now==null||!r.Name?[]:[{site:r.Name,owner:untag(r.Owner??""),users:untag(r.Users??""),country:r.Country||"Not disclosed",current_mw:now}];})
    .sort((a,b)=>b.current_mw-a.current_mw);
}
// Dated IT power at every US site: Observed up to today, Projected after.
export function buildUsSteps(timelines:Record<string,string>[],centers:Record<string,string>[],today:string):EconDcUsStep[]{
  const us=new Set(centers.filter(r=>r.Country==="United States").map(r=>r.Name));
  return uniqueIds(timelines.flatMap(r=>{
    const site=r["Data center"],it=mw(r["IT power (MW)"]);
    if(!us.has(site)||!isDay(r.Date)||it==null)return [];
    const date=r.Date.slice(0,10);
    return [{id:`${slug(site)}-${date}`,site,date,it_mw:it,status:(date<=today?"Observed":"Projected") as EconDcUsStep["status"]}];
  })).sort((a,b)=>a.site.localeCompare(b.site)||a.date.localeCompare(b.date));
}
