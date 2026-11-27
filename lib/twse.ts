// Taiwan listed companies' monthly revenue from MOPS, the exchange's disclosure site: static pages per month listing every
// company with that month's revenue, the month before and the same month a year earlier, in NT$ thousands, one page for
// companies registered in Taiwan (_0) and one for those registered abroad (_1, the "-KY" companies such as Alchip), for each
// market (sii: the TWSE; otc: TPEx). The pages are Big5-encoded and named by the Republic of China year (2026 = 115). The same
// figures come as a CSV (a form post per market and month) and as JSON from the TWSE's open data API (listed companies, the
// latest month only); the static pages are plain GETs and go back years. Pure functions only.
export const mopsUrl=(month:string,foreign=false,otc=false)=>`https://mopsov.twse.com.tw/nas/t21/${otc?"otc":"sii"}/t21sc03_${Number(month.slice(0,4))-1911}_${Number(month.slice(5,7))}_${foreign?1:0}.html`;
// Months of pages read the first time: with the month before and the year before that each page repeats, three years and three
// months of revenue, enough to chart two years of three-month growth even before the month being filed is in.
export const MOPS_BACKFILL=27;

// A month's first day, n months before another's (negative n: after).
export function shiftMonth(month:string,n:number){const d=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1-n,1));return d.toISOString().slice(0,10);}
// The month whose revenue is being filed now: the one before the current month in Taipei (UTC+8).
export const filingMonth=(now:Date)=>shiftMonth(new Date(now.getTime()+8*3600_000).toISOString().slice(0,7)+"-01",1);

export type MopsRow={code:string;name:string;month:number|null;lastMonth:number|null;yearAgo:number|null};
const num=(s:string|undefined)=>{const t=(s??"").replace(/[,\s]/g,"");if(!t||t==="-")return null;const v=Number(t);return Number.isFinite(v)?v:null;};
// The wanted companies' rows from one month's page (already decoded from Big5). Rows are a four-digit code, the name, then this
// month's revenue, last month's and the same month last year's (the page's own tags mix <td> and <Td>).
export function parseMops(html:string,codes:Set<string>):Record<string,MopsRow>{
  const out:Record<string,MopsRow>={};
  for(const m of html.matchAll(/<tr[^>]*>\s*<td[^>]*>\s*(\d{4})\s*<\/td>\s*<td[^>]*>([^<]*)<\/td>([\s\S]*?)<\/tr>/gi)){
    if(!codes.has(m[1]))continue;
    const cells=[...m[3].matchAll(/<td[^>]*>([^<]*)<\/td>/gi)].map(c=>c[1]);
    out[m[1]]={code:m[1],name:m[2].trim(),month:num(cells[0]),lastMonth:num(cells[1]),yearAgo:num(cells[2])};
  }
  return out;
}

// A company's stored months with one page laid over them. A month's own page is authoritative (direct); the previous month and
// the same month a year earlier, which every page repeats, fill months not yet read directly.
export type TaiwanSeries={dates:string[];values:number[];direct:string[]};
export function mergePage(old:TaiwanSeries|undefined,month:string,row:MopsRow):TaiwanSeries{
  const by=new Map(old?old.dates.map((d,i)=>[d,old.values[i]]):[]),direct=new Set(old?.direct??[]);
  const fill=(d:string,v:number|null)=>{if(v!=null&&!direct.has(d))by.set(d,v);};
  fill(shiftMonth(month,12),row.yearAgo);fill(shiftMonth(month,1),row.lastMonth);
  if(row.month!=null){by.set(month,row.month);direct.add(month);}
  const dates=[...by.keys()].sort();
  return {dates,values:dates.map(d=>by.get(d)!),direct:[...direct].sort()};
}
