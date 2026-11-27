import "./chain.css";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Box } from "@/components/dashboard";
import { Segmented } from "@/components/charts";
import { compareValues, nextSort, type Sort, type SortValue } from "@/components/sort-table";
import { CHAIN_WINDOWS, STAGES, type ChainRow, type ChainSegment, type ChainView, type ChainWindow } from "@/lib/chain";
import { dayName, divHeat, seqHeat, signed } from "@/lib/format";
import { heldPct, heldTitle, type Held, type Owned } from "@/lib/owned";
import { useOwned } from "@/hooks/use-owned";

// The supply chain map: every basket from chipmaking tools to the hyperscalers, as a map of stages (one tile per basket, its
// return shaded) and a table of one-line rows like Portfolio Lab's holdings, each with its basket's colour on the left. By
// basket, a basket's row opens to its companies; All companies lists every one in a single sortable table. A company's row
// opens to what it does and how it is exposed to AI in full. With Portfolio Lab running, the names you hold show their weight in
// the portfolio and each basket its total (hooks/use-owned); #supply-chain/NVDA opens a company's row.
// Heat-map scale by window (the return that gets the full colour): single stocks move more than the ETFs on Markets.
const HEAT:Record<ChainWindow,number>={"1D":.03,"1M":.12,"YTD":.5,"1Y":.6};
const MODES=["By basket","All companies"] as const;
type Mode=typeof MODES[number];
// A reference map of the chip supply chain, linked at the top of the map.
const RESOURCE="https://chipsupplychain.org/#/";
const OPEN_KEY="chain-open",WINDOW_KEY="chain-window",MODE_KEY="chain-mode";
const saved=<T,>(key:string,fallback:T,ok:(v:unknown)=>v is T):T=>{try{const v=JSON.parse(localStorage.getItem(key)??"null");return ok(v)?v:fallback;}catch{return fallback;}};
const remember=(key:string,v:unknown)=>{try{localStorage.setItem(key,JSON.stringify(v));}catch{/* private window: not remembered */}};
const isStrings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==="string");
const isWindow=(v:unknown):v is ChainWindow=>CHAIN_WINDOWS.includes(v as ChainWindow);
const isMode=(v:unknown):v is Mode=>MODES.includes(v as Mode);

// A close in its listing's currency: whole units from 1,000 (yen, won, NT$), else cents.
// A market cap in US dollars: "$4.94T", "$604B", "$35.6B", "$459M"; and in its own currency for the hover ("¥21.61T").
const usdCap=(v:number|null)=>v==null?"—":v>=1e12?`$${(v/1e12).toFixed(2)}T`:v>=1e9?`$${(v/1e9).toFixed(v>=1e11?0:1)}B`:`$${(v/1e6).toFixed(0)}M`;
function localCap(c:ChainRow){
  if(!c.capLocal)return "No market cap from Yahoo yet";
  let local:string;try{local=new Intl.NumberFormat("en-US",{style:"currency",currency:c.capLocal.currency,notation:"compact",maximumFractionDigits:2}).format(c.capLocal.value);}catch{local=`${c.capLocal.value.toExponential(2)} ${c.capLocal.currency}`;}
  return `${local} (${c.capLocal.currency})${c.capAt?` as of ${dayName(c.capAt)}`:""}`;
}
function price(v:number|null,currency:string|null){
  if(v==null)return "—";
  const digits=v>=1000?0:2;
  try{return new Intl.NumberFormat("en-US",{style:"currency",currency:currency??"USD",minimumFractionDigits:digits,maximumFractionDigits:digits}).format(v);}
  catch{return v.toFixed(digits);}
}
type Item={c:ChainRow;s:ChainSegment};
const hashSymbol=()=>{try{return decodeURIComponent(window.location.hash.split("/")[1]??"").trim().toUpperCase();}catch{return "";}};
const matches=({c}:Item,q:string)=>[c.name,c.symbol,c.country,c.what,c.ai].some(x=>x.toLowerCase().includes(q));
const sortValue=({c,s}:Item,key:string,owned:Owned|null):SortValue=>key==="held"?owned?.names[c.symbol]?.weight:key==="symbol"?c.symbol:key==="name"?c.name:key==="basket"?s.title:key==="country"?c.country:key==="cap"?c.marketCap:key==="rev"?c.revenue?.yoy:c.returns[key as ChainWindow];
// flat: only under All companies; held: only while Portfolio Lab answers.
type Col={key:string;label:string;num?:boolean;title?:string;flat?:boolean;held?:boolean};
const COLUMNS:Col[]=[
  {key:"symbol",label:"Ticker"},
  {key:"name",label:"Company"},
  {key:"basket",label:"Basket",flat:true},
  {key:"what",label:"What it does",title:"Open a row for the full description and its AI exposure"},
  {key:"country",label:"Country"},
  {key:"held",label:"Held",num:true,held:true,title:"Your weight in the name, from Portfolio Lab: its share of the portfolio's gross market value, options on it included; a basket's row adds up its companies"},
  {key:"cap",label:"Mkt cap",num:true,title:"Market cap in US dollars (hover for the local currency); each basket lists its largest companies first"},
  {key:"last",label:"Last",num:true,title:"The latest close, in the listing's currency"},
  ...CHAIN_WINDOWS.map(w=>({key:w,label:w,num:true,title:w==="1D"?"The last session's return":`Return over ${w==="YTD"?"the year to date":w==="1M"?"one month":"one year"}`})),
  {key:"rev",label:"Revenue y/y",num:true,title:"The latest reported quarter (SEC) or month (MOPS) against a year earlier, where AI Pulse stores the company's revenue"},
];
// A basket's own figure for a column, so a header click orders the baskets as well as the companies inside them: its combined
// market cap, its return, or its name. Columns a basket has no figure for (ticker, country, revenue) leave the chain's order.
const basketValue=(s:ChainSegment,key:string,owned:Owned|null):SortValue=>key==="held"?owned?.baskets[s.id]?.weight:key==="cap"?s.marketCap:key==="name"||key==="basket"?s.title:CHAIN_WINDOWS.includes(key as ChainWindow)?s.basket[key as ChainWindow]:undefined;
const SORTABLE=new Set(["symbol","name","basket","country","held","cap",...CHAIN_WINDOWS,"rev"]);

function Header({c,sort,onSort,flat}:{c:Col;sort:Sort|null;onSort:(s:Sort|null)=>void;flat:boolean}){
  if(!SORTABLE.has(c.key))return <th className={c.num?"number":undefined} title={c.title}>{c.label}</th>;
  const active=sort?.key===c.key;
  return <th className={c.num?"number":undefined} title={c.title} aria-sort={active?(sort!.dir==="asc"?"ascending":"descending"):"none"}>
    <button type="button" className={active?"sort active":"sort"} title={`${c.title?`${c.title} · `:""}click to sort${flat?"":" the baskets and the companies inside them"}`} onClick={()=>onSort(nextSort(sort,c.key,!!c.num))}>{c.label}<span className="sort-arrow" aria-hidden="true">{active?(sort!.dir==="asc"?"▲":"▼"):"↕"}</span></button></th>;
}

function CompanyRows({item:{c,s},flat,open,onToggle,span,held,heldMax}:{item:Item;flat:boolean;open:boolean;onToggle:()=>void;span:number;held:Held|null|undefined;heldMax:number|null}){
  return <>
    <tr id={`chain-co-${c.symbol}`} className={`clickable chain-company${open?" open":""}${held?" held":""}`} onClick={onToggle}>
      <td className="swatch" style={{background:s.color}} title={s.title}/>
      <td className="chain-sym"><button type="button" className="row-toggle" aria-expanded={open} title={open?"Collapse":`${c.name}: what it does and its AI exposure`} onClick={e=>{e.stopPropagation();onToggle();}}><span className="caret">{open?"▾":"▸"}</span><strong>{c.symbol}</strong></button></td>
      <td className="name" title={c.name}>{c.name}</td>
      {flat&&<td className="muted chain-basket" title={s.blurb}>{s.title}</td>}
      <td className="chain-what" title={`${c.what}. AI: ${c.ai}`}>{c.what}</td>
      <td className="muted">{c.country}</td>
      {heldMax!=null&&<td className="number heat" style={held?{background:seqHeat(held.weight,heldMax)}:undefined} title={held?heldTitle(held):"Not held"}>{held?<strong>{heldPct(held.weight)}</strong>:""}</td>}
      <td className="number" title={localCap(c)}>{usdCap(c.marketCap)}</td>
      <td className="number" title={c.date?`Close on ${dayName(c.date)}${c.currency?` (${c.currency})`:""}`:"Not fetched yet"}>{price(c.close,c.currency)}</td>
      {CHAIN_WINDOWS.map(w=><td key={w} className="number heat" style={{background:divHeat(c.returns[w],HEAT[w])}}>{signed(c.returns[w])}</td>)}
      <td className="number" title={c.revenue?`${c.revenue.label} from ${c.revenue.source}`:undefined}>{c.revenue?<>{signed(c.revenue.yoy)} <span className="muted small-text">{c.revenue.label}</span></>:<span className="muted">—</span>}</td>
    </tr>
    {open&&<tr className="detail chain-detail">
      <td className="swatch" style={{background:s.color}}/>
      <td colSpan={span-1}><div className="chain-detail-grid">
        <div><div className="muted small-text">What it does</div>{c.what}</div>
        <div><div className="muted small-text">AI exposure</div>{c.ai}</div>
        <div><div className="muted small-text">{s.title}</div>{s.blurb}</div>
        {held&&<div className="chain-held-note"><div className="muted small-text">In your portfolio</div>{heldTitle(held)}</div>}
        <div className="small-text muted">{c.date?`Close on ${dayName(c.date)} in ${c.currency??"local currency"}`:"Price not fetched yet"}{c.revenue?` · revenue ${c.revenue.label}, from ${c.revenue.source==="SEC"?"SEC filings":"MOPS (Taiwan)"}`:""}</div>
      </div></td>
    </tr>}
  </>;
}

function StageMap({segments,w,onPick,owned}:{segments:ChainSegment[];w:ChainWindow;onPick:(id:string)=>void;owned:Owned|null}){
  return <div className="chain-map" aria-label="Supply chain stages, upstream to downstream">{STAGES.map((st,i)=><Fragment key={st.id}>
    {i>0&&<div className="chain-arrow" aria-hidden="true">→</div>}
    <div className="chain-stage"><div className="chain-stage-title">{st.title}</div>
      {segments.filter(s=>s.stage===st.id).map(s=>{const held=owned?.baskets[s.id];return <button key={s.id} type="button" className="chain-tile" style={{borderLeftColor:s.color}} title={`${s.title}: ${s.companies.length} companies. ${s.blurb}.${held?` You hold ${held.count}: ${heldTitle(held)}.`:""} Click to open the basket.`} onClick={()=>onPick(s.id)}>
        <span className="chain-tile-name">{s.title} <span className="chain-tile-count">{s.companies.length}</span></span>{held&&<span className="chain-tile-held">{heldPct(held.weight)}</span>}<strong className="chain-tile-ret" style={{background:divHeat(s.basket[w],HEAT[w])}}>{signed(s.basket[w])}</strong>
      </button>;})}
    </div>
  </Fragment>)}</div>;
}

// stamp: changes when a refresh stores new prices or revenue, so the map is read again.
export function ChainMap({stamp}:{stamp:string}){
  const [view,setView]=useState<ChainView|null>(null),[error,setError]=useState("");
  const [open,setOpen]=useState<string[]>(()=>saved(OPEN_KEY,[],isStrings)),[w,setW]=useState<ChainWindow>(()=>saved(WINDOW_KEY,"YTD",isWindow));
  const [mode,setMode]=useState<Mode>(()=>saved(MODE_KEY,"By basket",isMode)),[openRows,setOpenRows]=useState<string[]>([]);
  const [query,setQuery]=useState(""),[sort,setSort]=useState<Sort|null>(null),[heldOnly,setHeldOnly]=useState(false);
  const owned=useOwned(stamp),handled=useRef("");
  useEffect(()=>{
    let live=true;
    fetch("/api/chain",{cache:"no-store",headers:{"X-Pulse-Request":"1"}}).then(async r=>{const d=await r.json() as ChainView&{error?:string};if(!r.ok)throw new Error(d.error||"Could not read the map.");if(live){setView(d);setError("");}})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the map.");});
    return ()=>{live=false;};
  },[stamp]);
  // A company named in the address (#supply-chain/NVDA, Portfolio Lab's links), once per address: its basket and row open,
  // scrolled into view.
  useEffect(()=>{
    if(!view)return;
    const on=()=>{
      const h=window.location.hash;if(h===handled.current)return;handled.current=h;
      const symbol=hashSymbol(),seg=symbol?view.segments.find(s=>s.companies.some(c=>c.symbol===symbol)):undefined;if(!symbol||!seg)return;
      setQuery("");setHeldOnly(false);setOpen(o=>o.includes(seg.id)?o:[...o,seg.id]);setOpenRows(r=>r.includes(symbol)?r:[...r,symbol]);
      setTimeout(()=>document.getElementById(`chain-co-${symbol}`)?.scrollIntoView({block:"center"}),80);
    };
    const first=setTimeout(on,0);window.addEventListener("hashchange",on);
    return ()=>{clearTimeout(first);window.removeEventListener("hashchange",on);};
  },[view]);
  if(!view)return <Box title="Supply chain map"><div className="small-empty">{error||"Loading the map…"}</div></Box>;
  const flat=mode==="All companies",columns=COLUMNS.filter(c=>(flat||!c.flat)&&(owned||!c.held)),span=columns.length+1;
  const save=(next:string[])=>{setOpen(next);remember(OPEN_KEY,next);};
  const pickWindow=(x:ChainWindow)=>{setW(x);remember(WINDOW_KEY,x);};
  const pickMode=(x:Mode)=>{setMode(x);remember(MODE_KEY,x);};
  const toggleRow=(symbol:string)=>setOpenRows(r=>r.includes(symbol)?r.filter(x=>x!==symbol):[...r,symbol]);
  const q=query.trim().toLowerCase();
  // While searching, every basket with a match is open and shows only its matches (all of it when the basket's name matches).
  // Held only works the same way, with the names you hold.
  const onlyHeld=heldOnly&&!!owned,filtering=!!q||onlyHeld;
  const groups=view.segments.map(s=>{const items=s.companies.map(c=>({c,s})).filter(x=>!onlyHeld||!!owned?.names[x.c.symbol]);return {s,items:!q||s.title.toLowerCase().includes(q)?items:items.filter(x=>matches(x,q))};}).filter(x=>!filtering||x.items.length);
  const isOpen=(id:string)=>filtering||open.includes(id),allOpen=view.segments.every(s=>open.includes(s.id));
  const toggle=(id:string)=>save(open.includes(id)?open.filter(x=>x!==id):[...open,id]);
  const pick=(id:string)=>{setQuery("");if(flat)pickMode("By basket");if(!open.includes(id))save([...open,id]);requestAnimationFrame(()=>document.getElementById(`chain-${id}`)?.scrollIntoView({block:"start",behavior:"smooth"}));};
  const baskets=sort?groups.map((g,i)=>({g,i})).sort((a,b)=>compareValues(basketValue(a.g.s,sort.key,owned),basketValue(b.g.s,sort.key,owned),sort.dir)||a.i-b.i).map(x=>x.g):groups;
  const ordered=(items:Item[])=>{if(!sort)return items;const k=sort.key;return items.map((x,i)=>({x,i})).sort((a,b)=>compareValues(sortValue(a.x,k,owned),sortValue(b.x,k,owned),sort.dir)||a.i-b.i).map(y=>y.x);};
  const count=view.segments.reduce((n,s)=>n+s.companies.length,0),priced=view.segments.reduce((n,s)=>n+s.priced,0);
  // The Held column's shading is scaled to the largest held company (Markets funds left out).
  const heldWeights=owned?view.segments.flatMap(s=>s.companies).flatMap(c=>owned.names[c.symbol]?[owned.names[c.symbol].weight]:[]):[];
  const heldMax=owned?Math.max(.0001,...heldWeights):null,heldCount=heldWeights.length;
  const company=(x:Item)=><CompanyRows key={x.c.symbol} item={x} flat={flat} open={openRows.includes(x.c.symbol)} onToggle={()=>toggleRow(x.c.symbol)} span={span} held={owned?.names[x.c.symbol]} heldMax={heldMax}/>;
  const all=groups.flatMap(g=>g.items);
  return <Box title="Supply chain map" note={`${count} companies in ${view.segments.length} baskets, upstream to downstream${view.asOf?` · closes to ${dayName(view.asOf)}`:""}`}
    action={<div className="chain-actions">
      <input type="search" className="chain-search" placeholder="Find a company, ticker or product (e.g. HBM)" aria-label="Find a company" value={query} onChange={e=>setQuery(e.target.value)}/>
      <Segmented options={CHAIN_WINDOWS} value={w} onChange={pickWindow} label="Return shown on the map"/>
      <Segmented options={MODES} value={mode} onChange={pickMode} label="Table layout"/>
      {owned&&heldCount>0&&<label className="chain-held-only" title="Only the companies you hold, from Portfolio Lab"><input type="checkbox" checked={heldOnly} onChange={e=>setHeldOnly(e.target.checked)}/>Held only ({heldCount})</label>}
      {!flat&&<button className="link" onClick={()=>save(allOpen?[]:view.segments.map(s=>s.id))}>{allOpen?"Collapse all":"Expand all"}</button>}
    </div>}>
    <div className="chain-resources">Helpful resource: <a href={RESOURCE} target="_blank" rel="noreferrer" title="Opens in a new tab">chipsupplychain.org<ArrowUpRight size={11} style={{display:"inline",verticalAlign:-1}}/></a>, a reference map of the chip supply chain</div>
    {error&&<div className="box-msg alert">{error}</div>}
    {priced<count&&<div className="box-msg data-warning">{priced?`Prices for ${count-priced} of ${count} companies are not fetched yet; they come with the next refresh.`:"Prices are not fetched yet; they come with the next refresh (or use Refresh data)."}</div>}
    <StageMap segments={view.segments} w={w} onPick={pick} owned={owned}/>
    <div className="table-wrap"><table className="tbl chain-table"><thead><tr>
      <th className="swatch-col" title="Basket"/>
      {columns.map(c=><Header key={c.key} c={c} sort={sort} onSort={setSort} flat={flat}/>)}
    </tr></thead><tbody>
      {flat?ordered(all).map(company):baskets.map(({s,items})=>{const on=isOpen(s.id),held=owned?.baskets[s.id];return <Fragment key={s.id}>
        <tr id={`chain-${s.id}`} className={`chain-group clickable${on?" open":""}`} onClick={filtering?undefined:()=>toggle(s.id)} title={filtering?undefined:on?"Collapse":"Show the companies"}>
          <td className="swatch" style={{background:s.color}}/>
          <td colSpan={2} className="chain-group-name"><button type="button" className="row-toggle" aria-expanded={on} onClick={e=>{e.stopPropagation();if(!filtering)toggle(s.id);}}><span className="caret">{on?"▾":"▸"}</span><strong>{s.title}</strong> <span className="muted">{filtering?`${items.length} of ${s.companies.length}`:s.companies.length}</span></button></td>
          <td className="chain-what muted" title={s.blurb}>{s.blurb}</td>
          <td/>
          {owned&&<td className="number" title={held?`You hold ${held.count} of its ${s.companies.length} companies: ${heldTitle(held)}`:"None held"}>{held?<strong>{heldPct(held.weight)}</strong>:""}</td>}
          <td className="number" title="The basket's combined market cap in US dollars">{usdCap(s.marketCap)}</td>
          <td className="number muted small-text" title="The basket's return: the equal-weighted average of its stocks, each in its own currency">avg</td>
          {CHAIN_WINDOWS.map(x=><td key={x} className="number heat" style={{background:divHeat(s.basket[x],HEAT[x])}}><strong>{signed(s.basket[x])}</strong></td>)}
          <td/>
        </tr>
        {on&&ordered(items).map(company)}
      </Fragment>;})}
      {!groups.length&&<tr><td colSpan={span} className="small-empty">{q?<>Nothing on the map matches &ldquo;{query}&rdquo;{onlyHeld?" among the names you hold":""}.</>:"None of the names you hold is on the map."}</td></tr>}
    </tbody></table></div>
    <p className="box-foot">Baskets run upstream to downstream: the tools and materials fabs buy, the chips (designed, made, stacked with memory, packaged and tested), the systems they go into, and the data centers and hyperscalers that buy all of it; the colour bar on each row is its basket&apos;s. Click a tile (its return, over the period picked above it, is shaded green or red) or a basket to open it, a company to read what it does and how it is exposed to AI, a column to sort the baskets by their own figure (combined market cap, return or name) and the companies inside each (or every company at once under All companies; a third click returns to the chain&apos;s order, each basket largest company first), or search descriptions (try &ldquo;HBM&rdquo;, &ldquo;substrate&rdquo; or &ldquo;Japan&rdquo;). Daily closes from Yahoo Finance on each company&apos;s home exchange (ASML, TSMC, ASE and Silicon Motion by their US listings), in local currency; a basket&apos;s return is the plain average of its stocks&apos; returns, so currencies and company size do not weigh in. Revenue growth comes from SEC filings and Taiwan&apos;s MOPS for the companies tracked there.{owned&&<> Held: your weight in each name from Portfolio Lab (its share of the portfolio&apos;s gross market value, options counted toward their underlying), and a basket&apos;s total; percentages only.</>}</p>
  </Box>;
}
