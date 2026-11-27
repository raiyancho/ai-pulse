import { z } from "zod";

// The Macro tab's economic releases (lib/econ/): scheduled events read from the official calendars, and the figures of each
// release once it is out. Stored in the documents table as econ:events, econ:releases and econ:status (lib/econ/store.ts).
export const CALENDARS=["nyfed","fed","eia","treasury"] as const;
export type CalendarId=typeof CALENDARS[number];
export const FIGURE_SOURCES=["bls","census","bea","wpsr","fomc"] as const;
export type FigureSource=typeof FIGURE_SOURCES[number];
export const ECON_SOURCES=[...CALENDARS,...FIGURE_SOURCES] as const;
export type EconSourceId=typeof ECON_SOURCES[number];

// 1: the releases and Fed events markets watch most; 2: other official releases, Fed speakers and events; 3: minor releases and
// research series (hidden until asked for).
const tier=z.union([z.literal(1),z.literal(2),z.literal(3)]);
export type Tier=z.infer<typeof tier>;
export const KINDS=["data","fed","speech","treasury","holiday","research"] as const;
export type Kind=typeof KINDS[number];

// A scheduled event. day: New York calendar day; time: "08:30" (24-hour, New York), null when not given; key: the release in
// lib/econ/catalog.ts (null for speeches, holidays and unknown names); period: what it covers ("2026-10" a month, "2026-Q3" a
// quarter, "2026-10-30" a week's end, "2026-10-28" an FOMC meeting's last day), derived from the release's usual lag.
export const eventSchema=z.object({id:z.string(),source:z.enum(CALENDARS),day:z.string(),time:z.string().nullable(),title:z.string(),key:z.string().nullable(),
  period:z.string().nullable(),agency:z.string(),kind:z.enum(KINDS),tier,url:z.string().nullable(),note:z.string().nullable()});
export type EconEvent=z.infer<typeof eventSchema>;

// A headline figure as the agency reports it, formatted once: "+0.3%", with the prior reading ("+0.4%", priorLabel "Aug").
export const figureSchema=z.object({label:z.string(),value:z.string(),prior:z.string().nullable(),priorLabel:z.string().nullable()});
export type Figure=z.infer<typeof figureSchema>;
// A release's figures, kept as first published (a later revision shows up as the next release's prior reading). at: the release
// time when the source states it (Census, BEA, the Fed), else null and taken from the calendar; seenAt: when AI Pulse first read it;
// initial: read on the source's first fetch, so seenAt says nothing about when it came out.
export const releaseSchema=z.object({id:z.string(),key:z.string(),period:z.string(),at:z.string().nullable(),seenAt:z.string(),source:z.enum(FIGURE_SOURCES),
  url:z.string(),figures:z.array(figureSchema),read:z.string(),initial:z.boolean().default(false)});
export type Release=z.infer<typeof releaseSchema>;

// Each source's last fetch: fetchedAt (success), attemptedAt, the error if the last attempt failed, and the validators of the
// files it read (ETag or Last-Modified, by URL) so an unchanged file costs a 304.
export const sourceStateSchema=z.object({fetchedAt:z.string().nullable(),attemptedAt:z.string().nullable(),error:z.string().nullable(),
  validators:z.record(z.string(),z.string()).default({})});
export type SourceState=z.infer<typeof sourceStateSchema>;
export const emptyState=():SourceState=>({fetchedAt:null,attemptedAt:null,error:null,validators:{}});
