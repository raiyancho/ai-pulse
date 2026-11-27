import { z } from "zod";

// Cloudflare Radar's AI data, read once a day with the user's own API token (CLOUDFLARE_API_TOKEN in .dev.vars): AI crawlers'
// traffic across the sites Cloudflare serves (a normalized trend, not counts), each crawler's share of it, the share by
// purpose (training, search, user action: an assistant fetching a page because a person asked), and generative AI services'
// popularity rank from the 1.1.1.1 resolver (a proxy for people using them). Each read covers the last 52 weeks, Radar's
// longest relative window, and replaces the stored copy: normalized values are rescaled with every window, so they are not
// joined across reads. Shapes from Cloudflare's API schema: result.serie_0 holds timestamps and one array of numeric strings
// per group ("inf" possible).
export const RADAR_API="https://api.cloudflare.com/client/v4/radar";
export const RADAR_QUERIES={
  total:`${RADAR_API}/ai/bots/timeseries?dateRange=52w&aggInterval=1w&format=json`,
  agents:`${RADAR_API}/ai/bots/timeseries_groups/USER_AGENT?dateRange=52w&aggInterval=1w&limitPerGroup=8&format=json`,
  purpose:`${RADAR_API}/ai/bots/timeseries_groups/CRAWL_PURPOSE?dateRange=52w&aggInterval=1w&format=json`,
  ranks:`${RADAR_API}/ranking/internet_services/timeseries_groups?serviceCategory=Generative%20AI&dateRange=52w&limit=10&format=json`,
} as const;
export type RadarKind=keyof typeof RADAR_QUERIES;
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const RADAR_TOTAL="radar:ai-bots";
export const radarId=(kind:"agent"|"purpose"|"rank",key:string)=>`radar:${kind}:${slug(key)}`;
export const RADAR_SETUP="Add a CLOUDFLARE_API_TOKEN line to .dev.vars and relaunch: a Cloudflare API token with Account › Radar › Read (some accounts also need User › User Details › Read); see .dev.vars.example.";

const envelope=z.object({success:z.boolean(),result:z.record(z.string(),z.unknown()).optional(),errors:z.array(z.object({message:z.string()}).passthrough()).optional()}).passthrough();
const serie=z.object({timestamps:z.array(z.string()).min(1)}).catchall(z.unknown());
// A Radar value: a number or a numeric string; "inf" and anything unreadable are left out.
const value=(v:unknown)=>{const n=typeof v==="number"?v:typeof v==="string"&&!/inf/i.test(v)?Number(v):NaN;return Number.isFinite(n)?n:null;};

// A response's series by group key ("values" for a single line), each as dates and values with unreadable points left out.
export function parseRadar(json:unknown):Record<string,{dates:string[];values:number[]}>{
  const e=envelope.safeParse(json);
  if(!e.success)throw new Error("Cloudflare Radar's response changed shape.");
  if(!e.data.success||!e.data.result)throw new Error(`Cloudflare Radar: ${e.data.errors?.[0]?.message??"the request failed"}.`);
  const key=Object.keys(e.data.result).find(k=>k!=="meta"),s=key?serie.safeParse(e.data.result[key]):null;
  if(!s?.success)throw new Error("Cloudflare Radar's response has no series.");
  const out:Record<string,{dates:string[];values:number[]}>={},days=s.data.timestamps.map(t=>t.slice(0,10));
  for(const [k,arr] of Object.entries(s.data)){
    if(k==="timestamps"||!Array.isArray(arr))continue;
    const pts=days.map((d,i)=>({d,v:value(arr[i])})).filter((p):p is {d:string;v:number}=>p.v!=null);
    if(pts.length)out[k]={dates:pts.map(p=>p.d),values:pts.map(p=>p.v)};
  }
  return out;
}
