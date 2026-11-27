import { fiscalQuarter, fiscalYear, outletName, parseClaims, periodKey, periodLabel, type Claim, type Direction, type Kind, type Period } from "./news";
import { newYorkDay } from "./schedule";
import { CALL_GUIDANCE, type CallGuidance } from "./guidance";
import { COMPANIES } from "./sources";

// Triangulation of headline claims into a capex outlook per company. Pure functions only.
// OUTLOOK_VERSION: bump when parsing or grouping changes, so the stored outlook is rebuilt from the stored headlines.
export const OUTLOOK_VERSION=7;
// A number is trusted when several outlets agree on it or the company is quoted saying it: claims are grouped by company,
// kind, fiscal period and value (within rounding, so "$170B", "about $170 billion" and "$170bn" agree whatever period label
// each outlet used), and each group counts the distinct outlets behind it.
export type NewsItem={id:string;feed:string;title:string;link:string;outlet:string;outletKey:string;publishedAt:string;seenAt:string};
// transcript: a figure from a call transcript (lib/guidance.ts), not a headline.
export type Ref={id:string;title:string;link:string;outlet:string;outletKey:string;publishedAt:string;claim:Claim;transcript?:boolean};
export type Status="confirmed"|"likely"|"single"|"unconfirmed";
export type Group={id:string;ticker:string;kind:Exclude<Kind,"estimate">;period:Period;label:string;low:number|null;high:number|null;bound:Claim["bound"];
  prior:number|null;direction:Direction|null;attributed:boolean;speaker:string|null;outlets:string[];status:Status;refs:Ref[];support:Ref[];firstSeen:string;
  measure?:string};

// Confirmed: three or more outlets, or two with the company quoted. Likely: two outlets. A single outlet quoting the company
// is "single"; a lone figure nobody attributes stays "unconfirmed".
export function statusOf(outlets:number,attributed:boolean):Status{return outlets>=3||(outlets>=2&&attributed)?"confirmed":outlets>=2?"likely":attributed?"single":"unconfirmed";}
export const STATUS_RANK:Record<Status,number>={confirmed:3,likely:2,single:1,unconfirmed:0};
// Two values agree within rounding: 2%, or half a billion for small ones.
export const agree=(a:number,b:number)=>Math.abs(a-b)<=Math.max(.5,.02*Math.max(Math.abs(a),Math.abs(b)));
const mode=<T,>(xs:T[]):T|null=>{const c=new Map<T,number>();for(const x of xs)c.set(x,(c.get(x)??0)+1);return [...c].sort((a,b)=>b[1]-a[1])[0]?.[0]??null;};

export function claimRefs(items:NewsItem[]):Ref[]{
  return items.flatMap(it=>parseClaims(it.title,it.publishedAt).map(claim=>({id:it.id,title:it.title,link:it.link,outlet:outletName(it.outlet),outletKey:it.outletKey,publishedAt:it.publishedAt,claim})));
}

// Call-transcript figures as claims, the company quoted: each one up to now, reaffirmed when it repeats the one before.
export function transcriptRefs(calls:CallGuidance[],now:Date):Ref[]{
  const seen=calls.filter(c=>Date.parse(c.at)<=now.getTime()).sort((a,b)=>a.at.localeCompare(b.at));
  return seen.map((c,i)=>{
    const before=seen.slice(0,i).filter(p=>p.ticker===c.ticker&&p.fy===c.fy).at(-1);
    const direction:Direction|null=!before?null:agree(before.low,c.low)&&agree(before.high,c.high)?"reaffirmed":c.low>before.low?"raised":"cut";
    return {id:`transcript:${c.ticker}@${c.at}`,title:`${c.source}: “${c.said}”`,link:"",outlet:"Call transcript",outletKey:`transcript:${c.ticker}`,publishedAt:c.at,transcript:true,
      claim:{ticker:c.ticker,kind:"guidance",period:{kind:"year",fy:c.fy},low:c.low,high:c.high,bound:c.bound,prior:before?before.low:null,direction,attributed:true,speaker:c.speaker}};
  });
}

// Groups of agreeing claims (previews and analysts' numbers left out). A group with a value collects, as support, the
// same period's claims that carry only a direction ("cuts capex forecast"); they inform its direction but are not counted.
export function triangulate(refs:Ref[]):Group[]{
  const groups:Group[]=[];
  for(const r of [...refs].sort((a,b)=>a.publishedAt.localeCompare(b.publishedAt))){
    const c=r.claim;if(c.kind==="estimate")continue;
    const valued=c.low!=null,key=periodKey(c.period);
    let g=groups.find(g=>g.ticker===c.ticker&&g.kind===c.kind&&periodKey(g.period)===key&&(valued?g.low!=null&&agree(g.low,c.low!)&&agree(g.high!,c.high!):g.low==null&&g.direction===c.direction));
    if(!g){
      g={id:`${c.ticker}|${c.kind}|${key}|${valued?`${c.low}-${c.high}`:c.direction}`,ticker:c.ticker,kind:c.kind,period:c.period,label:periodLabel(c.period,c.ticker),
        low:c.low,high:c.high,bound:null,prior:null,direction:valued?null:c.direction,attributed:false,speaker:null,outlets:[],status:"unconfirmed",refs:[],support:[],firstSeen:r.publishedAt};
      groups.push(g);
    }
    g.refs.push(r);
  }
  // A single figure inside a range for the same period agrees with the range ("maintains $205 billion" and "$195–205B"). Each
  // headline joins the range it fits best: one it is an end of, given closest before it ("lifts floor to $135B" on Oct 21 joins
  // that day's $135–145B, not April's $125–145B).
  const ranges=groups.filter(g=>g.low!=null&&g.high!>g.low);
  for(const p of groups.filter(g=>g.low!=null&&g.low===g.high))for(const r of [...p.refs]){
    const v=r.claim.low!,at=Date.parse(r.publishedAt),end=(g:Group)=>agree(v,g.low!)||agree(v,g.high!);
    const gap=(g:Group)=>{const d=at-Date.parse(g.firstSeen);return d>=0?d:1e13-d;};
    const fit=ranges.filter(g=>g.ticker===p.ticker&&g.kind===p.kind&&periodKey(g.period)===periodKey(p.period)&&(end(g)||(v>g.low!&&v<g.high!)))
      .sort((a,b)=>Number(end(b))-Number(end(a))||gap(a)-gap(b))[0];
    if(fit){fit.refs.push(r);p.refs=p.refs.filter(x=>x!==r);}
  }
  for(let i=groups.length-1;i>=0;i--)if(!groups[i].refs.length)groups.splice(i,1);
  for(const g of groups){
    const seen=new Map<string,string>();for(const r of g.refs)if(!seen.has(r.outletKey))seen.set(r.outletKey,r.outlet);
    g.outlets=[...seen.values()];
    g.attributed=g.refs.some(r=>r.claim.attributed);
    g.speaker=g.refs.find(r=>r.claim.speaker)?.claim.speaker??null;
    // The qualifier most of the headlines use ("about", "over"), none counting as a vote for none.
    g.bound=mode(g.refs.map(r=>r.claim.bound));
    g.prior=mode(g.refs.map(r=>r.claim.prior).filter((p):p is number=>p!=null));
    if(g.low!=null&&g.kind==="guidance")g.support=refs.filter(r=>r.claim.kind==="guidance"&&r.claim.low==null&&r.claim.ticker===g.ticker&&periodKey(r.claim.period)===periodKey(g.period));
    // A transcript's own direction wins; otherwise the headlines' most common one.
    const said=g.refs.filter(r=>r.transcript).at(-1);
    g.direction=said?said.claim.direction??mode(g.refs.map(r=>r.claim.direction).filter(d=>d!=null)):mode(g.refs.map(r=>r.claim.direction).filter(d=>d!=null))??mode(g.support.map(r=>r.claim.direction).filter(d=>d!=null));
    g.status=said?"confirmed":statusOf(g.outlets.length,g.attributed);
  }
  return groups;
}
const better=(a:Group,b:Group)=>STATUS_RANK[b.status]-STATUS_RANK[a.status]||b.outlets.length-a.outlets.length||b.firstSeen.localeCompare(a.firstSeen);
const lastSeen=(g:Group)=>g.refs.reduce((m,r)=>r.publishedAt>m?r.publishedAt:m,"");
// The current guidance among several figures for a year: the newest to appear (by day; backfilled items carry only a date),
// then the one repeated latest, among the best-supported (confirmed, else likely, else single). Amazon's July $220B replaces
// its February figure; a figure merely repeated later in a retrospective does not come back.
function current(groups:Group[]):Group|null{
  for(const level of ["confirmed","likely","single"] as Status[]){
    const at=groups.filter(g=>g.status===level&&!g.measure);
    if(at.length)return at.sort((a,b)=>b.firstSeen.slice(0,10).localeCompare(a.firstSeen.slice(0,10))||lastSeen(b).localeCompare(lastSeen(a))||better(a,b))[0];
  }
  return null;
}

// Guidance as it changed: for each company and period, its confirmed figures in the order they first appeared, each one
// that differs from the one before (Amazon's 2026: $200B in February, $220B in July). Rebuilt from the headlines every time,
// so it cannot drift. The first entry's change comes from the headlines ("vs. $175B prior view") when they give one.
export type HistoryEntry={ticker:string;period:Period;label:string;low:number;high:number;bound:Claim["bound"];prior:number|null;direction:Direction|null;outlets:number;at:string};
export function guidanceHistory(groups:Group[]):HistoryEntry[]{
  const out:HistoryEntry[]=[];
  for(const g of groups.filter(g=>g.kind==="guidance"&&g.low!=null&&g.status==="confirmed"&&!g.measure).sort((a,b)=>a.firstSeen.localeCompare(b.firstSeen))){
    const last=out.filter(h=>h.ticker===g.ticker&&periodKey(h.period)===periodKey(g.period)).at(-1);
    if(last&&agree(last.low,g.low!)&&agree(last.high,g.high!))continue;
    const mid=(g.low!+g.high!)/2,lastMid=last?(last.low+last.high)/2:null,stated=g.prior!=null&&!agree(g.prior,g.low!)&&!agree(g.prior,g.high!)?g.prior:null;
    // With nothing earlier to compare, the direction the headlines gave on the day the figure first appeared ("reaffirms").
    const prior=lastMid??stated,firstDay=mode(g.refs.filter(r=>r.publishedAt.slice(0,10)===g.firstSeen.slice(0,10)).map(r=>r.claim.direction).filter(d=>d!=null));
    out.push({ticker:g.ticker,period:g.period,label:g.label,low:g.low!,high:g.high!,bound:g.bound,prior,
      direction:prior==null?firstDay:agree(mid,prior)?"reaffirmed":mid>prior?"raised":"cut",outlets:g.outlets.length,at:g.firstSeen});
  }
  return out;
}

// Per company: the current fiscal year's guidance (the best-supported figure), guidance for the quarters still ahead and for
// other years, direction-only outlooks for years with no figure yet (Alphabet's "significant increase in 2027"), recent
// reported figures, the headlines behind them, and the guidance history.
export type CompanyOutlook={ticker:string;name:string;fiscalYear:number;guidance:Group|null;quarters:Group[];otherYears:Group[];qualitative:Group[];actuals:Group[];
  headlines:Ref[];history:HistoryEntry[]};
// calls: guidance from call transcripts (lib/guidance.ts).
export function companyOutlooks(items:NewsItem[],now:Date,calls:CallGuidance[]=CALL_GUIDANCE):{companies:CompanyOutlook[];history:HistoryEntry[]}{
  const refs=[...claimRefs(items),...transcriptRefs(calls,now)],groups=triangulate(refs),day=newYorkDay(now);
  // A figure the company gave under another measure (Oracle's net cash capex) is labelled, not taken for competing guidance.
  for(const g of groups)if(g.low!=null&&g.high!=null){
    const m=calls.filter(c=>c.ticker===g.ticker&&c.fy===g.period.fy&&Date.parse(c.at)<=now.getTime()).flatMap(c=>c.measures??[]).find(x=>agree(x.low,g.low!)&&agree(x.high,g.high!));
    if(m)g.measure=m.name;
  }
  const updated=guidanceHistory(groups);
  const companies=COMPANIES.map(c=>{
    const own=groups.filter(g=>g.ticker===c.ticker),fy=fiscalYear(day,c.fyEnd),q=fiscalQuarter(day,c.fyEnd);
    const years=own.filter(g=>g.kind==="guidance"&&g.period.kind==="year"&&g.low!=null).sort(better);
    // A lone unattributed figure never takes the headline slot; it is listed with the other claims.
    const guidance=current(years.filter(g=>g.period.fy===fy));
    const withFigure=new Set(years.filter(g=>STATUS_RANK[g.status]>=STATUS_RANK.likely).map(g=>periodKey(g.period)));
    return {ticker:c.ticker,name:c.name,fiscalYear:fy,guidance,
      quarters:own.filter(g=>g.kind==="guidance"&&g.period.kind==="quarter"&&g.low!=null&&(g.period.fy>fy||(g.period.fy===fy&&g.period.q!>=q))).sort(better),
      // Other figures: other years, and this year's figures that are not the current one (earlier guidance, or a competing
      // figure, which the card flags).
      otherYears:years.filter(g=>g!==guidance&&g.period.fy>=fy).sort((a,b)=>a.period.fy-b.period.fy||better(a,b)),
      qualitative:own.filter(g=>g.kind==="guidance"&&g.low==null&&g.period.fy>=fy&&!withFigure.has(periodKey(g.period))&&g.direction!=="reaffirmed").sort(better),
      actuals:own.filter(g=>g.kind==="actual").sort((a,b)=>periodKey(b.period).localeCompare(periodKey(a.period))||better(a,b)).slice(0,4),
      headlines:refs.filter(r=>r.claim.ticker===c.ticker).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)),
      history:updated.filter(h=>h.ticker===c.ticker)};
  });
  return {companies,history:updated};
}

// Guidance replaced by a figure first given more than a week later.
export const superseded=(x:Group,current:Group)=>Date.parse(current.firstSeen)-Date.parse(x.firstSeen)>7*86400_000;
// The guided total: each company's guidance for its current fiscal year, added up (ranges add end to end). Microsoft's and
// Oracle's current years run mid-2026 to mid-2027, so the total is "this fiscal year" for each company, not calendar 2026.
// A company without a figure is listed as missing rather than estimated. approx: some part is "about"; floor: some part is
// "over" (the total is then a minimum).
// alternatives: other figures for the same year, at least likely, that appeared within a week of the current one (from the
// same call: a competing reading). Earlier guidance it replaced is history, not a conflict.
export type TotalPart={ticker:string;name:string;label:string;low:number;high:number;bound:Claim["bound"];status:Status;outlets:number;alternatives:string[]};
// unconfirmed: a missing company's lone unattributed figure for the year, shown beside the total but not counted.
export type GuidanceTotal={low:number;high:number;approx:boolean;floor:boolean;parts:TotalPart[];missing:string[];unconfirmed:TotalPart[]};
export function guidanceTotal(companies:CompanyOutlook[]):GuidanceTotal{
  const parts:TotalPart[]=[],missing:string[]=[],unconfirmed:TotalPart[]=[];
  const fig=(g:Group)=>g.low===g.high?`$${g.low}B`:`$${g.low}–${g.high}B`;
  const part=(c:CompanyOutlook,g:Group):TotalPart=>({ticker:c.ticker,name:c.name,label:g.label,low:g.low!,high:g.high!,bound:g.bound,status:g.status,outlets:g.outlets.length,
    alternatives:c.otherYears.filter(x=>x!==g&&!x.measure&&x.period.fy===c.fiscalYear&&x.low!=null&&STATUS_RANK[x.status]>=STATUS_RANK.likely&&!superseded(x,g)).map(x=>`${fig(x)} (${x.status}, first seen ${x.firstSeen.slice(0,10)})`)});
  for(const c of companies){
    const g=c.guidance;
    if(g&&g.low!=null&&g.high!=null){parts.push(part(c,g));continue;}
    missing.push(c.ticker);
    const lone=c.otherYears.find(x=>x.period.fy===c.fiscalYear&&x.low!=null);
    if(lone)unconfirmed.push(part(c,lone));
  }
  return {low:parts.reduce((s,p)=>s+p.low,0),high:parts.reduce((s,p)=>s+p.high,0),approx:parts.some(p=>p.bound==="about"),floor:parts.some(p=>p.bound==="over"),parts,missing,unconfirmed};
}
// How the total moved: after each recorded guidance change for a company's current fiscal year, the sum of every company's
// latest figure so far, and what changed. Newest first.
export type TotalStep={at:string;low:number;high:number;count:number;change:string};
export function totalHistory(companies:CompanyOutlook[]):TotalStep[]{
  const current=new Map(companies.map(c=>[c.ticker,c.fiscalYear])),latest=new Map<string,HistoryEntry>(),steps:TotalStep[]=[];
  const entries=companies.flatMap(c=>c.history).filter(h=>h.period.kind==="year"&&h.period.fy===current.get(h.ticker)).sort((a,b)=>a.at.localeCompare(b.at));
  for(const h of entries){
    latest.set(h.ticker,h);
    const all=[...latest.values()],fig=h.low===h.high?`$${h.low}B`:`$${h.low}–${h.high}B`;
    steps.push({at:h.at,low:all.reduce((s,e)=>s+e.low,0),high:all.reduce((s,e)=>s+e.high,0),count:all.length,
      change:`${h.ticker} ${h.label} ${h.direction==="cut"?"lowered to":h.direction==="raised"?"raised to":h.direction==="reaffirmed"?"reaffirmed at":"at"} ${fig}`});
  }
  return steps.reverse();
}
