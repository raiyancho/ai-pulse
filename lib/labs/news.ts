// Google News headline search over its public RSS feed (no key). Self-contained on purpose: the capex headline watch reads the
// same feed, and the two scanners will share this file. Pure apart from the fetch passed in.
export type Headline={id:string;title:string;outlet:string;outletUrl:string|null;url:string;published:string};
export type NewsFetch=(url:string,init?:RequestInit)=>Promise<Response>;
const UA="AI Pulse (local dashboard)";

// A search over the last `window` (Google's when: operator: 1d, 7d, 30d …), US English edition.
export const newsSearchUrl=(query:string,window="7d")=>`https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${window}`)}&hl=en-US&gl=US&ceid=US:en`;

const ENTITIES:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
export const decodeXml=(s:string)=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e:string)=>e[0]==="#"?String.fromCodePoint(e[1]==="x"||e[1]==="X"?parseInt(e.slice(2),16):Number(e.slice(1))):ENTITIES[e.toLowerCase()]??m);
const tag=(item:string,name:string)=>{const m=item.match(new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}>`));return m?{attrs:m[1]??"",text:decodeXml(m[2]).trim()}:null;};

// Every <item> in a feed, newest first. Google News appends " - Outlet" to each title; it is taken off (the outlet is kept
// separately). Items without a title, link or date are skipped.
export function parseRss(xml:string):Headline[]{
  const out:Headline[]=[];
  for(const [,item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
    const title=tag(item,"title")?.text,url=tag(item,"link")?.text,date=Date.parse(tag(item,"pubDate")?.text??"");
    if(!title||!url||!Number.isFinite(date))continue;
    const source=tag(item,"source"),outlet=source?.text||"Unknown";
    const outletUrl=source?.attrs.match(/url="([^"]*)"/)?.[1]??null;
    const suffix=` - ${outlet}`;
    out.push({id:tag(item,"guid")?.text||url,title:title.endsWith(suffix)?title.slice(0,-suffix.length).trim():title,outlet,outletUrl,url,published:new Date(date).toISOString()});
  }
  return out.sort((a,b)=>b.published.localeCompare(a.published));
}

// One search. Throws with the reason when Google gives nothing usable.
export async function searchNews(fetch:NewsFetch,query:string,window="7d",timeoutMs=20000):Promise<Headline[]>{
  const r=await fetch(newsSearchUrl(query,window),{headers:{"User-Agent":UA,Accept:"application/rss+xml, application/xml"},signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok)throw new Error(`Google News returned HTTP ${r.status}.`);
  const xml=await r.text();
  if(!xml.includes("<rss"))throw new Error("Google News did not return a feed.");
  return parseRss(xml);
}
