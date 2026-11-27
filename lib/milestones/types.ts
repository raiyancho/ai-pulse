import { z } from "zod";

// AI milestones: major developments in what AI can do and what it does to work, cost and jobs, each read from its primary
// source (the paper, journal, working paper, official body or the company's own announcement; never a news story). kind:
// what sort of finding it is; domain: where. evidence: who stands behind the linked source (a journal's referees; the
// authors of a working paper or preprint; a third party that checked it, such as competition graders; or the company
// alone). status: whether it has been replicated, disputed or withdrawn since, or is a claim experts are still checking.
export const KINDS=["capability","science","productivity","cost","adoption","jobs"] as const;
export type Kind=typeof KINDS[number];
export const KIND_NAMES:Record<Kind,string>={capability:"Capability",science:"Science",productivity:"Productivity",cost:"Cost",adoption:"Adoption",jobs:"Jobs"};
export const DOMAINS=["math","physics","biology","medicine","materials","weather","science","coding","cybersecurity","general","customer support","writing",
  "consulting","law","education","work","economy","driving","inference","training"] as const;
export type Domain=typeof DOMAINS[number];
export const EVIDENCE=["peer-reviewed","preprint","independent","company"] as const;
export type Evidence=typeof EVIDENCE[number];
export const STATUSES=["standing","replicated","disputed","withdrawn","unconfirmed"] as const;
export type Status=typeof STATUSES[number];

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"a YYYY-MM-DD date");
// date: when the linked source was published. measured: what was measured, on whom, and the result; figure: its headline
// number for the table. checked: the day the entry was read against its source. statusNote and statusUrl: who replicated,
// disputed or withdrew it (empty for a standing result).
export const milestoneSchema=z.object({
  id:z.string().regex(/^[a-z0-9-]+$/),date:day,kind:z.enum(KINDS),domain:z.enum(DOMAINS),who:z.string().min(1),
  headline:z.string().min(1).max(120),measured:z.string().min(1),figure:z.string().max(20),
  source:z.object({title:z.string().min(1),venue:z.string().min(1),url:z.string().url()}),
  evidence:z.enum(EVIDENCE),randomized:z.boolean(),status:z.enum(STATUSES),statusNote:z.string(),statusUrl:z.string().url().nullable(),checked:day,
});
export type Milestone=z.infer<typeof milestoneSchema>;
