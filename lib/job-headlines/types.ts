import { z } from "zod";

// AI job headlines: companies cutting jobs, freezing hiring or planning to shrink where the company or its chief executive
// tied it to AI, the reversals, a few prominent warnings, and Challenger's count of cuts employers put down to AI. Each entry
// is read from the company's own record (newsroom, memo, filing) where one exists, else from the interview it was said in.
// kind: what was announced. aiLink: how the company tied it to AI, in its own words.
export const KINDS=["cuts","freeze","plan","reversal","warning","tally"] as const;
export type Kind=typeof KINDS[number];
export const KIND_NAMES:Record<Kind,string>={cuts:"Job cuts",freeze:"Hiring freeze",plan:"Shrink plan",reversal:"Reversal",warning:"Warning",tally:"Tally"};
export const AI_LINKS=["replaced","reinvest","cited","denied"] as const;
export type AiLink=typeof AI_LINKS[number];
export const AI_LINK_NAMES:Record<AiLink,string>={replaced:"AI does the work",reinvest:"To fund AI",cited:"AI among reasons",denied:"Said not AI"};
export const AI_LINK_NOTES:Record<AiLink,string>={replaced:"The company says AI does, or will do, the work of these roles",
  reinvest:"The company cut to put the money or attention into AI",cited:"The company gave AI as one reason or as context",denied:"The company said the cuts were not about AI"};
// company: its newsroom, blog, investor pages, earnings call, or a post or memo it or its chief executive published; filing: SEC
// or another regulator; government: a public body (WARN notices, statistics); interview: what an executive said to an outlet,
// linked where it was published; press: a memo the company did not publish, as an outlet printed it; report: a research firm's
// count.
export const SOURCE_TYPES=["company","filing","government","interview","press","report"] as const;
export type SourceType=typeof SOURCE_TYPES[number];

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"a YYYY-MM-DD date");
const link=z.object({title:z.string().min(1),venue:z.string().min(1),url:z.string().url()});
// date: when it was announced or said. jobs: the number of roles as stated (for a plan, the target; for a tally, the count;
// null when the company gave none), and jobsNote how it was stated ("about", "over", "up to", "fewer than", or a range such
// as "4,000–6,000", whose low end is jobs). share: the part of the company's whole workforce, as stated. alsoSee: a later clarification, dispute or reversal. checked: the day the entry was read against its source.
export const headlineSchema=z.object({
  id:z.string().regex(/^[a-z0-9-]+$/),date:day,company:z.string().min(1),kind:z.enum(KINDS),
  jobs:z.number().int().positive().nullable(),jobsNote:z.string().max(30),share:z.number().positive().max(1).nullable(),aiLink:z.enum(AI_LINKS),
  headline:z.string().min(1).max(120),detail:z.string().min(1),
  source:link.extend({type:z.enum(SOURCE_TYPES)}),alsoSee:link.nullable(),checked:day,
});
export type Headline=z.infer<typeof headlineSchema>;
