import { z } from "zod";
import raw from "./seed.json";
import { SECONDARY_HOSTS, hostOf } from "../milestones/seed";
import { headlineSchema } from "./types";

// The headline list: lib/job-headlines/seed.json, curated by hand (see the README's Employment section), checked here so a bad
// edit fails the tests and the build rather than showing. A news outlet is a source only for what an executive said to it
// (interview) or a memo the company never published (press); anything a company announced links to its own record or a
// filing. A company's or executive's own LinkedIn post can be that record, unlike a repost.
const NEWS=SECONDARY_HOSTS.filter(h=>h!=="linkedin.com");
// How a number of jobs may be qualified (jobsNote): one of these words, or a range written out.
export const NOTES=["about","over","up to","fewer than"];
export const RANGE=/^\d[\d,]*–\d[\d,]*$/;
const secondary=(url:string)=>{const h=hostOf(url);return NEWS.some(s=>h===s||h.endsWith(`.${s}`));};
export const seedSchema=z.object({about:z.string(),updated:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),headlines:z.array(headlineSchema)}).superRefine((s,ctx)=>{
  const ids=new Set<string>();
  s.headlines.forEach((h,i)=>{
    const issue=(message:string)=>ctx.addIssue({code:"custom",path:["headlines",i],message:`${h.id}: ${message}`});
    if(ids.has(h.id))issue("duplicate id");
    ids.add(h.id);
    if(h.date>h.checked)issue("checked before it was announced");
    if(h.checked>s.updated)issue("checked after the file's updated date");
    for(const l of [h.source,...(h.alsoSee?[h.alsoSee]:[])])if(!l.url.startsWith("https://"))issue(`${l.url} is not https`);
    if(h.source.type!=="interview"&&h.source.type!=="press"&&secondary(h.source.url))issue(`${hostOf(h.source.url)} is a news outlet: link the company's own record, or mark it an interview or press`);
    if(h.kind==="tally"&&h.jobs==null)issue("a tally needs its count");
    if(h.jobsNote&&h.jobs==null)issue("a jobs note without a number");
    if(h.jobsNote&&!NOTES.includes(h.jobsNote)&&!RANGE.test(h.jobsNote))issue(`jobs note "${h.jobsNote}": use ${NOTES.join(", ")} or a range such as 4,000–6,000`);
  });
});
export type Seed=z.infer<typeof seedSchema>;
export const SEED=seedSchema.parse(raw);
