import { readXlsx, excelDate } from "../xlsx";
import { isoFuel, median, monthsBetween, num, stateCode, sum, type Fuel } from "./fuels";
import type { Series } from "../series";
import type { FetchContext, Outcome } from "../fetchers";

// The generation interconnection queues the ISOs publish as open files: every project asking to connect, its state, fuel,
// size, when it asked and when it now expects to run. Five can be read without a key or a login: ERCOT (Texas), MISO
// (the Midwest and Louisiana to Michigan), SPP (the Plains), CAISO (California) and NYISO (New York). PJM's and ISO-NE's
// need an account, and the Southeast and most of the West have no ISO, so those come from LBNL's annual study (the seed).
// Each file becomes the same few numbers: what is waiting, by state, fuel and stage; how long it has waited; how much is
// past the date it expected to run; and, where the file keeps the original date or flags changes, how far dates slipped.
// Pure, apart from fetchQueues's downloads.
export const ISOS=["ERCOT","MISO","SPP","CAISO","NYISO"] as const;
export type Iso=typeof ISOS[number];
export const QUEUE_FILES:Record<Iso,{data:string;page:string;region:string}>={
  ERCOT:{data:"https://www.ercot.com/misapp/servlets/IceDocListJsonWS?reportTypeId=15933",page:"https://www.ercot.com/mp/data-products/data-product-details?id=PG7-200-ER",region:"Texas (most of the state)"},
  MISO:{data:"https://www.misoenergy.org/api/giqueue/getprojects",page:"https://www.misoenergy.org/planning/resource-utilization/GI_Queue/gi-interactive-queue/",region:"15 states, Manitoba to Louisiana"},
  SPP:{data:"https://opsportal.spp.org/Studies/GenerateActiveCSV",page:"https://opsportal.spp.org/Studies/GIActive",region:"14 states, the Dakotas to Texas"},
  CAISO:{data:"https://www.caiso.com/documents/publicqueuereport.xlsx",page:"https://www.caiso.com/generation-transmission/generation/generator-interconnection/queue-management",region:"Most of California"},
  NYISO:{data:"https://www.nyiso.com/documents/20142/1407078/NYISO-Interconnection-Queue.xlsx",page:"https://www.nyiso.com/interconnections",region:"New York"},
};
export const queueSeriesId=(iso:Iso)=>`queues:${iso.toLowerCase()}`;

// study: in the ISO's studies; agreement: an interconnection agreement signed; construction: being built.
export const STAGES=["study","agreement","construction"] as const;
export type Stage=typeof STAGES[number];
export const STAGE_NAMES:Record<Stage,string>={study:"In study",agreement:"Agreement signed",construction:"Under construction"};
// requested: when it asked to connect; expected: when it now expects to run; original: the date it asked for, where the
// file keeps it (CAISO); changed: the ISO flags a new date since its last report (ERCOT).
export type Project={id:string;state:string;fuel:Fuel;mw:number;stage:Stage;requested:string|null;expected:string|null;original:string|null;changed:boolean};

// A date as the files write it: an Excel serial, M/D/YYYY, ISO 8601, or a month as MM-YYYY or M/YYYY.
export function day(v:string|undefined|null):string|null{
  const s=(v??"").trim();if(!s)return null;
  if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(0,10);
  let m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);if(m)return `${m[3]}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}`;
  m=/^(\d{1,2})[-/](\d{4})$/.exec(s);if(m)return `${m[2]}-${m[1].padStart(2,"0")}-01`;
  if(/^\d+(\.\d+)?$/.test(s)){const n=Number(s);return n>20000&&n<80000?excelDate(n):null;}
  return null;
}
// Rows as objects by header, from the header row on.
function table(rows:string[][],header:number){const h=rows[header].map(x=>x.replace(/\s+/g," ").trim());return rows.slice(header+1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]??""])));}
const headerRow=(rows:string[][],key:string)=>{const i=rows.findIndex(r=>r.some(c=>c.replace(/\s+/g," ").trim()===key));if(i<0)throw new Error(`No "${key}" column.`);return i;};
export function csvRows(text:string):string[][]{
  const rows:string[][]=[];let row:string[]=[],cell="",q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;continue;}
    if(c==='"')q=true;else if(c===","){row.push(cell);cell="";}else if(c==="\n"){row.push(cell);rows.push(row);row=[];cell="";}else if(c!=="\r")cell+=c;
  }
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows;
}

// MISO's queue API: every request since the 1990s. Active and pending ones are in study; "Done" means an agreement, then
// its construction status; in-service and withdrawn ones are left out. Recent cycles hide fuel and state until a later phase.
type MisoRow={projectNumber:string;queueDate:string|null;inService:string|null;negInService?:string|null;state:string;summerNetMW:number|null;fuelType:string;applicationStatus:string;postGIAStatus:string|null};
export function parseMiso(rows:MisoRow[]):Project[]{
  return rows.flatMap(r=>{
    const a=r.applicationStatus??"",post=r.postGIAStatus??"";
    if(/withdrawn/i.test(a)||/in service|withdrawn/i.test(post)||/legacy/i.test(a))return [];
    const stage:Stage=/^done/i.test(a)?(/construction/i.test(post)?"construction":"agreement"):"study";
    return [{id:r.projectNumber,state:stateCode(r.state??""),fuel:isoFuel(r.fuelType??""),mw:r.summerNetMW??0,stage,requested:day(r.queueDate),
      expected:day(r.negInService)??day(r.inService),original:null,changed:false}];
  });
}
// SPP's active list (its CSV opens with "Last Updated On"): projects in commercial operation are left out; an executed
// agreement (on schedule or suspended) is an agreement.
export function parseSpp(text:string):{asOf:string|null;projects:Project[]}{
  const rows=csvRows(text),asOf=day(rows[0]?.[1]),h=headerRow(rows,"Generation Interconnection Number");
  const projects=table(rows,h).flatMap(r=>{
    const s=r["Status"]??"";if(!r["Generation Interconnection Number"]||/commercial operation/i.test(s))return [];
    const type=(r["Generation Type"]??"").trim(),fuel=(r["Fuel Type"]??"").trim();
    return [{id:r["Generation Interconnection Number"],state:stateCode(r["State"]??""),fuel:/^thermal$/i.test(type)?isoFuel(fuel||type):isoFuel(type),
      mw:num(r["Capacity"])??0,stage:/IA FULLY EXECUTED/i.test(s)?"agreement" as const:"study" as const,requested:day(r["Request Received"]),
      expected:day(r["Commercial Operation Date"])??day(r["In-Service Date"]),original:null,changed:false}];
  });
  return {asOf,projects};
}
// CAISO's active sheet: up to three fuels a project (two or more make a hybrid); the on-line date it asked for and its
// current one; an executed agreement is an agreement.
export function parseCaiso(rows:string[][]):{asOf:string|null;projects:Project[]}{
  const run=rows.slice(0,3).flat().find(c=>/Report Run Date/i.test(c)),asOf=day(run?.replace(/.*Date:\s*/i,""));
  const h=headerRow(rows,"Queue Position"),projects=table(rows,h).flatMap(r=>{
    if(!r["Queue Position"]||!/active/i.test(r["Application Status"]??""))return [];
    return [{id:r["Queue Position"],state:stateCode(r["State"]??""),fuel:isoFuel(r["Fuel-1"],r["Fuel-2"],r["Fuel-3"]),mw:num(r["Net MWs to Grid"])??0,
      stage:/executed/i.test(r["Interconnection Agreement Status"]??"")?"agreement" as const:"study" as const,requested:day(r["Interconnection Request Receive Date"]),
      expected:day(r["Current On-line Date"]),original:day(r["Proposed On-line Date (as filed with IR)"]),changed:false}];
  });
  return {asOf,projects};
}
// NYISO's queue and cluster sheets. Status numbers: 0 withdrawn, 11 agreement completed, 12 under construction, 13 and 15
// in service in part or for test, 14 in service. Transmission (AC, DC) and capacity-only requests (CR) add no generation.
const NY_SKIP=/^(AC|DC|CR|L)$/i;
const NY_FUEL:Record<string,string>={S:"Solar",W:"Wind",OSW:"Wind",ES:"Storage",NG:"Gas",CC:"Gas",CT:"Gas",O:"Other",H:"Hydro",FC:"Gas",NU:"Nuclear"};
export function parseNyiso(sheets:string[][][]):Project[]{
  return sheets.flatMap(rows=>{
    if(!rows.length)return [];
    return table(rows,headerRow(rows,"Queue Pos.")).flatMap(r=>{
      const code=(r["Type/ Fuel"]??"").trim(),st=Number(r["Project Status #"]),mw=num(r["SP (MW)"]);
      if(!r["Queue Pos."]||!code||NY_SKIP.test(code)||mw==null||st===0||st===14)return [];
      const fuel=code.split(/[\s,/-]+/).filter(Boolean).map(c=>NY_FUEL[c.toUpperCase()]??c);
      return [{id:r["Queue Pos."],state:stateCode(r["State"]??"")||"NY",fuel:isoFuel(...fuel),mw,stage:st===11?"agreement" as const:st>=12?"construction" as const:"study" as const,
        requested:day(r["Date of IR"]),expected:day(r["Proposed COD"])??day(r["Proposed In-Service/Initial Backfeed Date"]),original:null,changed:false}];
    });
  });
}
// NYISO's large-load requests (data centers, hydrogen, chip plants): MW still in its studies or being built.
export function nyisoLoads(rows:string[][]):{mw:number;n:number}{
  if(!rows.length)return {mw:0,n:0};
  const live=table(rows,headerRow(rows,"Queue Number")).filter(r=>{const st=(r["Project Status #"]??"").trim();return r["Queue Number"]&&st&&st!=="0"&&st!=="14"&&!/^I\/S$/i.test(st)&&(num(r["Peak MW load"])??0)>0;});
  return {mw:sum(live.map(r=>num(r["Peak MW load"])!)),n:live.length};
}
// ERCOT's monthly GIS report: the large-generator projects that have asked for a full study (smaller and earlier ones are
// confidential). A signed agreement is in the study phase's name; a construction start date means building; a project
// approved to synchronize has, in effect, been built. "Changes from Last Report" flags a new COD since last month.
const ERCOT_FUEL:Record<string,string>={SOL:"Solar",WIN:"Wind",GAS:"Gas",NUC:"Nuclear",HYD:"Hydro",WAT:"Hydro",OIL:"Gas",COA:"Coal",MWH:"Storage"};
export function parseErcot(rows:string[][]):{asOf:string|null;projects:Project[]}{
  const h=headerRow(rows,"INR"),head=rows[h].map(x=>x.replace(/\s+/g," ").trim()),ix=(k:string)=>head.indexOf(k),changes=(rows[h-1]??[]).findIndex(c=>/changes from last report/i.test(c));
  const projects=rows.slice(h+1).flatMap(r=>{
    const inr=(r[ix("INR")]??"").trim();if(!/INR/.test(inr)||r[ix("Approved for Synchronization")]?.trim())return [];
    const fuel=r[ix("Fuel")]??"",tech=r[ix("Technology")]??"",phase=r[ix("GIM Study Phase")]??"";
    return [{id:inr,state:"TX",fuel:fuel==="OTH"&&/^BA$/i.test(tech)?"storage" as Fuel:isoFuel(ERCOT_FUEL[fuel]??fuel),mw:num(r[ix("Capacity (MW)")])??0,
      stage:r[ix("Construction Start")]?.trim()?"construction" as const:/(^|,\s*)IA$/.test(phase.trim())?"agreement" as const:"study" as const,
      requested:day(r[ix("Screening Study Started")])??day(r[ix("FIS Requested")]),expected:day(r[ix("Projected COD")]),original:null,
      changed:changes>=0&&/\bCOD\b/.test(r[changes]??"")}];
  });
  return {asOf:null,projects};
}

// The numbers each queue becomes. Cells: MW and project counts by state, fuel and stage. Age: years since the request, for
// projects with a request date. Overdue: the date it expects to run has passed and it is still waiting. Slipped: the
// current date is later than the one it asked for (CAISO keeps both). Changed: a new date since the ISO's last report.
export type QueueCell={state:string;fuel:Fuel;stage:Stage;mw:number;n:number};
export type QueueStats={n:number;mw:number;medianYears:number|null;over5:{n:number;mw:number};overdue:{n:number;mw:number};
  slipped:{n:number;mw:number;of:number;medianMonths:number|null}|null;changed:{n:number;mw:number}|null};
export function summarize(projects:Project[],asOf:string,opts:{original?:boolean;changes?:boolean}={}):{cells:QueueCell[];stats:QueueStats}{
  const m=new Map<string,QueueCell>();
  for(const p of projects){const k=`${p.state}|${p.fuel}|${p.stage}`,c=m.get(k)??{state:p.state,fuel:p.fuel,stage:p.stage,mw:0,n:0};c.mw+=p.mw;c.n++;m.set(k,c);}
  const years=(p:Project)=>p.requested?monthsBetween(p.requested,asOf)/12:null,aged=projects.filter(p=>p.requested&&p.requested<=asOf);
  const old=aged.filter(p=>years(p)!>=5),late=projects.filter(p=>p.expected&&p.expected<asOf);
  const dated=projects.filter(p=>p.original&&p.expected),slipped=dated.filter(p=>monthsBetween(p.original!,p.expected!)>0);
  const changed=projects.filter(p=>p.changed);
  const mwOf=(ps:Project[])=>Math.round(sum(ps.map(p=>p.mw)));
  return {cells:[...m.values()].map(c=>({...c,mw:Math.round(c.mw*10)/10})),stats:{n:projects.length,mw:mwOf(projects),medianYears:median(aged.map(p=>years(p)!)),
    over5:{n:old.length,mw:mwOf(old)},overdue:{n:late.length,mw:mwOf(late)},
    slipped:opts.original?{n:slipped.length,mw:mwOf(slipped),of:dated.length,medianMonths:median(slipped.map(p=>monthsBetween(p.original!,p.expected!)))}:null,
    changed:opts.changes?{n:changed.length,mw:mwOf(changed)}:null}};
}

// One series per ISO: the MW waiting at each as-of date this app has read (so the line grows with each new file; ERCOT's
// report also carries the past year by fuel), and the latest file's cells and stats.
export function queueSeries(iso:Iso,asOf:string,projects:Project[],stored:Series|undefined,at:string,extra:Record<string,unknown>={},opts:{original?:boolean;changes?:boolean}={}):Series{
  const {cells,stats}=summarize(projects,asOf,opts),points=new Map<string,number>();
  stored?.dates.forEach((d,i)=>points.set(d,stored.values[i]));
  for(const [d,v] of (extra.history as [string,number][]|undefined)??[])if(!points.has(d))points.set(d,v);
  points.set(asOf,stats.mw);
  const dates=[...points.keys()].sort();
  return {id:queueSeriesId(iso),source:"queues",title:`${iso} generation interconnection queue`,unit:"MW",frequency:"irregular",fetchedAt:at,dates,values:dates.map(d=>points.get(d)!),
    meta:{iso,asOf,url:QUEUE_FILES[iso].page,cells,stats,...extra}};
}
// ERCOT's trend sheet: the GW under study by fuel at each of the last thirteen month ends ("Oct-25" rows).
export function ercotTrend(rows:string[][]):{history:[string,number][];byFuel:{month:string;gw:Record<string,number>}[]}{
  const h=rows.findIndex(r=>r.includes("Natural Gas"));if(h<0)return {history:[],byFuel:[]};
  const head=rows[h],MON=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const out=rows.slice(h+1).flatMap(r=>{
    const m=/^([A-Za-z]{3})-(\d{2})$/.exec((r[0]??"").trim());if(!m)return [];
    const mi=MON.indexOf(m[1].toLowerCase());if(mi<0)return [];
    const y=2000+Number(m[2]),end=new Date(Date.UTC(y,mi+1,0)).toISOString().slice(0,10);
    const gw=Object.fromEntries(head.slice(1).map((k,i)=>[k,num(r[i+1])]).filter(([k,v])=>k&&!/count/i.test(k as string)&&v!=null)) as Record<string,number>;
    return [{month:end,gw}];
  });
  return {history:out.map(o=>[o.month,Math.round(sum(Object.values(o.gw))*1000)]),byFuel:out};
}

const APP_UA="AI Pulse (local dashboard)";
export async function fetchQueues({fetch,now,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),today=at.slice(0,10),series:Series[]=[],failed:string[]=[];
  const get=async(url:string)=>{const r=await fetch(url,{headers:{"User-Agent":APP_UA},signal:AbortSignal.timeout(120000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);return r;};
  const xlsx=async(url:string)=>readXlsx(await (await get(url)).arrayBuffer());
  const jobs:Record<Iso,()=>Promise<Series>>={
    ERCOT:async()=>{
      const list=await (await get(QUEUE_FILES.ERCOT.data)).json() as {ListDocsByRptTypeRes?:{DocumentList?:{Document:{FriendlyName:string;DocID:string;PublishDate:string}}[]}};
      const doc=list.ListDocsByRptTypeRes?.DocumentList?.map(d=>d.Document).filter(d=>/^GIS_Report/i.test(d.FriendlyName)).sort((a,b)=>b.PublishDate.localeCompare(a.PublishDate))[0];
      if(!doc)throw new Error("no GIS report listed");
      const wb=await xlsx(`https://www.ercot.com/misdownload/servlets/mirDownload?doclookupId=${doc.DocID}`);
      const summary=(await wb.sheet("Summary")).flat().find(c=>/as of/i.test(c))??"",asOf=(()=>{const m=/as of\s+([A-Za-z]{3})\w*\s+(\d{1,2}),\s*(\d{4})/.exec(summary);return m?new Date(`${m[1]} ${m[2]}, ${m[3]} UTC`).toISOString().slice(0,10):doc.PublishDate.slice(0,10);})();
      const {projects}=parseErcot(await wb.sheet("Project Details - Large Gen")),trend=wb.names.includes("data_GIM Trends_2")?ercotTrend(await wb.sheet("data_GIM Trends_2")):{history:[],byFuel:[]};
      return queueSeries("ERCOT",asOf,projects,stored[queueSeriesId("ERCOT")],at,{report:doc.FriendlyName,history:trend.history,byFuel:trend.byFuel},{changes:true});
    },
    MISO:async()=>queueSeries("MISO",today,parseMiso(await (await get(QUEUE_FILES.MISO.data)).json() as MisoRow[]),stored[queueSeriesId("MISO")],at),
    SPP:async()=>{const {asOf,projects}=parseSpp(await (await get(QUEUE_FILES.SPP.data)).text());return queueSeries("SPP",asOf??today,projects,stored[queueSeriesId("SPP")],at);},
    CAISO:async()=>{const wb=await xlsx(QUEUE_FILES.CAISO.data),{asOf,projects}=parseCaiso(await wb.sheet(wb.names[0]));return queueSeries("CAISO",asOf??today,projects,stored[queueSeriesId("CAISO")],at,{},{original:true});},
    NYISO:async()=>{
      const r=await get(QUEUE_FILES.NYISO.data),modified=r.headers.get("last-modified"),wb=await readXlsx(await r.arrayBuffer());
      const sheet=(n:string)=>{const name=wb.names.find(x=>x.trim()===n);return name?wb.sheet(name):Promise.resolve([] as string[][]);};
      const projects=parseNyiso([await sheet("Interconnection Queue"),await sheet("Cluster Projects")]),asOf=modified?new Date(modified).toISOString().slice(0,10):today;
      return queueSeries("NYISO",asOf,projects,stored[queueSeriesId("NYISO")],at,{loads:nyisoLoads(await sheet("Load Projects"))});
    },
  };
  for(const iso of ISOS){try{series.push(await jobs[iso]());}catch(e){failed.push(`${iso} (${e instanceof Error?e.message:String(e)})`);}}
  if(!series.length)throw new Error(`No ISO queue could be read: ${failed.join("; ")}.`);
  return {series,warnings:failed.length?[`Could not refresh ${failed.join(", ")}; the stored copy is kept.`]:[]};
}
