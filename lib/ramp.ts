import { z } from "zod";

// Ramp's AI Index: the share of US businesses on Ramp's cards and bill pay (85,000+ firms) paying for AI products, monthly
// since July 2023, overall, by vendor, by size and by industry, with AI spend per employee and AI's share of all spend. The
// page carries the data it charts as JSON inside its Next.js payload; it is not a documented API, so the parser checks the
// shape and a refresh that finds it changed keeps the stored copy. Paid adoption on one platform, so it runs well above the
// Census survey's share of all businesses using AI.
export const RAMP={page:"https://ramp.com/data/ai-index"};
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const RAMP_ADOPTION="ramp:adoption",RAMP_PEPM="ramp:spend-per-employee",RAMP_SHARE="ramp:ai-share-of-spend";
export const rampVendorId=(v:string)=>`ramp:vendor:${slug(v)}`,rampSizeId=(s:string)=>`ramp:size:${slug(s)}`;

// The page's Next.js payload, unescaped (the chunks pushed to self.__next_f), or the page itself when it has none.
export function flight(html:string){
  const chunks=[...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)].map(m=>JSON.parse(`"${m[1]}"`) as string);
  return chunks.length?chunks.join(""):html;
}
// The JSON object that opens at `start`, matched brace for brace (braces inside strings ignored).
export function objectAt(s:string,start:number):string|null{
  let depth=0,str=false,esc=false;
  for(let i=start;i<s.length;i++){
    const c=s[i];
    if(str){if(esc)esc=false;else if(c==="\\")esc=true;else if(c==='"')str=false;continue;}
    if(c==='"')str=true;else if(c==="{")depth++;else if(c==="}"&&--depth===0)return s.slice(start,i+1);
  }
  return null;
}

const month=z.string().regex(/^\d{4}-\d{2}-01/);
const rate=z.object({date_month:month,adoption_rate_pct:z.number()}).passthrough();
const indexSchema=z.object({
  adoptionOverall:z.array(rate).min(1),
  adoptionVendor:z.array(rate.extend({vendor:z.string()})),
  adoptionSize:z.array(rate.extend({business_size:z.string()})).optional(),
  adoptionIndustry:z.array(rate.extend({naics_sector:z.string(),mom_change_pp:z.number().nullable().optional()})).optional(),
  spendPerEmployee:z.array(z.object({date_month:month,median_pepm:z.number().nullable()}).passthrough()).optional(),
  spendShareData:z.object({overall:z.array(z.object({my_date:month,ai_share_of_tpv:z.number()}).passthrough())}).passthrough().optional(),
}).passthrough();
export type RampSeries={id:string;title:string;unit:string;dates:string[];values:number[];meta?:Record<string,unknown>};

// The index as series: adoption overall, by vendor and by size (% of businesses), median AI spend per employee a month (USD)
// and AI's share of all card and bill spend (%); the latest month's industries ride on the overall series.
export function parseRamp(html:string):RampSeries[]{
  const text=flight(html),at=text.indexOf('"adoptionOverall":'),open=at<0?-1:text.lastIndexOf("{",at),raw=open<0?null:objectAt(text,open);
  if(!raw)throw new Error("Ramp's AI Index page no longer carries its adoption data.");
  const p=indexSchema.safeParse(JSON.parse(raw));
  if(!p.success)throw new Error(`Ramp's AI Index data changed shape (${p.error.issues[0]?.path.join(".")}: ${p.error.issues[0]?.message}).`);
  const d=p.data,day=(m:string)=>m.slice(0,10);
  const build=(id:string,title:string,unit:string,rows:{date:string;value:number|null}[],meta?:Record<string,unknown>):RampSeries=>{
    const pts=rows.filter((r):r is {date:string;value:number}=>r.value!=null&&Number.isFinite(r.value)).sort((a,b)=>a.date.localeCompare(b.date));
    return {id,title,unit,dates:pts.map(r=>r.date),values:pts.map(r=>r.value),...(meta?{meta}:{})};
  };
  const last=d.adoptionOverall.map(r=>r.date_month).sort().at(-1)!,group=<T extends {date_month:string}>(rows:T[],key:(r:T)=>string)=>{
    const by=new Map<string,T[]>();for(const r of rows)by.set(key(r),[...(by.get(key(r))??[]),r]);return by;};
  const industries=(d.adoptionIndustry??[]).filter(r=>r.date_month===last).map(r=>({sector:r.naics_sector,rate:r.adoption_rate_pct,mom:r.mom_change_pp??null})).sort((a,b)=>b.rate-a.rate);
  return [
    build(RAMP_ADOPTION,"US businesses paying for AI (Ramp)","% of businesses",d.adoptionOverall.map(r=>({date:day(r.date_month),value:r.adoption_rate_pct})),{industries,month:day(last)}),
    ...[...group(d.adoptionVendor,r=>r.vendor)].map(([v,rows])=>build(rampVendorId(v),`US businesses paying for ${v} (Ramp)`,"% of businesses",rows.map(r=>({date:day(r.date_month),value:r.adoption_rate_pct})),{vendor:v})),
    ...[...group(d.adoptionSize??[],r=>r.business_size)].map(([s,rows])=>build(rampSizeId(s),`${s} paying for AI (Ramp)`,"% of businesses",rows.map(r=>({date:day(r.date_month),value:r.adoption_rate_pct})),{size:s})),
    ...(d.spendPerEmployee?.length?[build(RAMP_PEPM,"AI spend per employee, median (Ramp)","USD per employee per month",d.spendPerEmployee.map(r=>({date:day(r.date_month),value:r.median_pepm})))]:[]),
    ...(d.spendShareData?.overall.length?[build(RAMP_SHARE,"AI's share of business spend (Ramp)","% of card and bill spend",d.spendShareData.overall.map(r=>({date:day(r.my_date),value:r.ai_share_of_tpv*100})))]:[]),
  ].filter(s=>s.dates.length);
}
