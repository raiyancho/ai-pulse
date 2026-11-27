import "./us-model.css";
import { useMemo, useState } from "react";
import { Box } from "@/components/dashboard";
import { Segmented } from "@/components/charts";
import { SCENARIOS, modelSummary, shipmentsBuild, spendBuild, trackedBuild, type Build, type Line, type Scenario } from "@/lib/tracker/us-model";
import type { Triangulation } from "@/lib/tracker/national";
import type { CapexQuarter } from "@/lib/capex";
import type { EconChip, EconDcAll, UsParam } from "@/lib/tracker/types";

// The US compute model laid out like a spreadsheet build: a summary of where each method lands (low, base, high), then each
// build line by line, with its reference, how it joins the line above (× ÷ − =), its unit, its values by period and the
// formula that makes it. Inputs (assumptions) are in blue, as in a financial model; results are boxed. One scenario switch
// drives Builds A and B.
const SCENARIO_NAMES:Record<Scenario,string>={low:"Low",base:"Base",high:"High"};
const NAMES=SCENARIOS.map(s=>SCENARIO_NAMES[s]);
export const fmt=(v:number|null|undefined,digits:number,percent=false)=>v==null||!Number.isFinite(v)?"—":percent?`${(v*100).toFixed(digits)}%`:v.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits});

export function ModelTable({build,caption}:{build:Build;caption?:string}){
  return <div className="table-wrap"><table className="model">
    {caption&&<caption className="sr-only">{caption}</caption>}
    <thead><tr><th className="ref" title="Line reference">Ref</th><th className="op"/><th className="label">Line</th><th className="unit">Unit</th>
      {build.columns.map(c=><th key={c.label} className="number">{c.label}<span className="col-sub">{c.sub}</span></th>)}<th className="formula">Formula</th></tr></thead>
    <tbody>{build.lines.map((l,i)=><ModelRow key={`${l.ref}|${l.label}|${i}`} l={l} span={build.columns.length}/>)}</tbody>
  </table></div>;
}
function ModelRow({l,span}:{l:Line;span:number}){
  if(l.kind==="head")return <tr className="m-head"><td className="ref"/><td className="op"/><td className="label" colSpan={2}>{l.label}</td>
    {l.texts?l.texts.map((t,i)=><td key={i} className="number col-date">{t}</td>):<td colSpan={span}/>}<td className="formula"/></tr>;
  return <tr className={`m-${l.kind}`}>
    <td className="ref">{l.ref}</td><td className="op">{l.op}</td><td className="label">{l.label}</td><td className="unit">{l.unit}</td>
    {l.cells.map((v,i)=><td key={i} className="number">{fmt(v,l.digits,l.percent)}</td>)}
    <td className="formula">{l.formula}</td>
  </tr>;
}

type Data={econ_chips:EconChip[];econ_dc_all:EconDcAll[];us_params:UsParam[]};
export function UsModel({d,capex,t}:{d:Data;capex:CapexQuarter[];t:Triangulation}){
  const [scenario,setScenario]=useState<Scenario>("base");
  const floorAt=useMemo(()=>(date:string)=>t.epoch.path.filter(p=>p.date<=date).at(-1)?.gw??null,[t]);
  const a=useMemo(()=>shipmentsBuild(d.econ_chips,d.us_params,scenario,floorAt),[d,scenario,floorAt]);
  const b=useMemo(()=>spendBuild(capex,d.us_params,scenario,d.econ_chips),[capex,d,scenario]);
  const c=useMemo(()=>trackedBuild(d.econ_dc_all),[d]);
  const summary=useMemo(()=>modelSummary(d.econ_chips,d.us_params,capex,t.epoch.floor,t.added.epoch),[d,capex,t]);
  const pickScenario=<Segmented options={NAMES} value={SCENARIO_NAMES[scenario]} onChange={v=>setScenario(SCENARIOS[NAMES.indexOf(v)])} label="Scenario"/>;
  return <>
    <Box title="Model summary" note={`GW${summary.asOf?`, running at ${summary.asOf}`:""} · each scenario takes every assumption at its low, central or high end`}>
      <div className="table-wrap"><table className="model model-summary"><thead><tr><th className="label">Method</th><th className="label">Measures</th>
        {SCENARIOS.map(s=><th key={s} className={`number${s===scenario?" col-picked":""}`}>{SCENARIO_NAMES[s]}</th>)}<th className="formula">From</th></tr></thead>
        <tbody>{summary.rows.map(r=><tr key={r.label} className={`m-${r.kind}`}><td className="label">{r.label}</td><td className="unit">{r.measures}</td>
          {SCENARIOS.map(s=><td key={s} className={`number${s===scenario?" col-picked":""}`}>{fmt(r.cells[s],2)}</td>)}<td className="formula">{r.note}</td></tr>)}</tbody>
      </table></div>
      <p className="box-foot">Low pairs the longest energizing lag with the least server overhead, the smallest US share and PUE, the smallest share of capex and the dearest GW; high the opposite. The best estimate is the shipments build, never below the tracked floor. The national studies (below) count every data center, as average power, so they are not on this scale.</p>
    </Box>
    {a&&<Box title="Build A · Accelerators shipped → US AI power" note="Epoch AI's chip sales, by calendar year; GW of rated power" action={pickScenario}>
      <ModelTable build={a} caption="Build A: accelerators shipped to US AI power"/>
      <div className="box-foot model-notes"><span className="m-key m-key-input">Blue</span> inputs (the scenario&apos;s assumption) · <span className="m-key m-key-result">boxed</span> the result · {a.notes.join(" ")}</div>
    </Box>}
    {b&&<Box title="Build B · Hyperscaler capex → AI capacity added" note="Microsoft, Alphabet, Amazon, Meta and Oracle; the latest four complete quarters" action={pickScenario}>
      <ModelTable build={b} caption="Build B: hyperscaler capex to AI capacity added"/>
      <div className="box-foot model-notes">{b.notes.join(" ")}</div>
    </Box>}
    <Box title="Build C · The tracked floor, site by site" note={`Epoch AI's ${c.total.count} US sites, IT power now`}>
      <div className="table-wrap"><table className="model"><thead><tr><th className="ref">#</th><th className="label">Site</th><th className="label">Owner</th><th className="label">Users</th><th className="number">IT power, MW</th><th className="number">Share</th></tr></thead>
        <tbody>
          {c.sites.map(s=><tr key={s.site} className="m-data"><td className="ref">{s.rank}</td><td className="label">{s.site}</td><td className="unit">{s.owner}</td><td className="unit">{s.users}</td><td className="number">{fmt(s.mw,0)}</td><td className="number">{fmt(s.mw/c.total.mw,1,true)}</td></tr>)}
          {c.rest.count>0&&<tr className="m-data"><td className="ref"/><td className="label">{c.rest.count} other US sites</td><td className="unit"/><td className="unit"/><td className="number">{fmt(c.rest.mw,0)}</td><td className="number">{fmt(c.rest.mw/c.total.mw,1,true)}</td></tr>}
          <tr className="m-result"><td className="ref">C</td><td className="label" colSpan={3}>Tracked floor ({fmt(c.total.mw/1000,2)} GW)</td><td className="number">{fmt(c.total.mw,0)}</td><td className="number">100%</td></tr>
          {t.chips&&<tr className="m-memo"><td className="ref"/><td className="label" colSpan={3}>Memo: as a share of Build A&apos;s US AI IT power (base)</td><td className="number"/><td className="number">{fmt(c.total.mw/1000/t.chips.mid,0,true)}</td></tr>}
        </tbody></table></div>
      <p className="box-foot">The largest AI data centers, with IT power dated from satellite imagery, permits and filings. Smaller sites and AI capacity inside general cloud regions are not tracked, so the total is a floor under Build A, not a rival estimate.</p>
    </Box>
  </>;
}
