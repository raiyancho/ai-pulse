import { z } from "zod";
import raw from "./seed.json";
import { milestoneSchema } from "./types";

// The milestone list: lib/milestones/seed.json, curated by hand (see the README's Demand section), checked here so a bad
// edit fails the tests and the build rather than showing. A source must be primary: news outlets, encyclopedias and blogging
// platforms only lead to one. (A researcher's own post on X counts where it is the lab's only record, as for OpenAI's
// IMO 2025 and ICPC runs.)
export const SECONDARY_HOSTS=["reuters.com","bloomberg.com","cnbc.com","techcrunch.com","theverge.com","wired.com","nytimes.com","wsj.com","ft.com","axios.com",
  "theinformation.com","businessinsider.com","forbes.com","fortune.com","venturebeat.com","arstechnica.com","theguardian.com","bbc.co.uk","bbc.com",
  "wikipedia.org","medium.com","substack.com","linkedin.com","reddit.com","news.ycombinator.com","prnewswire.com","businesswire.com","globenewswire.com"];
export const hostOf=(url:string)=>new URL(url).hostname.replace(/^www\./,"");
const secondary=(url:string)=>{const h=hostOf(url);return SECONDARY_HOSTS.some(s=>h===s||h.endsWith(`.${s}`));};

export const seedSchema=z.object({about:z.string(),updated:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),milestones:z.array(milestoneSchema)}).superRefine((s,ctx)=>{
  const ids=new Set<string>();
  s.milestones.forEach((m,i)=>{
    const issue=(message:string)=>ctx.addIssue({code:"custom",path:["milestones",i],message:`${m.id}: ${message}`});
    if(ids.has(m.id))issue("duplicate id");
    ids.add(m.id);
    if(m.status==="standing"&&(m.statusNote||m.statusUrl))issue("a standing result has no status note or link");
    if(m.status!=="standing"&&(!m.statusNote||!m.statusUrl))issue(`${m.status} needs a note and a link to who said so`);
    if(m.date>m.checked)issue("checked before it was published");
    if(m.checked>s.updated)issue("checked after the file's updated date");
    if(!m.source.url.startsWith("https://"))issue("the source link is not https");
    if(secondary(m.source.url))issue(`${hostOf(m.source.url)} is not a primary source`);
  });
});
export type Seed=z.infer<typeof seedSchema>;
export const SEED=seedSchema.parse(raw);
