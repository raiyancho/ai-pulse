// Small text helpers for the economic feed's parsers (pure).
const NAMED:Record<string,string>={amp:"&",lt:"<",gt:">",quot:"\"",apos:"'",nbsp:" ",ndash:"–",mdash:"—",rsquo:"’",lsquo:"‘",rdquo:"”",ldquo:"“",hellip:"…",deg:"°",frac14:"¼",frac12:"½",frac34:"¾",reg:"®",copy:"©",szlig:"ß"};
// Accented letters (&uuml; &eacute; &Ntilde; …): the letter plus a combining mark, composed.
const MARKS:Record<string,string>={uml:"̈",acute:"́",grave:"̀",circ:"̂",tilde:"̃",cedil:"̧",ring:"̊"};
export function decode(s:string){
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi,(all,e:string)=>{
    if(e[0]==="#"){const n=e[1]==="x"||e[1]==="X"?parseInt(e.slice(2),16):Number(e.slice(1));return Number.isFinite(n)&&n>0?String.fromCodePoint(n):all;}
    const accent=/^([a-z])(uml|acute|grave|circ|tilde|cedil|ring)$/i.exec(e);
    return accent?(accent[1]+MARKS[accent[2]]).normalize("NFC"):NAMED[e]??NAMED[e.toLowerCase()]??all;
  });
}
// Visible text of an HTML fragment: tags dropped (block ends become spaces), entities decoded, spaces collapsed.
export function plain(html:string){
  return decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi," ").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/<[^>]*>/g," ")).replace(/[\s ​]+/g," ").trim();
}
// "2:00 p.m.", "10:30 AM", "(08:30)" → "14:00", "10:30", "08:30"; null when there is no clock time.
export function clock(s:string|null|undefined):string|null{
  const m=/(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/i.exec(s??"");if(!m)return null;
  let h=Number(m[1]);const ap=m[3]?.toLowerCase().replace(/[^ap]/g,"");
  if(ap==="p"&&h<12)h+=12;if(ap==="a"&&h===12)h=0;
  return h>23||Number(m[2])>59?null:`${String(h).padStart(2,"0")}:${m[2]}`;
}
export const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60);
export const pad=(n:number)=>String(n).padStart(2,"0");
// A number as the agencies write it: "1,221,000", "-0.7", "+1.8" (and a Unicode minus).
export const toNumber=(s:string)=>{const n=Number(s.replace(/[,\s$]/g,"").replace(/^[−–]/,"-"));return Number.isFinite(n)?n:null;};
// A signed figure for display: +0.3%, −0.2%, 0.0%.
export function signedText(n:number,digits=1,suffix="%"){
  const body=Math.abs(n).toFixed(digits),zero=Number(body)===0;
  return `${zero?"":n>0?"+":"−"}${body}${suffix}`;
}
// Rises, falls or holds, for the plain-English reads.
export const verb=(n:number,digits=1,[up,down,flat]=["rose","fell","was unchanged"])=>Number(Math.abs(n).toFixed(digits))===0?flat:n>0?up:down;
export const MONTH_SHORT=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
// "Aug" for "2026-08", "Q2" for "2026-Q2", "Oct 23" for a day.
export function shortPeriod(p:string){
  if(/^\d{4}-Q\d$/.test(p))return p.slice(5);
  if(/^\d{4}-\d{2}$/.test(p))return MONTH_SHORT[Number(p.slice(5,7))-1];
  if(/^\d{4}-\d{2}-\d{2}$/.test(p))return `${MONTH_SHORT[Number(p.slice(5,7))-1]} ${Number(p.slice(8,10))}`;
  return p;
}
