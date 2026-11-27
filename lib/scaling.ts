import { z } from "zod";
import { EPOCH_FILES, parseCsv } from "./tracker/epoch";
import type { Series } from "./series";
import type { FetchContext, Outcome } from "./fetchers";

// Scaling laws: the long-run trends behind AI progress (chip energy efficiency, memory bandwidth, performance per dollar,
// frontier training compute and power, the largest data centers, and the price of a given capability), refitted here from the
// raw rows of Epoch AI's maintained databases (CC-BY) so a new chip, model or site moves the line, and set against the rates
// Epoch publishes. Prices come from OpenRouter's public model list. Pure, apart from fetchScaling's downloads.
const DATA="https://epoch.ai/data/";
export const SCALING_FILES={hardware:`${DATA}ml_hardware.csv`,models:`${DATA}frontier_ai_models.csv`,chips:EPOCH_FILES.chips,timelines:EPOCH_FILES.timelines,eci:`${DATA}eci_scores.csv`} as const;
export type ScalingFile=keyof typeof SCALING_FILES;
export const OPENROUTER_MODELS="https://openrouter.ai/api/v1/models";
export const TRENDS_PAGE="https://epoch.ai/trends";
export const SCALING_IDS={efficiency:"scaling:hw:efficiency",bandwidth:"scaling:hw:bandwidth",flops:"scaling:hw:flops",quarters:"scaling:chips:quarters",chips:"scaling:chips:points",
  compute:"scaling:models:compute",power:"scaling:models:power",duration:"scaling:models:duration",dcPower:"scaling:dc:power",dcCompute:"scaling:dc:compute",eci:"scaling:eci",published:"scaling:published"} as const;
// The series each file builds; a file with one of them missing is downloaded whole, whatever its content tag.
const FILE_SERIES:Record<ScalingFile,string[]>={hardware:[SCALING_IDS.efficiency,SCALING_IDS.bandwidth,SCALING_IDS.flops],models:[SCALING_IDS.compute,SCALING_IDS.power,SCALING_IDS.duration],
  chips:[SCALING_IDS.quarters,SCALING_IDS.chips],timelines:[SCALING_IDS.dcPower,SCALING_IDS.dcCompute],eci:[SCALING_IDS.eci]};
// Performance per dollar is relative to an H100 at its 2025 price, as in Epoch's chart.
export const H100_PRICE=26000;
const HW_FROM="2008-01-01";

type Csv=Record<string,string>[];
type Labeled={date:string;value:number;name:string;org?:string};
const num=(s:string|undefined)=>{if(!s?.trim())return null;const v=Number(s.replace(/,/g,""));return Number.isFinite(v)?v:null;};
const pos=(v:number|null)=>v!=null&&v>0?v:null;
const isDay=(s:string|undefined):s is string=>!!s&&/^\d{4}-\d{2}-\d{2}/.test(s);
const byDate=(a:{date:string;name:string},b:{date:string;name:string})=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name);
function labeled(id:string,title:string,unit:string,at:string,pts:Labeled[],meta:Record<string,unknown[]>={}):Series{
  return {id,source:"scaling",title,unit,frequency:"irregular",fetchedAt:at,dates:pts.map(p=>p.date),values:pts.map(p=>p.value),meta:{names:pts.map(p=>p.name),orgs:pts.map(p=>p.org??""),...meta}};
}
const each=<T,>(rows:T[],pick:(r:T)=>number|null,make:(r:T,v:number)=>Labeled)=>rows.flatMap(r=>{const v=pick(r);return v==null?[]:[make(r,v)];});

// ML hardware: every accelerator released since 2008 with its 16-bit-equivalent peak (Total Processing Performance, bit-OP/s,
// ÷ 16, so FP8 and FP4 count at their speed-ups, as Epoch's FLOP/s-per-watt chart does), that per watt of TDP, and memory bandwidth.
// Epoch leaves the derived TPP blank on its newest entries until it recomputes them; there it is worked out the same way, as
// the best of each format's peak × its bit width (which gives Epoch's own figure for 158 of the 163 chips that have both).
const BITS:[string,number][]=[["FP4 performance (FLOP/s)",4],["INT4 performance (OP/s)",4],["FP8 performance (FLOP/s)",8],["INT8 performance (OP/s)",8],
  ["Tensor-FP16/BF16 performance (FLOP/s)",16],["FP16 (half precision) performance (FLOP/s)",16],["INT16 performance (OP/s)",16],["TF32 (TensorFloat-32) performance (FLOP/s)",32],
  ["FP32 (single precision) performance (FLOP/s)",32],["FP64 (double precision) performance (FLOP/s)",64]];
export const tpp=(r:Record<string,string>)=>pos(num(r["Total processing performance (bit-OP/s)"]))??pos(Math.max(0,...BITS.map(([k,b])=>(num(r[k])??0)*b)));
export function hardwareSeries(rows:Csv,at:string):Series[]{
  const chips=rows.flatMap(r=>{
    const date=r["Release date"];if(!isDay(date)||date<HW_FROM||!r["Hardware name"])return [];
    const flops=tpp(r),tdp=pos(num(r["TDP (W)"]));
    return [{date:date.slice(0,10),name:r["Hardware name"],org:r.Manufacturer??"",flops:flops&&flops/16,eff:flops&&tdp?flops/16/tdp:null,bw:pos(num(r["Memory bandwidth (byte/s)"]))}];
  }).sort(byDate);
  const one=(id:string,title:string,unit:string,pick:(c:typeof chips[number])=>number|null)=>{const pts=each(chips,pick,(c,value)=>({date:c.date,value,name:c.name,org:c.org}));return pts.length?[labeled(id,title,unit,at,pts)]:[];};
  return [...one(SCALING_IDS.efficiency,"Accelerator energy efficiency (16-bit-equivalent FLOP/s per watt)","FLOP/s per W",c=>c.eff),
    ...one(SCALING_IDS.bandwidth,"Accelerator memory bandwidth","byte/s",c=>c.bw),...one(SCALING_IDS.flops,"Accelerator peak performance (16-bit equivalent)","FLOP/s",c=>c.flops)];
}

// Frontier models (Epoch's frontier flag: among the largest by training compute when released): compute, the training run's
// power draw and its length; with the compute, every chip a frontier model was trained on (the "leading" hardware).
export function modelSeries(rows:Csv,at:string):Series[]{
  const ms=rows.flatMap(r=>isDay(r["Publication date"])&&r.Model?[{date:r["Publication date"].slice(0,10),name:r.Model,org:r.Organization??"",
    compute:pos(num(r["Training compute (FLOP)"])),power:pos(num(r["Training power draw (W)"])),hours:pos(num(r["Training time (hours)"]))}]:[]).sort(byDate);
  const trainedOn=[...new Set(rows.flatMap(r=>(r["Training hardware"]??"").split(",").map(h=>h.trim()).filter(Boolean)))].sort();
  const one=(id:string,title:string,unit:string,pick:(m:typeof ms[number])=>number|null,meta:Record<string,unknown[]>={})=>{const pts=each(ms,pick,(m,value)=>({date:m.date,value,name:m.name,org:m.org}));return pts.length?[labeled(id,title,unit,at,pts,meta)]:[];};
  return [...one(SCALING_IDS.compute,"Frontier models' training compute","FLOP",m=>m.compute,{trainedOn}),...one(SCALING_IDS.power,"Frontier training runs' power draw","W",m=>m.power),
    ...one(SCALING_IDS.duration,"Frontier training runs' length","hours",m=>m.hours)];
}

// Chip sales by quarter: each chip's 8-bit performance per dollar (its H100-equivalents ÷ the dollars spent on it, × an H100's
// 2025 price), and each quarter's average over every chip sold, weighted by spending (Σ H100e ÷ Σ dollars). Nominal dollars.
export function chipSeries(rows:Csv,at:string):Series[]{
  const pts:(Labeled&{spend:number;incomplete:boolean})[]=[],qs=new Map<string,{h:number;cost:number;incomplete:boolean}>();
  for(const r of rows){
    const end=r["End date"],h=pos(num(r["Compute estimate in H100e (median)"])),cost=pos(num(r["Cost Estimate (USD)"]));
    if(!isDay(end)||!h||!cost)continue;
    const date=end.slice(0,10),flag=(r.Incomplete??"").trim().toLowerCase(),incomplete=!!flag&&!["false","no","0"].includes(flag);
    pts.push({date,value:h/cost*H100_PRICE,name:r["Chip type"]||r.Name,org:r["Chip manufacturer"]??"",spend:cost,incomplete});
    const q=qs.get(date)??{h:0,cost:0,incomplete:false};q.h+=h;q.cost+=cost;q.incomplete||=incomplete;qs.set(date,q);
  }
  if(!pts.length)return [];
  pts.sort(byDate);
  const quarters=[...qs].sort(([a],[b])=>a.localeCompare(b));
  return [labeled(SCALING_IDS.chips,"AI chips sold: performance per dollar by chip and quarter","× an H100 at $26,000",at,pts,{spend:pts.map(p=>p.spend),incomplete:pts.map(p=>p.incomplete)}),
    {id:SCALING_IDS.quarters,source:"scaling",title:"AI chips sold: spending-weighted performance per dollar","unit":"× an H100 at $26,000",frequency:"quarterly",fetchedAt:at,
      dates:quarters.map(([d])=>d),values:quarters.map(([,q])=>q.h/q.cost*H100_PRICE),meta:{spend:quarters.map(([,q])=>q.cost),incomplete:quarters.map(([,q])=>q.incomplete)}}];
}

// The largest AI data center over time: every milestone in Epoch's site timelines, in date order, that beat all before it, by IT
// power and by computing capacity (H100-equivalents). Records still ahead (Epoch's projections) go in meta.projected, so the
// series' own dates stay observations.
export function recordSeries(rows:Csv,at:string):Series[]{
  const ms=rows.flatMap(r=>isDay(r.Date)&&r["Data center"]?[{date:r.Date.slice(0,10),name:r["Data center"],mw:pos(num(r["IT power (MW)"])),h:pos(num(r["H100 equivalents"]))}]:[]);
  const records=(pick:(m:typeof ms[number])=>number|null)=>{
    let best=0;const out:Labeled[]=[];
    for(const m of [...ms].sort((a,b)=>a.date.localeCompare(b.date)||(pick(b)??0)-(pick(a)??0))){const v=pick(m);if(v!=null&&v>best){best=v;out.push({date:m.date,value:v,name:m.name});}}
    return out;
  };
  const day=at.slice(0,10),make=(id:string,title:string,unit:string,all:Labeled[])=>{
    const ahead=all.filter(r=>r.date>day);
    return all.length?[labeled(id,title,unit,at,all.filter(r=>r.date<=day),{projected:ahead.map(r=>({date:r.date,value:r.value,name:r.name}))})]:[];
  };
  return [...make(SCALING_IDS.dcPower,"Largest AI data center by IT power (record events)","MW",records(m=>m.mw)),
    ...make(SCALING_IDS.dcCompute,"Largest AI data center by computing capacity (record events)","H100-equivalents",records(m=>m.h))];
}

// The Epoch Capabilities Index: one score per model on one scale across Epoch's benchmarks, dated by release.
export type EciRow={date:string;eci:number;name:string;org:string};
export function parseEci(rows:Csv):EciRow[]{
  return rows.flatMap(r=>{const eci=num(r.eci),name=r["Display name"]||r.Model;return isDay(r.date)&&eci!=null&&name?[{date:r.date.slice(0,10),eci,name,org:r.Organization??""}]:[];}).sort(byDate);
}
export function eciFromSeries(s:Series):EciRow[]{
  const names=(s.meta?.names??[]) as string[],orgs=(s.meta?.orgs??[]) as string[];
  return s.dates.map((date,i)=>({date,eci:s.values[i],name:names[i]??"",org:orgs[i]??""})).filter(r=>r.name);
}

// A model's name as a match key across Epoch and OpenRouter: no lab prefix, variant suffix, bracketed date, "preview" or
// "instruct", letters and digits only ("OpenAI: GPT-4" and "GPT-4 (Mar 2023)" → "gpt4").
export const modelKey=(s:string)=>s.toLowerCase().split(": ").at(-1)!.split("/").at(-1)!.split(":")[0].replace(/\(.*?\)/g,"").replace(/-?preview|-?\binstruct\b/g,"").replace(/[^a-z0-9]+/g,"");
// OpenRouter's model list: each model's list price in US dollars per million tokens, blended 3:1 input to output (Artificial
// Analysis's convention, which Epoch's price study used). Free and variant listings (an id with ":") are left out; where two
// listings share a key, the cheaper counts.
export type Price={id:string;usd:number};
const orSchema=z.object({data:z.array(z.object({id:z.string(),name:z.string().optional(),pricing:z.object({prompt:z.union([z.string(),z.number()]),completion:z.union([z.string(),z.number()])}).partial().optional()}).passthrough()).min(1)});
export function parsePrices(json:unknown):Map<string,Price>{
  const p=orSchema.safeParse(json);
  if(!p.success)throw new Error(`OpenRouter's model list changed shape (${p.error.issues[0]?.path.join(".")||"top level"}).`);
  const out=new Map<string,Price>();
  for(const m of p.data.data){
    const input=Number(m.pricing?.prompt),output=Number(m.pricing?.completion);
    if(m.id.includes(":")||!(input>0)||!(output>0))continue;
    const usd=(3*input+output)/4*1e6;
    for(const k of new Set([modelKey(m.name??""),modelKey(m.id)]))if(k&&(!out.has(k)||out.get(k)!.usd>usd))out.set(k,{id:m.id,usd});
  }
  return out;
}
// ECI scores with each model's blended price: today's, or the last one stored when a model has left OpenRouter (or the list
// could not be read), so retired models keep the price they had.
export function eciSeries(rows:EciRow[],prices:Map<string,Price>|null,old:Series|undefined,at:string):Series{
  const kept=new Map<string,{usd:number;id:string}>();
  if(old){const n=(old.meta?.names??[]) as string[],p=(old.meta?.price??[]) as (number|null)[],ids=(old.meta?.priceIds??[]) as (string|null)[];n.forEach((name,i)=>{if(p[i]!=null)kept.set(name,{usd:p[i]!,id:ids[i]??""});});}
  const priced=rows.map(r=>{const now=prices?.get(modelKey(r.name));return now??kept.get(r.name)??null;});
  return labeled(SCALING_IDS.eci,"Epoch Capabilities Index, with each model's blended API price","ECI",at,rows.map(r=>({date:r.date,value:r.eci,name:r.name,org:r.org})),
    {price:priced.map(p=>p?Math.round(p.usd*1e5)/1e5:null),priceIds:priced.map(p=>p?.id??null)});
}

// Epoch's Trends page: the dashboard's cards (value, unit, 90% CI) and its "Updated" date, read from the page's text. The
// cards Epoch revises here replace the rates written into PUBLISHED below.
const CARDS:[string,TrendKey][]=[["FLOP/s per watt","efficiency"],["Memory bandwidth","bandwidth"],["Chip performance per dollar","ppd"],["Training compute","compute"],["Model capabilities","eci"]];
const MONTHS=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const ENTITIES:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",times:"×"};
export type Card={key:TrendKey;value:number;unit:string;low:number|null;high:number|null};
export function parseTrendsPage(html:string):{updated:string|null;cards:Card[]}{
  const lines=html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi,"").replace(/<[^>]+>/g,"\n")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(m,e:string)=>e[0]==="#"?String.fromCodePoint(e[1]==="x"||e[1]==="X"?parseInt(e.slice(2),16):Number(e.slice(1))):ENTITIES[e.toLowerCase()]??m)
    .split("\n").map(s=>s.replace(/\s+/g," ").trim()).filter(Boolean);
  let updated:string|null=null;
  const u=lines.findIndex(l=>/^Updated\b/.test(l)),said=u<0?"":lines[u]==="Updated"?lines[u+1]??"":lines[u].slice(8);
  const m=/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(said.trim());
  if(m&&MONTHS.includes(m[1].toLowerCase()))updated=`${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase())+1).padStart(2,"0")}-${m[2].padStart(2,"0")}`;
  const titles=new Set(CARDS.map(c=>c[0])),cards:Card[]=[];
  for(const [title,key] of CARDS)for(let i=0;i<lines.length-2;i++){
    const value=Number(lines[i+1].replace(/,/g,""));
    if(lines[i]!==title||!Number.isFinite(value)||!/\/year$/.test(lines[i+2]))continue;
    let low:number|null=null,high:number|null=null;
    for(let j=i+3;j<Math.min(lines.length-1,i+40)&&!titles.has(lines[j]);j++)if(lines[j]==="90% CI"){const r=/^\+?([\d.]+)×?\s*to\s*\+?([\d.]+)/.exec(lines[j+1]);if(r){low=Number(r[1]);high=Number(r[2]);}break;}
    cards.push({key,value,unit:lines[i+2],low,high});break;
  }
  return {updated,cards};
}
function publishedSeries(p:{updated:string|null;cards:Card[]},at:string):Series{
  const day=p.updated??at.slice(0,10);
  return {id:SCALING_IDS.published,source:"scaling",title:"Epoch AI's published rates (Trends page)",unit:"per year",frequency:"irregular",fetchedAt:at,dates:p.cards.map(()=>day),values:p.cards.map(c=>c.value),
    meta:{keys:p.cards.map(c=>c.key),units:p.cards.map(c=>c.unit),low:p.cards.map(c=>c.low),high:p.cards.map(c=>c.high),updated:p.updated}};
}

// The fetcher (FETCHERS.scaling). Epoch's five files carry content tags, so on most days each costs a 304 and nothing is
// parsed; a changed file is parsed whole. OpenRouter's list (no tag) is read each time to price the ECI models; the Trends page
// once a week. Anything that fails keeps its stored copy.
const UA="AI Pulse (local dashboard)";
const WEEK=7*86400_000;
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
export async function fetchScaling({fetch,now,status,stored,force}:FetchContext):Promise<Outcome>{
  const at=now.toISOString(),etags={...status.etags},series:Series[]=[],failed:string[]=[],got:{eci?:EciRow[];prices?:Map<string,Price>}={};
  const build:Record<Exclude<ScalingFile,"eci">,(rows:Csv)=>Series[]>={hardware:r=>hardwareSeries(r,at),models:r=>modelSeries(r,at),chips:r=>chipSeries(r,at),timelines:r=>recordSeries(r,at)};
  const pub=stored[SCALING_IDS.published],trendsDue=force||!pub||now.getTime()-Date.parse(pub.fetchedAt)>=WEEK-3600_000;
  const files=(Object.keys(SCALING_FILES) as ScalingFile[]).map(async k=>{
    try{
      const whole=force||FILE_SERIES[k].some(id=>!stored[id]);
      const r=await fetch(SCALING_FILES[k],{headers:{"User-Agent":UA,Accept:"text/csv",...(etags[k]&&!whole?{"If-None-Match":etags[k]}:{})},signal:AbortSignal.timeout(60000)});
      if(r.status===304)return;
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const rows=parseCsv(await r.text());
      if(k==="eci"){got.eci=parseEci(rows);if(!got.eci.length)throw new Error("no scores");}
      else{const built=build[k](rows);if(!built.length)throw new Error("no usable rows");series.push(...built);}
      const tag=r.headers.get("etag");if(tag)etags[k]=tag;else delete etags[k];
    }catch(e){if(k==="eci")delete got.eci;failed.push(`${SCALING_FILES[k].split("/").pop()} (${message(e)})`);}
  });
  const prices=(async()=>{
    try{const r=await fetch(OPENROUTER_MODELS,{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);got.prices=parsePrices(await r.json());}
    catch(e){failed.push(`OpenRouter's model list (${message(e)})`);}
  })();
  const trends=trendsDue?(async()=>{
    try{
      const r=await fetch(TRENDS_PAGE,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const p=parseTrendsPage(await r.text());if(p.cards.length<3)throw new Error("its trend cards were not found");
      series.push(publishedSeries(p,at));
    }catch(e){failed.push(`Epoch's Trends page (${message(e)})`);}
  })():Promise.resolve();
  await Promise.all([...files,prices,trends]);
  const old=stored[SCALING_IDS.eci],rows=got.eci??(old?eciFromSeries(old):[]);
  if(rows.length&&(got.eci||got.prices))series.push(eciSeries(rows,got.prices??null,old,at));
  const tried=Object.keys(SCALING_FILES).length+1+(trendsDue?1:0);
  if(failed.length>=tried)throw new Error(`Every download failed, e.g. ${failed[0]}.`);
  return {series,etags,warnings:failed.length?[`Could not refresh ${failed.join(", ")}; the stored copy is kept.`]:[]};
}

// ---- Fits ----
// Least squares on log10(value) against the year (or on the value itself, for the ECI frontier), with the slope's 90%
// confidence interval from Student's t: rate = 10^slope a year (×/yr), its CI from the slope's.
export type Fit={n:number;from:string;to:string;log:boolean;slope:number;intercept:number;rate:number;low:number;high:number;months:number|null};
const YEAR=365.2425*86400_000;
export const yearOf=(d:string)=>1970+Date.parse(d.slice(0,10)+"T00:00:00Z")/YEAR;
export const dateOfYear=(y:number)=>new Date((y-1970)*YEAR).toISOString().slice(0,10);
const T95=[6.314,2.92,2.353,2.132,2.015,1.943,1.895,1.86,1.833,1.812,1.796,1.782,1.771,1.761,1.753,1.746,1.74,1.734,1.729,1.725,1.721,1.717,1.714,1.711,1.708,1.706,1.703,1.701,1.699,1.697];
export const tQuantile=(df:number)=>df<1?NaN:df<=30?T95[df-1]:1.645+1.55/df;
export function fitTrend(pts:{date:string;value:number}[],log=true):Fit|null{
  const use=pts.filter(p=>Number.isFinite(p.value)&&(!log||p.value>0));
  if(use.length<3)return null;
  const xs=use.map(p=>yearOf(p.date)),ys=use.map(p=>log?Math.log10(p.value):p.value),n=use.length;
  const mx=xs.reduce((a,b)=>a+b,0)/n,my=ys.reduce((a,b)=>a+b,0)/n,sxx=xs.reduce((a,x)=>a+(x-mx)**2,0);
  if(sxx<=0)return null;
  const slope=xs.reduce((a,x,i)=>a+(x-mx)*(ys[i]-my),0)/sxx,intercept=my-slope*mx;
  const se=Math.sqrt(xs.reduce((a,x,i)=>a+(ys[i]-intercept-slope*x)**2,0)/(n-2)/sxx),t=tQuantile(n-2),dates=use.map(p=>p.date).sort();
  const lo=slope-t*se,hi=slope+t*se,v=(s:number)=>log?10**s:s;
  return {n,from:dates[0],to:dates[n-1],log,slope,intercept,rate:v(slope),low:v(lo),high:v(hi),months:log&&slope!==0?12*Math.log10(2)/Math.abs(slope):null};
}
export const predict=(f:Fit,date:string)=>{const y=f.intercept+f.slope*yearOf(date);return f.log?10**y:y;};

// ---- What Epoch publishes ----
export type TrendKey="efficiency"|"leading"|"bandwidth"|"flops"|"ppd"|"compute"|"power"|"duration"|"dcPower"|"dcCompute"|"price"|"eci";
// rate: × a year (a price's multiple a year, so 1/40 is "40× cheaper a year"); ECI: points a year. low/high: Epoch's 90% CI
// where it gives one (for the data centers, its simulated 5th–95th range; for duration, the range it quotes).
export type Published={rate:number;low:number|null;high:number|null;since:string;basis:string;source:string;url:string;asOf:string|null;live?:boolean};
export const PUBLISHED:Record<TrendKey,Published>={
  efficiency:{rate:1.34,low:1.29,high:1.39,since:"2008",basis:"145 accelerators, FLOP/s per watt",source:"Trends in AI",url:TRENDS_PAGE,asOf:"2026-02-05"},
  leading:{rate:1.4,low:null,high:null,since:"",basis:"leading GPUs and TPUs, tensor-FP16 per watt",source:"Leading ML hardware becomes 40% more energy-efficient each year",url:"https://epoch.ai/data-insights/ml-hardware-energy-efficiency",asOf:"2024-10-23"},
  bandwidth:{rate:1.28,low:1.24,high:1.33,since:"2008",basis:"GPU memory bandwidth",source:"Trends in AI",url:TRENDS_PAGE,asOf:"2026-02-05"},
  flops:{rate:2**(1/2.3),low:2**(1/2.6),high:2**(1/2.1),since:"",basis:"FLOP/s doubling every 2.3 years (2.1–2.6), 47 ML accelerators; memory bandwidth every 4.1 years",source:"Trends in machine learning hardware",url:"https://epoch.ai/publications/trends-in-machine-learning-hardware",asOf:"2023-11-09"},
  ppd:{rate:1.49,low:1.36,high:1.66,since:"2023",basis:"spending-weighted, Total Processing Performance (counts FP4), 2025 dollars; 1.45× in nominal dollars",source:"Chip performance per dollar",url:"https://epoch.ai/data-insights/chip-performance-per-dollar",asOf:"2026-08-13"},
  compute:{rate:5,low:4,high:6,since:"2020",basis:"frontier language models",source:"Trends in AI",url:TRENDS_PAGE,asOf:"2026-02-05"},
  power:{rate:2.2,low:null,high:null,since:"2018",basis:"largest frontier training runs (historic baseline); forecast 2.6× (2.2–2.9×) to 4–16 GW in 2030",source:"How much power will frontier AI training demand in 2030?",url:"https://epoch.ai/publications/power-demands-of-frontier-ai-training",asOf:"2025-08-11"},
  duration:{rate:1.38,low:1.26,high:1.5,since:"2010",basis:"training run length grew 26–50% a year; Epoch expects 10–20% a year to 2030",source:"How much power will frontier AI training demand in 2030?",url:"https://epoch.ai/publications/power-demands-of-frontier-ai-training",asOf:"2025-08-11"},
  dcPower:{rate:2.3,low:1.9,high:2.7,since:"mid-2024",basis:"record for IT power at one site, doubling every 10 months",source:"Largest AI data center power",url:"https://epoch.ai/data-insights/frontier-data-center-power",asOf:"2026-09-04"},
  dcCompute:{rate:3.3,low:2.3,high:5.1,since:"Aug 2024",basis:"record for computing capacity at one site, doubling every 7 months (5th–95th of a noise simulation)",source:"Largest data center compute",url:"https://epoch.ai/data-insights/largest-data-center-compute",asOf:"2026-06-11"},
  price:{rate:1/40,low:1/900,high:1/9,since:"2022",basis:"price to match GPT-4 on GPQA Diamond fell 40× a year; 9–900× a year across six benchmarks and levels (median 50×), reasoning models left out",source:"LLM inference prices have fallen rapidly but unequally across tasks",url:"https://epoch.ai/data-insights/llm-inference-price-trends",asOf:"2025-03-12"},
  eci:{rate:14,low:12,high:17,since:"Sep 2024",basis:"ECI frontier, points a year since the first reasoning models",source:"Trends in AI",url:TRENDS_PAGE,asOf:"2026-02-05"},
};
// The written-in rates, with whatever the stored Trends page says laid over them.
export function publishedRates(s:Series|undefined):Record<TrendKey,Published>{
  const out={...PUBLISHED};if(!s)return out;
  const keys=(s.meta?.keys??[]) as TrendKey[],low=(s.meta?.low??[]) as (number|null)[],high=(s.meta?.high??[]) as (number|null)[],updated=(s.meta?.updated as string|null)??null;
  keys.forEach((k,i)=>{if(out[k])out[k]={...out[k],rate:s.values[i],low:low[i],high:high[i],asOf:updated,live:true};});
  return out;
}
// Our fit against Epoch's rate: in line when the two ranges overlap. For a price, "faster" means falling faster.
export type Verdict="faster"|"in line"|"slower"|null;
export function verdict(f:Fit|null,p:Published|null):Verdict{
  if(!f||!p)return null;
  const lo=Math.min(p.low??p.rate,p.high??p.rate),hi=Math.max(p.low??p.rate,p.high??p.rate),falling=p.rate<1&&f.log;
  if(f.low>hi)return falling?"slower":"faster";
  if(f.high<lo)return falling?"faster":"slower";
  return "in line";
}

// ---- The page ----
export type Unit="flopsw"|"bytes"|"flops"|"flop"|"watts"|"hours"|"rel"|"mw"|"h100e"|"usd"|"eci";
export type Kind="point"|"record"|"projected"|"announced";
export type Pt={date:string;value:number;label:string;org:string;kind:Kind;size?:number};
export type Recent={n:number;above:number;median:number|null;from:string};
export type Trend={key:TrendKey;title:string;unit:Unit;log:boolean;from:string;points:Pt[];fit:Fit|null;published:Published;verdict:Verdict;
  latest:(Pt&{vsTrend:number|null})|null;recent:Recent|null};
export type PriceLevel={anchor:string;eci:number;date:string;qualifying:number;records:Pt[];fit:Fit|null;verdict:Verdict;cheapest:Pt|null};
export type Quarter={date:string;value:number;spend:number;incomplete:boolean};
export type ScalingView={now:string;today:string;trends:Record<Exclude<TrendKey,"price">,Trend>;quarters:Quarter[];levels:PriceLevel[];
  eciCoverage:{models:number;priced:number};publishedAsOf:string|null;publishedLive:boolean;fetchedAt:string|null};

const points=(s:Series|undefined,kind:(date:string)=>Kind):Pt[]=>{
  if(!s)return [];const names=(s.meta?.names??[]) as string[],orgs=(s.meta?.orgs??[]) as string[],ahead=(s.meta?.projected??[]) as {date:string;value:number;name:string}[];
  return [...s.dates.map((date,i)=>({date,value:s.values[i],label:names[i]??"",org:orgs[i]??"",kind:kind(date)})),...ahead.map(r=>({date:r.date,value:r.value,label:r.name,org:"",kind:kind(r.date)}))];
};
// The points the line is fitted to, how the latest compares with it, and how the last year's releases sit around it.
function summarize(key:TrendKey,title:string,unit:Unit,pts:Pt[],from:string,today:string,published:Published,log=true,fitOn?:Pt[]):Trend{
  const past=pts.filter(p=>p.date<=today),use=fitOn??past.filter(p=>p.date>=from),fit=fitTrend(use,log);
  const ratio=(p:Pt)=>fit?(log?p.value/predict(fit,p.date):p.value-predict(fit,p.date)):null;
  const last=(fitOn??past).filter(p=>p.date<=today).at(-1),yearAgo=new Date(Date.parse(today+"T00:00:00Z")-365*86400_000).toISOString().slice(0,10);
  const recentPts=use.filter(p=>p.date>yearAgo),rs=recentPts.map(ratio).filter((r):r is number=>r!=null).sort((a,b)=>a-b);
  const recent=fit&&rs.length?{n:rs.length,above:rs.filter(r=>log?r>1:r>0).length,median:rs.length%2?rs[rs.length>>1]:(rs[rs.length/2-1]+rs[rs.length/2])/2,from:yearAgo}:null;
  return {key,title,unit,log,from,points:pts,fit,published,verdict:verdict(fit,published),latest:last?{...last,vsTrend:ratio(last)}:null,recent};
}
export const PRICE_ANCHORS=["GPT-4 (Mar 2023)","o3","GPT-5","GPT-5.5"];
// The cheapest way to reach a capability level over time: for each anchor model's ECI, every priced model at or above it in
// release order, kept when cheaper than all before it (Epoch's method), then a log-linear fit to those (four points or more,
// spanning a year at least: a level reached months ago has too short a record to give a rate).
export function priceLevels(s:Series|undefined,today:string,published:Published):PriceLevel[]{
  if(!s)return [];
  const names=(s.meta?.names??[]) as string[],orgs=(s.meta?.orgs??[]) as string[],price=(s.meta?.price??[]) as (number|null)[];
  const rows=s.dates.map((date,i)=>({date,eci:s.values[i],name:names[i]??"",org:orgs[i]??"",price:price[i]??null})).filter(r=>r.date<=today);
  return PRICE_ANCHORS.flatMap(anchor=>{
    const a=rows.find(r=>r.name===anchor);if(!a)return [];
    const q=rows.filter(r=>r.eci>=a.eci&&r.price!=null&&r.price>0).sort((x,y)=>x.date.localeCompare(y.date)||x.price!-y.price!);
    let best=Infinity;const records:Pt[]=[];
    for(const r of q)if(r.price!<best){best=r.price!;records.push({date:r.date,value:r.price!,label:r.name,org:r.org,kind:"record"});}
    const fit=records.length>=4&&yearOf(records.at(-1)!.date)-yearOf(records[0].date)>=1?fitTrend(records):null;
    return [{anchor,eci:a.eci,date:a.date,qualifying:q.length,records,fit,verdict:verdict(fit,published),cheapest:records.at(-1)??null}];
  });
}
export function scalingView(series:Record<string,Series>,now:Date,today:string,fetchedAt:string|null=null):ScalingView{
  const P=publishedRates(series[SCALING_IDS.published]),s=(id:string)=>series[id];
  const future=(projected:Kind)=>(d:string):Kind=>d>today?projected:"point";
  const eff=points(s(SCALING_IDS.efficiency),future("announced"));
  // Leading hardware: the chips frontier models were trained on.
  const trainedOn=new Set((s(SCALING_IDS.compute)?.meta?.trainedOn??[]) as string[]);
  for(const p of eff)if(trainedOn.has(p.label)&&p.kind==="point")p.kind="record";
  const leaders=eff.filter(p=>p.kind==="record");
  const chips=points(s(SCALING_IDS.chips),future("projected")),spend=(s(SCALING_IDS.chips)?.meta?.spend??[]) as number[];
  chips.forEach((p,i)=>{p.size=spend[i];});
  const qs=s(SCALING_IDS.quarters),inc=(qs?.meta?.incomplete??[]) as boolean[],qspend=(qs?.meta?.spend??[]) as number[];
  const quarters:Quarter[]=qs?qs.dates.map((date,i)=>({date,value:qs.values[i],spend:qspend[i]??0,incomplete:!!inc[i]})):[];
  const qPts:Pt[]=quarters.filter(q=>!q.incomplete&&q.date>="2023-01-01"&&q.date<=today).map(q=>({date:q.date,value:q.value,label:"All chips sold",org:"",kind:"point"}));
  const eci=points(s(SCALING_IDS.eci),future("point"));
  let top=-Infinity;for(const p of eci)if(p.value>top){top=p.value;p.kind="record";}
  const eciPriced=((s(SCALING_IDS.eci)?.meta?.price??[]) as (number|null)[]).filter(p=>p!=null).length;
  const trends={
    efficiency:summarize("efficiency","Energy efficiency: FLOP/s per watt","flopsw",eff,HW_FROM,today,P.efficiency),
    leading:summarize("leading","Leading hardware: FLOP/s per watt","flopsw",leaders,"2016-01-01",today,P.leading,true,leaders.filter(p=>p.date>="2016-01-01")),
    bandwidth:summarize("bandwidth","Memory bandwidth per chip","bytes",points(s(SCALING_IDS.bandwidth),future("announced")),HW_FROM,today,P.bandwidth),
    flops:summarize("flops","Peak compute per chip","flops",points(s(SCALING_IDS.flops),future("announced")),HW_FROM,today,P.flops),
    ppd:summarize("ppd","Performance per dollar, chips sold","rel",chips,"2023-01-01",today,P.ppd,true,qPts),
    compute:summarize("compute","Frontier training compute","flop",points(s(SCALING_IDS.compute),future("announced")),"2020-01-01",today,P.compute),
    power:summarize("power","Frontier training power","watts",points(s(SCALING_IDS.power),future("announced")),"2018-01-01",today,P.power),
    duration:summarize("duration","Frontier training run length","hours",points(s(SCALING_IDS.duration),future("announced")),"2018-01-01",today,P.duration),
    dcPower:summarize("dcPower","Largest data center: IT power","mw",points(s(SCALING_IDS.dcPower),future("projected")),"2024-06-01",today,P.dcPower),
    dcCompute:summarize("dcCompute","Largest data center: computing capacity","h100e",points(s(SCALING_IDS.dcCompute),future("projected")),"2024-08-01",today,P.dcCompute),
    eci:summarize("eci","Capability frontier (ECI)","eci",eci,"2024-09-12",today,P.eci,false,eci.filter(p=>p.kind==="record"&&p.date>="2024-09-12")),
  };
  return {now:now.toISOString(),today,trends,quarters,levels:priceLevels(s(SCALING_IDS.eci),today,P.price),eciCoverage:{models:eci.length,priced:eciPriced},
    publishedAsOf:(s(SCALING_IDS.published)?.meta?.updated as string|null)??null,publishedLive:!!s(SCALING_IDS.published),fetchedAt};
}

// ---- Formatting ----
const sig=(v:number,d=2)=>{const a=Math.abs(v);return a>=100?v.toFixed(0):a>=10?v.toFixed(d>2?1:0):Number(v.toPrecision(d)).toString();};
export function fmt(unit:Unit,v:number|null|undefined):string{
  if(v==null||!Number.isFinite(v))return "—";
  switch(unit){
    case "flopsw":return `${sig(v/1e12)} TFLOP/s per W`;
    case "bytes":return v>=1e12?`${sig(v/1e12)} TB/s`:`${sig(v/1e9)} GB/s`;
    case "flops":return v>=1e15?`${sig(v/1e15)} PFLOP/s`:`${sig(v/1e12)} TFLOP/s`;
    case "flop":{const e=Math.floor(Math.log10(v));return `${(v/10**e).toFixed(1)}e${e} FLOP`;}
    case "watts":return v>=1e9?`${sig(v/1e9)} GW`:v>=1e6?`${sig(v/1e6)} MW`:v>=1e3?`${sig(v/1e3)} kW`:`${sig(v)} W`;
    case "mw":return v>=1000?`${sig(v/1000)} GW`:`${sig(v)} MW`;
    case "h100e":return v>=1e6?`${sig(v/1e6)}M H100e`:`${sig(v/1e3)}k H100e`;
    case "hours":return v>=48?`${sig(v/24)} days`:`${sig(v)} hours`;
    case "rel":return `${v.toFixed(2)}×`;
    case "usd":return `$${v>=10?v.toFixed(0):v>=1?v.toFixed(2):Number(v.toPrecision(2))}`;
    case "eci":return v.toFixed(0);
  }
}
// An axis tick at a power of ten.
export function tickFmt(unit:Unit,v:number):string{
  if(unit==="eci"||unit==="rel")return unit==="rel"?`${Number(v.toPrecision(2))}×`:v.toFixed(0);
  if(unit==="flop")return `1e${Math.round(Math.log10(v))}`;
  return fmt(unit,v).replace(/ (per W|H100e)$/,"").replace(/\.0(?=\D)/,"");
}
// "1.38×/yr (90% CI 1.34–1.42×)"; a price: "÷27/yr"; the ECI frontier: "+14/yr".
export function rateText(rate:number,log=true){
  if(!log)return `${rate>=0?"+":"−"}${Math.abs(rate).toFixed(1)}/yr`;
  return rate<1?`÷${sig(1/rate)}/yr`:`${rate.toFixed(2)}×/yr`;
}
export function rangeText(low:number|null,high:number|null,log=true){
  if(low==null||high==null)return "";
  if(!log)return `${low.toFixed(1)} to ${high.toFixed(1)}`;
  if(high<1)return `÷${sig(1/high)}–${sig(1/low)}`;
  return `${low.toFixed(2)}–${high.toFixed(2)}×`;
}
export const doublingText=(months:number|null,falling=false)=>months==null?"":`${falling?"halves":"doubles"} every ${months>=24?`${(months/12).toFixed(1)} years`:`${months.toFixed(1)} months`}`;
