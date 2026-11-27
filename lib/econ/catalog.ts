import { monthsBack } from "../series";
import type { FigureSource, Kind, Tier } from "./types";

// Every release the economic feed knows: its name, publisher, importance (see Tier), how often it comes out and how far its
// period trails the release day (lag: months, or quarters for "q"), and where its figures come from. figures null: it is listed
// with a link to the publisher but no figures, and why says why. Pure.
export type Freq="m"|"q"|"w";
export type Entry={title:string;agency:string;tier:Tier;kind:Kind;freq:Freq|null;lag:number;figures:FigureSource|null;why?:string;url?:string};
const PRIVATE="the publisher's own figures, not republished here";
const NOT_CARRIED="not carried here; see the release";
const m=(title:string,agency:string,tier:Tier,lag:number,figures:FigureSource|null,why?:string,url?:string):Entry=>({title,agency,tier,kind:"data",freq:"m",lag,figures,why,url});
const q=(title:string,agency:string,tier:Tier,figures:FigureSource|null,why?:string):Entry=>({title,agency,tier,kind:"data",freq:"q",lag:1,figures,why});
const fed=(title:string,tier:Tier,why:string,url?:string):Entry=>({title,agency:"Fed",tier,kind:"fed",freq:null,lag:0,figures:null,why,url});

export const CATALOG:Record<string,Entry>={
  jobs:m("Employment Situation (jobs report)","BLS",1,1,"bls"),
  cpi:m("CPI","BLS",1,1,"bls"),
  ppi:m("PPI","BLS",2,1,"bls"),
  jolts:m("JOLTS job openings","BLS",2,2,"bls"),
  "import-prices":m("Import prices","BLS",3,1,"bls"),
  eci:q("Employment Cost Index","BLS",2,null,NOT_CARRIED),
  "productivity-p":q("Productivity and costs (preliminary)","BLS",3,null,NOT_CARRIED),
  "productivity-r":q("Productivity and costs (revised)","BLS",3,null,NOT_CARRIED),
  "gdp-1":q("GDP (advance estimate)","BEA",1,"bea"),
  "gdp-2":q("GDP (second estimate)","BEA",2,"bea"),
  "gdp-3":q("GDP (third estimate)","BEA",2,"bea"),
  pce:m("Personal income and outlays (PCE prices)","BEA",1,1,"bea"),
  trade:m("Trade balance","Census/BEA",2,2,"census"),
  "adv-trade":m("Advance goods trade","Census",3,1,"census"),
  retail:m("Retail sales","Census",1,1,"census"),
  durables:m("Durable goods orders (advance)","Census",2,1,"census"),
  factory:m("Factory orders","Census",3,2,"census"),
  construction:m("Construction spending","Census",3,2,"census"),
  starts:m("Housing starts","Census",2,1,"census"),
  "new-homes":m("New home sales","Census",2,1,"census"),
  inventories:m("Business inventories","Census",3,2,"census"),
  wholesale:m("Wholesale trade","Census",3,2,"census"),
  ip:m("Industrial production","Fed",2,1,null,NOT_CARRIED),
  claims:{title:"Initial jobless claims",agency:"Labor Dept.",tier:2,kind:"data",freq:"w",lag:0,figures:null,why:"the Labor Department's site refuses automated requests"},
  adp:m("ADP employment","ADP",2,1,null,PRIVATE),
  "ism-mfg":m("ISM manufacturing PMI","ISM",1,1,null,PRIVATE),
  "ism-services":m("ISM services PMI","ISM",1,1,null,PRIVATE),
  "umich-p":m("Michigan consumer sentiment (preliminary)","U. of Michigan",2,0,null,PRIVATE),
  "umich-f":m("Michigan consumer sentiment (final)","U. of Michigan",3,0,null,PRIVATE),
  confidence:m("Consumer confidence","Conference Board",2,0,null,PRIVATE),
  "existing-homes":m("Existing home sales","NAR",2,1,null,PRIVATE),
  "pending-homes":m("Pending home sales","NAR",3,1,null,PRIVATE),
  empire:m("Empire State manufacturing survey","NY Fed",3,0,null,NOT_CARRIED),
  philly:m("Philadelphia Fed manufacturing survey","Philadelphia Fed",3,0,null,NOT_CARRIED),
  credit:m("Consumer credit (G.19)","Fed",3,2,null,NOT_CARRIED),
  fomc:{title:"FOMC statement",agency:"Fed",tier:1,kind:"fed",freq:null,lag:0,figures:"fomc",url:"https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"},
  "fomc-start":fed("FOMC meeting begins",2,"a meeting day"),
  presser:fed("FOMC press conference",2,"a press conference","https://www.federalreserve.gov/live-broadcast.htm"),
  minutes:fed("FOMC minutes",2,"a text release","https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"),
  beige:fed("Beige Book",2,"a text release","https://www.federalreserve.gov/monetarypolicy/publications/beige-book-default.htm"),
  sloos:fed("Senior Loan Officer Survey",3,"a survey report","https://www.federalreserve.gov/data/sloos.htm"),
  wpsr:{title:"EIA weekly petroleum status report",agency:"EIA",tier:2,kind:"data",freq:"w",lag:0,figures:"wpsr",url:"https://www.eia.gov/petroleum/supply/weekly/"},
  refunding:{title:"Treasury quarterly refunding announcement",agency:"Treasury",tier:1,kind:"treasury",freq:null,lag:0,figures:null,why:"a policy statement",url:"https://home.treasury.gov/policy-issues/financing-the-government/quarterly-refunding/most-recent-quarterly-refunding-documents"},
  "borrowing-estimates":{title:"Treasury borrowing estimates",agency:"Treasury",tier:2,kind:"treasury",freq:null,lag:0,figures:null,why:"a financing statement",url:"https://home.treasury.gov/policy-issues/financing-the-government/quarterly-refunding/most-recent-quarterly-refunding-documents"},
};
// Which figure source carries each key (lib/econ/feed.ts fetches a source when one of its releases is due).
export const keysOf=(source:FigureSource)=>Object.entries(CATALOG).filter(([,e])=>e.figures===source).map(([k])=>k);

// The New York Fed calendar's names (https://www.newyorkfed.org/research/calendars/nationalecon_cal), by pattern.
const NYFED:[RegExp,string][]=[
  [/^Employment Situation$/i,"jobs"],[/^Consumer Price Index/i,"cpi"],[/^Producer Price Index/i,"ppi"],[/^JOLTS/i,"jolts"],[/^Imports and Exports$/i,"import-prices"],
  [/^Employment Cost Index/i,"eci"],[/^Productivity .* \(Preliminary\)/i,"productivity-p"],[/^Productivity .* \(Revised\)/i,"productivity-r"],
  [/^Gross Domestic Product 1st/i,"gdp-1"],[/^Gross Domestic Product 2nd/i,"gdp-2"],[/^Gross Domestic Product 3rd/i,"gdp-3"],
  [/^Personal Income/i,"pce"],[/^Trade balance$/i,"trade"],[/^Advance International Trade in Goods$/i,"adv-trade"],[/^Advance Retail Sales$/i,"retail"],
  [/^Advance Durable Goods$/i,"durables"],[/^Manufacturing, Shipments,? and Orders$/i,"factory"],[/^Construction$/i,"construction"],
  [/^New Residential Construction$/i,"starts"],[/^New Residential Sales$/i,"new-homes"],[/^Business Inventories$/i,"inventories"],[/^Wholesale Trade$/i,"wholesale"],
  [/^Industrial Production/i,"ip"],[/^Initial Claims$/i,"claims"],[/^ADP National Employment/i,"adp"],[/^ISM Manufacturing$/i,"ism-mfg"],
  [/^ISM (Non-Manufacturing|Services)$/i,"ism-services"],[/^Michigan Consumer Survey \(Preliminary\)/i,"umich-p"],[/^Michigan Consumer Survey \(Final\)/i,"umich-f"],
  [/^Consumer Confidence$/i,"confidence"],[/^NAR Existing Home Sales$/i,"existing-homes"],[/^NAR Pending Home Sales/i,"pending-homes"],
  [/^Empire State Manufacturing Survey$/i,"empire"],[/^Philadelphia Fed Manufacturing Survey$/i,"philly"],
];
// The New York Fed's own research series and nowcasts, and surveys of consumers and forecasters: listed as research (hidden
// with the minor releases).
const RESEARCH=/nowcast|weekly economic index|supply chain pressure|gscpi|labor market tightness|outlook-at-risk|r-star|reserve demand|distress index|cmdi|core trend|dsge|heterogeneity|^sce |consumer expectations|consumer credit panel|business leaders survey|professional forecasters/i;
export function nyfedKey(name:string){return NYFED.find(([re])=>re.test(name.trim()))?.[1]??null;}
export const isResearch=(name:string)=>RESEARCH.test(name);

const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
// 0–11 for a month's name or its first three letters, -1 for anything else.
export function monthIndex(name:string){const s=name.trim().toLowerCase();return s.length<3?-1:MONTHS.findIndex(x=>x.toLowerCase().startsWith(s.slice(0,3))&&x.toLowerCase().startsWith(s.replace(/\.$/,"")));}
// The period a release on this day covers, from its usual lag: CPI on 2026-11-10 → "2026-10"; GDP on 2026-11-25 → "2026-Q3";
// claims on a Thursday → the Saturday ending the week before (EIA's weeks end on Fridays and come with their own dates). null
// when the release has no period (Fed events, Treasury).
export function periodFor(key:string|null,day:string):string|null{
  const e=key?CATALOG[key]:undefined;if(!e?.freq)return null;
  if(e.freq==="m")return monthsBack(day,e.lag).slice(0,7);
  if(e.freq==="q"){
    const y=Number(day.slice(0,4)),qtr=Math.floor((Number(day.slice(5,7))-1)/3)-e.lag,yy=y+Math.floor(qtr/4);
    return `${yy}-Q${((qtr%4)+4)%4+1}`;
  }
  const t=Date.parse(day+"T00:00:00Z"),dow=new Date(t).getUTCDay();
  return new Date(t-((dow+1)%7||7)*86400_000).toISOString().slice(0,10);
}
// "September", "December 2025" (a year other than the reference day's), "Q3 2026", "week to Oct 30"; null for a release with
// no period of its own (its period is its day).
export function periodLabel(period:string|null,key:string|null,refDay?:string):string|null{
  if(!period||(key&&CATALOG[key]&&!CATALOG[key].freq))return null;
  if(/^\d{4}-Q[1-4]$/.test(period))return `Q${period.slice(-1)} ${period.slice(0,4)}`;
  if(/^\d{4}-\d{2}$/.test(period)){const name=MONTHS[Number(period.slice(5,7))-1];return refDay&&refDay.slice(0,4)!==period.slice(0,4)?`${name} ${period.slice(0,4)}`:name;}
  if(/^\d{4}-\d{2}-\d{2}$/.test(period))return `week to ${MONTHS[Number(period.slice(5,7))-1].slice(0,3)} ${Number(period.slice(8,10))}`;
  return period;
}
