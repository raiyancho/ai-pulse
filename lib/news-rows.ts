import { z } from "zod";
import type { NewsItem } from "./outlook";

// The capex watch's stored headlines, split over rows of at most ROW_ITEMS (news:items:0, news:items:1, …, newest first) and
// stored without their id, which is always the link. One news:items row held them all until it reached 1.61 MB of D1's 2 MB
// limit for a row with 1,952 headlines (Nov 1, 2026), half of it each Google News link written twice; the store keeps up to
// 4,000. Pure: lib/news-store.ts reads and writes the rows.
export const LEGACY_KEY="news:items",ROW_PREFIX="news:items:",ROW_ITEMS=500;
const stored=z.object({id:z.string().optional(),feed:z.string(),title:z.string(),link:z.string(),outlet:z.string(),outletKey:z.string(),publishedAt:z.string(),seenAt:z.string()});
const rowSchema=z.object({items:z.array(stored)});

// The rows for these headlines, in order.
export function packItems(items:NewsItem[]):{key:string;value:string}[]{
  const rows:{key:string;value:string}[]=[];
  for(let i=0;i<items.length;i+=ROW_ITEMS)rows.push({key:`${ROW_PREFIX}${rows.length}`,value:JSON.stringify({items:items.slice(i,i+ROW_ITEMS).map(({feed,title,link,outlet,outletKey,publishedAt,seenAt})=>({feed,title,link,outlet,outletKey,publishedAt,seenAt}))})});
  return rows;
}
// The headlines back from the documents read: the split rows by number when there are any, else the single row from before.
// A row that doesn't parse is skipped, as the single row was.
export function unpackItems(docs:{key:string;value:string}[]):NewsItem[]{
  const parse=(v:string)=>{try{const p=rowSchema.safeParse(JSON.parse(v));return p.success?p.data.items:[];}catch{return [];}};
  const rows=docs.filter(d=>d.key.startsWith(ROW_PREFIX)&&/^\d+$/.test(d.key.slice(ROW_PREFIX.length))).sort((a,b)=>Number(a.key.slice(ROW_PREFIX.length))-Number(b.key.slice(ROW_PREFIX.length)));
  const items=rows.length?rows.flatMap(r=>parse(r.value)):parse(docs.find(d=>d.key===LEGACY_KEY)?.value??"null");
  return items.map(i=>({...i,id:i.id??i.link}));
}
