import { z } from "zod";
import raw from "./seed.json";
import { SECONDARY_HOSTS, hostOf } from "../milestones/seed";
import { STATES } from "./fuels";
import { dealSchema, figureSchema, hurdleSchema, lbnlSchema, metricSchema } from "./types";

// The Power page's curated figures (lib/power/types.ts), checked here so a bad edit fails the tests and the build rather
// than showing. Every source must be primary: the company's own investor pages or filings, the commission's or
// legislature's record, the ISO's, NERC's, LBNL's or the agency's own document. News outlets and the trade press only lead
// to one, as on the Demand and Employment pages.
export const NEWS_HOSTS=[...SECONDARY_HOSTS,"utilitydive.com","datacenterdynamics.com","eenews.net","rtoinsider.com","canarymedia.com","heatmap.news","latitudemedia.com",
  "power-eng.com","powermag.com","tomshardware.com","datacenterknowledge.com","datacentres.com","dchub.cloud","seekingalpha.com","finance.yahoo.com","marketwatch.com",
  "insideclimatenews.org","naturalgasintel.com","spglobal.com","energynow.ca","publicpower.org","tftc.io"];
const news=(url:string)=>{const h=hostOf(url);return NEWS_HOSTS.some(s=>h===s||h.endsWith(`.${s}`));};
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const seedSchema=z.object({about:z.string(),updated:day,lbnl:lbnlSchema,figures:z.array(figureSchema),makers:z.array(metricSchema),
  onsite:z.object({metrics:z.array(metricSchema),deals:z.array(dealSchema)}),hurdles:z.array(hurdleSchema)}).superRefine((s,ctx)=>{
  const ids=new Set<string>();
  const check=(path:(string|number)[],id:string,url:string,checked:string,date?:string)=>{
    const issue=(message:string)=>ctx.addIssue({code:"custom",path,message:`${id}: ${message}`});
    if(ids.has(id))issue("duplicate id");
    ids.add(id);
    if(!url.startsWith("https://"))issue(`${url} is not https`);
    else if(news(url))issue(`${hostOf(url)} is news or trade press: link the primary record`);
    if(checked>s.updated)issue("checked after the file's updated date");
    if(date&&date>checked)issue("checked before it happened");
  };
  check(["lbnl"],"lbnl",s.lbnl.source.url,s.lbnl.checked,s.lbnl.published);
  s.figures.forEach((f,i)=>check(["figures",i],f.id,f.source.url,f.checked));
  s.makers.forEach((m,i)=>check(["makers",i],m.id,m.source.url,m.checked,m.published));
  s.onsite.metrics.forEach((m,i)=>check(["onsite","metrics",i],m.id,m.source.url,m.checked,m.published));
  s.onsite.deals.forEach((d,i)=>{check(["onsite","deals",i],d.id,d.source.url,d.checked,d.date);if(d.state&&!STATES[d.state])ctx.addIssue({code:"custom",path:["onsite","deals",i],message:`${d.id}: ${d.state} is not a state`});});
  s.hurdles.forEach((h,i)=>{check(["hurdles",i],h.id,h.source.url,h.checked,h.date);if(h.state!=="US"&&!STATES[h.state])ctx.addIssue({code:"custom",path:["hurdles",i],message:`${h.id}: ${h.state} is not a state (use US for federal)`});});
});
export type Seed=z.infer<typeof seedSchema>;
export const SEED=seedSchema.parse(raw);
