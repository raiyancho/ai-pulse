import { z } from "zod";
import raw from "./seed.json";
import { hash } from "./claims";
import { pointSchema, type Point } from "./types";

// The historical import: lib/labs/seed.json, public figures with their sources (see the README's Frontier labs section). It
// is loaded into the store whenever the file changes (its hash is the version), keeping what the headline scan added.
export const seedSchema=z.object({about:z.string(),updated:z.string(),points:z.array(pointSchema)}).superRefine((s,ctx)=>{
  const ids=new Set<string>();
  s.points.forEach((p,i)=>{
    if(ids.has(p.id))ctx.addIssue({code:"custom",path:["points",i,"id"],message:`Duplicate id ${p.id}`});
    ids.add(p.id);
    if(p.id.startsWith("scan-"))ctx.addIssue({code:"custom",path:["points",i,"id"],message:"scan- ids are the headline scan's"});
    const issue=(message:string)=>ctx.addIssue({code:"custom",path:["points",i],message:`${p.id}: ${message}`});
    if(p.metric==="run-rate"&&p.period!==null)issue("a run-rate has no period");
    if((p.metric==="revenue"||p.projects==="revenue")&&p.period===null)issue("revenue needs its period");
    if((p.metric==="projection")!==(p.projects!==null))issue("only a projection says what it projects");
    if(p.basis!==null&&p.metric!=="run-rate")issue("only a run-rate has a basis");
  });
});
export const SEED=seedSchema.parse(raw);
export const SEED_VERSION=hash(JSON.stringify(raw));

// The stored points after loading the seed: each seed point as the file has it, plus the sources the scan (or an Epoch record
// or a run find) had added to it;
// points the scan added stay; seed points no longer in the file are removed.
export function mergeSeed(stored:Point[],seed:Point[]=SEED.points):{points:Point[];removed:string[]}{
  const old=new Map(stored.map(p=>[p.id,p])),ids=new Set(seed.map(p=>p.id));
  const points=seed.map(p=>{
    const extra=(old.get(p.id)?.sources??[]).filter(s=>s.via&&!p.sources.some(x=>x.url===s.url));
    return extra.length?{...p,sources:[...p.sources,...extra]}:p;
  });
  return {points:[...points,...stored.filter(p=>p.id.startsWith("scan-"))],removed:stored.filter(p=>!p.id.startsWith("scan-")&&!ids.has(p.id)).map(p=>p.id)};
}
