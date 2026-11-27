import { LABS, type Datasets, type Deal, type EconChip, type Estimate, type HistoryRow, type House, type Lab, type LabRevenue, type RevenueFigure, type Site, type SiteStep } from "./types";
import { confidence, runRateOnBasis } from "../labs/triangulate";
import type { Basis, LabId, Point } from "../labs/types";

// The compute tracker's derived numbers, as the AI Compute Tracker dashboard worked them out (its lab_summary, bridge_calc,
// unit_econ and econ_chip_q), plus the checks the daily run makes before writing. Pure functions only.
const r2=(x:number)=>Math.round(x*100)/100,r3=(x:number)=>Math.round(x*1000)/1000;
const n=(x:unknown)=>Number(x??0)||0;

export type LabSummary={lab:Lab;confident_gw:number;speculative_gw:number;identified_gw:number;shared_gw:number;
  live_low:number|null;live_high:number|null;live_date:string|null;live_source:string|null;live_url:string|null;
  ye26_target_gw:number|null;ye27_target_gw:number|null;pipeline_gw:number};
// Per lab: identified IT power at Epoch-tracked sites by tier (counted MW), shared sites left out, the latest dated running
// estimate, the year-end targets (latest published) and the de-duplicated pipeline (in the total, not in talks).
export function labSummary(sites:Site[],estimates:Estimate[],deals:Deal[]):LabSummary[]{
  return LABS.map(lab=>{
    const mine=sites.filter(s=>s.lab===lab);
    const tierGw=(tier:Site["tier"])=>r2(mine.filter(s=>s.tier===tier).reduce((a,s)=>a+n(s.current_it_mw)*n(s.counted_share),0)/1000);
    const confident=tierGw("Confident/likely"),speculative=tierGw("Speculative");
    const shared=r2(mine.filter(s=>s.tier==="Shared").reduce((a,s)=>a+n(s.current_it_mw),0)/1000);
    const live=latestOperational(estimates,lab);
    const target=(year:string)=>{
      const t=estimates.filter(e=>e.lab===lab&&e.metric==="Target"&&e.date.slice(0,4)===year).sort((a,b)=>a.published.localeCompare(b.published)).pop();
      return t?t.gw_low??t.gw_high:null;
    };
    const pipeline=r2(deals.filter(d=>d.lab===lab&&d.in_pipeline_total==="Yes"&&d.status!=="In talks").reduce((a,d)=>a+n(d.gw),0));
    return {lab,confident_gw:confident,speculative_gw:speculative,identified_gw:r2(confident+speculative),shared_gw:shared,
      live_low:live?live.gw_low??live.gw_high:null,live_high:live?live.gw_high??live.gw_low:null,live_date:live?.date??null,live_source:live?.source??null,live_url:live?.url??null,
      ye26_target_gw:target("2026"),ye27_target_gw:target("2027"),pipeline_gw:pipeline};
  });
}
// The latest Operational estimate for a lab, by the date it describes, then by when it was published.
export function latestOperational(estimates:Estimate[],lab:Lab):Estimate|null{
  return estimates.filter(e=>e.lab===lab&&e.metric==="Operational").sort((a,b)=>(a.date+a.published).localeCompare(b.date+b.published)).at(-1)??null;
}

export type UnitEcon={lab:Lab;arr_per_gw_b:number|null;arr_per_gw_net_b:number|null;arr_per_gw_at_sites_b:number|null;share_of_ye26_target:number|null};
// Each lab's run-rate revenue on each basis, from the Frontier labs history (the latest confirmed figure on that basis, else
// its latest of any confidence), in $ billions.
const LAB_ID:Record<Lab,LabId>={Anthropic:"anthropic",OpenAI:"openai"};
export function labRevenue(points:Point[]):LabRevenue[]{
  const figure=(lab:Lab,basis:Basis):RevenueFigure|null=>{
    const r=runRateOnBasis(points,LAB_ID[lab],basis);if(!r)return null;
    const p=r.point,first=p.sources.find(s=>s.attribution==="company")??p.sources[0];
    return {value_b:p.value/1e9,as_of:p.asOf,confidence:r.confidence,source:p.sources.map(s=>s.outlet).filter((o,i,a)=>a.indexOf(o)===i).slice(0,3).join(", "),url:first?.url??null,note:p.note,
      newer:r.newer?{value_b:r.newer.value/1e9,as_of:r.newer.asOf,confidence:confidence(r.newer.sources)}:null};
  };
  return LABS.map(lab=>({lab,gross:figure(lab,"gross"),net:figure(lab,"net")}));
}

// Run-rate revenue (gross, and net where reported) per GW of the house estimate, and the house estimate as a share of the
// year-end target.
export function unitEcon(revenue:LabRevenue[],house:House[],summary:LabSummary[]):UnitEcon[]{
  const per=(v:number|null|undefined,gw:number|null|undefined,d=10)=>v==null||!gw?null:Math.round(v/gw*d)/d;
  return LABS.map(lab=>{
    const r=revenue.find(x=>x.lab===lab),h=house.find(x=>x.lab===lab),s=summary.find(x=>x.lab===lab);
    return {lab,arr_per_gw_b:per(r?.gross?.value_b,h?.mid_gw),arr_per_gw_net_b:per(r?.net?.value_b,h?.mid_gw),arr_per_gw_at_sites_b:per(r?.gross?.value_b,s?.identified_gw),
      share_of_ye26_target:per(h?.mid_gw,s?.ye26_target_gw,100)};
  });
}

export type BridgeView="site"|"timeline"|"method";
export type BridgeKind="Site"|"Deal"|"Implied"|"Subtotal"|"Judgment"|"Total";
export type BridgeStep={id:string;lab:Lab;view:BridgeView;order:number;step:string;kind:BridgeKind;gw:number;start:number;end:number;as_of:string|null;basis:string;source:string|null;url:string|null};
const month=(d:string)=>new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
const dayLabel=(d:string)=>new Date(d+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
// The counted sites: confident, likely or speculative, with counted MW.
export const countedSites=(sites:Site[],lab:Lab)=>sites.filter(s=>s.lab===lab&&(s.tier==="Confident/likely"||s.tier==="Speculative")&&n(s.counted_mw)>0);

// The house estimate built from zero, three ways, none of them with a single unexplained gap. From the reported total (the
// main view): the latest company or press running total (analyst estimates aside), plus the IT power Epoch has seen come
// online at the lab's counted sites since, then the one judgment step (untracked growth since) to the house mid. By site
// (each counted site at its counted MW, largest first) and by date (each dated step, oldest first) reach the identified-site
// total, and the gap from there to the house mid splits the same way: the untracked capacity the reported total implies at
// its date (that total minus the tracked sites then), then the same judgment step.
export function bridge(sites:Site[],steps:SiteStep[],house:House[],estimates:Estimate[]):BridgeStep[]{
  return LABS.flatMap(lab=>{
    const pre=lab.slice(0,2).toLowerCase(),h=house.find(r=>r.lab===lab),mid=n(h?.mid_gw),asOf=h?.as_of??null;
    const mine=steps.filter(s=>s.lab===lab);
    const base=reportedBase(estimates,lab);
    const bd=base?.date??"",at=base?dayLabel(bd):"",bgw=base?r3((n(base.gw_low??base.gw_high)+n(base.gw_high??base.gw_low))/2):0;
    const range=!base?"":base.gw_low===base.gw_high||base.gw_low==null||base.gw_high==null?`${bgw} GW`:`${base.gw_low}–${base.gw_high} GW (midpoint ${bgw})`;
    const trackedThen=r3(mine.filter(s=>s.date<=bd).reduce((a,s)=>a+n(s.mw_added),0)/1000);
    const judgmentStep=(view:BridgeView,start:number,order:number):BridgeStep=>{
      const gw=r3(mid-start);
      return {id:`${pre}-${view==="method"?"m":view}-judgment`,lab,view,order,step:gw>=0?"Untracked growth (judgment)":"Judgment haircut",kind:"Judgment",gw,start,end:r3(start+gw),as_of:asOf,
        basis:gw>=0?`Capacity assumed to have come online outside tracked sites${base?` since ${at}`:""}${judgedGrowth(h)?`: ${judgedGrowth(h)}`:" (new cloud-region tranches)"}. Not observed directly.`
          :"Tracked capacity already adds up to more than the house estimate; shared sites counted in full may overstate the lab's share.",source:"House estimate",url:null};
    };
    const total=(view:BridgeView):BridgeStep=>({id:`${pre}-${view==="method"?"m":view}-total`,lab,view,order:999,step:"House estimate (mid)",kind:"Total",gw:mid,start:0,end:mid,as_of:asOf,basis:h?.basis??"",source:"House estimate",url:null});
    const tail=(view:BridgeView,cum:number):BridgeStep[]=>{
      const out:BridgeStep[]=[{id:`${pre}-${view}-sub`,lab,view,order:900,step:"Identified sites",kind:"Subtotal",gw:cum,start:0,end:cum,as_of:asOf,basis:"Sum of the steps above: IT MW the lab counts at Epoch-tracked sites.",source:"Epoch AI",url:null}];
      let at2=cum;
      if(base){
        const implied=r3(bgw-trackedThen);
        out.push({id:`${pre}-${view}-implied`,lab,view,order:920,step:implied>=0?`Untracked at ${at} (implied)`:"Reported total below tracked sites",kind:"Implied",gw:implied,start:cum,end:r3(cum+implied),as_of:bd,
          basis:`${base.source} put the lab at ${range} running on ${at}; Epoch's tracked sites then held ${trackedThen} GW, so ${implied} GW ran elsewhere (cloud regions, sites Epoch does not tie to the lab). Implied by a reported total, not judged.`,source:base.source,url:base.url});
        at2=r3(cum+implied);
      }
      return [...out,judgmentStep(view,at2,950),total(view)];
    };
    let cum=0;
    const bySite=countedSites(sites,lab).sort((a,b)=>n(b.counted_mw)-n(a.counted_mw)).map((s,i):BridgeStep=>{
      const gw=r3(n(s.counted_mw)/1000),start=cum;cum=r3(cum+gw);
      return {id:`${pre}-site-${i+1}`,lab,view:"site",order:i+1,step:s.site,kind:"Site",gw,start,end:cum,as_of:s.as_of,
        basis:`${s.allocation}. ${s.tier}. Site IT power ${s.current_it_mw} MW; counted ${s.counted_mw} MW.`,source:s.source,url:s.url};
    });
    const out=[...bySite,...tail("site",cum)];
    cum=0;
    const timeline=[...mine].sort((a,b)=>a.date.localeCompare(b.date)||n(b.mw_added)-n(a.mw_added)).map((s,i):BridgeStep=>{
      const gw=r3(n(s.mw_added)/1000),start=cum;cum=r3(cum+gw);
      return {id:s.id,lab,view:"timeline",order:i+1,step:`${s.site} · ${month(s.date)}`,kind:s.kind,gw,start,end:cum,as_of:s.date,basis:s.basis,source:s.source,url:s.url};
    });
    out.push(...timeline,...tail("timeline",cum));
    if(base){
      out.push({id:`${pre}-m-base`,lab,view:"method",order:1,step:`Running at ${at} (reported)`,kind:"Subtotal",gw:bgw,start:0,end:bgw,as_of:bd,
        basis:`${base.source}: ${range} (${base.source_type.toLowerCase()}; analyst estimates are not used as the start). Of it, ${trackedThen} GW was at Epoch-tracked sites and ${r3(bgw-trackedThen)} GW elsewhere.`,source:base.source,url:base.url});
      let c2=bgw;
      const since=new Map<string,{mw:number;last:string;url:string|null;kind:SiteStep["kind"]}>();
      for(const s of mine.filter(s=>s.date>bd)){
        const o=since.get(s.site)??{mw:0,last:"",url:s.url,kind:s.kind};
        o.mw+=n(s.mw_added);if(s.date>o.last)o.last=s.date;since.set(s.site,o);
      }
      [...since.entries()].sort((x,y)=>y[1].mw-x[1].mw).forEach(([site,o],i)=>{
        const gw=r3(o.mw/1000),start=c2;c2=r3(c2+gw);
        out.push({id:`${pre}-m-site-${i+1}`,lab,view:"method",order:10+i,step:`+ ${site}`,kind:o.kind,gw,start,end:c2,as_of:o.last,
          basis:`IT power added at this site after ${at}, per Epoch's dated entries (latest ${o.last}).`,source:"Epoch AI",url:o.url});
      });
      out.push(
        {id:`${pre}-m-sourced`,lab,view:"method",order:800,step:"Sourced total today",kind:"Subtotal",gw:c2,start:0,end:c2,as_of:asOf,
          basis:"The reported total plus tracked capacity Epoch has seen come online since. Assumes untracked capacity has not shrunk.",source:`Epoch AI; ${base.source}`,url:null},
        judgmentStep("method",c2,950),total("method"),
      );
    }
    return out;
  });
}
// The running total a bridge starts from: the lab's latest Operational estimate from the company or the press (analyst
// estimates aside).
export const reportedBase=(estimates:Estimate[],lab:Lab)=>estimates.filter(e=>e.lab===lab&&e.metric==="Operational"&&e.source_type!=="Analyst estimate").sort((a,b)=>a.date.localeCompare(b.date)).at(-1)??null;
// What the judgment step is assumed to be, in the run's words: the house row's judged_growth, or the parenthesis after
// "judged untracked growth" in its basis.
export function judgedGrowth(h:House|undefined):string|null{
  if(!h)return null;
  const own=(h as House&{judged_growth?:unknown}).judged_growth;
  if(typeof own==="string"&&own.trim())return own.trim();
  return h.basis.match(/judged untracked growth \(([^)]+)\)/i)?.[1]??null;
}

// Identified IT power over time: each lab's cumulative site steps by date, in GW (Epoch's dated entries, so it reaches back
// before the tracker started).
export function identifiedPath(steps:SiteStep[],lab:Lab):{date:string;gw:number}[]{
  const byDay=new Map<string,number>();
  for(const s of steps.filter(x=>x.lab===lab))byDay.set(s.date,(byDay.get(s.date)??0)+n(s.mw_added));
  let cum=0;
  return [...byDay.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,mw])=>{cum+=mw;return {date,gw:r3(cum/1000)};});
}

// The house history with today's estimate: one row per lab and day (the latest wins).
export function withHouse(history:HistoryRow[],house:House[]):HistoryRow[]{
  const rows=new Map(history.map(r=>[`${r.date}|${r.lab}`,r]));
  for(const h of house)rows.set(`${h.as_of}|${h.lab}`,{date:h.as_of,lab:h.lab,low_gw:h.low_gw,mid_gw:h.mid_gw,high_gw:h.high_gw});
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.lab.localeCompare(b.lab));
}

export type ChipQuarter={key:string;quarter_end:string;quarter:string;designer:string;h100e:number;units:number};
// Chip shipments summed by quarter and designer (median H100e and units), leaving out rows Epoch flags incomplete; designer
// "All" is the quarter's total.
export function chipQuarters(chips:EconChip[]):ChipQuarter[]{
  const by=new Map<string,ChipQuarter>();
  for(const r of chips.filter(c=>!c.incomplete))for(const d of [r.designer,"All"]){
    const key=`${r.quarter_end}|${d}`,o=by.get(key)??{key,quarter_end:r.quarter_end,quarter:r.quarter,designer:d,h100e:0,units:0};
    o.h100e+=n(r.h100e);o.units+=n(r.units);by.set(key,o);
  }
  return [...by.values()].map(o=>({...o,h100e:Math.round(o.h100e),units:Math.round(o.units)}))
    .sort((a,b)=>a.quarter_end.localeCompare(b.quarter_end)||a.designer.localeCompare(b.designer));
}

type TrackerSets=Pick<Datasets,"sites"|"estimates"|"deals"|"house"|"changes"|"site_steps">;
// The daily run's checks before writing (its step 4): what is wrong with the tracker datasets, empty when they are sound.
// previous: the stored datasets, so that only rows added since need a url (older rows such as the tracker's start may lack one).
export function checkTracker(d:TrackerSets,previous?:Partial<TrackerSets>):string[]{
  const problems:string[]=[];
  const unique=(id:string,ids:string[])=>{const seen=new Set<string>();for(const x of ids){if(seen.has(x))problems.push(`${id}: duplicate id ${x}`);seen.add(x);}};
  unique("estimates",d.estimates.map(e=>e.id));unique("deals",d.deals.map(x=>x.id));unique("site_steps",d.site_steps.map(s=>s.id));unique("changes",d.changes.map(c=>c.id));
  unique("sites",d.sites.map(s=>`${s.site} (${s.lab})`));
  for(const lab of LABS){
    const h=d.house.filter(r=>r.lab===lab);
    if(h.length!==1){problems.push(`house: ${h.length} rows for ${lab}, expected one`);continue;}
    const {low_gw:lo,mid_gw:mid,high_gw:hi}=h[0];
    if(!(lo<=mid&&mid<=hi))problems.push(`house: ${lab} needs low ≤ mid ≤ high (${lo} / ${mid} / ${hi})`);
  }
  for(const s of d.sites){
    const name=`sites: ${s.site} (${s.lab})`;
    if(Math.abs(s.counted_mw-s.current_it_mw*s.counted_share)>0.5)problems.push(`${name}: counted_mw ${s.counted_mw} ≠ current_it_mw × counted_share (${r2(s.current_it_mw*s.counted_share)})`);
    if(!s.allocation_basis.trim())problems.push(`${name}: allocation_basis is empty`);
    if(s.allocation==="Whole site"&&s.lab_mw!==s.current_it_mw)problems.push(`${name}: a whole site's lab_mw must equal current_it_mw`);
    if(s.allocation==="Partial (disclosed)"&&(s.lab_mw==null||Math.abs(s.counted_share-s.lab_mw/(s.current_it_mw||1))>0.005))problems.push(`${name}: partial sites need lab_mw and counted_share = lab_mw ÷ current_it_mw`);
  }
  for(const [id,rows] of [["estimates",d.estimates],["deals",d.deals],["changes",d.changes],["site_steps",d.site_steps]] as const){
    const old=new Set(((previous?.[id]??[]) as {id:string}[]).map(r=>r.id));
    if(!previous)continue;
    for(const r of rows as {id:string;url:string|null;item?:string}[])
      if(!old.has(r.id)&&!r.url&&!(id==="changes"&&/needs review|ai economy|reviewed/i.test(r.item??"")))problems.push(`${id}: new row ${r.id} has no url`);
  }
  // Site steps: each counted site's steps add up to its counted MW (within 1 MW); no step names a site that isn't counted.
  for(const lab of LABS){
    const counted=countedSites(d.sites,lab),names=new Set(counted.map(s=>s.site));
    for(const s of counted){
      const sum=d.site_steps.filter(x=>x.lab===lab&&x.site===s.site&&x.kind==="Site").reduce((a,x)=>a+n(x.mw_added),0);
      if(Math.abs(sum-s.counted_mw)>1)problems.push(`site_steps: ${s.site} (${lab}) steps add up to ${sum} MW, but the site counts ${s.counted_mw} MW`);
    }
    for(const x of d.site_steps.filter(x=>x.lab===lab&&x.kind==="Site"&&!names.has(x.site)))problems.push(`site_steps: ${x.id} names ${x.site}, which is not a counted ${lab} site`);
  }
  return problems;
}

// The daily run's summary line per lab: identified GW, house mid, the gap between them split into what the reported total
// implies and the judgment step (as the bridge shows it), the latest Operational estimate, the pipeline, and run-rate revenue
// per GW.
export function summaryLines(d:Pick<Datasets,"sites"|"estimates"|"deals"|"house"|"site_steps">,revenue:LabRevenue[]):string[]{
  const s=labSummary(d.sites,d.estimates,d.deals),u=unitEcon(revenue,d.house,s),b=bridge(d.sites,d.site_steps,d.house,d.estimates);
  return LABS.map(lab=>{
    const x=s.find(r=>r.lab===lab)!,e=u.find(r=>r.lab===lab)!,h=d.house.find(r=>r.lab===lab),mid=h?.mid_gw??0;
    const implied=b.find(r=>r.lab===lab&&r.view==="site"&&r.kind==="Implied")?.gw,judgment=b.find(r=>r.lab===lab&&r.view==="site"&&r.kind==="Judgment")?.gw??r2(mid-x.identified_gw);
    const live=x.live_low==null?"none":x.live_low===x.live_high?`${x.live_low} GW (${x.live_date})`:`${x.live_low}–${x.live_high} GW (${x.live_date})`;
    return `${lab}: house ${h?`${h.low_gw} / ${mid} / ${h.high_gw}`:"?"} GW · identified ${x.identified_gw} GW · gap ${r2(mid-x.identified_gw)} GW = ${implied!=null?`implied ${r2(implied)} + `:""}judgment ${r2(judgment)} GW${judgment<0?" (negative)":""} · latest operational ${live} · pipeline ${x.pipeline_gw} GW · revenue per GW $${e.arr_per_gw_b??"—"}B gross, ${e.arr_per_gw_net_b==null?"net not reported":`$${e.arr_per_gw_net_b}B net`}`;
  });
}

// The bridge written out (the "From reported total" view), for the page's methodology section: the start total and what it
// already holds; each addition since, why it is new to the lab (capacity Epoch dates after the start, or a site that became
// the lab's after it) and its caveats; the judgment step, what it is assumed to be and the evidence around it; the checks
// the bridge passes or fails; and what could make it wrong. Built from the data, so it follows every daily run.
export type WriteupStep={site:string;gw:number;dates:string[];kind:"new"|"acquired";why:string;caveats:string[];tier:string;url:string|null};
export type WriteupCheck={label:string;ok:boolean;detail:string};
export type Writeup={lab:Lab;mid:number;low:number;high:number;
  base:{gw:number;low:number;high:number;date:string;source:string;sourceType:string;url:string|null;note:string;trackedThen:number;trackedSites:{site:string;gw:number}[];elsewhere:number};
  additions:WriteupStep[];sourced:number;
  judgment:{gw:number;share:number;what:string|null;basis:string;deals:{partner:string;gw:number|null;status:string;timing:string;source:string;url:string|null}[];target:number|null};
  laterEstimates:{date:string;low:number;high:number;source:string;sourceType:string;sourcedThen:number;gapLow:number;gapHigh:number}[];
  checks:WriteupCheck[];risks:string[]};
export function bridgeWriteup(d:Pick<Datasets,"sites"|"site_steps"|"house"|"estimates"|"deals">,lab:Lab):Writeup|null{
  const h=d.house.find(x=>x.lab===lab),base=reportedBase(d.estimates,lab);
  if(!h||!base)return null;
  const lo=n(base.gw_low??base.gw_high),hi=n(base.gw_high??base.gw_low),bgw=r3((lo+hi)/2),bd=base.date,at=dayLabel(bd);
  const mine=d.site_steps.filter(s=>s.lab===lab),site=(name:string)=>d.sites.find(s=>s.lab===lab&&s.site===name);
  const before=mine.filter(s=>s.date<=bd),after=mine.filter(s=>s.date>bd);
  const sumGw=(xs:SiteStep[])=>r3(xs.reduce((a,s)=>a+n(s.mw_added),0)/1000);
  const byName=(xs:SiteStep[])=>[...new Set(xs.map(s=>s.site))].map(name=>({name,steps:xs.filter(s=>s.site===name)}));
  const trackedThen=sumGw(before);
  const additions=byName(after).map(({name,steps}):WriteupStep=>{
    const s=site(name),gw=sumGw(steps),dates=steps.map(x=>x.date).sort(),acquired=steps.some(x=>/^Became /i.test(x.basis));
    const caveats:string[]=[];
    if(steps.some(x=>/expected/i.test(x.basis)))caveats.push("Epoch labels part of it expected rather than observed.");
    if(/rule of thumb|not satellite/i.test(s?.note??""))caveats.push("Epoch's latest figure is an estimate from a construction rule of thumb, not satellite-confirmed.");
    if(s?.tier==="Speculative")caveats.push(`Epoch's attribution to ${lab} is speculative, and the site is counted in full: an upper bound.`);
    if(s?.allocation==="Shared, split not disclosed (counted in full)")caveats.push("Shared with another user, split not disclosed, counted in full: an upper bound.");
    if(dates.some(x=>(Date.parse(x)-Date.parse(bd))/86400_000<=31))caveats.push(`Dated within a month of the start: if it was in fact running by ${at}, it is already in the start total.`);
    const why=acquired?`Not ${lab}'s on ${at}: ${steps.find(x=>/^Became /i.test(x.basis))!.basis.replace(/\.$/,"")}. None of it can be in the start total.`
      :`Epoch dates this capacity coming online on ${dates.map(dayLabel).join(" and ")}, after ${at}, so it was not running when the start total was measured (${steps.map(x=>x.basis.replace(/\.$/,"")).join("; ")}).`;
    return {site:name,gw,dates,kind:acquired?"acquired":"new",why,caveats,tier:s?.tier??"",url:steps[0]?.url??s?.url??null};
  }).sort((a,b)=>b.gw-a.gw);
  const sourced=r3(bgw+additions.reduce((a,x)=>a+x.gw,0)),jgw=r3(h.mid_gw-sourced);
  const target=labSummary(d.sites,d.estimates,d.deals).find(x=>x.lab===lab)?.ye26_target_gw??null;
  const laterEstimates=d.estimates.filter(e=>e.lab===lab&&e.metric==="Operational"&&e.date>bd).sort((a,b)=>a.date.localeCompare(b.date)).map(e=>{
    const l=n(e.gw_low??e.gw_high),u=n(e.gw_high??e.gw_low),then=r3(bgw+sumGw(after.filter(s=>s.date<=e.date)));
    return {date:e.date,low:l,high:u,source:e.source,sourceType:e.source_type,sourcedThen:then,gapLow:r3(l-then),gapHigh:r3(u-then)};
  });
  const deals=d.deals.filter(x=>x.lab===lab&&(x.status==="Ramping"||x.status==="Operational")&&!d.sites.some(s=>s.lab===lab&&x.partner.includes(s.site)))
    .map(x=>({partner:x.partner,gw:x.gw,status:x.status,timing:x.online_timing,source:x.source,url:x.url}));
  const speculative=r3(additions.filter(a=>a.tier==="Speculative").reduce((a,x)=>a+x.gw,0));
  const checks:WriteupCheck[]=[
    {label:"The start total covers the tracked sites then",ok:bgw>=trackedThen,detail:`${bgw} GW reported against ${trackedThen} GW at Epoch-tracked sites on ${at}, leaving ${r3(bgw-trackedThen)} GW elsewhere${bgw<trackedThen?": the reported total looks too low, or the tracked sites overstate the lab's share":""}.`},
    {label:"Every addition is dated after the start",ok:additions.every(a=>a.dates.every(x=>x>bd)),detail:`${additions.length} sites, ${r3(sourced-bgw)} GW, all dated after ${at}.`},
    {label:"The judgment is positive and below the target",ok:jgw>=0&&(target==null||h.mid_gw<target),detail:`${jgw} GW of judgment; the house mid ${h.mid_gw} GW is ${target==null?"not checked against a target":`${h.mid_gw<target?"below":"not below"} the ${target} GW year-end target`}.`},
    ...laterEstimates.map(e=>({label:`Consistent with ${e.source} (${dayLabel(e.date)})`,ok:e.gapHigh>=0,
      detail:`They put ${lab} at ${e.low===e.high?`${e.low}`:`${e.low}–${e.high}`} GW; the start total plus tracked additions by then was ${e.sourcedThen} GW, so ${e.gapHigh<0?`their figure is below the sourced one by ${Math.abs(e.gapHigh)} GW or more`:`${Math.max(0,e.gapLow)}–${e.gapHigh} GW of untracked growth had already come by then`} (${e.sourceType.toLowerCase()}).${e.gapLow>jgw?` That is more than today's whole judgment step (${jgw} GW): if they are right, the house estimate is conservative.`:""}`})),
  ];
  const risks=[
    `The start total is a reported figure (${lo===hi?`${lo}`:`${lo}–${hi}`} GW, ${base.source_type.toLowerCase()}); the bridge uses its midpoint, so everything above moves with it${hi>lo?` (±${r3((hi-lo)/2)} GW)`:""}.`,
    "Epoch dates capacity when its evidence shows it. If that lags reality, a step dated just after the start may already be in the start total and is counted twice; steps within a month of the start are flagged.",
    ...(speculative>0?[`${speculative} GW of the additions are at sites Epoch ties to ${lab} only speculatively, counted in full. If ${lab} uses part of them, the sourced total is lower and the judgment would have to grow to reach the same estimate.`]:[]),
    "All figures are IT power. If the start total was facility power, it is about 20–25% too high.",
    "It assumes nothing in the start total went offline or moved to another user since.",
  ];
  return {lab,mid:h.mid_gw,low:h.low_gw,high:h.high_gw,
    base:{gw:bgw,low:lo,high:hi,date:bd,source:base.source,sourceType:base.source_type,url:base.url,note:base.note,trackedThen,
      trackedSites:byName(before).map(({name,steps})=>({site:name,gw:sumGw(steps)})).sort((a,b)=>b.gw-a.gw),elsewhere:r3(bgw-trackedThen)},
    additions,sourced,judgment:{gw:jgw,share:h.mid_gw?jgw/h.mid_gw:0,what:judgedGrowth(h),basis:h.basis,deals,target},laterEstimates,checks,risks};
}

// The US compute datasets' checks, run with the tracker's: ids unique, each assumption's value inside its range, and every
// row added since the stored copy carrying a link.
export function checkUs(d:Partial<Pick<Datasets,"us_disclosures"|"us_studies"|"us_grid"|"us_params"|"cloud_calls">>,previous?:Partial<Pick<Datasets,"us_disclosures"|"us_studies"|"us_grid"|"us_params"|"cloud_calls">>):string[]{
  const problems:string[]=[];
  for(const id of ["us_disclosures","us_studies","us_grid","us_params","cloud_calls"] as const){
    const rows=(d[id]??[]) as {id:string;url:string|null}[],seen=new Set<string>(),old=new Set(((previous?.[id]??[]) as {id:string}[]).map(r=>r.id));
    for(const r of rows){
      if(seen.has(r.id))problems.push(`${id}: duplicate id ${r.id}`);seen.add(r.id);
      if(previous&&!old.has(r.id)&&!r.url&&id!=="us_params")problems.push(`${id}: new row ${r.id} has no url`);
    }
  }
  for(const p of d.us_params??[])if(!(p.low<=p.value&&p.value<=p.high))problems.push(`us_params: ${p.id} needs low ≤ value ≤ high (${p.low} / ${p.value} / ${p.high})`);
  return problems;
}
