import "./markets.css";
import { useState } from "react";
import { Box, Note } from "@/components/dashboard";
import { ChartKey, LinesChart, Segmented, type LineSpec } from "@/components/charts";
import { SortTable, type Column } from "@/components/sort-table";
import { WINDOWS, rebased, relativeStrength, returnSince, sinceListing, spreadReturn, windowReturn, windowStart, type Window } from "@/lib/markets";
import { LAYERS, SPREADS, spreadKey, type Layer, type LayerId, type MarketEtf } from "@/lib/etfs";
import { dayName, divHeat, money, monthName, seqHeat, signed } from "@/lib/format";
import { heldPct, heldTitle, type Owned } from "@/lib/owned";
import { useOwned } from "@/hooks/use-owned";
import { BENCHMARK, ETFS, yahooSeriesId } from "@/lib/sources";
import { lastPoint, type Series } from "@/lib/series";
import type { PulseData } from "@/lib/view";

const CHART_WINDOWS=["1M","3M","6M","YTD","1Y","3Y","5Y"] as const satisfies readonly Window[];
const MEASURES=["Return","vs S&P 500"] as const;
type Measure=typeof MEASURES[number];
export const etfLines:LineSpec[]=ETFS.map(e=>({key:yahooSeriesId(e.symbol),name:e.symbol,color:e.color,dashed:e.symbol===BENCHMARK}));
const benchLine:LineSpec=etfLines.find(l=>l.name===BENCHMARK)!;
// Line colours by slot (the categorical palette also used for the capex companies). A picked fund keeps its slot until it is
// taken off, so the other lines never change colour.
const SLOTS=["#2a78d6","#eb6834","#1baf7a","#eda100","#e87ba4","#008300","#6250d6","#e34948"];
const PICKS=["AI ETFs",...LAYERS.map(l=>l.short)] as const;
const DEFAULT_PICKS:Record<LayerId,string[]>={A:["QQQ","RSP","IWM","IVW","IVE","MTUM"],B:["XLK","XLC","XLY","XLF","XLI","XLV","XLE","XLU"],C:["FAI","SMH","XSD","IGV","XSW","GRID","DTCR"]};
const padded=(list:string[])=>SLOTS.map((_,i)=>list[i]??null);
// Heat-map scale by window (the return that gets the full colour): longer windows move more.
const HEAT:Record<Window,number>={"1D":.02,"1W":.04,"1M":.08,"3M":.15,"6M":.2,"YTD":.25,"1Y":.3,"3Y":.6,"5Y":1};
const heat=(v:number|null,w:Window,relative:boolean)=>divHeat(v,HEAT[w]*(relative?.5:1));
const ppText=(v:number|null)=>v==null?"—":signed(v*100,1,false)+" pp";

export function MarketsPage({data}:{data:PulseData}){
  const [w,setW]=useState<typeof CHART_WINDOWS[number]>("1Y"),[measure,setMeasure]=useState<Measure>("Return");
  const [pick,setPick]=useState<typeof PICKS[number]>("AI ETFs");
  const [slots,setSlots]=useState<Record<LayerId,(string|null)[]>>(()=>({A:padded(DEFAULT_PICKS.A),B:padded(DEFAULT_PICKS.B),C:padded(DEFAULT_PICKS.C)}));
  const [sw,setSw]=useState<typeof CHART_WINDOWS[number]>("1Y"),[shownSpreads,setShownSpreads]=useState<string[]>(SPREADS.map(spreadKey));
  const owned=useOwned();
  const get=(symbol:string)=>data.series[yahooSeriesId(symbol)],spy=get(BENCHMARK);
  if(!spy&&!ETFS.some(e=>get(e.symbol)))return <Note>Prices have not been fetched yet. They come from Yahoo Finance; see Data sources on the Pulse page.</Note>;
  const ref=spy??ETFS.map(e=>get(e.symbol)).find(Boolean)!,last=lastPoint(ref);

  // Growth of 100: the AI ETFs as before, or a layer's picked funds, always against SPY (dashed).
  const layer=LAYERS.find(l=>l.short===pick);
  const toggle=(id:LayerId,symbol:string)=>setSlots(s=>{const list=[...s[id]],at=list.indexOf(symbol),free=list.indexOf(null);
    if(at>=0)list[at]=null;else if(free>=0)list[free]=symbol;return {...s,[id]:list};});
  const lines:LineSpec[]=layer?[...slots[layer.id].flatMap((symbol,i)=>symbol&&get(symbol)?[{key:yahooSeriesId(symbol),name:symbol,color:SLOTS[i]}]:[]),benchLine]:etfLines;
  const rows=rebased(lines.map(l=>data.series[l.key]).filter(Boolean),w);

  // Key spreads: ratio lines and return differences.
  const spreadPairs=SPREADS.flatMap((s,i)=>{const a=get(s.a),b=get(s.b);return a&&b?[{s,i,key:spreadKey(s),a,b}]:[];});
  const spreadLines:LineSpec[]=spreadPairs.filter(p=>shownSpreads.includes(p.key)).map(p=>({key:p.key,name:p.key,color:SLOTS[p.i]}));
  const spreadRows=relativeStrength(spreadPairs.filter(p=>shownSpreads.includes(p.key)),sw);
  const spreadCols:Column<typeof spreadPairs[number]>[]=[
    {key:"pick",label:"",className:"swatch-col",title:"Shown in the chart"},
    {key:"pair",label:"Spread",value:p=>p.key},
    {key:"note",label:"What it tells you"},
    ...WINDOWS.map(x=>({key:x,label:x,num:true,value:(p:typeof spreadPairs[number])=>spreadReturn(p.a,p.b,x)})),
  ];

  return <>
    <Box title="Growth of 100" note={`${layer?`${layer.title} against the S&P 500`:"AI ETFs against the S&P 500"} · from ${dayName(windowStart(ref,w))} to ${dayName(last?.date)}`}
      action={<div className="box-actions"><Segmented options={PICKS} value={pick} onChange={setPick} label="Funds charted"/><Segmented options={CHART_WINDOWS} value={w} onChange={setW} label="Chart period"/></div>}>
      <div className="box-body">
        {layer?<PickKey items={layer.etfs.filter(e=>e.symbol!==BENCHMARK).map(e=>({key:e.symbol,label:e.symbol,title:`${e.name}: ${e.note}`,missing:!get(e.symbol)}))}
          colorOf={k=>{const i=slots[layer.id].indexOf(k);return i<0?undefined:SLOTS[i];}} full={!slots[layer.id].includes(null)} onToggle={k=>toggle(layer.id,k)} extra={benchLine}/>
          :<ChartKey lines={etfLines}/>}
        <LinesChart rows={rows} lines={lines} format={v=>v.toFixed(0)} reference={100} height={320}/>
      </div>
      <p className="box-foot">Each line starts at 100 on the period&apos;s first close (a fund listed later, such as FAI in November 2024, starts at its first close). Adjusted closes, so dividends count.{layer&&` Click a fund above to add it or take it off (up to ${SLOTS.length} at a time); SPY is always shown.`}</p>
    </Box>
    {LAYERS.map(l=><LayerTable key={l.id} layer={l} get={get} spy={spy} measure={measure} setMeasure={setMeasure} owned={owned}/>)}
    <Box title="Key spreads" note={`Relative strength, ${sw} · return differences by period`} action={<Segmented options={CHART_WINDOWS} value={sw} onChange={setSw} label="Spread chart period"/>}>
      {spreadPairs.length?<>
        <div className="box-body"><ChartKey lines={spreadLines}/><LinesChart rows={spreadRows} lines={spreadLines} format={v=>v.toFixed(0)} reference={100} height={300}/></div>
        <div className="table-wrap"><SortTable rows={spreadPairs} columns={spreadCols} rowKey={p=>p.key} row={p=>{const on=shownSpreads.includes(p.key);return <tr className="clickable" onClick={()=>setShownSpreads(s=>on?s.filter(k=>k!==p.key):[...s,p.key])} title={on?"Click to remove from the chart":"Click to add to the chart"}>
          <td className="swatch" style={{background:on?SLOTS[p.i]:undefined}}><span className="sr-only">{on?"In chart":""}</span></td>
          <td><strong>{p.key}</strong></td><td className="name wide note-col muted">{p.s.note}</td>
          {WINDOWS.map(x=>{const v=spreadReturn(p.a,p.b,x);return <td key={x} className="number heat" style={{background:heat(v,x,true)}}>{ppText(v)}</td>;})}
        </tr>;}}/></div>
      </>:<p className="small-empty">The spreads appear once their funds&apos; prices are stored.</p>}
      <p className="box-foot">Lines: the first fund&apos;s close divided by the second&apos;s, rebased to 100 at the period&apos;s start; rising means the first is outperforming. Table: the first fund&apos;s return minus the second&apos;s, in percentage points. A line&apos;s end − 100 is instead the relative return, (1 + a) ÷ (1 + b) − 1; the two drift apart over long periods. Click a row to add it to the chart or take it off; headers sort.</p>
    </Box>
  </>;
}

// A layer's returns: one row per fund with its note, heat-shaded by window, sortable. "Since listing" appears when a fund in
// the layer is younger than five years; Held, with Portfolio Lab running and at least one fund held: your weight in the fund.
function LayerTable({layer,get,spy,measure,setMeasure,owned}:{layer:Layer;get:(symbol:string)=>Series|undefined;spy:Series|undefined;measure:Measure;setMeasure:(m:Measure)=>void;owned:Owned|null}){
  const relative=measure==="vs S&P 500";
  const value=(e:MarketEtf,x:Window)=>{
    const r=windowReturn(get(e.symbol),x);if(!relative)return r;
    const b=windowReturn(spy,x);return r==null||b==null||e.symbol===BENCHMARK?null:r-b;
  };
  const since=(e:MarketEtf)=>{
    const s=sinceListing(get(e.symbol));if(!s)return null;
    if(!relative)return {...s};
    const b=spy?returnSince(spy,s.date):null;return {date:s.date,value:b==null||e.symbol===BENCHMARK?null:s.value-b};
  };
  const young=layer.etfs.some(e=>sinceListing(get(e.symbol)));
  const held=(e:MarketEtf)=>owned?.names[e.symbol],heldMax=owned&&layer.etfs.some(held)?Math.max(...layer.etfs.map(e=>held(e)?.weight??0)):null;
  const columns:Column<MarketEtf>[]=[
    {key:"symbol",label:"ETF",value:e=>e.symbol},
    {key:"note",label:layer.column,value:e=>e.note},
    {key:"close",label:"Last close",num:true,value:e=>lastPoint(get(e.symbol))?.value},
    ...(heldMax!=null?[{key:"held",label:"Held",num:true,value:(e:MarketEtf)=>held(e)?.weight,title:"Your weight in the fund, from Portfolio Lab: its share of the portfolio's gross market value, options on it included"}]:[]),
    ...WINDOWS.map(x=>({key:x,label:x,num:true,value:(e:MarketEtf)=>value(e,x)})),
    ...(young?[{key:"since",label:"Since listing",num:true,value:(e:MarketEtf)=>since(e)?.value,title:"For a fund younger than five years: the return from its first close"}]:[]),
  ];
  const foot=layer.id==="A"?"IVW and IVE split the S&P 500 into its growth and value halves; RSP holds every member at the same weight. "
    :layer.id==="B"?"The AI trade cuts across sectors: NVDA sits in technology, GOOGL and META in communication services, AMZN in consumer discretionary, and the power build-out in industrials and utilities, so sector-level attribution alone isn't enough. "
    :"XSD and XSW hold their industries at equal weight, against the leaders in SMH and IGV (see Key spreads). ";
  return <Box title={`Layer ${layer.id} · ${layer.title}`} note={relative?"Return minus the S&P 500's (SPY), in percentage points":"Total return over each period"} action={<Segmented options={MEASURES} value={measure} onChange={setMeasure} label="Measure"/>}>
    <div className="table-wrap"><SortTable rows={layer.etfs} columns={columns} rowKey={e=>e.symbol} row={e=>{const s=get(e.symbol),lp=lastPoint(s),sl=since(e),h=held(e);return <tr id={`etf-${e.symbol}`} className={h?"held":undefined}>
      <td title={e.name}><strong>{e.symbol}</strong></td>
      <td className="name wide note-col">{e.note}{e.detail&&<span className="muted"> · {e.detail}</span>}</td>
      <td className="number">{s?money(lp?.value):<span className="muted">not fetched</span>}</td>
      {heldMax!=null&&<td className="number heat" style={h?{background:seqHeat(h.weight,heldMax)}:undefined} title={h?heldTitle(h):"Not held"}>{h?<strong>{heldPct(h.weight)}</strong>:""}</td>}
      {WINDOWS.map(x=>{const v=value(e,x);return <td key={x} className="number heat" style={{background:heat(v,x,relative)}}>{relative&&v!=null?ppText(v):signed(v)}</td>;})}
      {young&&<td className="number heat" style={{background:heat(sl?.value??null,"3Y",relative)}} title={sl?`First close ${dayName(sl.date)}`:undefined}>
        {sl?<>{relative&&sl.value!=null?ppText(sl.value):signed(sl.value)} <span className="muted">· {monthName(sl.date)}</span></>:""}</td>}
    </tr>;}}/></div>
    <p className="box-foot">{foot}A blank cell: the fund is younger than the period. Hover a symbol for the fund&apos;s name. Headers sort. Prices: Yahoo Finance daily adjusted closes (unofficial).{heldMax!=null&&" Held: your weight in the fund from Portfolio Lab (percentages only)."}</p>
  </Box>;
}

// The chart key for a layer: each fund is a button that adds it to the chart or takes it off; the benchmark is fixed.
function PickKey({items,colorOf,full,onToggle,extra}:{items:{key:string;label:string;title:string;missing:boolean}[];colorOf:(key:string)=>string|undefined;full:boolean;onToggle:(key:string)=>void;extra:LineSpec}){
  return <div className="chart-key pick-key small-text" role="group" aria-label="Funds in the chart">
    {items.map(i=>{const c=colorOf(i.key);return <button key={i.key} type="button" className="pick" aria-pressed={!!c} disabled={i.missing||(!c&&full)}
      title={i.missing?`${i.title} (no prices stored yet)`:i.title} onClick={()=>onToggle(i.key)}><i style={c?{background:c}:undefined}/>{i.label}</button>;})}
    <span><i className="dashed" style={{borderColor:extra.color}}/>{extra.name}</span>
  </div>;
}
