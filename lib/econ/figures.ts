import type { BlsSeries } from "../bls";
import { monthsBack } from "../series";
import { newYorkTime } from "../schedule";
import { CATALOG, monthIndex } from "./catalog";
import { clock, decode, MONTH_SHORT, pad, plain, shortPeriod, signedText, toNumber, verb } from "./text";
import type { Figure, FigureSource, Release } from "./types";

// Each release's headline figures, from the publisher's own data (pure parsers; lib/econ/service.ts downloads):
// - BLS Public Data API: the jobs report, CPI, PPI, JOLTS and import prices, computed from the published indexes and levels the
//   way BLS does (monthly changes from seasonally adjusted series, 12-month changes from unadjusted ones);
// - the Census Bureau's Economic Briefing Room feed: each indicator's latest release, its sentence and its % changes;
// - BEA's news release feed: GDP's growth rate and personal income and spending, with the PCE price index from the release page;
// - EIA's Weekly Petroleum Status Report table 1: commercial crude, gasoline and distillate inventories;
// - the Fed's monetary policy press releases: the FOMC statement's decision on the target range and the vote.
// Consensus forecasts are left out everywhere: no free, reliable source publishes them.
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const monthWord=(period:string)=>MONTHS[Number(period.slice(5,7))-1];
const round1=(n:number)=>Math.round(n*10+Number.EPSILON*Math.sign(n))/10;
const release=(source:FigureSource,key:string,period:string,url:string,figures:Figure[],read:string,seenAt:string,at:string|null=null):Release=>
  ({id:`${key}:${period}`,key,period,at,seenAt,source,url,figures,read,initial:false});
const fig=(label:string,value:string,prior:string|null=null,priorLabel:string|null=null):Figure=>({label,value,prior,priorLabel});

// BLS: the series behind each release (seasonally adjusted unless noted).
export const BLS_ECON={payrolls:"CES0000000001",unemployment:"LNS14000000",earnings:"CES0500000003",cpi:"CUSR0000SA0",core:"CUSR0000SA0L1E",
  cpiNsa:"CUUR0000SA0",coreNsa:"CUUR0000SA0L1E",ppi:"WPSFD4",ppiCore:"WPSFD49104",ppiNsa:"WPUFD4",openings:"JTS000000000000000JOL",imports:"EIUIR"} as const;
export const BLS_ECON_IDS:string[]=Object.values(BLS_ECON);
const valueAt=(s:BlsSeries|undefined,month:string)=>{if(!s)return null;const i=s.dates.indexOf(`${month}-01`);return i<0?null:s.values[i];};
const change=(s:BlsSeries|undefined,month:string,back:number)=>{
  const a=valueAt(s,month),b=valueAt(s,monthsBack(`${month}-01`,back).slice(0,7));
  return a==null||b==null||b===0?null:round1((a/b-1)*100);
};
const latestMonth=(s:BlsSeries|undefined)=>s?.dates.at(-1)?.slice(0,7)??null;
const prev=(month:string)=>monthsBack(`${month}-01`,1).slice(0,7);
// "+0.3% m/m, 2.9% y/y" from whichever parts exist.
const mmYy=(mm:number|null,yy:number|null)=>[mm!=null?`${signedText(mm)} m/m`:"",yy!=null?`${yy.toFixed(1)}% y/y`:""].filter(Boolean).join(", ");
const countText=(thousands:number)=>Math.round(Math.abs(thousands)*1000).toLocaleString("en-US");
const millions=(thousands:number)=>`${(thousands/1000).toFixed(2)}M`;

export function blsReleases(series:Record<string,BlsSeries>,seenAt:string):Release[]{
  const S=(k:keyof typeof BLS_ECON)=>series[BLS_ECON[k]],out:Release[]=[];
  // The jobs report: the month's payroll change and the month before's (as now revised), the unemployment rate, hourly earnings.
  const jm=latestMonth(S("payrolls"));
  if(jm){
    const lvl=(m:string)=>valueAt(S("payrolls"),m),p=prev(jm),pp=prev(p);
    const ch=lvl(jm)!=null&&lvl(p)!=null?lvl(jm)!-lvl(p)!:null,pch=lvl(p)!=null&&lvl(pp)!=null?lvl(p)!-lvl(pp)!:null;
    const u=valueAt(S("unemployment"),jm),pu=valueAt(S("unemployment"),p);
    const e=change(S("earnings"),jm,1),pe=change(S("earnings"),p,1),ey=change(S("earnings"),jm,12);
    if(ch!=null){
      const figures=[fig("Payrolls",`${ch>=0?"+":"−"}${Math.abs(Math.round(ch))}k`,pch!=null?`${pch>=0?"+":"−"}${Math.abs(Math.round(pch))}k`:null,shortPeriod(p)),
        ...(u!=null?[fig("Unemployment rate",`${u.toFixed(1)}%`,pu!=null?`${pu.toFixed(1)}%`:null,shortPeriod(p))]:[]),
        ...(e!=null?[fig("Hourly earnings",mmYy(e,ey),pe!=null?mmYy(pe,null):null,shortPeriod(p))]:[])];
      const rate=u==null?"":pu==null||u===pu?`; the unemployment rate was ${u.toFixed(1)}%`:`; the unemployment rate ${u>pu?"rose":"fell"} to ${u.toFixed(1)}% from ${pu.toFixed(1)}%`;
      const pay=Math.round(ch)===0?`Payrolls were little changed in ${monthWord(jm)}`:`Payrolls ${ch>0?"rose":"fell"} ${countText(ch)} in ${monthWord(jm)}`;
      out.push(release("bls","jobs",jm,CATALOG.jobs.url??"https://www.bls.gov/news.release/empsit.toc.htm",figures,
        `${pay}${rate}${e!=null?`, and average hourly earnings ${verb(e)} ${e===0?"":`${Math.abs(e).toFixed(1)}%`}`.trimEnd():""}.`,seenAt));
    }
  }
  // CPI: monthly changes (seasonally adjusted) and 12-month changes (unadjusted), all items and core.
  const cm=latestMonth(S("cpi"));
  if(cm){
    const a=change(S("cpi"),cm,1),c=change(S("core"),cm,1),ay=change(S("cpiNsa"),cm,12),cy=change(S("coreNsa"),cm,12),p=prev(cm);
    if(a!=null){
      out.push(release("bls","cpi",cm,"https://www.bls.gov/news.release/cpi.toc.htm",[
        fig("All items",mmYy(a,ay),mmYy(change(S("cpi"),p,1),change(S("cpiNsa"),p,12))||null,shortPeriod(p)),
        ...(c!=null?[fig("Core (ex food, energy)",mmYy(c,cy),mmYy(change(S("core"),p,1),change(S("coreNsa"),p,12))||null,shortPeriod(p))]:[]),
      ],`Consumer prices ${verb(a)}${a===0?"":` ${Math.abs(a).toFixed(1)}%`} in ${monthWord(cm)}${c!=null?` (core ${signedText(c)})`:""}${ay!=null?`; over 12 months they ${ay>=0?"rose":"fell"} ${Math.abs(ay).toFixed(1)}%${cy!=null?` (core ${cy.toFixed(1)}%)`:""}`:""}.`,seenAt));
    }
  }
  // PPI: final demand and final demand less foods and energy.
  const pm=latestMonth(S("ppi"));
  if(pm){
    const a=change(S("ppi"),pm,1),c=change(S("ppiCore"),pm,1),ay=change(S("ppiNsa"),pm,12),p=prev(pm);
    if(a!=null){
      out.push(release("bls","ppi",pm,"https://www.bls.gov/news.release/ppi.toc.htm",[
        fig("Final demand",mmYy(a,ay),mmYy(change(S("ppi"),p,1),change(S("ppiNsa"),p,12))||null,shortPeriod(p)),
        ...(c!=null?[fig("Less foods and energy",mmYy(c,null),mmYy(change(S("ppiCore"),p,1),null)||null,shortPeriod(p))]:[]),
      ],`Producer prices for final demand ${verb(a)}${a===0?"":` ${Math.abs(a).toFixed(1)}%`} in ${monthWord(pm)}${c!=null?` (${signedText(c)} less foods and energy)`:""}${ay!=null?`; over 12 months they ${ay>=0?"rose":"fell"} ${Math.abs(ay).toFixed(1)}%`:""}.`,seenAt));
    }
  }
  // JOLTS: job openings (thousands).
  const om=latestMonth(S("openings"));
  if(om){
    const o=valueAt(S("openings"),om)!,p=prev(om),po=valueAt(S("openings"),p);
    out.push(release("bls","jolts",om,"https://www.bls.gov/news.release/jolts.toc.htm",[fig("Job openings",millions(o),po!=null?millions(po):null,shortPeriod(p))],
      po==null?`Job openings were ${(o/1000).toFixed(1)} million in ${monthWord(om)}.`
        :`Job openings ${verb(o-po,0,["rose","fell","were unchanged"])} ${o===po?"at":"to"} ${(o/1000).toFixed(1)} million in ${monthWord(om)}${o===po?"":` from ${(po/1000).toFixed(1)} million in ${monthWord(p)}`}.`,seenAt));
  }
  // Import prices (all imports, not seasonally adjusted).
  const im=latestMonth(S("imports"));
  if(im){
    const a=change(S("imports"),im,1),ay=change(S("imports"),im,12),p=prev(im);
    if(a!=null)out.push(release("bls","import-prices",im,"https://www.bls.gov/news.release/ximpim.toc.htm",[fig("Import prices",mmYy(a,ay),mmYy(change(S("imports"),p,1),null)||null,shortPeriod(p))],
      `Import prices ${verb(a)}${a===0?"":` ${Math.abs(a).toFixed(1)}%`} in ${monthWord(im)}${ay!=null?`; over 12 months they ${ay>=0?"rose":"fell"} ${Math.abs(ay).toFixed(1)}%`:""}.`,seenAt));
  }
  return out;
}

// RSS items: <item>…</item> with title, link, guid, pubDate and description (CDATA or escaped).
type Item={title:string;link:string;guid:string;pubDate:string;description:string};
export function rssItems(xml:string):Item[]{
  const tag=(s:string,name:string)=>{const m=new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(s);return m?m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/,"$1").trim():"";};
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([s])=>({title:decode(tag(s,"title")),link:decode(tag(s,"link")),guid:decode(tag(s,"guid")),pubDate:tag(s,"pubDate"),description:tag(s,"description")}));
}
const isoAt=(pubDate:string)=>{const t=Date.parse(pubDate.replace(/\s+(EDT|EST)$/,(_,z:string)=>z==="EDT"?" -0400":" -0500"));return Number.isFinite(t)?new Date(t).toISOString():null;};
// "September 2026" → "2026-09"; "3rd Qtr 2026" or "3rd Quarter 2026" → "2026-Q3".
function periodOf(label:string):string|null{
  const q=/(\d)(?:st|nd|rd|th)\s+(?:Qtr|Quarter)[a-z]*\.?\s+(\d{4})/i.exec(label);if(q)return `${q[2]}-Q${q[1]}`;
  const m=/([A-Za-z]+)\s+(\d{4})/.exec(label),mi=m?monthIndex(m[1]):-1;
  return m&&mi>=0?`${m[2]}-${pad(mi+1)}`:null;
}
// Census figures read as "1,221,000" → "1.22M", "676,000" → "676k".
const units=(n:number)=>n>=1e6?`${(n/1e6).toFixed(2)}M`:`${Math.round(n/1000)}k`;
const billions=(s:string)=>`$${toNumber(s)?.toFixed(1)}B`;

// The Census Bureau's Economic Briefing Room (one item per indicator, its latest release): the agency's own sentence, then
// "September 2026: +1.8° % Change" and the month before ("(r)": revised). * marks a change Census cannot tell from zero (its 90%
// interval includes zero); ° that significance does not apply.
export const CENSUS_FEED="https://www.census.gov/economic-indicators/indicator.xml";
const CENSUS_KEYS:Record<string,string>={intl_trade:"trade",adv_intl_trade:"adv-trade",retail_sales:"retail",durable_goods:"durables",mfg_orders:"factory",
  construction_value:"construction",housing_starts:"starts",home_sales:"new-homes",business_sales:"inventories",wholesale:"wholesale"};
const CENSUS_LABEL:Record<string,string>={retail:"Sales",durables:"New orders",factory:"New orders",construction:"Spending",starts:"Starts",
  "new-homes":"Sales",inventories:"Inventories",wholesale:"Inventories"};
export function parseCensusRss(xml:string,seenAt:string):Release[]{
  const out:Release[]=[];
  for(const it of rssItems(xml)){
    const key=CENSUS_KEYS[it.guid];if(!key)continue;
    const html=decode(it.description),[sentenceHtml]=html.split(/<p>/i);
    const lines=[...html.matchAll(/<br\s*\/?>\s*([^<:]+?)(\s*\(r\))?:\s*([+\-−]?[\d.,]+)\s*([*°])?\s*([^<]*)/gi)]
      .map(m=>({label:m[1].trim(),revised:!!m[2],value:toNumber(m[3]),mark:m[4]??"",unit:m[5].trim()}));
    const period=lines[0]?periodOf(lines[0].label):null;
    if(!period)continue;
    const [cur,before]=lines,priorP=before?periodOf(before.label):null,priorLabel=priorP?`${shortPeriod(priorP)}${before.revised?", revised":""}`:null;
    const sentence=plain(sentenceHtml).replace(/\s*\(\s*\+\/-[^)]*\)\*?/g,"").replace(/\s+([.,])/g,"$1");
    const figures:Figure[]=[];
    const gap=/(deficit|surplus)[^$]*?\$([\d,.]+) billion in [A-Za-z]+ from \$([\d,.]+) billion/i.exec(sentence);
    if((key==="trade"||key==="adv-trade")&&gap)figures.push(fig(`${key==="trade"?"Goods and services":"Goods"} ${gap[1].toLowerCase()}`,billions(gap[2]),billions(gap[3]),priorLabel));
    if(CENSUS_LABEL[key]&&cur?.value!=null)figures.push(fig(`${CENSUS_LABEL[key]}, m/m`,`${signedText(cur.value)}${cur.mark==="*"?"*":""}`,
      before?.value!=null?`${signedText(before.value)}${before.mark==="*"?"*":""}`:null,priorLabel));
    const rate=/annual rate of ([\d,]+)/i.exec(sentence),was=/estimate of ([\d,]+)/i.exec(sentence);
    if((key==="starts"||key==="new-homes")&&rate)figures.push(fig("Annual rate",units(toNumber(rate[1])!),was?units(toNumber(was[1])!):null,priorLabel));
    const level=/\$([\d,.]+) billion/.exec(sentence);
    if(key==="retail"&&level)figures.push(fig("Level",billions(level[1])));
    const first=(sentence.match(/^.*?[.!?](?=\s+[A-Z]|$)/)?.[0]??sentence).trim();
    out.push(release("census",key,period,it.link||CENSUS_FEED,figures,
      `${first}${cur?.mark==="*"?" Census cannot tell the monthly change from zero (its 90% interval includes zero).":""}`,seenAt,isoAt(it.pubDate)));
  }
  return out;
}

// BEA's news release feed: GDP (advance, second and third estimates) and Personal Income and Outlays. Trade comes from Census.
export const BEA_FEED="https://apps.bea.gov/rss/rss.xml";
const ORD:Record<string,string>={first:"Q1",second:"Q2",third:"Q3",fourth:"Q4"};
const grew=(v:number)=>v>=0?`grew at a ${v.toFixed(1)}% annual rate`:`shrank at a ${Math.abs(v).toFixed(1)}% annual rate`;
// pages: the Personal Income releases whose page carries the PCE price index (read by parseBeaIncomePage).
export function parseBeaRss(xml:string,seenAt:string):{releases:Release[];pages:{id:string;url:string}[]}{
  const releases:Release[]=[],pages:{id:string;url:string}[]=[];
  for(const it of rssItems(xml)){
    const text=plain(decode(it.description)),at=isoAt(it.pubDate),url=it.link||"https://www.bea.gov/news/current-releases";
    const g=/^GDP \((Advance|Second|Third) Estimate\)[^,]*,\s*(\d)(?:st|nd|rd|th) Quarter(?: and Year)? (\d{4})/i.exec(it.title);
    if(g){
      const key=`gdp-${{advance:1,second:2,third:3}[g[1].toLowerCase() as "advance"|"second"|"third"]}`,period=`${g[3]}-Q${g[2]}`;
      const now=/real (?:GDP|gross domestic product \(GDP\)) (increased|decreased) at an annual rate of ([\d.]+) percent/i.exec(text);
      if(!now)continue;
      const v=(now[1].toLowerCase()==="increased"?1:-1)*Number(now[2]);
      const est=/In the (advance|second) estimate[^.]*?(increase|decrease) in real GDP was ([\d.]+) percent/i.exec(text);
      const q=/In the (first|second|third|fourth) quarter,? real GDP (increased|decreased) ([\d.]+) percent/i.exec(text);
      const prior=est?{v:(est[2].toLowerCase()==="increase"?1:-1)*Number(est[3]),label:`${est[1].toLowerCase()} est.`}
        :q?{v:(q[2].toLowerCase()==="increased"?1:-1)*Number(q[3]),label:ORD[q[1].toLowerCase()]}:null;
      releases.push(release("bea",key,period,url,[fig("Real GDP, annual rate",signedText(v),prior?signedText(prior.v):null,prior?.label??null)],
        `Real GDP ${grew(v)} in Q${g[2]} ${g[3]} (${g[1].toLowerCase()} estimate)${prior?`; the ${est?`${prior.label.replace(" est.","")} estimate was`:`rate in ${prior.label} was`} ${prior.v.toFixed(1)}%`:""}.`,seenAt,at));
      continue;
    }
    const p=/^Personal Income and Outlays,\s*([A-Za-z]+ \d{4})/i.exec(it.title),period=p?periodOf(p[1]):null;
    if(period){
      const inc=/Personal income (increased|decreased) \$[\d.,]+ billion \(([\d.]+) percent/i.exec(text);
      const pce=/personal consumption expenditures \(PCE\) (increased|decreased) \$[\d.,]+ billion \(([\d.]+) percent/i.exec(text);
      const sv=(m:RegExpExecArray|null)=>m?(m[1].toLowerCase()==="increased"?1:-1)*Number(m[2]):null,iv=sv(inc),cv=sv(pce);
      const figures=[...(cv!=null?[fig("Consumer spending",`${signedText(cv)} m/m`)]:[]),...(iv!=null?[fig("Personal income",`${signedText(iv)} m/m`)]:[])];
      if(!figures.length)continue;
      releases.push(release("bea","pce",period,url,figures,
        `${cv!=null?`Consumer spending ${verb(cv)} ${Math.abs(cv).toFixed(1)}%`:""}${cv!=null&&iv!=null?" and ":""}${iv!=null?`personal income ${verb(iv)} ${Math.abs(iv).toFixed(1)}%`:""} in ${monthWord(period)}.`.replace(/^./,c=>c.toUpperCase()),seenAt,at));
      pages.push({id:`pce:${period}`,url});
    }
  }
  return {releases,pages};
}
// The Personal Income release page: its table of percent changes (the month before, the month) and the 12-month PCE price changes.
export function parseBeaIncomePage(html:string,period:string):{figures:Figure[];read:string}|null{
  const rows=[...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r=>[...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(c=>plain(c[1])));
  const head=rows.find(r=>r.length>=3&&monthIndex(r[r.length-1])>=0&&monthIndex(r[r.length-2])>=0);
  const row=(name:string)=>{const r=rows.find(x=>x[0]?.toLowerCase()===name.toLowerCase());return r&&r.length>=3?{prev:toNumber(r[r.length-2]),cur:toNumber(r[r.length-1])}:null;};
  const price=row("PCE price index"),core=row("PCE price index excluding food and energy"),spend=row("Current-dollar PCE"),income=row("Current-dollar personal income");
  if(!price||price.cur==null)return null;
  const text=plain(html),pl=head?MONTH_SHORT[monthIndex(head[head.length-2])]:null;
  const yy=/one year ago, the PCE price index for [A-Za-z]+ (increased|decreased) ([\d.]+) percent/i.exec(text);
  const cy=/Excluding food and energy, the PCE price index (increased|decreased) ([\d.]+) percent from one year ago/i.exec(text);
  const sv=(m:RegExpExecArray|null)=>m?(m[1].toLowerCase()==="increased"?1:-1)*Number(m[2]):null,y=sv(yy),c=sv(cy);
  const f=(label:string,r:{prev:number|null;cur:number|null}|null,annual:number|null)=>r&&r.cur!=null?[fig(label,mmYy(r.cur,annual),r.prev!=null?mmYy(r.prev,null):null,pl)]:[];
  const figures=[...f("PCE prices",price,y),...f("Core PCE prices",core,c),...f("Consumer spending",spend,null),...f("Personal income",income,null)];
  const read=`PCE prices ${verb(price.cur)}${price.cur===0?"":` ${Math.abs(price.cur).toFixed(1)}%`} in ${monthWord(period)}${y!=null?` and ${y.toFixed(1)}% over 12 months`:""}${core?.cur!=null?` (core: ${signedText(core.cur)}${c!=null?`, ${c.toFixed(1)}% y/y`:""})`:""}`
    +`${spend?.cur!=null?`; consumer spending ${verb(spend.cur)}${spend.cur===0?"":` ${Math.abs(spend.cur).toFixed(1)}%`}`:""}${income?.cur!=null?` and personal income ${verb(income.cur)}${income.cur===0?"":` ${Math.abs(income.cur).toFixed(1)}%`}`:""}.`;
  return {figures,read};
}

// EIA's Weekly Petroleum Status Report, table 1 (million barrels): the week, the week before and the difference.
export const WPSR_TABLE="https://ir.eia.gov/wpsr/table1.csv";
const csvRow=(line:string)=>[...line.matchAll(/"([^"]*)"|([^,]+)|(?<=,)(?=,|$)/g)].map(m=>(m[1]??m[2]??"").trim());
const usDay=(s:string)=>{const m=/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s.trim());return m?`${m[3].length===2?`20${m[3]}`:m[3]}-${pad(Number(m[1]))}-${pad(Number(m[2]))}`:null;};
export function parseWpsr(csv:string,seenAt:string):Release|null{
  const rows=csv.split(/\r?\n/).filter(Boolean).map(csvRow),[head]=rows;
  const week=usDay(head?.[1]??""),before=usDay(head?.[2]??"");
  if(!week)return null;
  const get=(name:string)=>{const r=rows.find(x=>x[0]===name);if(!r)return null;const v=toNumber(r[1]),p=toNumber(r[2]);return v==null||p==null?null:{v,p,d:v-p};};
  const crude=get("Commercial (Excluding SPR)"),gas=get("Total Motor Gasoline"),dist=get("Distillate Fuel Oil");
  if(!crude)return null;
  const pl=before?shortPeriod(before):null,mb=(n:number)=>`${n.toFixed(1)}M bbl`;
  const f=(label:string,x:{v:number;p:number;d:number}|null)=>x?[fig(label,`${mb(x.v)} (${signedText(x.d,1,"M")})`,mb(x.p),pl)]:[];
  const moved=(x:{d:number},what:string)=>`${what} ${verb(x.d)}${Number(Math.abs(x.d).toFixed(1))===0?"":` ${Math.abs(x.d).toFixed(1)} million`}`;
  return release("wpsr","wpsr",week,"https://www.eia.gov/petroleum/supply/weekly/",[...f("Commercial crude",crude),...f("Gasoline",gas),...f("Distillates",dist)],
    `${moved(crude,"Commercial crude inventories")} barrels to ${crude.v.toFixed(1)} million in the week to ${shortPeriod(week)}${gas?`; ${moved(gas,"gasoline").replace(/^./,c=>c.toLowerCase())}`:""}${dist?`, ${moved(dist,"distillates")}`:""}.`,seenAt);
}

// The Fed's monetary policy press releases: each FOMC statement's link and day.
export const FED_PRESS_FEED="https://www.federalreserve.gov/feeds/press_monetary.xml";
export function fomcStatements(xml:string):{day:string;url:string}[]{
  return rssItems(xml).filter(i=>/issues FOMC statement/i.test(i.title)).flatMap(i=>{
    const m=/monetary(\d{4})(\d{2})(\d{2})/.exec(i.link);return m?[{day:`${m[1]}-${m[2]}-${m[3]}`,url:i.link}]:[];
  });
}
// "3-3/4" → 3.75, "4" → 4, "1/4" → 0.25.
const fraction=(s:string)=>{
  const m=/^(\d+)?(?:[-\s]?(\d+)\/(\d+))?$/.exec(s.trim());if(!m||(!m[1]&&!m[2]))return null;
  return (m[1]?Number(m[1]):0)+(m[2]?Number(m[2])/Number(m[3]):0);
};
const rangeText=(lo:number,hi:number)=>`${lo.toFixed(2)}–${hi.toFixed(2)}%`;
// An FOMC statement: "The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent" (or
// to lower or raise it by a step, to a range), the vote ("by a 10–2 vote") and what the dissenters preferred.
export function parseFomcStatement(html:string,day:string,url:string,seenAt:string):Release|null{
  const text=plain(html).replace(/[–—]/g,"-");
  const m=/decided to (maintain|lower|raise|reduce|increase) the target range for the federal funds rate(?: by ([\d\s/-]+?) percentage points?)? (?:at|to) ([\d/-]+) to ([\d/-]+) percent/i.exec(text);
  if(!m)return null;
  const lo=fraction(m[3]),hi=fraction(m[4]),step=m[2]?fraction(m[2]):0;
  if(lo==null||hi==null||step==null)return null;
  const act=m[1].toLowerCase(),dir=act==="lower"||act==="reduce"?-1:act==="raise"||act==="increase"?1:0;
  const vote=/by an? (\d+)\s*-\s*(\d+) vote/i.exec(text),dissent=/preferred to (raise|lower|reduce|increase|maintain|hold)([^.]*)/i.exec(text);
  const by=dissent?/by ([\d/-]+) percentage point/i.exec(dissent[2])?.[1]:undefined;
  const stepText=m[2]?`${m[2].trim()} point`:"";
  const decision=dir===0?`held the federal funds target range at ${rangeText(lo,hi)}`:`${dir<0?"cut":"raised"} the federal funds target range by ${stepText} to ${rangeText(lo,hi)}`;
  const wanted=dissent?(/maintain|hold/i.test(dissent[1])?"no change":`to ${dissent[1].toLowerCase()} the range${by?` by ${by} point`:""}`):"";
  const against=vote&&Number(vote[2])>0?`${vote[2]} ${Number(vote[2])===1?"member":"members"} dissented${wanted?`, preferring ${wanted}`:""}`:"";
  const target=dir?fig("Target range",rangeText(lo,hi),rangeText(lo-dir*step,hi-dir*step),"before"):fig("Target range",`${rangeText(lo,hi)}, unchanged`);
  // "For release at 2:00 p.m. EDT": the statement's own time; otherwise the calendar's.
  const t=clock(/For release at ([\d:]+\s*[ap]\.?m\.?)/i.exec(text)?.[1]);
  const at=t?newYorkTime(Number(day.slice(0,4)),Number(day.slice(5,7)),Number(day.slice(8,10)),Number(t.slice(0,2)),Number(t.slice(3))).toISOString():null;
  return release("fomc","fomc",day,url,[target,...(vote?[fig("Vote",`${vote[1]}–${vote[2]}`)]:[])],
    `The FOMC ${decision}${vote?` by a ${vote[1]}–${vote[2]} vote`:""}${against?`; ${against}`:""}.`,seenAt,at);
}
