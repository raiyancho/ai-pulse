import { z } from "zod";

// Daily closes from Yahoo Finance's chart API (unofficial, no key), as in Portfolio Lab's lib/history.ts: split- and
// dividend-adjusted closes keyed by the exchange's own date (New York for US listings, Tokyo's for a Tokyo listing, whose
// sessions start the evening before in New York), in the listing's currency. Pure parsing only.
export const UA="Mozilla/5.0";
export const chartUrl=(symbol:string,years:number,now=Date.now())=>{
  const to=Math.floor(now/1000),from=to-years*366*86400;
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=${from}&period2=${to}&events=div,split`;
};
const num=z.number().finite();
const chartSchema=z.object({chart:z.object({result:z.array(z.object({
  meta:z.object({dataGranularity:z.string(),currency:z.string().nullish(),exchangeTimezoneName:z.string().nullish(),regularMarketPrice:num.nullish(),regularMarketTime:num.nullish()}).passthrough(),
  timestamp:z.array(z.number()).optional(),
  indicators:z.object({quote:z.array(z.object({close:z.array(num.nullable())})),adjclose:z.array(z.object({adjclose:z.array(num.nullable())})).optional()}).passthrough(),
})).nullable()})});

export type DailyCloses={dates:string[];values:number[];currency:string|null};
export function parseDailyChart(json:unknown,symbol:string):DailyCloses{
  const r=chartSchema.parse(json).chart.result?.[0],currency=r?.meta.currency??null;
  if(!r?.timestamp?.length)return {dates:[],values:[],currency};
  const timeZone=r.meta.exchangeTimezoneName??"America/New_York",day=(t:number)=>new Date(t*1000).toLocaleDateString("en-CA",{timeZone});
  if(r.meta.dataGranularity!=="1d")throw new Error(`${symbol}: daily prices came back at ${r.meta.dataGranularity}.`);
  const adj=r.indicators.adjclose?.[0]?.adjclose,close=r.indicators.quote[0]?.close??[],byDay=new Map<string,number>();
  r.timestamp.forEach((t,i)=>{const c=adj?.[i]??close[i];if(c!=null&&c>0)byDay.set(day(t),c);});
  // For a while after a close Yahoo leaves the day's bar without a close while the quote already has it: the latest bar takes
  // the quote's price when the quote is from that bar's day.
  const lastT=r.timestamp.at(-1)!,last=r.timestamp.length-1,quote=r.meta.regularMarketPrice,at=r.meta.regularMarketTime;
  if((adj?.[last]??close[last])==null&&quote&&quote>0&&at&&at>=lastT&&at<lastT+86400)byDay.set(day(lastT),quote);
  const dates=[...byDay.keys()].sort();
  return {dates,values:dates.map(d=>byDay.get(d)!),currency};
}

// Market caps from Yahoo's batch quote endpoint, which needs a session: a cookie from fc.yahoo.com and a crumb (as in
// Portfolio Lab's lib/yahoo.ts). A cap comes in the listing's currency, except that London's pence-quoted shares (GBp) give
// theirs in pounds; exchange rates come from the same endpoint as "JPYUSD=X" (dollars per unit).
export const QUOTE_BATCH=50;
export const quoteUrl=(symbols:string[],crumb:string)=>`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbols.join(","))}&crumb=${encodeURIComponent(crumb)}`;
export const fxSymbol=(currency:string)=>`${currency}USD=X`;
export const capCurrency=(currency:string)=>currency==="GBp"?"GBP":currency;
const quoteSchema=z.object({quoteResponse:z.object({result:z.array(z.object({symbol:z.string(),currency:z.string().nullish(),marketCap:num.nullish(),regularMarketPrice:num.nullish()}).passthrough()).nullable()})});
// symbol → its market cap and that cap's currency, or (for an exchange-rate symbol) its price.
export function parseQuotes(json:unknown):Record<string,{marketCap:number|null;currency:string|null;price:number|null}>{
  return Object.fromEntries((quoteSchema.parse(json).quoteResponse.result??[]).map(q=>[q.symbol,{marketCap:q.marketCap&&q.marketCap>0?q.marketCap:null,currency:q.currency?capCurrency(q.currency):null,price:q.regularMarketPrice??null}]));
}
