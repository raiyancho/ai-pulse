import { z } from "zod";

// The market heat map from the Python pipeline in macro/, as AI Pulse stores and draws it. The pipeline writes
// macro/output/market_heatmap.json (macro/src/market_heatmap/rendering/json_export.py); scripts/macro-refresh.ts imports it
// into the documents table in small rows: macro:meta (everything but the grid rows), macro:quality, macro:sources and one
// macro:row:<id> per indicator (its daily and weekly cells). The Macro tab reads them back through GET /api/macro. Pure.

// Per cell: the formatted value, the colour score in [-1, 1], the observation's age in days before the column date, and a
// status letter: o ok, c ok but carried (not yet published for that date, prior observation shown), s stale, n no
// observation (N/A), u unavailable.
const ruleSchema=z.object({scale:z.string(),lo:z.number(),mid:z.number(),hi:z.number(),low:z.string(),midColor:z.string(),high:z.string()});
const cellsSchema=z.object({note:z.string(),rule:ruleSchema.nullable(),text:z.array(z.string().nullable()),score:z.array(z.number().nullable()),
  age:z.array(z.number().nullable()),status:z.string().regex(/^[ocsnu]*$/)});
const gridSchema=z.object({kind:z.enum(["daily","weekly"]),columns:z.array(z.string()),rows:z.array(cellsSchema.extend({id:z.string()}))});
const text=z.string().nullable();
const indicatorSchema=z.object({id:z.string(),section:z.string(),label:z.string(),unit:z.string(),classification:z.string(),frequency:z.string(),
  direction:z.string(),unavailable:z.boolean(),method:z.string(),provider:z.string(),sourceSeries:z.string(),why:z.string().default(""),define:z.string().default("")});
const qualitySchema=z.object({indicator_id:z.string(),section:z.string(),label:z.string(),classification:text,status:z.string(),flags:text,
  latest_value:z.number().nullable(),unit:text,observation_date:text,staleness_days:z.number().nullable(),stale_threshold_days:z.number().nullable(),
  provider:text,source_series:text,failure_reason:text});
const recordSchema=z.record(z.string(),z.union([z.string(),z.number(),z.boolean(),z.null()]));
// Polymarket's GPU rental curves (macro/src/market_heatmap/providers/compute_curve.py, export_curves). Per chip: the latest
// snapshot's implied price (PIRP) and likely range (25th to 75th percentile) for every contract month ("2026-12"), the value at
// the heat map rows' horizon, and the chip's latest Ornn index. Imports from before the curves existed have none.
const curveSchema=z.object({chip:z.string(),series:z.string(),date:z.string(),retrievedAt:z.string().nullable(),source:z.string(),
  target:z.string().nullable(),horizon:z.number().nullable(),spot:z.number().nullable(),spotDate:z.string().nullable(),spotSeries:z.string().nullable(),
  months:z.array(z.object({month:z.string().regex(/^\d{4}-\d{2}$/),pirp:z.number(),p25:z.number().nullable(),p75:z.number().nullable()}))});
export const macroExportSchema=z.object({
  version:z.literal(1),generatedAt:z.string(),asof:z.string().nullable(),colorMode:z.string(),latestOn:z.enum(["right","left"]),fixture:z.boolean(),
  palette:z.record(z.string(),z.string()),sections:z.array(z.string()),indicators:z.array(indicatorSchema),daily:gridSchema,weekly:gridSchema,
  quality:z.array(qualitySchema),sources:z.array(recordSchema),markets:z.array(recordSchema),notes:z.array(z.string()),
  curves:z.array(curveSchema).default([]),
});
export type MacroExport=z.infer<typeof macroExportSchema>;
export type MacroData=MacroExport&{importedAt:string};
export type Rule=z.infer<typeof ruleSchema>;
export type Indicator=z.infer<typeof indicatorSchema>;
export type Quality=z.infer<typeof qualitySchema>;
export type Grid=z.infer<typeof gridSchema>;
export type Cells=z.infer<typeof cellsSchema>;
export type Curve=z.infer<typeof curveSchema>;
export type Scalar=z.infer<typeof recordSchema>[string];

// ---- Storage: the export as document rows, and back. Every row stays far below D1's statement and row limits.
export const MACRO_PREFIX="macro:";
type Doc={key:string;value:string};
const cellsOf=(r:Cells)=>({note:r.note,rule:r.rule,text:r.text,score:r.score,age:r.age,status:r.status});
export function macroDocuments(doc:MacroExport,importedAt:string):Doc[]{
  const {daily,weekly,quality,sources,markets,...meta}=doc,weeklyRows=new Map(weekly.rows.map(r=>[r.id,r]));
  const rows=daily.rows.map(d=>{
    const w=weeklyRows.get(d.id);if(!w)throw new Error(`Row ${d.id} has no weekly cells.`);
    return {key:`macro:row:${d.id}`,value:JSON.stringify({id:d.id,daily:cellsOf(d),weekly:cellsOf(w)})};
  });
  return [
    ...rows,
    {key:"macro:quality",value:JSON.stringify(quality)},
    {key:"macro:sources",value:JSON.stringify({sources,markets})},
    {key:"macro:meta",value:JSON.stringify({...meta,importedAt,rows:daily.rows.map(r=>r.id),columns:{daily:daily.columns,weekly:weekly.columns}})},
  ];
}
// The import as one SQL file for `wrangler d1 execute --file`, which runs it as a single batch (all or nothing): the old
// macro rows go and the new ones arrive together. The table is created if the app's own setup has not run yet.
const sqlText=(s:string)=>`'${s.replace(/'/g,"''")}'`;
export function importSql(docs:Doc[],at:string){
  return ["CREATE TABLE IF NOT EXISTS documents (key text PRIMARY KEY NOT NULL, value text NOT NULL, updated_at text NOT NULL)",
    `DELETE FROM documents WHERE key LIKE '${MACRO_PREFIX}%'`,
    ...docs.map(d=>`INSERT INTO documents (key,value,updated_at) VALUES (${sqlText(d.key)},${sqlText(d.value)},${sqlText(at)})`)].join(";\n")+";\n";
}
export const STALE_IMPORT="The stored heat map is incomplete or from an older format. Import it again: npm run macro:refresh -- --import-only";
// The stored rows (key → parsed value) back into the export, plus when it was imported. Null when nothing is stored.
type StoredRow={id?:unknown;daily?:object;weekly?:object};
export function assembleMacro(docs:Record<string,unknown>):MacroData|null{
  if(!docs["macro:meta"])return null;
  const {rows:ids,columns,importedAt,...meta}=docs["macro:meta"] as {rows?:unknown;columns?:{daily?:unknown;weekly?:unknown};importedAt?:unknown};
  const rows=(Array.isArray(ids)?ids:[]).map(id=>docs[`macro:row:${id}`] as StoredRow|undefined);
  const {sources,markets}=(docs["macro:sources"]??{}) as {sources?:unknown;markets?:unknown};
  const parsed=macroExportSchema.safeParse({...meta,quality:docs["macro:quality"],sources,markets,
    daily:{kind:"daily",columns:columns?.daily,rows:rows.map(r=>({id:r?.id,...r?.daily}))},
    weekly:{kind:"weekly",columns:columns?.weekly,rows:rows.map(r=>({id:r?.id,...r?.weekly}))}});
  if(!parsed.success||typeof importedAt!=="string")throw new Error(STALE_IMPORT);
  return {...parsed.data,importedAt};
}

// ---- Colour: the pipeline's scale (macro/src/market_heatmap/coloring.py). A cell's colour is the row's mid colour blended
// toward its high colour (score > 0) or low colour (score < 0) by |score|, rounded as Python rounds (halves to even), so the
// default look matches market_heatmap.html to the digit.
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.replace(/^#?/,"#").slice(i,i+2),16));
export const roundHalfEven=(x:number)=>{const r=Math.round(x);return Math.abs(x%1)===.5&&r%2!==0?r-1:r;};
export function blend(from:string,to:string,t:number){
  const a=rgb(from),b=rgb(to);
  return "#"+a.map((x,i)=>roundHalfEven(x+(b[i]-x)*t).toString(16).toUpperCase().padStart(2,"0")).join("");
}
export const cellColor=(rule:Rule|null,score:number|null|undefined)=>rule&&score!=null?blend(rule.midColor,score>0?rule.high:rule.low,Math.abs(score)):undefined;
// The Terminal look draws the same scale on black: the palette role's Terminal colour (a theme variable, "R G B") at
// strength |score|. Roles follow the pipeline's palette: good and bad (directional rows), neutral low and high.
const ROLE_VARS:Record<string,string>={good:"--heat-pos",bad:"--heat-neg",neutral_low:"--mh-low",neutral_high:"--mh-high"};
export function terminalColor(rule:Rule|null,score:number|null|undefined,palette:Record<string,string>){
  if(!rule||score==null||Math.abs(score)<.005)return undefined;
  const hex=(score>0?rule.high:rule.low).toUpperCase(),role=Object.keys(ROLE_VARS).find(k=>palette[k]?.toUpperCase()===hex);
  return role?`rgb(var(${ROLE_VARS[role]}) / ${Math.abs(score).toFixed(3)})`:cellColor(rule,score);
}

// ---- Cells and columns.
export type CellStatus="o"|"c"|"s"|"n"|"u";
export const STATUS_TEXT:Record<CellStatus,string>={o:"OK",c:"OK",s:"Stale (older than the row's freshness threshold)",n:"No observation",u:"Unavailable (no free, compliant source)"};
// The text a cell shows: N/A without an observation, n/a for an unavailable row, a dagger when stale.
export function cellText(row:Cells,i:number){
  const s=row.status[i] as CellStatus;
  return s==="u"?"n/a":s==="n"?"N/A":(row.text[i]??"")+(s==="s"?"†":"");
}
// The observation behind a cell: its column date less its age.
export function observationDate(column:string,age:number|null|undefined){
  return age==null?null:new Date(Date.parse(column+"T00:00:00Z")-age*86400_000).toISOString().slice(0,10);
}
// The grid's display order: newest first, beside the indicator names, as indexes into the export's columns (which the
// pipeline may write either way round).
export const newestFirst=(columns:string[])=>columns.map((_,i)=>i).sort((a,b)=>columns[b].localeCompare(columns[a]));
// Columns that open a month in display order (the first column, or the month changed since the column before it): they carry
// the month's name and a rule against the month before them. Newest first, that is each month's latest date.
export function monthStarts(columns:string[]){
  const starts=new Set<string>();
  columns.forEach((d,i)=>{if(i===0||d.slice(0,7)!==columns[i-1].slice(0,7))starts.add(d);});
  return starts;
}
// The jump buttons' target: the first column on or after the start of the period ending at the newest column (YTD: January
// 1 of the newest column's year; months: the same day n months earlier).
export type Jump="YTD"|"6M"|"3M"|"1M";
export function jumpTarget(columns:string[],jump:Jump){
  const sorted=[...columns].sort(),newest=sorted.at(-1);if(!newest)return null;
  let start:string;
  if(jump==="YTD")start=`${newest.slice(0,4)}-01-01`;
  else{const n=Number(jump[0]),y=Number(newest.slice(0,4)),m=Number(newest.slice(5,7))-1-n,d=Number(newest.slice(8,10));
    const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();start=new Date(Date.UTC(y,m,Math.min(d,last))).toISOString().slice(0,10);}
  return sorted.find(c=>c>=start)??null;
}
// Rows shown under a filter: label matches (case-insensitive), unavailable rows only when asked for.
export function visibleRows(indicators:Indicator[],rowNotes:Record<string,string>,query:string,showUnavailable:boolean){
  const q=query.trim().toLowerCase();
  return indicators.filter(i=>(showUnavailable||!i.unavailable)&&(!q||rowLabel(i,rowNotes[i.id]).toLowerCase().includes(q)));
}
// A row's label, with its prediction market's state when it has closed or resolved ("closed: yes").
export const rowLabel=(i:Indicator,note?:string)=>i.label+(note?`  [${note}]`:"");
// What a row's colours mean, in words: the direction (which end is green) and the scale its anchors come from, from the
// daily grid's rule (history anchors as of the newest date).
const anchor=(n:number)=>Math.abs(n)>=1000?Math.round(n).toLocaleString("en-US"):Number(n.toPrecision(3)).toLocaleString("en-US",{maximumFractionDigits:4});
export function colourNote(direction:string,rule:Rule|null,unit:string,mode="directional"){
  if(!rule)return "Not coloured: it has no data, or no anchors to colour it against yet.";
  const dir=mode==="percentile"?"Red when low, green when high against its own history, whatever the economics."
    :mode==="neutral"||direction==="neutral"?"Blue when low, orange when high: no good or bad, just where it sits."
    :direction==="up_good"?"Green when higher, red when lower: higher is better for risk assets."
    :"Green when lower, red when higher: higher is worse for risk assets.";
  const [lo,mid,hi]=[rule.lo,rule.mid,rule.hi].map(anchor),u=unit&&!["index","ratio","corr","x"].includes(unit)?` ${unit}`:"";
  const scale=rule.scale==="history"?`Scaled to its own last five years: 10th percentile ${lo}, median ${mid}, 90th percentile ${hi}${u}.`
    :rule.scale==="fixed"?`Fixed scale: full colour at ${lo} and ${hi}, white at ${mid}${u}.`
    :`Scaled to the dates shown (too little history for five years): low ${lo}, median ${mid}, high ${hi}${u}.`;
  return `${dir} ${scale}`;
}
// Data-quality status → AI Pulse's status pill.
export const qualityTone=(status:string)=>status==="OK"?"ok":status==="STALE"?"pending":status==="UNAVAILABLE"?"muted-pill":"failed";

// ---- The compute curve (the Compute curve view): each chip's contract months as columns, as on polymarket.com/compute.
const MONTH_ABBR=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
// "2026-12" → "Dec '26".
export const contractLabel=(month:string)=>`${MONTH_ABBR[Number(month.slice(5,7))-1]} '${month.slice(2,4)}`;
// The columns: every contract month any chip has, in order.
export const curveMonths=(curves:Curve[])=>[...new Set(curves.flatMap(c=>c.months.map(m=>m.month)))].sort();
// A price against the chip's Ornn index now, in percent (null without both).
export const vsSpot=(price:number|null|undefined,spot:number|null|undefined)=>price==null||!spot?null:(price/spot-1)*100;
export const usd=(v:number|null|undefined)=>v==null?"–":`$${v.toFixed(2)}`;
// Whole percents, as the site shows them: "+5%", "−11%", "0%".
export function pctText(pct:number|null){
  if(pct==null)return "";
  const r=Math.round(pct);
  return r>0?`+${r}%`:r<0?`−${-r}%`:"0%";
}
// The colour scale of the heat map's "12 mo ahead vs now" rows (macro/config/indicators.yaml: neutral, fixed at −30, 0, +30):
// blue below today's price, orange above.
export const CURVE_SPAN=30;
export const curveRule=(palette:Record<string,string>):Rule=>({scale:"fixed",lo:-CURVE_SPAN,mid:0,hi:CURVE_SPAN,
  low:palette.neutral_low,midColor:palette.mid,high:palette.neutral_high});
export const curveScore=(pct:number|null)=>pct==null?null:Math.max(-1,Math.min(1,pct/CURVE_SPAN));
