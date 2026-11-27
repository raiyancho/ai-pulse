import "./scaling.css";
import "./tracker.css";
import { useEffect, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { Box } from "@/components/dashboard";
import { Segmented, axis } from "@/components/charts";
import { dayName, monthName, stamp } from "@/lib/format";
import { PUBLISHED, doublingText, fmt, predict, rangeText, rateText, tickFmt, yearOf, type Fit, type PriceLevel, type Pt, type ScalingView, type Trend, type TrendKey, type Unit, type Verdict } from "@/lib/scaling";

// Scaling laws: how the long-run trends behind AI are tracking. Every line is refitted on the server from Epoch AI's raw rows
// (GET /api/scaling), so a new chip, model or site moves it; each is set against the rate Epoch publishes.
const ts=(d:string)=>Date.parse(d.slice(0,10)+"T00:00:00Z");
const C={point:"var(--sc-point)",lead:"var(--sc-lead)",fit:"var(--sc-fit)",epoch:"var(--sc-epoch)",proj:"var(--sc-proj)",ink:"var(--ink)"};
const times=(v:number|null|undefined,log=true)=>v==null?"—":log?`${v>=10?v.toFixed(0):v.toFixed(2)}×`:`${v>=0?"+":"−"}${Math.abs(v).toFixed(1)}`;

type Layer={key:string;name:string;color:string;pts:Pt[];hollow?:boolean;bubbles?:boolean;big?:boolean};
type Seg={key:string;name:string;color:string;pts:{date:string;value:number}[];dashed?:boolean;step?:boolean;width?:number};
type Band={key:string;name:string;color:string;pts:{date:string;low:number;high:number}[]};
type Ref={value:number;label:string};
const fitSeg=(key:string,name:string,color:string,f:Fit|null,from?:string,to?:string,dashed=false):Seg[]=>f?[{key,name,color,dashed,pts:[from??f.from,to??f.to].map(date=>({date,value:predict(f,date)}))}]:[];

function Key({layers,segs,bands}:{layers:Layer[];segs:Seg[];bands:Band[]}){
  return <div className="chart-key small-text">
    {layers.map(l=><span key={l.key}><i className={l.hollow?"ring":"dot"} style={l.hollow?{borderColor:l.color}:{background:l.color}}/>{l.name}</span>)}
    {segs.filter(s=>s.name).map(s=><span key={s.key}><i className={s.dashed?"dashed":""} style={s.dashed?{borderColor:s.color}:{background:s.color}}/>{s.name}</span>)}
    {bands.map(b=><span key={b.key}><i style={{background:b.color,opacity:.25,height:8}}/>{b.name}</span>)}
  </div>;
}
// Points, fitted lines, a forecast band and reference levels on one chart, the values on a log axis (powers of ten; finer steps
// for a narrow range) unless log is false.
function TrendChart({unit,log=true,layers,segs=[],bands=[],refs=[],height=300}:{unit:Unit;log?:boolean;layers:Layer[];segs?:Seg[];bands?:Band[];refs?:Ref[];height?:number}){
  const y=(v:number)=>log?Math.log10(v):v;
  const dates=[...layers.flatMap(l=>l.pts.map(p=>p.date)),...segs.flatMap(s=>s.pts.map(p=>p.date)),...bands.flatMap(b=>b.pts.map(p=>p.date))];
  const vals=[...layers.flatMap(l=>l.pts.map(p=>p.value)),...segs.flatMap(s=>s.pts.map(p=>p.value)),...bands.flatMap(b=>b.pts.flatMap(p=>[p.low,p.high])),...refs.map(r=>r.value)].filter(v=>!log||v>0).map(y);
  if(!dates.length||!vals.length)return <div className="small-empty">No data stored yet.</div>;
  const x0=Math.min(...dates.map(ts)),x1=Math.max(...dates.map(ts)),lo=Math.min(...vals),hi=Math.max(...vals);
  const span=new Date(x1).getUTCFullYear()-new Date(x0).getUTCFullYear(),step=span>12?4:span>6?2:1,xTicks:number[]=[];
  for(let yr=new Date(x0).getUTCFullYear()+1;yr<=new Date(x1).getUTCFullYear();yr++)if(yr%step===0)xTicks.push(Date.UTC(yr,0,1));
  let y0=lo,y1=hi,yTicks:number[]|undefined;
  if(log){
    y0=Math.floor(lo);y1=Math.ceil(hi);
    if(y1-y0<=2){const fine=[-2,-1,0,1,2,3].flatMap(e=>[1,2,5].map(m=>Math.log10(m*10**e))).filter(t=>t>=lo-.15&&t<=hi+.15);y0=Math.min(lo,...fine)-.05;y1=Math.max(hi,...fine)+.05;yTicks=fine;}
    else{const by=y1-y0>9?2:1;yTicks=[];for(let t=y0;t<=y1;t+=by)yTicks.push(t);}
  }else{const by=hi-lo>60?20:10;y0=Math.floor(lo/by)*by;y1=Math.ceil(hi/by)*by;yTicks=[];for(let t=y0;t<=y1;t+=by)yTicks.push(t);}
  const rows=(pts:Pt[],bubbles?:boolean)=>pts.filter(p=>!log||p.value>0).map(p=>({t:ts(p.date),y:y(p.value),z:bubbles?p.size??0:1,pt:p}));
  return <><Key layers={layers} segs={segs} bands={bands}/><div className="chart-frame" style={{height}}><ResponsiveContainer width="100%" height="100%">
    <ComposedChart margin={{top:8,right:14,left:0,bottom:0}}>
      <CartesianGrid stroke="var(--chart-grid)"/>
      <XAxis dataKey="t" type="number" domain={[x0,x1]} ticks={xTicks} tickFormatter={v=>String(new Date(Number(v)).getUTCFullYear())} allowDataOverflow {...axis}/>
      <YAxis dataKey="y" type="number" domain={[y0,y1]} ticks={yTicks} tickFormatter={v=>tickFmt(unit,log?10**Number(v):Number(v))} width={70} allowDataOverflow {...axis}/>
      <ZAxis zAxisId="pt" dataKey="z" range={[26,26]}/>
      <ZAxis zAxisId="big" dataKey="z" range={[60,60]}/>
      <ZAxis zAxisId="bubble" dataKey="z" range={[14,520]}/>
      <Tooltip cursor={false} isAnimationActive={false} content={p=>{
        const pt=(p.payload??[]).map(x=>(x.payload as {pt?:Pt}|undefined)?.pt).find(Boolean);
        return p.active&&pt?<div className="sc-tip"><strong>{pt.label}</strong>{pt.org?<span className="muted"> · {pt.org}</span>:null}<br/>{dayName(pt.date)} · {fmt(unit,pt.value)}{pt.kind==="projected"?" (projected)":pt.kind==="announced"?" (announced)":""}{pt.size?` · $${(pt.size/1e9).toFixed(1)}B spent`:""}</div>:null;
      }}/>
      {bands.map(b=><Area key={b.key} data={b.pts.map(p=>({t:ts(p.date),band:[y(p.low),y(p.high)]}))} dataKey="band" stroke="none" fill={b.color} fillOpacity={.18} isAnimationActive={false}/>)}
      {refs.map(r=><ReferenceLine key={r.label} y={y(r.value)} stroke="var(--neg)" strokeDasharray="4 3" strokeOpacity={.7} label={{value:r.label,position:r.value===Math.max(...refs.map(x=>x.value))?"insideBottomLeft":"insideTopLeft",fontSize:10,fill:"var(--ink-2)"}}/>)}
      {layers.map(l=><Scatter key={l.key} data={rows(l.pts,l.bubbles)} dataKey="y" zAxisId={l.bubbles?"bubble":l.big?"big":"pt"} fill={l.hollow?"var(--bg)":l.color} fillOpacity={l.bubbles?.55:1} stroke={l.color} strokeWidth={l.hollow?1.5:0} isAnimationActive={false}/>)}
      {segs.map(s=><Line key={s.key} data={s.pts.map(p=>({t:ts(p.date),y:y(p.value)}))} dataKey="y" type={s.step?"stepAfter":"linear"} stroke={s.color} strokeWidth={s.width??(s.dashed?1.5:2)} strokeDasharray={s.dashed?"5 4":undefined} dot={false} activeDot={false} isAnimationActive={false}/>)}
    </ComposedChart></ResponsiveContainer></div></>;
}

const verdictText=(v:Verdict,falling=false)=>v==null?null:<span className={`sc-verdict ${v.replace(" ","-")}`}>{v==="in line"?"In line":v==="faster"?falling?"Falling faster":"Faster":falling?"Falling slower":"Slower"}</span>;
// One sentence per trend: our fit, Epoch's, the latest point against the line, and the last year's releases.
function Facts({t,what="releases"}:{t:Trend;what?:string}){
  const f=t.fit,p=t.published;
  return <div className="sc-facts">
    {f?<span>Refitted: <b>{rateText(f.rate,f.log)}</b> ({rangeText(f.low,f.high,f.log)}, 90% CI; {f.n} points from {monthName(f.from)}{f.log?`; ${doublingText(f.months,f.rate<1)}`:""})</span>:<span>Too few points to fit.</span>}
    <span>Epoch: <b>{rateText(p.rate,t.log)}</b>{p.low!=null?` (${rangeText(p.low,p.high,t.log)})`:""} {verdictText(t.verdict)}</span>
    {t.latest&&<span>Latest: {t.latest.label} ({monthName(t.latest.date)}), {fmt(t.unit,t.latest.value)}{t.latest.vsTrend!=null?`, ${times(t.latest.vsTrend,t.log)} the line`:""}</span>}
    {t.recent&&<span>Last 12 months: {t.recent.above} of {t.recent.n} {what} above the line{t.recent.median!=null?`, median ${times(t.recent.median,t.log)}`:""}</span>}
  </div>;
}

type ScoreRow={group:string;name:string;t?:Trend;level?:PriceLevel;note?:string};
function Scorecard({v}:{v:ScalingView}){
  const t=v.trends,gpt4=v.levels.find(l=>l.anchor==="GPT-4 (Mar 2023)");
  const rows:ScoreRow[]=[
    {group:"Hardware",name:"FLOP/s per watt, all accelerators",t:t.efficiency},{group:"Hardware",name:"FLOP/s per watt, frontier-training chips",t:t.leading},
    {group:"Hardware",name:"Memory bandwidth per chip",t:t.bandwidth},{group:"Hardware",name:"Peak FLOP/s per chip",t:t.flops},{group:"Hardware",name:"Performance per dollar, chips sold",t:t.ppd},
    {group:"Training",name:"Frontier training compute",t:t.compute},{group:"Training",name:"Frontier training power",t:t.power},{group:"Training",name:"Training run length",t:t.duration},
    {group:"Data centers",name:"Largest site: IT power",t:t.dcPower},{group:"Data centers",name:"Largest site: computing capacity",t:t.dcCompute},
    {group:"Models",name:"Price of GPT-4-level capability",level:gpt4},{group:"Models",name:"Capability frontier (ECI)",t:t.eci},
    {group:"Models",name:"Algorithmic progress (compute efficiency)",note:"Not refitted: compute needed for a given performance halves every ~8 months (5–14), about 2.8×/yr (1.8–5.3×). One study, no maintained dataset."},
  ];
  return <Box title="How each trend is tracking" note="Refitted from Epoch AI's raw data, against the rate Epoch publishes">
    <div className="table-wrap"><table className="tbl"><thead><tr><th>Trend</th><th>Fitted from</th><th className="number">Refitted</th><th>90% CI</th><th className="number">Epoch</th><th>Against Epoch</th><th>Latest</th><th className="number">vs line</th><th>Last 12 months</th></tr></thead>
      <tbody>{rows.map((r,i)=>{
        const head=i===0||rows[i-1].group!==r.group,g=head?<tr className="sc-group"><th colSpan={9}>{r.group}</th></tr>:null;
        if(r.note)return [g,<tr key={r.name}><td>{r.name}</td><td colSpan={8} className="wrap muted">{r.note}</td></tr>];
        if(r.level){const l=r.level,f=l.fit,p=PUBLISHED.price;return [g,<tr key={r.name}><td>{r.name} <span className="muted">(ECI ≥ {l.eci.toFixed(0)})</span></td><td>{monthName(l.records[0]?.date)}</td>
          <td className="number"><strong>{f?rateText(f.rate):"—"}</strong></td><td>{f?rangeText(f.low,f.high):""}</td><td className="number">{rateText(p.rate)}</td><td>{verdictText(l.verdict,true)}</td>
          <td className="name">{l.cheapest?`${l.cheapest.label}, ${fmt("usd",l.cheapest.value)}/M`:"—"}</td><td className="number" title="Today's cheapest against the line today">{l.cheapest&&f?times(l.cheapest.value/predict(f,v.today)):"—"}</td><td className="muted">{l.records.length} price records</td></tr>];}
        const x=r.t!,f=x.fit;
        return [g,<tr key={r.name}><td>{r.name}</td><td>{f?monthName(f.from):"—"}</td><td className="number"><strong>{f?rateText(f.rate,f.log):"—"}</strong></td><td>{f?rangeText(f.low,f.high,f.log):""}</td>
          <td className="number">{rateText(x.published.rate,x.log)}{x.published.live?"":"*"}</td><td>{verdictText(x.verdict)}</td>
          <td className="name" title={x.latest?.label}>{x.latest?`${x.latest.label}, ${fmt(x.unit,x.latest.value)}`:"—"}</td><td className="number">{times(x.latest?.vsTrend,x.log)}</td>
          <td className="muted">{x.recent?`${x.recent.above} of ${x.recent.n} above`:"none"}</td></tr>];
      })}</tbody></table></div>
    <p className="box-foot">Refitted: least squares on the log of each measure against its date (the ECI frontier on the score itself), with the slope&apos;s 90% confidence interval. Against Epoch: in line when the two ranges overlap. vs line: the latest point divided by the fitted line on its date (the ECI frontier: points above it; a price: today&apos;s cheapest against the line today). Last 12 months: the points fitted in the past year that sit above the line. Epoch&apos;s rates come from its Trends page (read weekly{v.publishedAsOf?`, updated ${dayName(v.publishedAsOf)}`:""}) or, starred, from the paper or data insight each links below.</p>
  </Box>;
}

const PALETTE:[RegExp,string][]=[[/^H100|^H20|^H800/,"#eb6834"],[/^B[23]00|^GB/,"#2a78d6"],[/^A100|^A800/,"#20b2aa"],[/^TPU/,"#1baf7a"],[/^Trainium/,"#eda100"],[/^MI/,"#8e44ad"],[/^Ascend|^Siyuan/,"#c0392b"]];
const chipColor=(n:string)=>PALETTE.find(([r])=>r.test(n))?.[1]??"#9a9a9a";

function HardwareBoxes({v}:{v:ScalingView}){
  const t=v.trends,[mode,setMode]=useState<"Memory bandwidth"|"Peak compute">("Memory bandwidth");
  const eff=t.efficiency,bw=mode==="Memory bandwidth"?t.bandwidth:t.flops,wall=t.bandwidth.fit&&t.flops.fit?t.bandwidth.fit.rate/t.flops.fit.rate:null;
  const groups=[...new Set(t.ppd.points.map(p=>p.label))].sort();
  return <>
    <Box title="Energy efficiency: FLOP/s per watt" note="16-bit-equivalent peak FLOP/s ÷ TDP, every accelerator released since 2008 (log scale)">
      <div className="box-body"><Facts t={eff} what="chips"/>
        <TrendChart unit="flopsw" layers={[{key:"all",name:"Accelerators",color:C.point,pts:eff.points.filter(p=>p.kind!=="record")},{key:"lead",name:"Chips frontier models were trained on",color:C.lead,pts:eff.points.filter(p=>p.kind==="record"),big:true}]}
          segs={[...fitSeg("fit","Refitted trend, all",C.fit,eff.fit),...fitSeg("lead","Refitted trend, frontier-training chips",C.lead,t.leading.fit,undefined,undefined,true)]}/>
        <p className="small-text">Frontier-training chips: <b>{t.leading.fit?rateText(t.leading.fit.rate):"—"}</b>{t.leading.fit?` (${rangeText(t.leading.fit.low,t.leading.fit.high)})`:""} against Epoch&apos;s 1.4×/yr for leading GPUs and TPUs {verdictText(t.leading.verdict)}. {t.leading.latest?`The newest, ${t.leading.latest.label}, sits at ${times(t.leading.latest.vsTrend)} its line.`:""}</p>
      </div>
      <p className="box-foot">Performance is Epoch&apos;s Total Processing Performance (peak operations per second × bit width) ÷ 16, so FP8 and FP4 count at the speed-ups they give, as in Epoch&apos;s chart; where Epoch has not yet filled it in for a new chip, it is worked out the same way from the chip&apos;s per-format peaks. Chips with no published TDP (Vera Rubin, MI455X for now) have no efficiency. Frontier-training chips are those Epoch lists as training hardware for a frontier model. Peak figures on spec sheets, not what training achieves.</p>
    </Box>
    <Box title="Memory bandwidth against compute per chip" note="Per accelerator, since 2008 (log scale)" action={<Segmented options={["Memory bandwidth","Peak compute"] as const} value={mode} onChange={setMode} label="Hardware measure"/>}>
      <div className="box-body"><Facts t={bw} what="chips"/>
        <TrendChart unit={bw.unit} layers={[{key:"chips",name:mode==="Memory bandwidth"?"Memory bandwidth":"Peak FLOP/s (16-bit equivalent)",color:C.point,pts:bw.points.filter(p=>p.kind!=="announced")},{key:"ann",name:"Announced",color:C.proj,pts:bw.points.filter(p=>p.kind==="announced"),hollow:true}]}
          segs={fitSeg("fit","Refitted trend",C.fit,bw.fit)}/>
        {wall!=null&&<p className="small-text">The memory wall: peak compute per chip grows {rateText(t.flops.fit!.rate)} and bandwidth {rateText(t.bandwidth.fit!.rate)}, so each FLOP/s gets {Math.round((1-wall)*100)}% fewer bytes a second every year. Inference on large models is mostly limited by bandwidth, which is why HBM generations matter as much as FLOP/s.</p>}
      </div>
      <p className="box-foot">Epoch&apos;s 1.35×/yr for compute (doubling every 2.3 years) is from 2023 and counts each chip at one precision; counting FP8 and FP4 speed-ups, as here, gives the faster line. Bandwidth is the chip&apos;s HBM or GDDR bandwidth.</p>
    </Box>
    <Box title="Performance per dollar of AI chips sold" note="8-bit performance per dollar, × an H100 at $26,000; each bubble a chip in a quarter, sized by spending (log scale)">
      <div className="box-body"><Facts t={t.ppd} what="quarters"/>
        <TrendChart unit="rel" height={320} layers={groups.map(g=>({key:g,name:g,color:chipColor(g),pts:t.ppd.points.filter(p=>p.label===g),bubbles:true}))}
          segs={[{key:"avg",name:"All chips sold that quarter (spending-weighted)",color:C.ink,width:2,pts:v.quarters.filter(q=>q.date>="2023-01-01").map(q=>({date:q.date,value:q.value}))},...fitSeg("fit","Refitted trend",C.fit,t.ppd.fit,undefined,undefined,true)]}/>
      </div>
      <p className="box-foot">Each quarter: the H100-equivalents of every chip Epoch counts as sold (8-bit peak relative to an H100) ÷ the dollars spent on them, so widely sold chips weigh most; nominal dollars. Fitted to complete quarters since 2023; the quarter Epoch marks incomplete is drawn but not fitted. Epoch&apos;s 1.49×/yr (1.45× in nominal dollars) counts FP4 through Total Processing Performance and deflates to 2025 dollars, so Blackwell&apos;s FP4 doubles its figure there; at 8-bit the gain is smaller. Google&apos;s and Amazon&apos;s chips are priced near cost, Nvidia&apos;s at sale price. Chips without a price (Trainium1) are left out.</p>
    </Box>
  </>;
}

function TrainingBoxes({v}:{v:ScalingView}){
  const t=v.trends,c=t.compute,p=t.power,today=v.today,end="2030-12-31",SHOWN="2010-01-01";
  const base=p.fit?predict(p.fit,today):null,grow=(r:number)=>(d:string)=>base!*r**(yearOf(d)-yearOf(today));
  const steps=[today,"2027-12-31","2028-12-31","2029-12-31",end];
  const dc=t.dcPower.points.filter(x=>x.kind==="point").at(-1),plan=t.dcPower.points.at(-1);
  const ours2030=p.fit&&base?grow(p.fit.rate)(end):null;
  return <>
    <Box title="Frontier training compute" note="FLOP to train each frontier model (log scale)">
      <div className="box-body"><Facts t={c} what="models"/>
        <TrendChart unit="flop" layers={[{key:"m",name:"Frontier models",color:C.point,pts:c.points.filter(x=>x.date>=SHOWN&&x.date<c.from)},{key:"f",name:`Fitted (from ${c.from.slice(0,4)})`,color:C.lead,pts:c.points.filter(x=>x.date>=c.from)}]}
          segs={fitSeg("fit","Refitted trend",C.fit,c.fit,undefined,today)}/>
      </div>
      <p className="box-foot">Epoch&apos;s frontier models since 2010: those among the largest by training compute when they came out, with Epoch&apos;s compute estimates (often inferred from cluster size and training time). Labs stopped publishing compute for most models, so recent points are sparse and estimated.</p>
    </Box>
    <Box title="Frontier training power, and where the trends lead by 2030" note="Power drawn by each frontier training run, W (log scale)">
      <div className="box-body"><Facts t={p} what="runs"/>
        <TrendChart unit="watts" height={320} layers={[{key:"m",name:"Frontier training runs",color:C.lead,pts:p.points.filter(x=>x.date>=SHOWN)}]}
          segs={[...fitSeg("fit","Refitted trend",C.fit,p.fit,undefined,today),...(base?[{key:"ours",name:`Refitted rate to 2030 (${rateText(p.fit!.rate)})`,color:C.fit,dashed:true,pts:steps.map(d=>({date:d,value:grow(p.fit!.rate)(d)}))},
            {key:"epoch",name:"Epoch's forecast, 2.6×/yr",color:C.epoch,dashed:true,pts:steps.map(d=>({date:d,value:grow(2.6)(d)}))}]:[])]}
          bands={base?[{key:"band",name:"Epoch's 2.2–2.9×/yr range",color:C.epoch,pts:steps.map(d=>({date:d,low:grow(2.2)(d),high:grow(2.9)(d)}))}]:[]}
          refs={[...(dc?[{value:dc.value*1e6,label:`Largest data center now: ${dc.label}, ${fmt("mw",dc.value)} IT`}]:[]),...(plan&&plan.kind==="projected"?[{value:plan.value*1e6,label:`Largest projected: ${plan.label}, ${fmt("mw",plan.value)} (${monthName(plan.date)})`}]:[])]}/>
        <p className="small-text">Power grows as compute ÷ (energy efficiency × run length): {c.fit?rateText(c.fit.rate):"—"} ÷ ({t.leading.fit?rateText(t.leading.fit.rate):"—"} × {t.duration.fit?rateText(t.duration.fit.rate):"—"}) ≈ <b>{c.fit&&t.leading.fit&&t.duration.fit?rateText(c.fit.rate/(t.leading.fit.rate*t.duration.fit.rate)):"—"}</b>, against {p.fit?rateText(p.fit.rate):"—"} measured. On the refitted rate the largest run would draw {fmt("watts",ours2030)} by the end of 2030; Epoch&apos;s forecast is 4–16 GW. Run length: {t.duration.fit?rateText(t.duration.fit.rate):"—"} since 2018 (Epoch: 26–50% a year so far, 10–20% expected to 2030).</p>
      </div>
      <p className="box-foot">Training power draw is Epoch&apos;s estimate for the whole cluster during the run (chips, servers and data-center overhead), from its chip count and type. The forecast lines start from the refitted trend&apos;s value today; Epoch&apos;s own starts from its 2025 baseline. The reference lines are single data centers&apos; IT power, so a run drawing more than one site holds needs several sites (Google has trained across campuses).</p>
    </Box>
  </>;
}

function DataCenterBox({v}:{v:ScalingView}){
  const [mode,setMode]=useState<"IT power"|"Computing capacity">("IT power"),t=mode==="IT power"?v.trends.dcPower:v.trends.dcCompute;
  const last=t.points.at(-1),proj=t.points.filter(p=>p.kind==="projected");
  return <Box title="The largest AI data center" note="Each time a site beat every one before it (log scale); hollow: Epoch's projected records" action={<Segmented options={["IT power","Computing capacity"] as const} value={mode} onChange={setMode} label="Data-center measure"/>}>
    <div className="box-body"><Facts t={t} what="records"/>
      <TrendChart unit={t.unit} layers={[{key:"obs",name:"Record (observed)",color:C.lead,pts:t.points.filter(p=>p.kind==="point"),big:true},{key:"proj",name:"Record (projected)",color:C.proj,pts:proj,hollow:true}]}
        segs={[...fitSeg("fit","Refitted trend",C.fit,t.fit),...fitSeg("ext","Trend extended",C.fit,t.fit,t.fit?.to,last?.date,true)]}/>
      {t.fit&&proj.length>0&&<p className="small-text">Projected records against the trend: {proj.map(p=>`${p.label} (${monthName(p.date)}) ${times(p.value/predict(t.fit!,p.date))}`).join("; ")}.</p>}
    </div>
    <p className="box-foot">From Epoch&apos;s data-center timelines: every dated milestone at every tracked site, in date order, kept when it beat all before it. Fitted to observed records since {t.from.slice(0,7)} (Epoch&apos;s window); records after today are Epoch&apos;s projections from construction plans and stay out of the fit. Computing capacity is H100-equivalents at 8-bit. For total US capacity, see the US compute page.</p>
  </Box>;
}

const LEVEL_COLORS=["#eb6834","#2a78d6","#1baf7a","#8e44ad"];
function PriceBox({v}:{v:ScalingView}){
  const L=v.levels,today=v.today;
  return <Box title="Price to reach a capability level" note="Cheapest model scoring at or above each level's ECI, $ per million tokens (3:1 input:output; log scale)">
    <div className="box-body">
      <TrendChart unit="usd" height={320} layers={L.map((l,i)=>({key:l.anchor,name:`${l.anchor} level (ECI ≥ ${l.eci.toFixed(0)})`,color:LEVEL_COLORS[i],pts:l.records,big:true}))}
        segs={L.flatMap((l,i)=>[{key:`s-${l.anchor}`,name:"",color:LEVEL_COLORS[i],step:true,width:1.2,pts:[...l.records.map(r=>({date:r.date,value:r.value})),...(l.cheapest?[{date:today,value:l.cheapest.value}]:[])]},
          ...fitSeg(`f-${l.anchor}`,"",LEVEL_COLORS[i],l.fit,undefined,undefined,true)])}/>
      <div className="table-wrap"><table className="tbl"><thead><tr><th>Level</th><th className="number">ECI ≥</th><th>First reached</th><th className="number">Price then</th><th>Cheapest now</th><th className="number">Price</th><th className="number">Cheaper by</th><th className="number">Refitted</th><th className="number">On trend today</th><th>Records</th></tr></thead>
        <tbody>{L.map((l,i)=>{const first=l.records[0],now=l.cheapest;return <tr key={l.anchor}>
          <td><i className="lab-dot" style={{background:LEVEL_COLORS[i]}}/>{l.anchor}</td><td className="number">{l.eci.toFixed(1)}</td><td>{first?`${first.label}, ${monthName(first.date)}`:"—"}</td><td className="number">{fmt("usd",first?.value)}</td>
          <td className="name" title={now?.label}>{now?`${now.label} (${monthName(now.date)})`:"—"}</td><td className="number">{fmt("usd",now?.value)}</td><td className="number">{first&&now?`${Math.round(first.value/now.value).toLocaleString("en-US")}×`:"—"}</td>
          <td className="number"><strong>{l.fit?rateText(l.fit.rate):"too recent"}</strong></td><td className="number">{l.fit?fmt("usd",predict(l.fit,today)):"—"}</td><td className="muted">{l.records.length} of {l.qualifying} models</td></tr>;})}</tbody></table></div>
      {L.filter(l=>l.fit&&l.cheapest&&yearOf(today)-yearOf(l.cheapest.date)>=.5).map(l=><p key={l.anchor} className="small-text">{l.anchor} level: nothing cheaper among the priced ECI models since {l.cheapest!.label} ({monthName(l.cheapest!.date)}); at {rateText(l.fit!.rate)} it would cost {fmt("usd",predict(l.fit!,today))} today, so it sits {times(l.cheapest!.value/predict(l.fit!,today))} above the line. Small models that would reach it more cheaply may not be scored on the ECI.</p>)}
    </div>
    <p className="box-foot">Epoch&apos;s method on Epoch&apos;s Capabilities Index: for each level (the score of a reference model), every model at or above it in release order, kept when cheaper than all before it, then a log-linear fit (four records over a year or more). Epoch found 9–900× a year across benchmarks and levels (median 50×; GPT-4-level science questions 40×), with reasoning models left out; here they are in, since most models now reason. Prices are today&apos;s list prices on OpenRouter ({v.eciCoverage.priced} of {v.eciCoverage.models} ECI models matched by name), kept once seen, so a model whose price was cut counts at the lower price and a model retired before tracking began has none: early declines read low. Price per token, not per task: reasoning models spend more tokens on the same question.</p>
  </Box>;
}

function EciBox({v}:{v:ScalingView}){
  const t=v.trends.eci;
  return <Box title="Capability frontier" note="Epoch Capabilities Index by release date; the frontier is each new best">
    <div className="box-body"><Facts t={t} what="frontier models"/>
      <TrendChart unit="eci" log={false} layers={[{key:"all",name:"Models",color:C.point,pts:t.points.filter(p=>p.kind!=="record")},{key:"top",name:"New best",color:C.lead,pts:t.points.filter(p=>p.kind==="record"),big:true}]}
        segs={fitSeg("fit",`Refitted frontier since ${monthName(t.from)}`,C.fit,t.fit)}/>
    </div>
    <p className="box-foot">The ECI puts every model on one scale from its scores across Epoch&apos;s benchmarks (GPT-5 = 150). Epoch measures +14 points a year since the first reasoning models (September 2024), against +6 for earlier models; a straight-line fit to the new bests since then.</p>
  </Box>;
}

export function ScalingPage({stamp:fetched}:{stamp:string|null}){
  const [view,setView]=useState<ScalingView|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    fetch("/api/scaling",{cache:"no-store",headers:{"X-Pulse-Request":"1"}}).then(async r=>{const d=await r.json() as ScalingView&{error?:string};if(!r.ok)throw new Error(d.error||"The request failed.");return d;})
      .then(d=>{if(live)setView(d);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the stored data.");});
    return ()=>{live=false;};
  },[fetched]);
  if(!view)return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Loading the scaling trends…</div>;
  if(!view.trends.efficiency.points.length)return <div className="note">Epoch AI&apos;s data isn&apos;t stored yet. It arrives with the next refresh (weekdays from 7:30, or Refresh data above).</div>;
  return <div className="scaling">
    <p className="lede-text">The trends behind AI progress, refitted from the raw rows of Epoch AI&apos;s maintained databases each time they change, so a new chip, model or data center moves the line. Each is set against the rate Epoch publishes, with the latest point and the past year&apos;s releases measured against the line. Data as of {stamp(view.fetchedAt)}.</p>
    <Scorecard v={view}/>
    <HardwareBoxes v={view}/>
    <TrainingBoxes v={view}/>
    <DataCenterBox v={view}/>
    <PriceBox v={view}/>
    <EciBox v={view}/>
    <NotTracked/>
    <SourcesList v={view}/>
  </div>;
}

function NotTracked(){
  return <Box title="Left out, and why">
    <ul className="box-body sc-list">
      <li><b>Algorithmic progress (compute efficiency).</b> The compute needed to reach a given performance has halved about every 8 months (95% CI 5–14; <a href="https://epoch.ai/publications/algorithmic-progress-in-language-models" target="_blank" rel="noreferrer">Epoch, 2024</a>), roughly 3× a year of &quot;effective compute&quot; on top of physical compute. It comes from one study of pretraining up to 2023, with no maintained dataset, so it cannot be refitted; the price-per-capability line above is the closest live measure of the same gains reaching users.</li>
      <li><b>Total US AI data-center capacity</b> (Epoch and EPRI&apos;s 2030 scenarios, 35–75 GW): the US compute page already estimates it from Epoch&apos;s tracked sites, chip shipments and capex, against the national studies. Tracked sites alone are a floor whose coverage grows, so their growth rate overstates the total&apos;s.</li>
      <li><b>Adoption of new number formats</b> (3–4 years per cycle on Epoch&apos;s Trends page): a handful of transitions, too few points for a rate.</li>
      <li><b>Training cost</b> (3.5×/yr) and <b>the stock of AI compute</b> (3.4×/yr): spending rather than efficiency; the chip stock is charted on the AI economy page.</li>
      <li><b>Vendor spec pages and launch feeds.</b> Epoch adds new chips and models with sourced specs, usually within weeks of release, and its files carry content tags, so a daily check costs a few 304s; scraping Nvidia&apos;s, AMD&apos;s or Google&apos;s pages would add fragile parsers for the same numbers. Prices are the exception (Epoch has none maintained), so they come from OpenRouter&apos;s public model list.</li>
    </ul>
  </Box>;
}

const SRC:[string,string,string][]=[
  ["ML hardware database","https://epoch.ai/data/machine-learning-hardware","ml_hardware.csv: release date, per-format peaks, TDP, memory bandwidth"],
  ["AI models (frontier)","https://epoch.ai/data/ai-models","frontier_ai_models.csv: training compute, power draw, run length, training hardware"],
  ["AI chip sales","https://epoch.ai/data/ai-chip-sales","chips sold by quarter with H100-equivalents and dollars"],
  ["AI data centers","https://epoch.ai/data/ai-data-centers","site timelines: IT power and H100-equivalents by date"],
  ["Epoch Capabilities Index","https://epoch.ai/eci","eci_scores.csv: one capability score per model"],
  ["Trends in AI","https://epoch.ai/trends","the published rates, read weekly"],
  ["OpenRouter model list","https://openrouter.ai/api/v1/models","list prices per token, public, no key"],
];
function SourcesList({v}:{v:ScalingView}){
  const keys:TrendKey[]=["leading","flops","ppd","power","dcPower","dcCompute","price"];
  return <Box title="Sources" note="Epoch AI's data and research are CC-BY; credit Epoch AI">
    <div className="table-wrap"><table className="tbl"><tbody>
      {SRC.map(([n,u,w])=><tr key={n}><td><a href={u} target="_blank" rel="noreferrer">{n}</a></td><td className="wrap muted">{w}</td></tr>)}
      {keys.map(k=>{const p=PUBLISHED[k];return <tr key={k}><td><a href={p.url} target="_blank" rel="noreferrer">{p.source}</a>*</td><td className="wrap muted">{rateText(p.rate,true)}: {p.basis}{p.asOf?` (${dayName(p.asOf)})`:""}</td></tr>;})}
    </tbody></table></div>
    <p className="box-foot">Checked each weekday from 7:30 ET with the files&apos; content tags (an unchanged file costs a 304); last data {stamp(v.fetchedAt)}.</p>
  </Box>;
}
