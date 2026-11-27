import { z } from "zod";
import { SECONDARY, canonicalOutlet, hash, isNewsroom } from "./claims";
import { BASES, LABS, type Claim, type LabId } from "./types";

// Revenue figures the compute tracker's daily research run finds (in newsletters, filings and articles the headline scan
// doesn't see), sent with `npm run tracker -- revenue <file>`. Each becomes a claim that triangulates like a headline: it
// joins the history once confirmed (a company statement, or three independent origins) and otherwise waits for
// corroboration. Pure.
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"a YYYY-MM-DD date");
export const findingSchema=z.object({
  lab:z.enum(["Anthropic","OpenAI"]),value_b:z.number().positive(),as_of:day,
  // Only when the source states it: gross counts cloud-partner sales at full price, net leaves them out.
  basis:z.enum(BASES).nullable().default(null),qualifier:z.enum(["over","about","under"]).nullable().default(null),
  outlet:z.string().min(1),url:z.string().url(),title:z.string().min(1),published:day,
  // company: the lab, its CEO or CFO, or a filing said it; report: an outlet's own reporting. cited: the outlet a source
  // repeats, when it repeats another's report (so the two count once).
  attribution:z.enum(["company","report"]),cited:z.string().nullable().default(null),
});
export type Finding=z.infer<typeof findingSchema>;
const LAB_ID:Record<Finding["lab"],LabId>={Anthropic:"anthropic",OpenAI:"openai"};
const noReferral=(u:string)=>u.replace(/([?&])rc=[^&#]*(&?)/,(_,a:string,b:string)=>b?a:"").replace(/[?&]$/,"");

export function findingClaim(f:Finding,seenAt:string):Claim{
  const lab=LAB_ID[f.lab],outlet=canonicalOutlet(f.outlet),value=Math.round(f.value_b*1e9);
  const origin=f.attribution==="company"?LABS[lab].name:f.cited?canonicalOutlet(f.cited):isNewsroom(outlet)?outlet:SECONDARY;
  const url=noReferral(f.url);
  return {id:`run:${hash(`${url}|${value}|${f.as_of}`)}`,lab,metric:"run-rate",value,qualifier:f.qualifier,asOf:f.as_of,asOfText:"daily run",period:null,projects:null,
    attribution:f.attribution,origin,outlet,title:f.title,url,published:f.published,seenAt,basis:f.basis};
}
