import { z } from "zod";
import { SEGMENTS, type Segment } from "./chain";
import { MARKET_SYMBOLS } from "./etfs";

// The link with Portfolio Lab, both on this Mac. Each app's server reads one read-only endpoint of the other over loopback; a page
// never talks to the other app. AI Pulse reads the portfolio's weights by name (no values, quantities or accounts) and gives
// Portfolio Lab its basket list. Pure functions only: the routes read the setting and pass fetch in.

export const LAB_URL="http://127.0.0.1:5173";
const LOOPBACK=["127.0.0.1","localhost","[::1]"];
// The other app's address from a setting (PORTFOLIO_LAB_URL), defaulting to its usual port. Only this Mac's loopback addresses
// are accepted; anything else turns the link off (null).
export function localUrl(setting:string|undefined,fallback:string):string|null{
  const s=setting?.trim()||fallback;
  try{const u=new URL(s);return (u.protocol==="http:"||u.protocol==="https:")&&LOOPBACK.includes(u.hostname)?u.origin:null;}catch{return null;}
}
// GET a JSON endpoint of the other app with its own request header. Null when it is down, slow, refuses, or answers with
// anything unexpected, so a page simply shows no marks.
export async function readOther<T>(url:string,header:string,schema:z.ZodType<T>,fetcher:typeof fetch=fetch,timeout=2500):Promise<T|null>{
  try{
    const r=await fetcher(url,{headers:{[header]:"1",Accept:"application/json"},redirect:"manual",signal:AbortSignal.timeout(timeout)});
    if(!r.ok)return null;
    const p=schema.safeParse(await r.json());return p.success?p.data:null;
  }catch{return null;}
}

// Portfolio Lab's /api/weights: each name's share of the portfolio's gross market value (0–1). An option counts toward its
// underlying; options is the part of the weight that is options. listing: the home listing Portfolio Lab matched an
// over-the-counter ticker to (an over-the-counter ticker to its Tokyo or Seoul listing), so it can meet the map's symbol.
const share=z.number().finite().min(0).max(1);
export const weightsSchema=z.object({version:z.literal(1),asOf:z.string().max(40).nullable(),
  names:z.array(z.object({symbol:z.string().min(1).max(24),weight:share,options:share,listing:z.string().min(1).max(24).optional()})).max(5000)});
export type Weights=z.infer<typeof weightsSchema>;
export const fetchWeights=(base:string,fetcher?:typeof fetch)=>readOther(`${base}/api/weights`,"X-Portfolio-Request",weightsSchema,fetcher);

export type Held={weight:number;options:number};
// What AI Pulse's pages get: only the held names they show (supply-chain companies and Markets funds), and each basket's total
// (count: its held companies). Baskets without a held company are left out.
export type Owned={asOf:string|null;names:Record<string,Held>;baskets:Record<string,Held&{count:number}>};
export function ownedView(w:Weights,segments:Segment[]=SEGMENTS,funds:string[]=MARKET_SYMBOLS):Owned{
  const shown=new Set([...segments.flatMap(s=>s.companies.map(c=>c.symbol)),...funds]),names:Record<string,Held>={};
  // A name meets AI Pulse by its own symbol, else by its home listing; never both, so nothing counts twice.
  for(const n of w.names){
    const key=shown.has(n.symbol)?n.symbol:n.listing&&shown.has(n.listing)?n.listing:null;if(!key)continue;
    const h=names[key]??={weight:0,options:0};h.weight+=n.weight;h.options+=n.options;
  }
  const baskets:Owned["baskets"]={};
  for(const s of segments){
    const held=[...new Set(s.companies.map(c=>c.symbol))].flatMap(sym=>names[sym]?[names[sym]]:[]);
    if(held.length)baskets[s.id]={count:held.length,weight:held.reduce((a,h)=>a+h.weight,0),options:held.reduce((a,h)=>a+h.options,0)};
  }
  return {asOf:w.asOf,names,baskets};
}

// AI Pulse's /api/baskets, for Portfolio Lab: every basket and the companies in each, from the map's catalog (lib/chain.ts).
export type Catalog={version:1;baskets:{id:string;title:string;color:string}[];companies:{symbol:string;name:string;baskets:string[]}[]};
export function basketCatalog(segments:Segment[]=SEGMENTS):Catalog{
  const companies=new Map<string,{symbol:string;name:string;baskets:string[]}>();
  for(const s of segments)for(const c of s.companies){const e=companies.get(c.symbol)??{symbol:c.symbol,name:c.name,baskets:[]};if(!e.baskets.includes(s.id))e.baskets.push(s.id);companies.set(c.symbol,e);}
  return {version:1,baskets:segments.map(s=>({id:s.id,title:s.title,color:s.color})),companies:[...companies.values()]};
}

// "2.4%", or "0.35%" under 1% so a small holding never reads 0.0%; and the hover text with the options part.
export const heldPct=(w:number)=>`${(w*100).toFixed(w<.01?2:1)}%`;
export const heldTitle=(h:Held)=>`${heldPct(h.weight)} of your portfolio${h.options>0?`, ${heldPct(h.options)} of it in options`:""}`;
