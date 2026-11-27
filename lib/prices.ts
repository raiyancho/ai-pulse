import { BLS_PRICES, blsSeriesId, type PriceSeries } from "./sources";
import { CHATGPT } from "./employment";
import { monthsBack, type Series } from "./series";

// AI price pressure: where AI's build-out shows up in prices, from BLS's consumer and producer price indexes (lib/sources.ts,
// BLS_PRICES): each series' latest month, its change on a year earlier, the same change a year before that (is it speeding
// up?), and its change since ChatGPT (November 2022). Pure functions only.
// The month shown is the newest that has a year-earlier value: BLS published no October 2025 consumer price index (the
// government shutdown), so October 2026 cannot be compared and the row stays on September; skipped names the newer month left
// out.
export type PriceRow=PriceSeries&{date:string;value:number;ch12:number|null;ch12Before:number|null;sinceChatGPT:number|null;skipped:string|null};
const at=(s:Series,d:string)=>{const i=s.dates.indexOf(d);return i<0?null:s.values[i];};
const change=(now:number|null,then:number|null)=>now==null||then==null||then===0?null:now/then-1;
export function priceRows(series:Record<string,Series>,list:PriceSeries[]=BLS_PRICES):PriceRow[]{
  return list.flatMap(p=>{
    const s=series[blsSeriesId(p.id)];if(!s?.dates.length)return [];
    let i=s.dates.length-1;
    for(let k=i;k>=Math.max(0,i-2);k--)if(at(s,monthsBack(s.dates[k],12))!=null){i=k;break;}
    const date=s.dates[i],value=s.values[i],yearAgo=monthsBack(date,12);
    return [{...p,date,value,ch12:change(value,at(s,yearAgo)),ch12Before:change(at(s,yearAgo),at(s,monthsBack(date,24))),
      sinceChatGPT:date>=CHATGPT?change(value,at(s,CHATGPT)):null,skipped:i<s.dates.length-1?s.dates.at(-1)!:null}];
  });
}
// The AI-linked rows (benchmarks aside) whose 12-month change beats headline CPI's, largest first: the summary line.
export function aheadOfCpi(rows:PriceRow[]):PriceRow[]{
  const cpi=rows.find(r=>r.id==="CUUR0000SA0")?.ch12;
  return cpi==null?[]:rows.filter(r=>!r.benchmark&&r.ch12!=null&&r.ch12>cpi).sort((a,b)=>b.ch12!-a.ch12!);
}

// For comparison, as published (not fetched): Bloomberg Economics' Bloomberg Price Project, an index built from web-scraped
// prices, card transactions and other private data on the BLS's method, available on the Bloomberg Terminal (ECAN US BPI).
export const BLOOMBERG_NOTE={title:"What Millions of Data Points Reveal About US Inflation",venue:"Bloomberg Economics, Bloomberg Price Project",when:"November 2026, data through late October",
  figures:[{label:"Laptops",value:"+57%"},{label:"Desktops",value:"about +20%"},{label:"Computer software and accessories",value:"+28.2%"},{label:"A can of soda (aluminum)",value:"+6.5%"},
    {label:"Headline, September",value:"4.4% (CPI 3.7%)"},{label:"Trimmed mean, October",value:"2.2% (Cleveland Fed 2.7%)"}]};
