import { excelDate } from "./xlsx";

// The Census Bureau's Business Trends and Outlook Survey (BTOS): every two weeks it asks a sample of US businesses
// whether they used AI in the last two weeks and whether they expect to in the next six months, and publishes the share
// answering yes, nationally and by sector, in two workbooks (no key). Since late 2025 the questionnaire says "Super
// Intelligence or SI (formerly referred to as Artificial Intelligence or AI)", so the questions are found by their wording,
// not their number. Each two-week period is dated by the end of its collection; the reference period is the two weeks before.
export const BTOS={national:"https://www.census.gov/hfp/btos/downloads/National.xlsx",sector:"https://www.census.gov/hfp/btos/downloads/Sector.xlsx",
  page:"https://www.census.gov/hfp/btos/data"};
export type AiQuestion="use"|"expect";
export const censusId=(q:AiQuestion,sector?:string)=>sector?`census:ai-${q}:${sector.toLowerCase()}`:`census:ai-${q}`;
// BTOS's sector codes (two-digit NAICS; 31, 44 and 48 stand for 31–33, 44–45 and 48–49; XX: companies in several sectors).
export const BTOS_SECTORS:Record<string,string>={"11":"Agriculture, forestry and fishing","21":"Mining, oil and gas","22":"Utilities","23":"Construction",
  "31":"Manufacturing","42":"Wholesale trade","44":"Retail trade","48":"Transportation and warehousing","51":"Information","52":"Finance and insurance",
  "53":"Real estate","54":"Professional and technical services","55":"Management of companies","56":"Admin and support services",
  "61":"Educational services","62":"Health care and social help","71":"Arts and recreation","72":"Hotels and food services",
  "81":"Other services","XX":"Companies in several sectors"};

export type Period={code:string;collectedFrom:string;collected:string;referenceTo:string|null;published:string|null};
// The "Collection and Reference Dates" sheet: each period code (ISO week year and fortnight, 202621) with its dates.
export function periods(rows:string[][]):Record<string,Period>{
  const h=rows.findIndex(r=>r.includes("Smpdt"));if(h<0)throw new Error("BTOS's dates sheet changed shape (no Smpdt column).");
  const col=(name:RegExp)=>rows[h].findIndex(c=>name.test(c)),code=col(/^Smpdt$/),from=col(/^Collection Start/),to=col(/^Col(lection)? End/),ref=col(/^Ref(erence Period)? End/),pub=col(/^Publication/);
  if(from<0||to<0)throw new Error("BTOS's dates sheet changed shape (no collection dates).");
  const out:Record<string,Period>={};
  for(const r of rows.slice(h+1)){
    const c=r[code],a=excelDate(r[from]),b=excelDate(r[to]);
    if(/^\d{6}$/.test(c??"")&&a&&b)out[c]={code:c,collectedFrom:a,collected:b,referenceTo:ref<0?null:excelDate(r[ref]),published:pub<0?null:excelDate(r[pub])};
  }
  return out;
}

const pct=(s:string|undefined)=>{const m=/^\s*(-?\d+(?:\.\d+)?)\s*%?\s*$/.exec(s??"");return m?Number(m[1]):null;};
const question=(text:string):AiQuestion|null=>!/Intelligence/i.test(text)?null:/last two weeks/i.test(text)?"use":/next six months/i.test(text)?"expect":null;
export type AiSeries={dates:string[];values:number[]};
// The share answering yes to each AI question, by sector code ("" for the national file), dated by each period's collection
// end. A period missing from the dates sheet, or a suppressed estimate ("."), is left out.
export function aiShares(rows:string[][],dates:Record<string,Period>):Record<string,Partial<Record<AiQuestion,AiSeries>>>{
  const h=rows.findIndex(r=>r.includes("Question")&&r.includes("Answer"));if(h<0)throw new Error("BTOS's estimates sheet changed shape (no Question and Answer columns).");
  const head=rows[h],q=head.indexOf("Question"),a=head.indexOf("Answer"),s=head.indexOf("Sector"),cols=head.map((c,i)=>/^\d{6}$/.test(c)&&dates[c]?i:-1).filter(i=>i>=0);
  const out:Record<string,Partial<Record<AiQuestion,AiSeries>>>={};
  for(const r of rows.slice(h+1)){
    const which=question(r[q]??"");if(!which||r[a]!=="Yes")continue;
    const sector=s<0?"":r[s]??"",pts=cols.map(i=>({date:dates[head[i]].collected,value:pct(r[i])})).filter((p):p is {date:string;value:number}=>p.value!=null).sort((x,y)=>x.date.localeCompare(y.date));
    if(pts.length)(out[sector]??={})[which]={dates:pts.map(p=>p.date),values:pts.map(p=>p.value)};
  }
  return out;
}
// The latest period with an estimate, for the page's "published" note.
export function latestPeriod(dates:Record<string,Period>,series:AiSeries|undefined):Period|null{
  const last=series?.dates.at(-1);return last?Object.values(dates).find(p=>p.collected===last)??null:null;
}
