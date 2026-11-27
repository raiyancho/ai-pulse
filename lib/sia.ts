import { z } from "zod";
import { shiftMonth } from "./twse";

// World chip sales from the Semiconductor Industry Association's monthly release: WSTS's worldwide billings, a three-month
// moving average in US dollars, released in the first week of each month for the month two before (August in early October).
// Each release names the month and, most months, the month before (revised) and the same month a year earlier; the regions and
// the full history are for WSTS subscribers. Read through the site's WordPress API (the posts matching the release's wording);
// a month's figure from the latest release that names it wins, since WSTS revises. Pure functions only.
export const SIA_SALES="sia:sales";
export const siaUrl=(posts:number)=>`https://www.semiconductors.org/wp-json/wp/v2/posts?search=global%20semiconductor%20sales&per_page=${posts}&_fields=date,link,title,content`;

const MONTHS=["january","february","march","april","may","june","july","august","september","october","november","december"];
const M="(January|February|March|April|May|June|July|August|September|October|November|December) (\\d{4})",N="\\$(\\d[\\d,]*(?:\\.\\d+)?) billion";
// The month itself ("$159.7 billion during the month of August 2026", "for the month of December 2025 were $78.9 billion",
// "Sales in June 2024 were $50.0 billion"), then the others it names ("the July 2026 total of $147.9 billion").
const OWN=[new RegExp(`${N} during the month of ${M}`,"g"),new RegExp(`(?:month of|[Ss]ales in) ${M},? (?:were|was|reached|totaled|totalled|came to) ${N}`,"g")];
const OTHER=new RegExp(`${M} total of ${N}`,"g");
const monthOf=(name:string,year:string)=>`${year}-${String(MONTHS.indexOf(name.toLowerCase())+1).padStart(2,"0")}-01`;
const usd=(s:string)=>Math.round(Number(s.replace(/,/g,""))*1000)*1e6;
export const releaseText=(html:string)=>html.replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&#0?36;/g,"$").replace(/\s+/g," ");

// One release's months (US dollars by month); the release's own sentence wins over another naming the same month.
export function parseRelease(html:string):Record<string,number>{
  const t=releaseText(html),out:Record<string,number>={};
  for(const m of t.matchAll(OWN[0]))out[monthOf(m[2],m[3])]??=usd(m[1]);
  for(const m of t.matchAll(OWN[1]))out[monthOf(m[1],m[2])]??=usd(m[3]);
  for(const m of t.matchAll(OTHER))out[monthOf(m[1],m[2])]??=usd(m[3]);
  return out;
}

const postSchema=z.object({date:z.string(),link:z.string(),title:z.object({rendered:z.string()}),content:z.object({rendered:z.string()})});
export type SiaPost=z.infer<typeof postSchema>;
export const parsePosts=(json:unknown)=>z.array(postSchema).parse(json);
// Stored months with the releases laid over them, oldest first so the latest figure for a month wins. latest: the newest
// release that gave a figure.
export function mergeReleases(old:{dates:string[];values:number[]}|undefined,posts:SiaPost[]){
  const by=new Map(old?old.dates.map((d,i)=>[d,old.values[i]] as const):[]);let latest:SiaPost|null=null;
  for(const p of [...posts].sort((a,b)=>a.date.localeCompare(b.date))){
    const got=Object.entries(parseRelease(p.content.rendered));if(!got.length)continue;
    for(const [m,v] of got)by.set(m,v);latest=p;
  }
  const dates=[...by.keys()].sort();
  return {dates,values:dates.map(d=>by.get(d)!),latest};
}
// The month the next release covers: two before the current one.
export const siaDueMonth=(now:Date)=>shiftMonth(now.toISOString().slice(0,7)+"-01",2);
