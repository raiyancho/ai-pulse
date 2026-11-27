import { KINDS, type AiLink, type Headline, type Kind } from "./types";

// What the Employment tab shows of the headline list (lib/job-headlines): the jobs figure as stated, the filters, the totals
// by year and the timeline. Pure functions only.

// "14,000", "about 1,800", "up to 55,000", or a stated range ("4,000–6,000") as written; "—" when no number was given.
export function jobsText(h:Pick<Headline,"jobs"|"jobsNote">):string{
  if(h.jobs==null)return "—";
  const n=h.jobs.toLocaleString("en-US"),note=h.jobsNote.trim();
  return !note?n:/^\d/.test(note)?note:`${note} ${n}`;
}
export const shareText=(share:number|null)=>share==null?"—":`${(share*100).toFixed(share<.1?1:0)}%`;

export type HeadlineFilter={kind:Kind|"all";link:AiLink|"all";q:string};
export const ALL_HEADLINES:HeadlineFilter={kind:"all",link:"all",q:""};
// Every word of the search must appear somewhere in the entry (company, headline, detail, source).
export function filterHeadlines(rows:Headline[],f:HeadlineFilter):Headline[]{
  const words=f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(h=>(f.kind==="all"||h.kind===f.kind)&&(f.link==="all"||h.aiLink===f.link)&&
    words.every(w=>[h.company,h.headline,h.detail,h.source.venue].join(" ").toLowerCase().includes(w)));
}

// Per calendar year: how many companies announced cuts they tied to AI, and the roles in them as stated (a range counts its
// low end; a share alone adds nothing). Plans, tallies, warnings and cuts the company said were not about AI stay out, so
// this is a floor on what was announced, not a count of jobs lost.
export type YearTotal={year:string;cuts:number;jobs:number;companies:number};
export function yearTotals(rows:Headline[]):YearTotal[]{
  const by=new Map<string,{cuts:number;jobs:number;companies:Set<string>}>();
  for(const h of rows){
    if(h.kind!=="cuts"||h.aiLink==="denied")continue;
    const y=h.date.slice(0,4),t=by.get(y)??{cuts:0,jobs:0,companies:new Set<string>()};
    t.cuts++;t.jobs+=h.jobs??0;t.companies.add(h.company);by.set(y,t);
  }
  return [...by.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([year,t])=>({year,cuts:t.cuts,jobs:t.jobs,companies:t.companies.size}));
}

// The timeline: one lane per kind, in date order; a dot's area grows with the roles (its square root, capped), and entries
// closer than gapDays in a lane move to a free row just above or below so dots don't hide one another.
export type HeadlinePoint={t:number;y:number;r:number;h:Headline};
export const dotRadius=(jobs:number|null)=>jobs==null?3.5:Math.min(16,Math.max(3.5,Math.sqrt(jobs)/8));
export function headlinePoints(rows:Headline[],gapDays=40,offset=0.28):HeadlinePoint[]{
  const last=new Map<string,number>(),slots=[0,offset,-offset];
  return [...rows].filter(h=>h.kind!=="tally").sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(h=>{
    const t=Date.parse(h.date+"T00:00:00Z"),lane=KINDS.indexOf(h.kind);
    const slot=slots.find(s=>{const prev=last.get(`${lane}:${s}`);return prev===undefined||t-prev>=gapDays*864e5;})??0;
    last.set(`${lane}:${slot}`,t);
    return {t,y:lane+slot,r:dotRadius(h.jobs),h};
  });
}
// The lanes the timeline draws: every kind but tallies, which are counts across employers rather than events.
export const LANES=KINDS.filter(k=>k!=="tally");
