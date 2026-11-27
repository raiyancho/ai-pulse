import { z } from "zod";

// The Power page's curated figures (lib/power/seed.json): what comes only as reports and filings. LBNL's annual "Queued Up"
// study of every US interconnection queue; figures from the ISOs' and NERC's own reports; the turbine makers' and on-site
// power suppliers' backlogs, orders and deals from their own filings and investor materials; and a tracker of state and
// federal actions on data centers and large loads, each linked to its record. Every entry carries the short quote it was
// read from, so a figure can be checked against its source. checked: the day it was read against the source.
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"a YYYY-MM-DD date");
// A source that gives only a month (a report dated "June 2026") is kept as YYYY-MM rather than given an invented day.
const dayOrMonth=z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/,"a YYYY-MM-DD date, or YYYY-MM when the source gives only a month");
const text=z.string().min(1);
export const sourceSchema=z.object({title:text,url:z.string().url()});
const quote=z.string().max(400);

// LBNL "Queued Up": the active queue at the end of each year by type; durations, completion rates and regions as stated.
// earlier, new: what was active at the year's end, split by whether it entered the queue before that year or during it.
export const QUEUE_TYPES=["solar","storage","wind","gas","nuclear","other","earlier","new","total"] as const;
export const lbnlSchema=z.object({
  edition:text,published:dayOrMonth,through:day,source:sourceSchema,checked:day,
  history:z.array(z.object({year:z.number().int(),type:z.enum(QUEUE_TYPES),gw:z.number().nonnegative(),quote:quote.optional()})),
  regions:z.array(z.object({region:text,gw:z.number().nonnegative(),completion:z.number().min(0).max(1).nullable().default(null),quote:quote.optional()})),
  states:z.array(z.object({state:z.string().regex(/^[A-Z]{2}$/),gw:z.number().nonnegative()})).default([]),
  stats:z.array(z.object({id:text,label:text,value:z.number(),unit:text,quote,page:z.string().optional(),note:z.string().default("")})),
});
// A figure from an ISO/RTO's or NERC's own report (PJM's queue and auctions, ERCOT's large-load queue, NERC's assessments).
export const figureSchema=z.object({id:text,who:text,metric:text,value:z.number(),unit:text,as_of:dayOrMonth,source:sourceSchema,quote,note:z.string().default(""),checked:day});
// A turbine maker's or on-site supplier's reported figure, one per metric per period. period: the company's own label
// ("Q3 2026", "Q4 FY2026", "H1 FY2026"); period_end: its last day.
export const MAKERS=["GE Vernova","Siemens Energy","Mitsubishi Heavy Industries"] as const;
export const metricSchema=z.object({id:text,company:text,period:text,period_end:day,metric:text,value:z.number(),unit:text,source:sourceSchema,published:dayOrMonth,quote,note:z.string().default(""),checked:day});
// An on-site (behind-the-meter, bridge or co-located) power deal for data centers. mw: null when no size was given.
// counted_mw: what the deal adds to the page's totals when part of it is another row (a framework's contracted part, a
// deal later restructured or replaced), so nothing is counted twice; null counts mw.
export const DEAL_STATUSES=["Framework","Contracted","Ordered","Delivered","Operating","Permitted","Proposed","Rejected","Restructured"] as const;
export const dealSchema=z.object({id:text,supplier:text,customer:text,end_user:z.string().default(""),site:z.string().default(""),state:z.string().regex(/^([A-Z]{2})?$/),
  technology:text,mw:z.number().nonnegative().nullable(),counted_mw:z.number().nonnegative().nullable().default(null),mw_note:z.string().default(""),status:z.enum(DEAL_STATUSES),date:dayOrMonth,source:sourceSchema,quote,note:z.string().default(""),checked:day});
// A state's, county's, ISO's or federal action on data centers and large loads. stance: pushback (restricts, delays, adds
// costs or conditions, or denies), enabling (speeds or approves), mixed (protects other customers and gives a path).
export const BODIES=["State commission","Legislature","Governor","County or city","State agency","FERC","DOE","ISO/RTO","Court"] as const;
export const HURDLE_KINDS=["Moratorium","Large-load tariff","Legislation","Siting decision","Generation approval","Interconnection rule","Cost allocation","Tax incentive","Water","Study or inquiry"] as const;
export const STANCES=["pushback","enabling","mixed"] as const;
export const HURDLE_STATUSES=["Enacted","Approved","In effect","Proposed","Pending","Rejected","Withdrawn","Expired"] as const;
export const hurdleSchema=z.object({id:z.string().regex(/^[a-z0-9-]+$/),state:z.string().regex(/^[A-Z]{2}$/),place:z.string().default(""),date:day,body:z.enum(BODIES),kind:z.enum(HURDLE_KINDS),
  stance:z.enum(STANCES),title:text,what:text,status:z.enum(HURDLE_STATUSES),reference:z.string().default(""),source:sourceSchema,quote,checked:day});

export type Lbnl=z.infer<typeof lbnlSchema>;
export type Figure=z.infer<typeof figureSchema>;
export type MakerMetric=z.infer<typeof metricSchema>;
export type Deal=z.infer<typeof dealSchema>;
export type Hurdle=z.infer<typeof hurdleSchema>;
export type Stance=typeof STANCES[number];
