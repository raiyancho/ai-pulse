import { addDays } from "../series";
import { CATALOG, isResearch, monthIndex, nyfedKey, periodFor } from "./catalog";
import { clock, pad, plain, slug } from "./text";
import type { CalendarId, EconEvent, Kind, Tier } from "./types";

// The official calendars the feed reads (pure parsers; lib/econ/service.ts downloads them):
// - the New York Fed's Economic Indicators Calendar, one page a month: every major US release (BLS, BEA, Census, the Fed's
//   industrial production, ISM, ADP, the Conference Board, Michigan, NAR, claims) with its time and a link to the publisher;
// - the Federal Reserve Board's calendar, one page a month: FOMC meetings, minutes and press conferences, the Beige Book, Board
//   members' speeches and testimony, the Board's statistical releases and federal holidays;
// - EIA's Weekly Petroleum Status Report schedule: Wednesdays at 10:30 ET, and the holiday weeks it moves;
// - Treasury's Most Recent Quarterly Refunding Documents: when the borrowing estimates and the refunding statement came out and
//   when the next ones are scheduled.
export const NYFED_PAGE="https://www.newyorkfed.org/research/calendars/nationalecon_cal";
export const nyfedUrl=(month:string)=>`https://www.newyorkfed.org/research/calendars/i-${["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"][Number(month.slice(5,7))-1]}${month.slice(2,4)}.html`;
export const fedUrl=(month:string)=>`https://www.federalreserve.gov/newsevents/${month.slice(0,4)}-${["january","february","march","april","may","june","july","august","september","october","november","december"][Number(month.slice(5,7))-1]}.htm`;
export const EIA_SCHEDULE="https://www.eia.gov/petroleum/supply/weekly/schedule.php";
export const TREASURY_DOCS="https://home.treasury.gov/policy-issues/financing-the-government/quarterly-refunding/most-recent-quarterly-refunding-documents";

// A release with no period of its own (an FOMC statement, the Beige Book, Treasury's refunding) takes its day as the period, so
// its figures can be matched to it.
const event=(source:CalendarId,day:string,time:string|null,f:{title:string;key?:string|null;period?:string|null;agency:string;kind:Kind;tier:Tier;url:string|null;note?:string|null},id?:string):EconEvent=>
  ({id:`${source}:${day}:${id??f.key??slug(f.title)}`,source,day,time,title:f.title,key:f.key??null,
    period:f.period??(f.key?(CATALOG[f.key]?.freq?periodFor(f.key,day):day):null),agency:f.agency,kind:f.kind,tier:f.tier,url:f.url,note:f.note??null});
// A known release on a day, as the catalog describes it.
const known=(source:CalendarId,day:string,time:string|null,key:string,over:{url?:string|null;note?:string|null;title?:string}={})=>{
  const e=CATALOG[key];return event(source,day,time,{title:over.title??e.title,key,agency:e.agency,kind:e.kind,tier:e.tier,url:over.url??e.url??null,note:over.note??null});
};
// "November 6, 2026" (or "Nov. 6, 2026") → "2026-11-06".
export function isoDay(s:string):string|null{
  const m=/([A-Za-z]+)\.?\s+(\d{1,2})\s*,?\s+(\d{4})/.exec(s);if(!m)return null;
  const mi=monthIndex(m[1]);return mi<0?null:`${m[3]}-${pad(mi+1)}-${pad(Number(m[2]))}`;
}
const AGENCIES:[RegExp,string][]=[[/bls\.gov/,"BLS"],[/census\.gov/,"Census"],[/bea\.gov/,"BEA"],[/federalreserve\.gov/,"Fed"],[/newyorkfed\.org|^\//,"NY Fed"],
  [/dallasfed/,"Dallas Fed"],[/philadelphiafed/,"Philadelphia Fed"],[/richmondfed/,"Richmond Fed"],[/kansascityfed/,"Kansas City Fed"],[/chicagofed/,"Chicago Fed"],[/atlantafed/,"Atlanta Fed"]];
const agencyOf=(href:string)=>AGENCIES.find(([re])=>re.test(href))?.[1]??(()=>{try{return new URL(href).hostname.replace(/^www\./,"");}catch{return "";}})();

// One month of the New York Fed's calendar. Each day's cell lists releases as links to the publisher, each followed by its
// time, "(08:30)". Names the catalog does not know are kept as minor releases (research series as research).
export function parseNyFed(html:string):{month:string;events:EconEvent[]}{
  const head=/ts-data-table-head[^>]*>\s*(?:<div[^>]*>)?\s*([A-Za-z]+)\s+(\d{4})\s*</.exec(html);
  const mi=head?monthIndex(head[1]):-1;
  if(!head||mi<0)throw new Error("NY Fed calendar: no month heading found (the page layout may have changed).");
  const month=`${head[2]}-${pad(mi+1)}`,events=new Map<string,EconEvent>();
  for(const cell of html.matchAll(/<div>\s*(\d{1,2})\s*(?:<br\s*\/?>\s*)*<span class="ts-accordion-content">([\s\S]*?)<\/span>/g)){
    const day=`${month}-${pad(Number(cell[1]))}`;
    for(const a of cell[2].matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\s|$)/g)){
      const name=plain(a[2]),href=a[1].startsWith("/")?`https://www.newyorkfed.org${a[1]}`:a[1],time=clock(/\((\d{1,2}:\d{2})\)/.exec(a[3])?.[1]);
      if(!name)continue;
      const key=nyfedKey(name);
      const ev=key?known("nyfed",day,time,key,{url:href||null})
        :event("nyfed",day,time,{title:name,agency:agencyOf(href)||"NY Fed",kind:isResearch(name)?"research":"data",tier:3,url:href||null});
      events.set(ev.id,ev);
    }
  }
  if(!events.size)throw new Error(`NY Fed calendar: no releases found for ${month} (the page layout may have changed).`);
  return {month,events:[...events.values()]};
}

// One month of the Federal Reserve Board's calendar. Sections (Speeches, Testimony, FOMC Meetings, Beige Book, Statistical
// Releases, Other) hold rows of time, description and day(s).
const SPEECH_VERBS:Record<string,string>={speech:"speaks",discussion:"in a discussion",testimony:"testifies",remarks:"gives remarks","opening remarks":"gives opening remarks",
  "welcoming remarks":"gives welcoming remarks","fireside chat":"in a fireside chat",panel:"on a panel","panel discussion":"on a panel",lecture:"gives a lecture",
  "pre-recorded remarks":"gives recorded remarks","video remarks":"gives video remarks"};
const fmt12=(t:string)=>{const [h,m]=t.split(":").map(Number);return `${h%12||12}:${pad(m)} ${h<12?"a.m.":"p.m."}`;};
// A short topic as a phrase: "Supervision and Regulation" → "supervision and regulation"; acronyms such as AI stay as they are.
// Longer topics (titles with names in them) are kept as written, in the note.
const topicText=(t:string)=>t.replace(/\b[A-Z][a-z]+\b/g,w=>w.toLowerCase());
export function parseFedCalendar(html:string,pageUrl:string|null=null):{month:string;events:EconEvent[]}{
  const head=/<h4 class="text-center">\s*([A-Za-z]+)\s+(\d{4})\s*<\/h4>/.exec(html);
  const mi=head?monthIndex(head[1]):-1;
  if(!head||mi<0)throw new Error("Fed calendar: no month heading found (the page layout may have changed).");
  const year=Number(head[2]),month=`${year}-${pad(mi+1)}`,events=new Map<string,EconEvent>(),add=(e:EconEvent)=>events.set(e.id,e);
  for(const part of html.split(/<h4 class="col-md-12">/).slice(1)){
    const section=plain(part.split("</h4>")[0]);
    for(const row of part.matchAll(/<div class="col-xs-2">\s*<p>([^<]*)<\/p>\s*<\/div>\s*<div class="col-xs-7">([\s\S]*?)<\/div>\s*<div class="col-xs-3">\s*<p>([^<]*)<\/p>/g)){
      const time=clock(row[1]),mid=row[2],days=row[3].split(",").map(d=>Number(d.trim())).filter(d=>d>=1&&d<=31);
      const topic=plain(/calendar__title[^>]*>\s*<em>([\s\S]*?)<\/em>/.exec(mid)?.[1]??"");
      const lines=mid.split(/<\/?p[^>]*>/).map(plain).filter(l=>l&&l!=="Watch Live"&&l!==topic);
      const title=lines[0]??"",rest=lines.slice(1);
      if(!title)continue;
      for(const d of days){
        const day=`${month}-${pad(d)}`;
        if(/speech|testimony/i.test(section)){
          const m=/^(.+?)\s+[-–]\s+(.+)$/.exec(title),type=(m?.[1]??"").toLowerCase(),who=m?.[2]??title;
          const doing=SPEECH_VERBS[type]??(type?`(${type})`:"speaks"),short=topic&&topic.split(/\s+/).length<=5;
          add(event("fed",day,time,{title:`${who} ${doing}${short?` on ${topicText(topic)}`:""}`,agency:"Fed",kind:"speech",
            tier:/\bChair(man|woman)?\b/.test(who)&&!/Vice Chair/.test(who)?1:2,url:pageUrl,note:[topic&&!short?`Topic: ${topic}`:"",...rest].filter(Boolean).join(" · ")||null},`${slug(who)}:${time??""}`));
        }else if(/fomc/i.test(section)){
          if(/^FOMC Meeting/i.test(title)){
            const desc=rest.join(" "),span=/([A-Za-z]+)\s+(\d{1,2})\s*[-–]\s*(?:([A-Za-z]+)\s+)?(\d{1,2})/.exec(desc);
            const press=/press conference/i.test(desc);
            add(known("fed",day,time,"fomc",{note:[span?`${/two-day/i.test(desc)?"Two-day meeting, ":""}${span[1]} ${span[2]}–${span[3]?`${span[3]} `:""}${span[4]}`:desc,press?"press conference follows":""].filter(Boolean).join("; ")||null}));
            if(span){
              // The meeting's first day (in the month before when it spans two, in the year before for December–January).
              const sm=monthIndex(span[1]),start=`${sm>mi?year-1:year}-${pad(sm+1)}-${pad(Number(span[2]))}`;
              const when=new Date(day+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"});
              if(sm>=0&&start<day)add(known("fed",start,null,"fomc-start",{title:"FOMC meeting begins (two-day)",note:`Statement ${when}${time?` at ${fmt12(time)}`:""}`}));
            }
          }else if(/minutes/i.test(title))add(known("fed",day,time,"minutes",{note:rest.join(" ").replace(/(\d)-(\d)/g,"$1–$2")||null}));
          else if(/press conference/i.test(title))add(known("fed",day,time,"presser"));
          else add(event("fed",day,time,{title,agency:"Fed",kind:"fed",tier:2,url:pageUrl,note:rest.join(" · ")||null}));
        }else if(/beige/i.test(section))add(known("fed",day,time,"beige"));
        else if(/statistical/i.test(section)){
          if(/G\.19/.test(title))add(known("fed",day,time,"credit",{url:"https://www.federalreserve.gov/releases/g19/current/"}));
          else if(/SLOOS|Senior Loan Officer/i.test(title))add(known("fed",day,time,"sloos"));
          else if(/Z\.1\b/.test(title))add(event("fed",day,time,{title:"Financial accounts of the US (Z.1)",agency:"Fed",kind:"data",tier:3,url:"https://www.federalreserve.gov/releases/z1/"}));
          // The daily and weekly H. releases and the G.17 (on the New York Fed's calendar) are left out.
        }else if(/^Holiday\s*[-–]\s*(.+)$/i.test(title)){
          add(event("fed",day,null,{title:`Federal holiday: ${title.replace(/^Holiday\s*[-–]\s*/i,"")}`,agency:"Fed",kind:"holiday",tier:2,url:pageUrl,note:rest.join(" ")||null}));
        }else add(event("fed",day,time,{title,agency:"Fed",kind:"fed",tier:3,url:pageUrl,note:rest.join(" · ")||null}));
      }
    }
  }
  return {month,events:[...events.values()]};
}

// EIA's Weekly Petroleum Status Report: Wednesdays at 10:30 ET for the week ending the Friday before, except in the weeks its
// schedule lists (federal holidays), keyed by the week's end.
export type WpsrException={day:string;time:string|null;holiday:string};
export function parseEiaSchedule(html:string):Map<string,WpsrException>{
  const text=plain(html);
  if(!/10:30\s*a\.?m\.?[^.]*Wednesday/i.test(text))throw new Error("EIA schedule: the standard Wednesday 10:30 release time is no longer stated (the page may have changed).");
  const out=new Map<string,WpsrException>();
  for(const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)){
    const cells=[...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(c=>plain(c[1]));
    const week=isoDay(cells[0]??""),day=isoDay(cells[1]??"");
    if(week&&day)out.set(week,{day,time:clock(cells[3]),holiday:cells[4]??""});
  }
  return out;
}
export function wpsrEvents(exceptions:Map<string,WpsrException>,from:string,to:string):EconEvent[]{
  const out:EconEvent[]=[];
  let friday=addDays(from,-14);while(new Date(friday+"T00:00:00Z").getUTCDay()!==5)friday=addDays(friday,1);
  for(;friday<=to;friday=addDays(friday,7)){
    const ex=exceptions.get(friday),day=ex?.day??addDays(friday,5);
    if(day<from||day>to)continue;
    out.push(event("eia",day,ex?ex.time:"10:30",{title:CATALOG.wpsr.title,key:"wpsr",period:friday,agency:"EIA",kind:"data",tier:2,url:CATALOG.wpsr.url!,
      note:ex?`Moved for ${ex.holiday}`:null},`wpsr:${friday}`));
  }
  return out;
}

// Treasury's refunding documents page: "DOCUMENTS RELEASED at 8:30 AM Wednesday, November 4, 2026 Policy Statement … (The next
// release is scheduled for February 3, 2027)". The policy statement is the refunding announcement; the financing estimates are
// the borrowing estimates two days before. The next date's time is not given.
export function parseTreasury(html:string):EconEvent[]{
  const text=plain(html),out=new Map<string,EconEvent>();
  const DATE="([A-Za-z]+\\.?\\s+\\d{1,2}\\s*,\\s*\\d{4})";
  for(const m of text.matchAll(new RegExp(`DOCUMENTS RELEASED at (\\d{1,2}:\\d{2}\\s*[AP]\\.?M\\.?)\\s+[A-Za-z]+,?\\s+${DATE}([\\s\\S]*?)\\(The next release is scheduled for ${DATE}\\s*\\)`,"gi"))){
    // The estimates' group also lists "Economic Policy Statements to TBAC", so it is recognised first.
    const key=/financing estimates/i.test(m[3])?"borrowing-estimates":/^\W*policy statement/i.test(m[3])?"refunding":null;
    const day=isoDay(m[2]),next=isoDay(m[4]);
    if(!key||!day)continue;
    const a=known("treasury",day,clock(m[1]),key),b=next?known("treasury",next,null,key,{note:"Date scheduled by Treasury; time not yet announced"}):null;
    for(const e of [a,b])if(e)out.set(e.id,e);
  }
  if(!out.size)throw new Error("Treasury refunding page: no release dates found (the page layout may have changed).");
  return [...out.values()];
}
