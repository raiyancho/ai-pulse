import { readXlsx } from "../xlsx";
import { eiaFuel, gasKind, monthIndex, num, stateCode, sum, type Fuel, type GasKind } from "./fuels";
import type { Series } from "../series";
import type { FetchContext, Outcome } from "../fetchers";

// EIA Form 860M, the monthly inventory of every US generator of 1 MW or more: operating, planned (with its regulatory and
// construction status), retired, and canceled or postponed. One workbook a month (about 14 MB), published late in the month
// for the month two before. From it: the planned pipeline by state, fuel and status; what was built and retired each year;
// and, against the edition a year earlier, what happened to every generator that was planned then (came online, on time or
// late; slipped to a later date; canceled; or dropped from the list). Pure, apart from fetchEia's downloads.
export const EIA860M_PAGE="https://www.eia.gov/electricity/data/eia860m/";
const MONTHS=["january","february","march","april","may","june","july","august","september","october","november","december"];
// An edition's workbook: the latest few sit under xls/, older ones under archive/xls/.
export const editionUrl=(month:string,archive:boolean)=>`${EIA860M_PAGE}${archive?"archive/":""}xls/${MONTHS[Number(month.slice(5,7))-1]}_generator${month.slice(0,4)}.xlsx`;
export const shiftMonth=(month:string,n:number)=>{const i=monthIndex(month)+n;return `${Math.floor(i/12)}-${String(i%12+1).padStart(2,"0")}-01`;};

// Status codes on the Planned sheet, in the order a project moves through them.
export const STATUSES=["P","L","T","U","V","TS","OT"] as const;
export type Status=typeof STATUSES[number];
export const STATUS_NAMES:Record<Status,string>={P:"Planned, approvals not started",L:"Regulatory approvals pending",T:"Approved, construction not started",
  U:"Under construction, up to half done",V:"Under construction, over half done",TS:"Built, not yet in commercial operation",OT:"Other"};
export const BUILDING:Status[]=["U","V","TS"];

// y, m: the sheet's date (planned operation, operating, or retirement); since: the operating year, on the Retired sheet.
export type Gen={key:string;state:string;fuel:Fuel;gas:GasKind|"";mw:number;y:number;m:number;status:Status|"";retireY:number|null;since:number|null};
export type Edition={month:string;planned:Gen[];operating:Gen[];retired:Gen[];canceled:Gen[]};

// "Inventory of Planned Generators as of September 2026" → 2026-09-01.
export function editionMonth(title:string){
  const m=/as of\s+([A-Za-z]+)\s+(\d{4})/.exec(title),i=m?MONTHS.indexOf(m[1].toLowerCase()):-1;
  return i<0?null:`${m![2]}-${String(i+1).padStart(2,"0")}-01`;
}
// One sheet's generators. date: the month/year columns to read (planned, operating or retirement); rows without a plant ID
// (the notes at the foot) are skipped.
export function sheetGens(rows:string[][],date:"Planned Operation"|"Operating"|"Retirement"|null):Gen[]{
  const h=rows.findIndex(r=>r.includes("Plant ID"));if(h<0)throw new Error("An EIA-860M sheet has no header row.");
  const head=rows[h],ix=(k:string)=>head.indexOf(k),need=(k:string)=>{const i=ix(k);if(i<0)throw new Error(`An EIA-860M sheet has no "${k}" column.`);return i;};
  const plant=need("Plant ID"),gen=need("Generator ID"),st=need("Plant State"),tech=need("Technology"),code=ix("Energy Source Code"),mw=need("Nameplate Capacity (MW)");
  const y=date?need(`${date} Year`):-1,m=date?need(`${date} Month`):-1,status=ix("Status"),retire=ix("Planned Retirement Year"),since=date==="Retirement"?ix("Operating Year"):-1;
  return rows.slice(h+1).flatMap(r=>{
    if(!r[plant]?.trim()||!/^\d+$/.test(r[plant].trim()))return [];
    const t=r[tech]??"",fuel=eiaFuel(t,code>=0?r[code]??"":""),s=status>=0?/^\((\w+)\)/.exec(r[status]??"")?.[1]??"":"";
    return [{key:`${r[plant].trim()}|${(r[gen]??"").trim()}`,state:stateCode(r[st]??"")||(r[st]??"").trim(),fuel,gas:fuel==="gas"?gasKind(t):"",mw:num(r[mw])??0,
      y:y>=0?num(r[y])??0:0,m:m>=0?num(r[m])??0:0,status:(STATUSES as readonly string[]).includes(s)?s as Status:s?"OT":"",retireY:retire>=0?num(r[retire]):null,since:since>=0?num(r[since]):null}];
  });
}
export async function readEdition(buf:ArrayBuffer):Promise<Edition>{
  const wb=await readXlsx(buf),planned=await wb.sheet("Planned"),month=editionMonth(planned[0]?.[0]??"");
  if(!month)throw new Error("The EIA-860M workbook's Planned sheet has no edition date.");
  const [operating,retired,canceled]=await Promise.all([wb.sheet("Operating"),wb.sheet("Retired"),wb.sheet("Canceled or Postponed")]);
  return {month,planned:sheetGens(planned,"Planned Operation"),operating:sheetGens(operating,"Operating"),retired:sheetGens(retired,"Retirement"),canceled:sheetGens(canceled,null)};
}

// Cells: MW and generator counts summed by the fields that matter, so a stored edition is a few thousand small rows.
export type PlannedCell={state:string;fuel:Fuel;gas:GasKind|"";status:Status|"";year:number;mw:number;n:number};
export type BuiltCell={kind:"added"|"retired"|"retiring";state:string;fuel:Fuel;gas:GasKind|"";year:number;mw:number;n:number};
function cells<T extends {mw:number;n:number}>(gens:Gen[],key:(g:Gen)=>Omit<T,"mw"|"n">|null):T[]{
  const m=new Map<string,T>();
  for(const g of gens){const k=key(g);if(!k)continue;const id=JSON.stringify(k),c=m.get(id)??{...k,mw:0,n:0} as T;c.mw+=g.mw;c.n++;m.set(id,c);}
  return [...m.values()].map(c=>({...c,mw:Math.round(c.mw*10)/10}));
}
export const plannedCells=(e:Edition)=>cells<PlannedCell>(e.planned,g=>({state:g.state,fuel:g.fuel,gas:g.gas,status:g.status,year:g.y}));
// Added: everything that started in or after `from`, by its first year (still operating, or since retired). Retired: by
// retirement year. Retiring: operating generators with a planned retirement year from the edition's year on.
export function builtCells(e:Edition,from:number):BuiltCell[]{
  const year=Number(e.month.slice(0,4)),started=[...e.operating,...e.retired.filter(g=>g.since!=null).map(g=>({...g,y:g.since!}))];
  return [...cells<BuiltCell>(started.filter(g=>g.y>=from),g=>({kind:"added",state:g.state,fuel:g.fuel,gas:g.gas,year:g.y})),
    ...cells<BuiltCell>(e.retired.filter(g=>g.y>=from),g=>({kind:"retired",state:g.state,fuel:g.fuel,gas:g.gas,year:g.y})),
    ...cells<BuiltCell>(e.operating.filter(g=>g.retireY!=null&&g.retireY>=year),g=>({kind:"retiring",state:g.state,fuel:g.fuel,gas:g.gas,year:g.retireY!}))];
}

// What became of each generator on the earlier edition's Planned sheet by the later edition. due: it was planned to start
// by the later edition's month. online: now operating, by its planned month; late: operating, but after it; slipped: still
// planned, for a later month (months: the total delay, for an average); same: still planned, same month or earlier;
// canceled: on the Canceled or Postponed sheet; dropped: on no sheet.
export const OUTCOMES=["online","late","slipped","same","canceled","dropped"] as const;
export type Outcome_=typeof OUTCOMES[number];
export type SlipCell={state:string;fuel:Fuel;due:boolean;outcome:Outcome_;mw:number;n:number;months:number};
export function compareEditions(before:Edition,after:Edition):SlipCell[]{
  const ym=(g:Gen)=>g.y*12+g.m-1,cut=monthIndex(after.month);
  const op=new Map(after.operating.map(g=>[g.key,g])),gone=new Set(after.retired.map(g=>g.key)),pl=new Map(after.planned.map(g=>[g.key,g])),cx=new Set(after.canceled.map(g=>g.key));
  const m=new Map<string,SlipCell>();
  for(const g of before.planned){
    const was=ym(g),o=op.get(g.key),p=pl.get(g.key);
    const outcome:Outcome_=o?(o.y&&ym(o)>was?"late":"online"):gone.has(g.key)?"online":p?(ym(p)>was?"slipped":"same"):cx.has(g.key)?"canceled":"dropped";
    const k={state:g.state,fuel:g.fuel,due:was<=cut,outcome},id=JSON.stringify(k),c=m.get(id)??{...k,mw:0,n:0,months:0};
    c.mw+=g.mw;c.n++;if(outcome==="slipped")c.months+=ym(p!)-was;else if(outcome==="late")c.months+=ym(o!)-was;
    m.set(id,c);
  }
  return [...m.values()].map(c=>({...c,mw:Math.round(c.mw*10)/10}));
}

export const EIA_IDS={planned:"eia:planned",built:"eia:built",slip:"eia:slip"} as const;
export const BUILT_FROM=2015;
export function eiaSeries(after:Edition,before:Edition|null,urls:{after:string;before:string|null},at:string):Series[]{
  const planned=plannedCells(after),built=builtCells(after,BUILT_FROM);
  const s=(id:string,title:string,value:number,meta:Record<string,unknown>):Series=>({id,source:"eia",title,unit:"MW (nameplate)",frequency:"monthly",fetchedAt:at,dates:[after.month],values:[Math.round(value)],meta});
  const out=[s(EIA_IDS.planned,"Planned generators (EIA-860M)",sum(planned.map(c=>c.mw)),{edition:after.month,url:urls.after,cells:planned}),
    s(EIA_IDS.built,"Generators added and retired by year (EIA-860M)",sum(built.filter(c=>c.kind==="added"&&c.year===Number(after.month.slice(0,4))).map(c=>c.mw)),{edition:after.month,url:urls.after,from:BUILT_FROM,cells:built})];
  if(before){
    const slip=compareEditions(before,after);
    out.push(s(EIA_IDS.slip,"A year on: what became of planned generators (EIA-860M)",sum(slip.filter(c=>c.outcome==="slipped").map(c=>c.mw)),{edition:after.month,from:before.month,url:urls.after,fromUrl:urls.before,cells:slip}));
  }
  return out;
}

// The monthly check: the stored edition's next month first (published late in the month after next, so most days it isn't
// there yet: one small request), then the stored edition again with its content tag (an unchanged file is a 304). With
// nothing stored, the latest of the last four months that exists. A new edition also downloads the one twelve months
// earlier, from the archive, for the comparison.
const APP_UA="AI Pulse (local dashboard)";
export async function fetchEia({fetch,now,status,stored}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),etags={...status.etags},have=stored[EIA_IDS.planned]?.meta?.edition as string|undefined;
  const get=async(url:string,tag?:string)=>fetch(url,{headers:{"User-Agent":APP_UA,...(tag?{"If-None-Match":tag}:{})},signal:AbortSignal.timeout(180000)});
  const xlsx=(r:Response)=>r.ok&&/spreadsheet|octet-stream|excel/i.test(r.headers.get("content-type")??"");
  const thisMonth=`${at.slice(0,7)}-01`,candidates=have?[shiftMonth(have,1),have]:[1,2,3,4].map(n=>shiftMonth(thisMonth,-n));
  let found:{month:string;url:string;r:Response}|null=null;
  for(const month of candidates){
    for(const archive of [false,true]){
      const url=editionUrl(month,archive),r=await get(url,month===have&&!archive?etags.latest:undefined);
      if(r.status===304)return {series:[],warnings:[],etags};
      if(xlsx(r)){found={month,url,r};break;}
      await r.body?.cancel();
    }
    if(found)break;
  }
  if(!found)throw new Error(`EIA has no Form 860M workbook for ${candidates.join(", ")} (checked ${EIA860M_PAGE}).`);
  const after=await readEdition(await found.r.arrayBuffer()),warnings:string[]=[];
  if(after.month!==found.month)warnings.push(`EIA's ${found.month.slice(0,7)} workbook says it is as of ${after.month.slice(0,7)}.`);
  const tag=found.r.headers.get("etag");if(tag)etags.latest=tag;else delete etags.latest;
  let before:Edition|null=null,beforeUrl:string|null=null;
  for(const archive of [true,false]){
    const url=editionUrl(shiftMonth(after.month,-12),archive),r=await get(url);
    if(xlsx(r)){before=await readEdition(await r.arrayBuffer());beforeUrl=url;break;}
    await r.body?.cancel();
  }
  if(!before)warnings.push(`EIA's edition of ${shiftMonth(after.month,-12).slice(0,7)} could not be read, so the year-on comparison is not updated.`);
  const series=eiaSeries(after,before,{after:found.url,before:beforeUrl},at);
  return {series:before?series:series.filter(s=>s.id!==EIA_IDS.slip),warnings,etags};
}
