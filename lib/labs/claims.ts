import type { Headline } from "./news";
import { LABS, type Claim, type LabId } from "./types";

// Reading revenue claims from headlines (pure). A headline can carry several dollar figures; each is read on its own clause
// (the headline split at commas, colons, dashes and joining words such as "as" and "and"), so "Anthropic hits $5B run rate as
// valuation reaches $183B" yields the run-rate and drops the valuation. A figure counts only when its clause names a metric
// (run-rate words, a past period of revenue, or a forecast), a lab is named before it, and nothing marks it as a valuation,
// funding, spending, loss, a partner's revenue or someone else's guess. Anything unclear is skipped rather than guessed.

const LAB_PATTERNS:[LabId,RegExp][]=[["anthropic",/\bAnthropic\b|\bClaude[- ]maker\b/gi],["openai",/\bOpenAI\b|\bChatGPT[- ](?:maker|owner|developer)\b/gi]];
// Companies often in the same headlines whose own figures must not be read as a lab's (Microsoft's revenue from OpenAI,
// Cursor's ARR next to Anthropic).
const OTHERS=/\b(?:Microsoft|Google|Alphabet|Amazon|AWS|Nvidia|Meta|Oracle|CoreWeave|Broadcom|SpaceX|SpaceXAI|xAI|Apple|Salesforce|Cursor|Anysphere|Perplexity|Mistral|Cohere|Scale AI|Harvey|Lovable|Replit|Windsurf|Cognition|Glean|Databricks|Snowflake|Legora|Sierra|ElevenLabs|DeepSeek|Moonshot|MiniMax|Zhipu|Snorkel|SoftBank|AMD|Intel|Retell|Uber)\b/;
const MONEY=/(?:US)?\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(trillion|billion|million|tn|bn|bln|bil|mn|mln|[tbm])\b/gi;
const UNIT:Record<string,number>={trillion:1e12,tn:1e12,t:1e12,billion:1e9,bn:1e9,bln:1e9,bil:1e9,b:1e9,million:1e6,mn:1e6,mln:1e6,m:1e6};
const SPLIT=/\s+[-–—|]\s+|[,;:.?!]\s+|\s+(?:as|while|amid|after|ahead of|despite|but|and|plus|with)\s+/gi;

const RUN_RATE=/\b(?:annuali[sz]ed|run[- ]?rate|ARR|annual recurring|annual pace|a year pace|revenue pace|on pace)\b/i;
const PRESENT=/\b(?:hits?|tops?|topped|reach(?:es|ed)?|surpass(?:es|ed)?|cross(?:es|ed)?|pass(?:es|ed)|exceed(?:s|ed)?|nears?|clears?|now)\b/i;
const FORECAST=/\b(?:expects?|expected|expecting|projects?|projected|projecting|projections?|forecasts?|forecasted|forecasting|targets?|targeting|aims?|aiming|goals?|plans?|planning|guidance|outlook|will|on track|set to|poised to|to (?:hit|reach|top|surpass|exceed|cross))\b/i;
const BY_YEAR=/\bby (?:the )?(?:end(?:\s+of\s+|-))?(?:year[- ]?end|(?:this|the) year|next year|(20\d\d))\b|\b(?:in|for) (20\d\d)\b|\bnext year\b|\bthis year\b/i;
const REVENUE=/\b(?:revenue|revenues|sales)\b/i;
const HALF=/\b(?:first[- ]half|half[- ]year|six[- ]months?|1H|H1)\b|\b(?:second[- ]half|2H|H2)\b/i;
const QUARTER=/\b(?:Q([1-4])|([1-4])Q|(first|second|third|fourth)[- ]quarter)\b|\bquarter(?:ly)?\b/i;
const LAST_YEAR=/\blast year\b|\bfull[- ]year\b|\b(?:in|for) (20\d\d)\b|\b(20\d\d) (?:revenue|sales)\b/i;
// Not revenue, or not the lab's own figure.
const EXCLUDE=/\b(?:valuations?|valued|value|worth|post-money|pre-money|fund(?:s|ing|raise|raising)?|rais(?:e|es|ed|ing)|round|invest(?:s|ed|ing|ment|ments)?|tender|shares?|stocks?|stake|compute|computing|spend(?:s|ing)?|spent|commit(?:s|ted|ment|ments)?|deals?|contracts?|cloud|chips?|GPUs?|TPUs?|capex|infrastructure|data ?cent(?:er|re)s?|bills?|leases?|loss(?:es)?|lost|burn|cash|debt|bonds?|loans?|credit|markets?|TAM|hole|liabilit(?:y|ies)|costs?|pric(?:e|es|ing)|salar(?:y|ies)|pay|acquir\w*|acquisitions?|buy(?:s|ing)?|purchases?|fines?|settlement|lawsuit|damages|penalt(?:y|ies)|budget|ads? sales)\b/i;
// A product's or segment's figure rather than the company's (ChatGPT revenue, Claude Code's run-rate, API sales).
const PRODUCT=/\b(?:ChatGPT|Claude Code|Codex|Claude|API|Sora|Cowork|enterprise|consumer|subscriptions?|subscribers?|segment|unit|division|ads?|advertising)\b/i;
// A change or a gap rather than a level ("$20 billion lower than reported", "up $3B", "$2.7B in additional revenue").
const DELTA_AFTER=/^\s*(?:in\s+)?(?:less|lower|more|higher|fewer|smaller|bigger|larger|below|above|short|shy|additional|extra|incremental|increase|decrease|drop|jump|gap)\b/i;
// …or a figure it is compared with ("cut to $50B from $68B", "falls short of $70B", "the previously reported $68B").
const DELTA_BEFORE=/\b(?:up|down|by|added|adds|gained|cut|cuts|trimmed|lowered|boosted|came up|fell|rose|another|extra|from|short of|shy of|miss(?:es|ed)?|vs\.?|versus|compared (?:with|to)|(?:previous(?:ly)?|prior|earlier|original(?:ly)?)(?:\s+\w+)?|than (?:the )?(?:\w+ )?(?:reported|expected|estimated|forecast|projected|thought|signall?ed|indicated)(?: figure(?: of)?)?)\s*$/i;
// Possessives that are not another company ("Here's", "What's", "Today's").
const NOT_OWNER=/^(?:Anthropic|OpenAI|Here|It|That|What|There|Who|Where|How|Today|World|America|Year|Week|Month|Company|Industry|Startup|Firm|Lab|AI)$/;
// Someone else's guess (an analyst, an investor), always dropped; and hedged wording, dropped unless the company says it.
const THIRD_PARTY=/\b(?:analysts? (?:say|says|see|sees|think|thinks|expect|expects|estimate|estimates)|investors? (?:say|says|see|sees|think|thinks|bet|bets|expect|expects)|bull case|bear case)\b/i;
const ESTIMATE=/\b(?:estimates?|estimated|predicts?|predicted)\b/i;
const SPECULATION=/\b(?:could|might|possible|possibly|potential(?:ly)?|in view|needs?|would need)\b/i;

// Who a headline says the figure came from.
const OUTLETS:[string,RegExp][]=[["The Information",/\bThe Information\b/],["Bloomberg",/\bBloomberg\b/],["Reuters",/\bReuters\b/],["CNBC",/\bCNBC\b/],
  ["Financial Times",/\bFinancial Times\b|\bFT\b/],["The Wall Street Journal",/\bWall Street Journal\b|\bWSJ\b/],["The New York Times",/\bNew York Times\b|\bNYT\b/],
  ["Axios",/\bAxios\b/],["TechCrunch",/\bTechCrunch\b/],["Business Insider",/\bBusiness Insider\b/],["Fortune",/\bFortune\b/],["Semafor",/\bSemafor\b/]];
// Newsrooms whose headlines count as their own origin. Headlines elsewhere (aggregators, syndication, blogs, market sites)
// and "reportedly" headlines that name no source count together as one origin, SECONDARY, and only when no newsroom or company
// statement is behind the figure: they mostly repeat a report already counted.
export const SECONDARY="(secondary coverage)";
const NEWSROOMS=new Set(["The Information","Bloomberg","Reuters","CNBC","Financial Times","The Wall Street Journal","The New York Times","Axios",
  "TechCrunch","Business Insider","Fortune","Semafor","The Verge","Wired","Forbes","Associated Press","The Guardian","The Washington Post","Barron's",
  "MarketWatch","Los Angeles Times","Puck","Nikkei Asia","The Economist","CNN","BBC","NBC News","CBS News","Sherwood News"]);
export const isNewsroom=(outlet:string)=>NEWSROOMS.has(canonicalOutlet(outlet));
const CITES=/\b(?:according to|per|citing|cites|via|reported by|reports?|says|said|by)\b/i;
const COMPANY=/\b(?:Altman|Amodei|Friar|Krishna Rao|Brockman|Fidji Simo|CEO|CFO|chief executive|chief financial officer|spokesperson|S-1|prospectus|IPO filing|files|filing|filed|blog)\b|\b(?:OpenAI|Anthropic)\s+(?:says|said|confirms|confirmed|reports|reported|announces|announced|discloses|disclosed|reveals|revealed|tells Reuters)\b/i;
const INTERNAL=/\b(?:tells?|told) (?:staff|employees|investors|shareholders)\b|\bmemo\b|\binternal\b|\bdocuments?\b|\bpeople familiar\b|\bsources\b/i;
const UNNAMED=/\breportedly\b|\b(?:a|new|the|per|according to a) report\b|\breports? (?:say|says|show|shows|find|finds)\b|\breport:|[:\-–—]\s*reports?$/i;

// The outlet a headline cites ("…, The Information reports", "according to Bloomberg", "… By Reuters"), if any.
export function citedOutlet(title:string,outlet:string):string|null{
  for(const [name,re] of OUTLETS){
    const m=title.match(re);if(!m||name===canonicalOutlet(outlet))continue;
    const around=title.slice(Math.max(0,m.index!-16),m.index!+m[0].length+12);
    if(CITES.test(around)||/[:\-–—(]\s*$/.test(title.slice(0,m.index!))&&title.slice(m.index!+m[0].length).trim().replace(/\)$/,"")==="")return name;
  }
  return null;
}
// Outlet names as the seed file writes them ("Reuters" for "Reuters.com", "Bloomberg" for "Bloomberg.com").
export const canonicalOutlet=(outlet:string)=>{for(const [name,re] of OUTLETS)if(re.test(outlet))return name;return outlet.replace(/\.com$/i,"").trim();};
// A headline's wording, for spotting the same story under several outlets.
export const normalTitle=(title:string)=>title.toLowerCase().replace(/[’']/g,"'").replace(/\s+by reuters$/i,"").replace(/[^a-z0-9$.%]+/g," ").trim();

const endOfMonth=(y:number,m:number)=>new Date(Date.UTC(y,m,0)).toISOString().slice(0,10); // m: 1–12
const QUARTER_END=["03-31","06-30","09-30","12-31"];
const MONTHS=["january","february","march","april","may","june","july","august","september","october","november","december"];
// A short stable hash (FNV-1a), for ids and the seed version.
export function hash(s:string){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193);}return (h>>>0).toString(16).padStart(8,"0");}

type Reading={metric:Claim["metric"];asOf:string;asOfText:string;period:string|null;projects:Claim["projects"]};
// What a clause says a figure is, and the day it refers to, relative to the day the headline was published.
// headline: the whole headline, where a forecast's year may sit in another clause ("$70B in revenue, $17B in cash flow in 2028").
export function readMetric(clause:string,published:string,headline=clause):Reading|null{
  const day=published.slice(0,10),year=Number(day.slice(0,4)),month=Number(day.slice(5,7));
  // A year named in the clause: "by 2027", "in 2025", or a bare "H1 2026".
  const yearMatch=clause.match(BY_YEAR),bare=Number(clause.match(/\b(20\d\d)\b/)?.[1]??0)||null;
  const elsewhere=Number(headline.match(/\b(?:in|by|for) (20\d\d)\b/i)?.[1]??0)||null;
  const relative=/\b(?:this|next) year\b|\byear[- ]?end\b/i.test(clause);
  const named=Number(yearMatch?.[1]??yearMatch?.[2]??0)||bare||(!relative&&elsewhere&&elsewhere>year&&FORECAST.test(clause)?elsewhere:null);
  const futureYear=/next year/i.test(clause)?year+1:named;
  const isForecast=FORECAST.test(clause.replace(/\b(?:is|are|was|were) said to\b/gi,""))||/\bby (?:the )?(?:end(?:\s+of\s+|-))?(?:year[- ]?end|(?:this|the) year|next year)\b/i.test(clause)||(futureYear!==null&&futureYear>year);
  if(isForecast){
    // "$70 billion in revenue by year-end" is a level reached by a date (a run-rate); "in 2026" a year's revenue.
    const target=futureYear??year,runRate=RUN_RATE.test(clause)||/\bby (?:the )?(?:end(?:\s+of\b|-)|year[- ]?end)/i.test(clause);
    if(!runRate&&!REVENUE.test(clause))return null;
    const text=yearMatch?.[0]?.toLowerCase()??(named?`in ${named}`:"this year");
    return {metric:"projection",asOf:`${target}-12-31`,asOfText:text,period:runRate?null:String(target),projects:runRate?"run-rate":"revenue"};
  }
  if(RUN_RATE.test(clause)||(/\bannual (?:revenue|sales)\b/i.test(clause)&&PRESENT.test(clause)&&!named)){
    if(/\b(?:end of )?last month\b/i.test(clause)){const d=new Date(Date.UTC(year,month-1,0));return {metric:"run-rate",asOf:d.toISOString().slice(0,10),asOfText:"last month",period:null,projects:null};}
    // A past year ("crosses $20 billion in 2025", "at the end of 2025", "end of last year"): that year's last day.
    const past=/\b(?:end of|in|at year[- ]end) last year\b/i.test(clause)?year-1:named&&named<year?named:null;
    if(past)return {metric:"run-rate",asOf:`${past}-12-31`,asOfText:named===past?`${past}`:"last year",period:null,projects:null};
    // A month ("in August", "September annualized revenue"; "May" only after in/of/for, as it is also a verb): its last day.
    const inMonth=clause.match(new RegExp(`\\b(?:(?:in|of|for) (may)|(${MONTHS.filter(m=>m!=="may").join("|")}))\\b`,"i"));
    if(inMonth){const name=(inMonth[1]??inMonth[2]).toLowerCase(),m=MONTHS.indexOf(name)+1,y=m>month?year-1:year;return {metric:"run-rate",asOf:m===month?day:endOfMonth(y,m),asOfText:name[0].toUpperCase()+name.slice(1),period:null,projects:null};}
    return {metric:"run-rate",asOf:day,asOfText:/\bthis month\b/i.test(clause)?"this month":"now",period:null,projects:null};
  }
  if(!REVENUE.test(clause)&&!/\$[\d.,]+\s*\w*\s+(?:quarter|half)\b/i.test(clause))return null;
  const half=clause.match(HALF);
  if(half){
    const second=/second|2H|H2/i.test(half[0]),y=named??(second||month<7?year-1:year);
    return {metric:"revenue",asOf:`${y}-${second?"12-31":"06-30"}`,asOfText:half[0].toLowerCase(),period:`${y}-${second?"H2":"H1"}`,projects:null};
  }
  const quarter=clause.match(QUARTER);
  if(quarter){
    const n=Number(quarter[1]??quarter[2]??0)||(quarter[3]?["first","second","third","fourth"].indexOf(quarter[3].toLowerCase())+1:Math.floor((month-1)/3)||4);
    const y=named??(`${year}-${QUARTER_END[n-1]}`<day?year:year-1);
    return {metric:"revenue",asOf:`${y}-${QUARTER_END[n-1]}`,asOfText:quarter[0].toLowerCase(),period:`${y}-Q${n}`,projects:null};
  }
  const full=clause.match(LAST_YEAR)??(elsewhere&&elsewhere<year?headline.match(/\b(?:in|for) (20\d\d)\b/i):null);
  if(full){
    const y=Number(full[1]??full[2]??0)||year-1;
    if(y>=year)return null;
    return {metric:"revenue",asOf:`${y}-12-31`,asOfText:full[0].toLowerCase(),period:String(y),projects:null};
  }
  return null;
}

// Every claim a headline makes (usually none or one).
export function parseHeadline(h:Headline,seenAt:string):Claim[]{
  const title=h.title.replace(/[’‘]/g,"'").replace(/\s+/g," ").trim(),outlet=canonicalOutlet(h.outlet);
  const mentions=LAB_PATTERNS.flatMap(([lab,re])=>[...title.matchAll(re)].map(m=>({lab,at:m.index!,end:m.index!+m[0].length})));
  if(!mentions.length)return [];
  // Clause boundaries: the figure's clause runs between the separators around it.
  const cuts=[0,...[...title.matchAll(SPLIT)].flatMap(m=>[m.index!,m.index!+m[0].length]),title.length];
  const company=COMPANY.test(title)&&!INTERNAL.test(title),cited=citedOutlet(title,outlet),unnamed=!cited&&UNNAMED.test(title);
  const attribution:Claim["attribution"]=company?"company":"report";
  const claims:Claim[]=[],amounts=[...title.matchAll(MONEY)].map(m=>({m,at:m.index!,stop:m.index!+m[0].length}));
  const clauseOf=(at:number)=>{for(let i=0;i<cuts.length;i+=2)if(cuts[i]<=at&&at<cuts[i+1])return [cuts[i],cuts[i+1]];return [0,title.length];};
  const words=(s:string,n:number)=>s.trim().split(" ").filter(Boolean).slice(0,n).join(" ");
  amounts.forEach(({m,at,stop},i)=>{
    const value=Number(m[1].replace(/,/g,""))*UNIT[m[2].toLowerCase()],[start,end]=clauseOf(at);
    const prev=amounts[i-1]&&clauseOf(amounts[i-1].at)[0]===start?amounts[i-1]:null,next=amounts[i+1]&&amounts[i+1].at<end?amounts[i+1]:null;
    // A figure's text runs from the clause start to the next figure (or the clause end). Its governing words are the three
    // words after it and the words before it, less the previous figure's own three ("$21B operating loss on $13B revenue":
    // "loss" is the $21B's); the words right before it (lead) say whether it is a comparison or a qualifier.
    const to=next?next.at:end,text=title.slice(start,to),lead=title.slice(prev?prev.stop:start,at);
    const before=prev?lead.trim().split(" ").filter(Boolean).slice(words(lead,3).split(" ").filter(Boolean).length).join(" "):lead;
    const govern=`${before} ${m[0]} ${words(title.slice(stop,to),3)}`;
    const own=govern.replace(/\b(?:Anthropic|OpenAI)'s\b|\bChatGPT[- ](?:maker|owner|developer)\b|\bClaude[- ]maker\b/gi,"");
    if(EXCLUDE.test(govern)||PRODUCT.test(own)||/\bfrom (?:OpenAI|Anthropic)\b/i.test(text))return;
    if(DELTA_AFTER.test(title.slice(stop,to))||DELTA_BEFORE.test(lead))return;
    if(THIRD_PARTY.test(title)||ESTIMATE.test(govern)||SPECULATION.test(text)&&!company)return;
    const owner=[...mentions].filter(x=>x.end<=at).sort((a,b)=>b.at-a.at)[0];
    // The lab must be the subject, not an object ("AmEx ties Resy to OpenAI as Q3 revenue hits $20.1B").
    if(!owner||/\b(?:to|with|from|for|on|into|at|against|than|like|versus|vs\.?)\s+$/i.test(title.slice(0,owner.at)))return;
    // Someone else's figure: another company between the lab and the figure, or another name's possessive before it.
    if(OTHERS.test(title.slice(owner.end,at))||[...before.matchAll(/\b([A-Z][\w.&-]*)'s\b/g)].some(p=>!NOT_OWNER.test(p[1])))return;
    const reading=readMetric(text,h.published,title);
    if(!reading)return;
    const near=lead.slice(-40).toLowerCase();
    const qualifier=/(?:more than|over|above|tops?|topped|surpass\w*|exceed\w*|pass\w*|cross\w*|beyond|north of|past)\s*$/.test(near)?"over"
      :/(?:nearly|almost|near(?:s|ing|ed)?|approaching|close to|just under|under|below)\s*$/.test(near)?"under":/(?:about|around|roughly|approximately|~|some)\s*$/.test(near)?"about":null;
    const origin=company?LABS[owner.lab].name:cited??(unnamed||!isNewsroom(outlet)?SECONDARY:outlet);
    claims.push({id:hash(`${h.url}|${reading.metric}|${value}`),lab:owner.lab,metric:reading.metric,value,qualifier,asOf:reading.asOf,asOfText:reading.asOfText,
      period:reading.period,projects:reading.projects,attribution,origin,outlet,title,url:h.url,published:h.published,seenAt});
  });
  return claims;
}
