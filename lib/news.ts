import { newYorkDay } from "./schedule";
import { COMPANIES } from "./sources";

// Capex claims read from news headlines (Google News RSS): titles and links only, never article bodies. Pure functions only.
// Each headline is split into clauses and each clause can carry one claim: a value or range in $B (or only a direction), the
// period on the company's own fiscal calendar, whether it is guidance, a reported actual or a preview, and whether the company
// or an executive is the one saying it.

// --- Feed ------------------------------------------------------------------------------------------------------------------
// One short query per phrase, as a reader would type it: "Alphabet capex" every poll; the fuller set ("capital expenditures",
// "capital spending", and "Google capex" for Alphabet) every third poll and on daily and forced scans. (One query joining the
// phrases with OR returned a different, narrower set of headlines.)
const QUERY_NAMES:Record<string,string>={GOOGL:"Alphabet",MSFT:"Microsoft",AMZN:"Amazon",META:"Meta",ORCL:"Oracle"};
// range: search the days around a past call instead of the last day (after: and before: are Google search operators).
export function newsQueries(ticker:string,full:boolean,range?:{after:string;before:string}){
  const name=QUERY_NAMES[ticker]??ticker,when=range?`after:${range.after} before:${range.before}`:"when:1d",primary=`${name} capex ${when}`;
  return full?[primary,`${name} capital expenditures ${when}`,`${name} capital spending ${when}`,...(ticker==="GOOGL"?[`Google capex ${when}`]:[])]:[primary];
}
export const newsUrl=(query:string)=>`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;

export type RssItem={title:string;link:string;pubDate:string;source:string;sourceUrl:string|null};
const decode=(s:string)=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)))
  .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").trim();
// RSS items (Workers have no DOM parser, and the feed's shape is fixed and simple).
export function parseRss(xml:string):RssItem[]{
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([,it])=>{
    const tag=(name:string)=>{const m=it.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));return m?decode(m[1]):"";};
    const src=it.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/);
    return {title:tag("title"),link:tag("link"),pubDate:tag("pubDate"),source:src?decode(src[2]):"",sourceUrl:src?.[1]?decode(src[1]):null};
  }).filter(i=>i.title&&i.link);
}
// Google News appends " - Outlet" to every title.
export const cleanTitle=(title:string,source:string)=>source&&title.endsWith(` - ${source}`)?title.slice(0,-source.length-3).trim():title.trim();
// An outlet's display name (some feeds give a URL as the name).
export function outletName(source:string){if(/^https?:\/\//i.test(source))try{return new URL(source).hostname.replace(/^www\./,"");}catch{/* keep as is */}return source.trim()||"Unknown";}
// Outlets are counted by site, so one outlet's several items about the same flash count once.
export function outletKey(source:string,url:string|null){try{if(url)return new URL(url).hostname.replace(/^www\./,"").toLowerCase();}catch{/* fall back to the name */}return source.trim().toLowerCase();}

// --- Companies -------------------------------------------------------------------------------------------------------------
const ALIASES:Record<string,RegExp>={GOOGL:/\b(?:Alphabet|Google|GOOGL?|YouTube)\b/,MSFT:/\b(?:Microsoft|MSFT|Azure)\b/,AMZN:/\b(?:Amazon|AMZN|AWS)\b/,META:/\b(?:Meta|META|Facebook)\b/,ORCL:/\b(?:Oracle|ORCL)\b/};
// The tracked companies a headline names (case-sensitive, so "metadata" is not Meta).
export const companiesIn=(title:string)=>Object.keys(ALIASES).filter(t=>ALIASES[t].test(title));
// Chief financial officers, for "CFO says" headlines that do not name them (late 2026; update when one changes).
export const CFOS:Record<string,string>={GOOGL:"Anat Ashkenazi",MSFT:"Amy Hood",AMZN:"Brian Olsavsky",META:"Susan Li",ORCL:"Hilary Maxson"};

// --- Fiscal calendar -------------------------------------------------------------------------------------------------------
export type Period={kind:"year"|"quarter";fy:number;q?:number;adjusted?:boolean};
const fyEndOf=(ticker:string)=>COMPANIES.find(c=>c.ticker===ticker)?.fyEnd??12;
// The fiscal year a day falls in (named by the calendar year it ends in: Microsoft's FY27 runs Jul 2026–Jun 2027), and its
// fiscal quarter.
export function fiscalYear(day:string,fyEnd:number){const y=Number(day.slice(0,4)),m=Number(day.slice(5,7));return fyEnd===12||m<=fyEnd?y:y+1;}
export function fiscalQuarter(day:string,fyEnd:number){const m=Number(day.slice(5,7));return Math.floor(((m-fyEnd-1+12)%12)/3)+1;}
export function periodLabel(p:Period,ticker:string){
  const cal=fyEndOf(ticker)===12,y=cal?String(p.fy):`FY${String(p.fy).slice(2)}`;
  return p.kind==="quarter"?(cal?`Q${p.q} ${y}`:`${y} Q${p.q}`):y;
}
// "Jul 2026–Jun 2027" for a fiscal year that is not a calendar year.
export function periodSpan(p:Period,ticker:string){
  const fyEnd=fyEndOf(ticker);if(p.kind!=="year"||fyEnd===12)return "";
  const m=(n:number)=>["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][(n+11)%12];
  return `${m(fyEnd+1)} ${p.fy-1}–${m(fyEnd)} ${p.fy}`;
}
export const periodKey=(p:Period)=>p.kind==="quarter"?`${p.fy}Q${p.q}`:`${p.fy}`;

// --- Claims ----------------------------------------------------------------------------------------------------------------
export type Kind="guidance"|"actual"|"estimate";
export type Direction="raised"|"cut"|"reaffirmed"|"increase"|"decrease";
export type Claim={ticker:string;kind:Kind;period:Period;low:number|null;high:number|null;bound:"about"|"over"|"under"|null;prior:number|null;
  direction:Direction|null;attributed:boolean;speaker:string|null};

const CAPEX=/\b(?:capex|cap-ex|capital expenditures?|capital spending|capital spend|capital investments?|AI spending|AI infrastructure spending|data[- ]cent(?:er|re) (?:spending|build-?out))\b/i;
// A preview or an analysts' number, not the company's: excluded from triangulation.
const PREVIEW=/\b(?:preview|ahead of (?:earnings|results|the call|its report)|what to (?:expect|watch)|to report|before (?:earnings|results)|analysts? (?:expect|see|estimate|forecast)|consensus|estimates? (?:for|of|at)|(?:wall )?street (?:expects|sees|estimates))\b/i;
const EXPECTED=/\b(?:is |are )?expected to\b/i;
const GUIDE=/\b(?:to spend|will spend|to invest|will invest|sees|see|expects|expect|projects|projected|guides|guided|guidance|backs|backed|reaffirms?|reaffirmed|reiterates?|reiterated|maintains?|keeps|holds|raises?|raised|lifts?|lifted|boosts?|boosted|ups|upped|hikes?|hiked|cuts?|lowers?|lowered|trims?|trimmed|reduces?|reduced|slashes|slashed|increases?|view|outlook|forecast|forecasts|plans?|targets?)\b/i;
const FORWARD=/\b(?:could|may|might|will|would|set to|on track|poised|to reach|to hit|to top|to exceed|budget)\b/i;
const ACTUAL=/\b(?:hits?|was|were|came in|comes in|doubled|doubles|tripled|spent|spends|rose|rises|jumped|jumps|surged|surges|climbed|climbs|reached|totaled|totalled|grew|grows|tops|topped|lands|landed|soared|soars)\b/i;
const RAISED=/\b(?:raises?|raised|lifts?|lifted|boosts?|boosted|ups|upped|hikes?|hiked|increases?)\b/i;
const CUT=/\b(?:cuts?|lowers?|lowered|trims?|trimmed|reduces?|reduced|slashes|slashed|pares|pared)\b/i;
const REAFFIRMED=/\b(?:backs|backed|reaffirms?|reaffirmed|reiterates?|reiterated|maintains?|maintained|keeps|kept|holds|held|unchanged|confirms?|stands by)\b/i;
const INCREASE=/\b(?:significant(?:ly)?|substantial(?:ly)?|meaningful(?:ly)?|sharp(?:ly)?|notabl[ey])\s+(?:\w+\s+)?(?:increase|increases|higher|growth|rise|step[- ]up)\b|\bincreases?\s+significantly\b|\bgrow(?:s|th)?\s+significantly\b/i;
const DECREASE=/\b(?:decrease|decreases|decline|declines|fall|falls|moderate|moderates|shrink|shrinks)\b/i;
const WEAK_INCREASE=/\b(?:higher|increase|increased|rise|grow|growth|step[- ]up)\b/i;
const EXEC=/\b(?:CFO|CEO|chief financial officer|chief executive|finance chief|executives?|management)\b/i;
const SAYS=/\b(?:says|said|tells|told)\b/i;
const OTHER_TOPIC=/\b(?:revenue|sales|profit|earnings|EPS|margin|cash flow|FCF|stock|shares|headcount|jobs)\b/i;
const QWORDS:Record<string,number>={first:1,second:2,third:3,fourth:4};
const UNIT:Record<string,number>={b:1,bn:1,billion:1,t:1000,tn:1000,trillion:1000};

const METRIC_AFTER=/^\s*\+?\s*(?:in\s+(?:a\s+)?|of\s+)?(?:free cash flow|cash flow|FCF|revenue|sales|profit|net income|operating income|buybacks?|repurchases?|dividends?|market (?:cap|value)|valuation|backlog|bookings|RPO|bonds?|bond sale|debt|notes|financing|funding|equity|loans?)\b/i;
// A change, not a level: "raised capex by $20 billion", "a $15 billion capex cut".
const DELTA_AFTER=/^\s*\+?\s*(?:(?:AI\s+)?(?:capex|cap-ex|capital expenditures?|capital spending|spending)\s+)?["“”']?(?:cut|cuts|increase|increases|hike|hikes|boost|boosts|reduction|reductions|rise|jump|bump|step-up)\b/i;
// One company's annual capex is well under this; larger figures are the industry's ("a $700 billion AI spending boom").
const MAX_COMPANY_B=500;
const METRIC_BEFORE=/\b(?:revenue|sales|profit|income|cash flow|FCF|buybacks?|repurchases?|backlog|bookings|RPO|valuation)\s+(?:\w+\s+){0,2}$/i;
type Amount={index:number;end:number;low:number;high:number;bound:Claim["bound"];prior:boolean};
// Dollar amounts in billions with their qualifiers. Amounts that are a gap to a forecast ("$6bn below forecast") and plain
// dollar prices (no unit) are left out; prior: the amount the new one is compared with ("vs. $175B prior view", "from $175B").
function amounts(clause:string):Amount[]{
  const re=/(about|around|approximately|approx\.?|roughly|nearly|almost|~|over|more than|above|at least|upwards of|north of|up to|under|below|less than)?\s*\$\s?(\d+(?:\.\d+)?)\s*(billion|bn|b|trillion|tn|t)?\b(\+)?(?:\s*(?:-|–|—|to)\s*\$?\s?(\d+(?:\.\d+)?)\s*(billion|bn|b|trillion|tn|t)\b)?/gi;
  const out:Amount[]=[];
  for(const m of clause.matchAll(re)){
    const unit=(m[3]??m[6])?.toLowerCase();if(!unit)continue;
    const scale=UNIT[unit],low=Number(m[2])*(m[3]?UNIT[m[3].toLowerCase()]:scale),high=m[5]?Number(m[5])*scale:low;
    const after=clause.slice(m.index!+m[0].length),before=clause.slice(Math.max(0,m.index!-24),m.index!);
    if(/^\s*(?:below|above|short of|ahead of|shy of|under|over|more than|less than|higher than|lower than)\s+(?:the\s+)?(?:forecasts?|estimates?|expectations?|consensus|guidance|view|street|analysts?)\b/i.test(after))continue;
    if(/\bby\s*$/i.test(before)||DELTA_AFTER.test(after))continue;
    if(low>MAX_COMPANY_B)continue;
    // An amount of something else: "$30 Billion+ Free Cash Flow", "Revenue Doubles to $30.7B" (unless it is "$220B Capex").
    if(!/^\s*\+?\s*(?:in\s+)?(?:capex|cap-ex|capital)\b/i.test(after)&&(METRIC_AFTER.test(after)||METRIC_BEFORE.test(before)))continue;
    if(low<1||high>3000)continue;
    const q=(m[1]??"").toLowerCase(),bound=m[4]||/over|more than|above|at least|upwards|north/.test(q)?"over":/up to|under|below|less/.test(q)?"under":q?"about":null;
    const prior=/\b(?:from|vs\.?|versus|prior|previous|previously|earlier)\s*(?:a\s+)?(?:prior\s+|previous\s+)?(?:view|forecast|guidance|outlook)?\s*(?:of\s+)?$/i.test(before)||/^\s*(?:prior|previous|earlier)\b/i.test(after);
    out.push({index:m.index!+(m[1]?m[1].length:0),end:m.index!+m[0].length,low:Math.min(low,high),high:Math.max(low,high),bound,prior});
  }
  return out;
}
// The period a clause speaks about, on the company's fiscal calendar as of the day it was published. Guidance for a fiscal year
// that has already ended is a mislabel (outlets called Microsoft's FY27 "FY26" and "2026"): it is read as the current year.
function period(clause:string,day:string,fyEnd:number,kind:Kind):Period|null{
  const curFy=fiscalYear(day,fyEnd),curQ=fiscalQuarter(day,fyEnd);
  let q:number|null=null;
  const qm=clause.match(/\bQ([1-4])\b/i)??clause.match(/\b(first|second|third|fourth)[-\s]+(?:fiscal[-\s]+)?quarter\b/i);
  if(qm)q=Number(qm[1])||QWORDS[qm[1].toLowerCase()];
  else if(/\b(?:current|this|next) quarter\b/i.test(clause))q=curQ;
  let y:number|null=null;
  const fm=clause.match(/\b(?:FY|fiscal(?:\s+year)?\s*)['’]?(\d{4}|\d{2})\b/i),ym=clause.match(/\b(20\d{2})\b/);
  if(fm)y=fm[1].length===2?2000+Number(fm[1]):Number(fm[1]);
  else if(ym)y=Number(ym[1]);
  else if(/\bnext (?:fiscal )?year\b/i.test(clause))y=curFy+1;
  // Guidance naming the quarter just reported, with no year, is about the year: "Q2" is the results' label ("Amazon Q2 net
  // sales jump 20%; capex to hit $220 billion").
  const reported=curQ===1?4:curQ-1;
  if(q&&kind==="guidance"&&y==null&&q===reported)return {kind:"year",fy:curFy};
  if(q){
    let fy=y??(kind==="actual"?(q<curQ?curFy:curFy-1):(q>=curQ?curFy:curFy+1));
    if(kind==="guidance"&&y!=null&&(fy<curFy||(fy===curFy&&q<curQ)))fy=q>=curQ?curFy:curFy+1;
    return {kind:"quarter",fy,q};
  }
  if(y==null){
    // A reported figure with no period is the quarter just reported.
    if(kind==="actual")return curQ===1?{kind:"quarter",fy:curFy-1,q:4}:{kind:"quarter",fy:curFy,q:curQ-1};
    return {kind:"year",fy:curFy};
  }
  if(kind==="guidance"&&y<curFy)return {kind:"year",fy:curFy,adjusted:true};
  return {kind:"year",fy:y};
}
const HAS_QUARTER=/\bQ[1-4]\b|\b(?:first|second|third|fourth)[-\s]+(?:fiscal[-\s]+)?quarter\b/i;
const HAS_PERIOD=/\bQ[1-4]\b|\b(?:first|second|third|fourth)[-\s]+(?:fiscal[-\s]+)?quarter\b|\b(?:current|this|next) quarter\b|\bFY\s*['’]?\d{2,4}\b|\bfiscal(?:\s+year)?\s*['’]?\d{2,4}\b|\b20\d{2}\b|\bnext (?:fiscal )?year\b/i;
// Clauses: split at commas, colons, dashes and "as", "but", "while", "and".
const clausesOf=(title:string)=>title.split(/\s*(?:[,;:]|\s[-–—]\s|\s(?:as|but|while|and)\s)\s*/i).map(c=>c.trim()).filter(Boolean);
const startsWithVerb=(clause:string)=>GUIDE.test(clause.split(/\s+/)[0]??"");

// The capex claims in one headline (usually none or one). published: the item's publication time (ISO).
export function parseClaims(title:string,published:string):Claim[]{
  // One company, or a headline that leads with one ("Oracle Backlog Swells Above Google, Microsoft: CEO Defends $95B Capex"),
  // whose clauses naming another company are then skipped.
  const named=companiesIn(title),lead=named.length>1?named.find(t=>ALIASES[t].test(title.split(/\s+/).slice(0,2).join(" "))):named[0];
  if(!lead||!CAPEX.test(title))return [];
  const others=named.filter(t=>t!==lead);
  const ticker=lead,fyEnd=fyEndOf(ticker),day=newYorkDay(new Date(published)),alias=ALIASES[ticker];
  const titleSaid=EXEC.test(title)||(SAYS.test(title)&&alias.test(title));
  const preview=PREVIEW.test(title)||(!titleSaid&&EXPECTED.test(title));
  const speaker=(()=>{const m=title.match(/\b(CFO|CEO|chief financial officer|finance chief)\s+(?!(?:Says|Said|Sees|Expects|Projects|Tells|Told|Warns|Flags|Signals|Cites)\b)([A-Z][a-z]+(?:\s+[A-Z][a-z'’-]+){1,2})/);
    if(m)return `${/^CEO$/i.test(m[1])?"CEO":"CFO"} ${m[2]}`;
    return /\b(?:CFO|chief financial officer|finance chief)\b/i.test(title)&&CFOS[ticker]?`CFO ${CFOS[ticker]}`:null;})();
  const out:Claim[]=[];let topic=false,subject=false;
  for(const clause of clausesOf(title)){
    // A clause is about capex when it says so, or continues a capex clause without changing the subject ("…, expects a
    // significant increase in 2027"). Its speaker is the company when the company (or "it") is the subject of the verb.
    const onCapex:boolean=CAPEX.test(clause)||(topic&&!OTHER_TOPIC.test(clause));
    // ("Microsoft's lower capex" is a noun phrase, not Microsoft speaking.)
    const companySubject=new RegExp(`(?:${alias.source}|\\bit\\b|\\bthe company\\b)\\s+(?:\\w+\\s+){0,2}?${GUIDE.source}`,"i").test(clause);
    const attributed=titleSaid||companySubject||(subject&&startsWithVerb(clause));
    subject=companySubject||alias.test(clause.split(/\s+/).slice(0,2).join(" "))||(subject&&startsWithVerb(clause));
    topic=onCapex;
    if(!onCapex||others.some(t=>ALIASES[t].test(clause)))continue;
    const all=amounts(clause),prior=all.find(a=>a.prior)?.low??null,cands=all.filter(a=>!a.prior);
    const keyAt=clause.search(CAPEX),value=cands.sort((a,b)=>keyAt<0?a.index-b.index:Math.abs(a.index-keyAt)-Math.abs(b.index-keyAt))[0]??null;
    let kind:Kind|null=preview?"estimate":GUIDE.test(clause)||(attributed&&(value||INCREASE.test(clause)))||(value&&FORWARD.test(clause))?"guidance":ACTUAL.test(clause)?"actual":null;
    if(!kind)continue;
    // The clause's own period, else a quarter the headline names ("in fiscal Q1 2027 as capex doubled to $39 billion") or a
    // year it is tagged with ("… [2026]"); a year inside another clause may be about something else ("Buybacks Hit $0 in 2026
    // as Capex Hits $51.4B").
    const tag=title.match(/[[(](20\d{2})[\])]\s*$/);
    const when=HAS_PERIOD.test(clause)?clause:kind==="actual"&&HAS_QUARTER.test(title)?title:tag?tag[1]:clause;
    let p=period(when,day,fyEnd,kind);if(!p)continue;
    // Guidance for a quarter that has already ended is the reported figure.
    if(kind==="guidance"&&p.kind==="quarter"&&!FORWARD.test(clause)&&(p.fy<fiscalYear(day,fyEnd)||(p.fy===fiscalYear(day,fyEnd)&&p.q!<fiscalQuarter(day,fyEnd)))){kind="actual";p=period(when,day,fyEnd,kind)!;}
    // No hyperscaler spends $120B in a quarter: a "quarter" that large is the year ("Capex Soars to $220 Billion").
    if(p.kind==="quarter"&&value&&value.high>120)p={kind:"year",fy:fiscalYear(day,fyEnd)};
    // A "reported" figure for a year not yet over is a projection.
    if(kind==="actual"&&p.kind==="year"&&p.fy>=fiscalYear(day,fyEnd))kind="guidance";
    const direction:Direction|null=kind!=="guidance"?null:value&&prior!=null?(value.low<prior?"cut":value.low>prior?"raised":"reaffirmed")
      :CUT.test(clause)?"cut":REAFFIRMED.test(clause)?"reaffirmed":INCREASE.test(clause)?"increase":RAISED.test(clause)?"raised"
      :DECREASE.test(clause)?"decrease":WEAK_INCREASE.test(clause)?"increase":null;
    if(!value&&(kind!=="guidance"||!direction))continue;
    const claim:Claim={ticker,kind,period:p,low:value?.low??null,high:value?.high??null,bound:value?.bound??null,prior,direction,attributed,speaker:attributed?speaker:null};
    // One claim per kind and period: the first with a value, else the first.
    const same=out.findIndex(c=>c.kind===kind&&periodKey(c.period)===periodKey(p));
    if(same<0)out.push(claim);else if(out[same].low==null&&claim.low!=null)out[same]=claim;
  }
  return out;
}
