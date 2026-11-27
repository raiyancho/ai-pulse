import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dayName } from "@/lib/format";

// Chart pieces shared by the pages, styled like Portfolio Lab's (black axes, light grid, square tooltip; theme colours).
export const axis={axisLine:{stroke:"var(--ink)"},tickLine:{stroke:"var(--ink)"},tick:{fill:"var(--ink)",fontSize:10}};
export const tip={contentStyle:{borderRadius:0,border:"1px solid var(--rule)",background:"var(--bg)",color:"var(--ink)",fontSize:11,padding:"3px 6px"},labelStyle:{fontWeight:600}};
export const tick=(d:string)=>new Date(d.slice(0,10)+"T12:00:00Z").toLocaleDateString("en-US",{month:"short",year:"2-digit",timeZone:"UTC"});
export type LineSpec={key:string;name:string;color:string;dashed?:boolean;width?:number};

export function ChartKey({lines}:{lines:LineSpec[]}){
  return <div className="chart-key small-text">{lines.map(l=><span key={l.key}><i className={l.dashed?"dashed":""} style={l.dashed?{borderColor:l.color}:{background:l.color}}/>{l.name}</span>)}</div>;
}
// A line chart over dated rows ({date, [key]: value}). reference: a horizontal rule (100 for an index, 0 for a change).
export function LinesChart({rows,lines,format,reference,height=260}:{rows:Record<string,number|string>[];lines:LineSpec[];format:(v:number)=>string;reference?:number;height?:number}){
  return <div style={{height}} className="chart-frame"><ResponsiveContainer width="100%" height="100%"><LineChart data={rows} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="date" minTickGap={50} tickFormatter={v=>tick(String(v))} {...axis}/>
    <YAxis domain={["auto","auto"]} width={48} tickFormatter={v=>format(Number(v))} {...axis}/>
    <Tooltip formatter={(v,name)=>[typeof v==="number"?format(v):String(v),lines.find(l=>l.key===name)?.name??String(name)]} labelFormatter={v=>dayName(String(v))} {...tip}/>
    {reference!==undefined&&<ReferenceLine y={reference} stroke="var(--faint)"/>}
    {lines.map(l=><Line key={l.key} dataKey={l.key} name={l.key} stroke={l.color} strokeWidth={l.width??(l.dashed?1.3:2)} strokeDasharray={l.dashed?"4 3":undefined} dot={false} isAnimationActive={false} connectNulls/>)}
  </LineChart></ResponsiveContainer></div>;
}
// A row of choices (ranges, modes) as Portfolio Lab's segmented buttons.
export function Segmented<T extends string>({options,value,onChange,label}:{options:readonly T[];value:T;onChange:(v:T)=>void;label:string}){
  return <div className="segmented compact" role="group" aria-label={label}>{options.map(o=><button key={o} type="button" className={o===value?"chosen":""} aria-pressed={o===value} onClick={()=>onChange(o)}>{o}</button>)}</div>;
}
