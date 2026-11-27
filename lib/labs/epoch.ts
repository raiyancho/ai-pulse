import { SECONDARY, isNewsroom } from "./claims";
import { LABS, type Claim, type LabId } from "./types";

// Epoch AI's revenue records for the two labs (the AI economy tab's company dataset, lib/tracker/epoch.ts) as claims, so they
// triangulate with the headlines (pure). A record reading the same as a history point adds the outlet Epoch cites to it; a
// confirmed one the history lacks (a company disclosure) becomes a point; a recent unconfirmed one waits for corroboration.
// The origin is the outlet Epoch cites (the lab, for a company disclosure), never Epoch itself, so a figure Epoch repeats
// from a report already counted gains nothing. Run-rates only: Epoch's period interpolations are its own estimates.
export type EpochRevenue={id:string;company:string;metric:string;definition:string;date:string;value:number;source_type:string;url:string;reported?:string};
const LAB_OF:Record<string,LabId>={Anthropic:"anthropic",OpenAI:"openai"};
const RUN_RATE=["Annualized run rate","Annual recurring revenue (ARR)"];
const DOMAINS:[RegExp,string][]=[[/theinformation\.com$/,"The Information"],[/bloomberg\.com$/,"Bloomberg"],[/reuters\.com$/,"Reuters"],[/cnbc\.com$/,"CNBC"],
  [/(^|\.)ft\.com$/,"Financial Times"],[/wsj\.com$/,"The Wall Street Journal"],[/nytimes\.com$/,"The New York Times"],[/axios\.com$/,"Axios"],[/techcrunch\.com$/,"TechCrunch"],
  [/businessinsider\.com$/,"Business Insider"],[/fortune\.com$/,"Fortune"],[/semafor\.com$/,"Semafor"],[/theverge\.com$/,"The Verge"],[/wired\.com$/,"Wired"],[/forbes\.com$/,"Forbes"],
  [/apnews\.com$/,"Associated Press"],[/washingtonpost\.com$/,"The Washington Post"],[/(^|\.)cnn\.com$/,"CNN"],[/anthropic\.com$/,"Anthropic"],[/openai\.com$/,"OpenAI"]];
// The outlet behind a link: a known newsroom or lab by its domain, else the host.
export function outletOf(url:string):string|null{
  let host:string;try{host=new URL(url).hostname.replace(/^www\./,"");}catch{return null;}
  return DOMAINS.find(([re])=>re.test(host))?.[1]??host;
}
const billions=(v:number)=>`$${(v/1e9).toFixed(v>=1e10?0:1)}B`;

export function epochClaims(rows:EpochRevenue[],seenAt:string):Claim[]{
  return rows.flatMap(r=>{
    const lab=LAB_OF[r.company];
    if(!lab||r.metric!=="Revenue"||!RUN_RATE.includes(r.definition)||!(r.value>0)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date))return [];
    const cited=/(^|\.)epoch\.ai$/.test(outletOf(r.url)??"epoch.ai")?null:outletOf(r.url);
    const company=/Company disclosure/i.test(r.source_type)||cited===LABS[lab].name;
    const origin=company?LABS[lab].name:cited&&isNewsroom(cited)?cited:SECONDARY;
    const published=/^\d{4}-\d{2}-\d{2}/.test(r.reported??"")?r.reported!.slice(0,10):r.date;
    return [{id:`epoch:${r.id}`,lab,metric:"run-rate" as const,value:r.value,qualifier:null,asOf:r.date,asOfText:"Epoch AI record",period:null,projects:null,
      attribution:company?"company" as const:"report" as const,origin,outlet:cited??"Epoch AI",
      title:`Epoch AI: ${LABS[lab].name} ${r.definition.toLowerCase()} ${billions(r.value)} as of ${r.date}`,
      url:cited?r.url:`https://epoch.ai/data/ai-companies#${r.id}`,published,seenAt}];
  });
}
