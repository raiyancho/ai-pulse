import { z } from "zod";

// Frontier labs revenue: the shapes shared by the seed file, the headline scan, the store and the page. Values are US dollars.
// Three metrics, never mixed: a run-rate (annualized revenue at a moment: ARR, "on pace for $X a year"), revenue booked over a
// period (a year, half or quarter), and a projection (a forecast or target for a future date, of a run-rate or of revenue).
// Valuations, funding, compute commitments and partners' revenue from a lab are none of these and are never recorded.
export const LAB_IDS=["anthropic","openai"] as const;
export type LabId=typeof LAB_IDS[number];
export const LABS:Record<LabId,{name:string;color:string}>={
  anthropic:{name:"Anthropic",color:"#d4744f"},
  // OpenAI's own green (its logo's and ChatGPT's teal-green).
  openai:{name:"OpenAI",color:"#10a37f"},
};
export const METRICS=["run-rate","revenue","projection"] as const;
export type Metric=typeof METRICS[number];

// One place a figure was published. origin: who first obtained it (the lab itself for a company, CEO or filing statement; the
// reporting outlet for "people familiar"; the cited outlet when an outlet repeats another's report). Outlets repeating one
// report share its origin and count once. via: added by the headline scan, from an Epoch AI record (its origin is the
// outlet Epoch cites, so Epoch itself never counts as one more), or by the compute tracker's daily research run, rather than
// the seed file.
export const VIAS=["scan","epoch","run"] as const;
export const sourceSchema=z.object({
  outlet:z.string(),url:z.string().url(),date:z.string(),title:z.string().optional(),
  origin:z.string(),attribution:z.enum(["company","report"]),via:z.enum(VIAS).optional(),
});
export type Source=z.infer<typeof sourceSchema>;

// A data point. asOf: the day the figure refers to (a run-rate's measurement day, a revenue period's last day, a projection's
// target day); reported: when it first became public. period: "2025", "2026-H1" or "2026-Q2" (revenue, and projections of
// revenue). projects: what a projection forecasts. qualifier: "over $5B" (over), "about", "nearly" (under). superseded: the
// point that corrected this one (a report later shown wrong); it stays in the table but leaves the chart's line and growth.
// basis: a run-rate stated on the other basis than the lab's own (gross counts sales through cloud partners at full price,
// as Anthropic reports; net leaves them out, as OpenAI reports); null means the lab's own. The chart's line and growth stay
// on each lab's own basis; the compute tracker's revenue per GW reads both.
export const BASES=["gross","net"] as const;
export type Basis=typeof BASES[number];
export const OWN_BASIS:Record<LabId,Basis>={anthropic:"gross",openai:"net"};
export const pointSchema=z.object({
  id:z.string(),lab:z.enum(LAB_IDS),metric:z.enum(METRICS),value:z.number().positive(),
  qualifier:z.enum(["over","about","under"]).nullable().default(null),
  asOf:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),period:z.string().nullable().default(null),
  projects:z.enum(["run-rate","revenue"]).nullable().default(null),
  reported:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sources:z.array(sourceSchema).min(1),note:z.string().default(""),
  added:z.string().optional(),superseded:z.string().optional(),basis:z.enum(BASES).nullable().default(null),
});
export type Point=z.infer<typeof pointSchema>;
export const basisOf=(p:Pick<Point,"lab"|"basis">):Basis=>p.basis??OWN_BASIS[p.lab];
export type Confidence="confirmed"|"likely"|"single";

// A headline the scan could read a figure from. asOfText: the wording the as-of day came from ("now", "last month",
// "by year-end", "first half"). origin: as for a source; title: the headline without the outlet Google News appends.
export const claimSchema=z.object({
  id:z.string(),lab:z.enum(LAB_IDS),metric:z.enum(METRICS),value:z.number().positive(),
  qualifier:z.enum(["over","about","under"]).nullable(),asOf:z.string(),asOfText:z.string(),
  period:z.string().nullable(),projects:z.enum(["run-rate","revenue"]).nullable(),
  attribution:z.enum(["company","report"]),origin:z.string(),
  outlet:z.string(),title:z.string(),url:z.string(),published:z.string(),seenAt:z.string(),basis:z.enum(BASES).nullable().optional(),
});
export type Claim=z.infer<typeof claimSchema>;

// The scan's own status: when it last ran and brought headlines, and what each search returned.
export const scanStatusSchema=z.object({
  scannedAt:z.string().nullable(),attemptedAt:z.string().nullable(),error:z.string().nullable(),
  queries:z.array(z.object({query:z.string(),items:z.number(),claims:z.number(),error:z.string().nullable()})).default([]),
  added:z.array(z.string()).default([]),
});
export type ScanStatus=z.infer<typeof scanStatusSchema>;
export const emptyScan=():ScanStatus=>({scannedAt:null,attemptedAt:null,error:null,queries:[],added:[]});
