import { z } from "zod";

// BLS Public Data API, version 1 (no key): POST https://api.bls.gov/publicAPI/v1/timeseries/data/ with up to 25 series and up
// to 10 years per request, 25 requests a day per address. FRED republishes these same series, but its download servers stall
// requests from the app's Worker runtime, so AI Pulse asks BLS directly. Pure functions only.
export const BLS_URL="https://api.bls.gov/publicAPI/v1/timeseries/data/";
export const BLS_MAX_SERIES=25,BLS_MAX_YEARS=10;

const responseSchema=z.object({status:z.string(),message:z.array(z.string()).default([]),Results:z.object({series:z.array(z.object({
  seriesID:z.string(),
  data:z.array(z.object({year:z.string(),period:z.string(),value:z.string(),footnotes:z.array(z.object({code:z.string().nullish()}).passthrough().nullable()).default([])}).passthrough()),
}))}).optional()});
export type BlsSeries={dates:string[];values:number[];preliminary:string[]};

// One response → monthly values per series (M01–M12; the annual average M13 is skipped), oldest first, with the months BLS
// marks preliminary (footnote P). Throws when BLS refused the request (for example the daily limit).
export function parseBls(json:unknown):{series:Record<string,BlsSeries>;messages:string[]}{
  const r=responseSchema.parse(json);
  if(r.status!=="REQUEST_SUCCEEDED")throw new Error(`BLS: ${r.message[0]??r.status}`);
  const series:Record<string,BlsSeries>={};
  for(const s of r.Results?.series??[]){
    const rows=s.data.filter(d=>/^M(0[1-9]|1[0-2])$/.test(d.period)&&d.value.trim()!==""&&d.value!=="-"&&Number.isFinite(Number(d.value)))
      .map(d=>({date:`${d.year}-${d.period.slice(1)}-01`,value:Number(d.value),p:d.footnotes.some(f=>f?.code==="P")}))
      .sort((a,b)=>a.date.localeCompare(b.date));
    if(rows.length)series[s.seriesID]={dates:rows.map(x=>x.date),values:rows.map(x=>x.value),preliminary:rows.filter(x=>x.p).map(x=>x.date)};
  }
  // Catalog notices are about titles BLS could not attach, not about the data.
  return {series,messages:r.message.filter(m=>!/catalog/i.test(m))};
}
// Year spans of at most 10 years, newest first, covering startYear to endYear.
export function yearWindows(startYear:number,endYear:number):[number,number][]{
  const out:[number,number][]=[];
  for(let end=endYear;end>=startYear;end-=BLS_MAX_YEARS)out.push([Math.max(startYear,end-BLS_MAX_YEARS+1),end]);
  return out;
}
export const chunks=<T,>(items:T[],size:number)=>Array.from({length:Math.ceil(items.length/size)},(_,i)=>items.slice(i*size,(i+1)*size));
// A stored series with newer data laid over it: months in the fresh copy replace the stored ones (revisions), the rest stay.
export function mergeMonthly(old:{dates:string[];values:number[]}|undefined,fresh:{dates:string[];values:number[]}){
  const by=new Map(old?old.dates.map((d,i)=>[d,old.values[i]]):[]);
  fresh.dates.forEach((d,i)=>by.set(d,fresh.values[i]));
  const dates=[...by.keys()].sort();
  return {dates,values:dates.map(d=>by.get(d)!)};
}
