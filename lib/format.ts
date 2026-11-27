// Formatting and heat-map fills shared by the pages (from Portfolio Lab's lib/format.ts, plus jobs, billions and dates).
// Main line colour in charts.
export const LINE="var(--chart-line)";
export const money=(n:number|null|undefined,currency="USD",compact=false)=>n==null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:compact?0:2,minimumFractionDigits:compact?0:2}).format(n);
export const pct=(n:number|null|undefined,digits=1)=>n==null?"—":`${(n*100).toFixed(digits)}%`;
export const signed=(n:number|null|undefined,digits=1,percent=true)=>{if(n==null)return "—";const body=Math.abs(percent?n*100:n).toFixed(digits),zero=Number(body)===0;return `${zero?"":n>0?"+":"−"}${body}${percent?"%":""}`;};
export const tone=(n:number|null|undefined)=>n==null||Math.abs(n)<1e-9?"":n>0?"pos":"neg";
// Heat-map cell fills: sequential blue for size, red/green for sign.
// Their colours are theme variables (darker greens and reds in the Terminal look), as "R G B" triples.
export const seqHeat=(v:number,max:number)=>max>0?`rgb(var(--heat-seq) / ${(.06+.44*Math.min(Math.abs(v)/max,1)).toFixed(3)})`:undefined;
// Values that display as zero (below `zero`) stay unshaded.
export const divHeat=(v:number|null|undefined,scale:number,zero=.0005)=>v==null||!Number.isFinite(v)||Math.abs(v)<zero||scale<=0?undefined:`rgb(var(${v<0?"--heat-neg":"--heat-pos"}) / ${(.15+.75*Math.min(Math.abs(v)/scale,1)).toFixed(3)})`;

// A plain number with thousands separators.
export const num=(n:number|null|undefined,digits=0)=>n==null?"—":n.toLocaleString("en-US",{maximumFractionDigits:digits,minimumFractionDigits:digits});
// Jobs from a value in thousands: 159,044k → "159.0M", 2,355.4 → "2.36M", 453.8 → "454k"; signed for changes (+22k, −1.2k).
export function jobs(thousands:number|null|undefined,sign=false){
  if(thousands==null)return "—";
  const a=Math.abs(thousands),body=a>=1000?`${(a/1000).toFixed(a>=10000?1:2)}M`:a>=10?`${a.toFixed(0)}k`:`${a.toFixed(1)}k`;
  const zero=/^0(\.0+)?k$/.test(body);
  return `${zero?"":thousands<0?"−":sign&&thousands>0?"+":""}${body}`;
}
// Dollars in billions: 112_400_000_000 → "$112.4B".
export const usdB=(n:number|null|undefined,digits=1)=>n==null?"—":`${n<0?"−":""}$${(Math.abs(n)/1e9).toFixed(digits)}B`;
// Percentage-point change from two rates already in percent (7.6 vs 6.9 → "+0.7 pp").
export const pp=(n:number|null|undefined,digits=1)=>{if(n==null)return "—";const body=Math.abs(n).toFixed(digits),zero=Number(body)===0;return `${zero?"":n>0?"+":"−"}${body} pp`;};
// "Sep 2026" for a month, "Oct 24, 2026" for a day.
export const monthName=(d:string|null|undefined)=>d?new Date(d.slice(0,7)+"-01T00:00:00Z").toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"}):"—";
export const dayName=(d:string|null|undefined)=>d?new Date(d.slice(0,10)+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}):"—";
// A timestamp in this browser's time, e.g. "Oct 27, 9:04 AM".
export const stamp=(iso:string|null|undefined)=>iso?new Date(iso).toLocaleString("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"never";
