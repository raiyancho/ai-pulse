import "./docs.css";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Box } from "@/components/dashboard";
import { AI_EXPOSED_NOTE, ENTRIES, INDUSTRY_DOCS, docHref, filterDocs, macroDocs, type DocEntry, type DocField, type DocId } from "@/lib/docs";
import type { MacroData } from "@/lib/macro";
import { COMBINED, INDEED_SECTORS, INDUSTRIES } from "@/lib/sources";

// The Documentation tab: what every number on Pulse and Employment means, how it is calculated and how to read it, what each
// BLS industry contains (text in lib/docs.ts), and every Macro row, built from the stored heat map (GET /api/macro).
// #documentation/<id> opens on one entry: the ? beside each headline number and the "What these mean" links point there.
const FIELDS:[DocField,string][]=[["what","What it is"],["how","How it is calculated"],["read","How to read it"],["caveat","Watch out for"],["source","Source"]];
const GROUPS={total:"Total",supersector:"Supersector",ai:"AI-exposed",sub:"Sub-sector",combined:"Combined"} as const;
const ROWS=[...INDUSTRIES,...COMBINED];
function subscribe(onChange:()=>void){window.addEventListener("hashchange",onChange);return ()=>window.removeEventListener("hashchange",onChange);}
const focusFromHash=()=>{try{return decodeURIComponent(window.location.hash.split("/")[1]??"");}catch{return "";}};
const within=(i:{parent?:string;within?:string})=>i.within??INDUSTRIES.find(x=>x.id===i.parent)?.short??"";

export function DocsPage(){
  const focus=useSyncExternalStore(subscribe,focusFromHash,()=>"");
  const [query,setQuery]=useState(""),[macro,setMacro]=useState<MacroData|null>(null);
  useEffect(()=>{fetch("/api/macro",{cache:"no-store"}).then(r=>r.json() as Promise<{macro?:MacroData|null}>).then(d=>setMacro(d.macro??null)).catch(()=>setMacro(null));},[]);
  // Open on the linked entry, below the header (again once the Macro rows have loaded).
  useEffect(()=>{if(focus)document.getElementById(`doc-${focus}`)?.scrollIntoView({block:"start"});},[focus,macro]);
  const q=query.trim().toLowerCase(),sections=filterDocs(query),macroRows=macro?macroDocs(macro,query):[];
  const industries=ROWS.filter(i=>{const d=INDUSTRY_DOCS[i.id];return !q||[i.title,i.short,d?.naics,d?.contains,d?.note].some(v=>v?.toLowerCase().includes(q));});
  const empty=sections.every(s=>!s.entries.length)&&!industries.length&&!macroRows.length;
  return <>
    <Box title="Documentation" note="What every number on Pulse, Employment and Macro means, how it is calculated and how to read it"
      action={<input type="search" className="doc-filter" placeholder="Search the documentation…" aria-label="Search the documentation" value={query} onChange={e=>setQuery(e.target.value)}/>}>
      <div className="box-body doc-contents">
        {sections.filter(s=>s.entries.length).map(s=><p key={s.id}><a href={docHref(s.id)}><strong>{s.title}</strong></a>: {s.entries.map((id,i)=><span key={id}>{i>0&&" · "}<a href={docHref(id)}>{ENTRIES[id].title}</a></span>)}</p>)}
        {industries.length>0&&<p><a href={docHref("industries")}><strong>Industries</strong></a>: what each of the {ROWS.length} industries and sub-sectors contains, by NAICS code.</p>}
        {macroRows.length>0&&<p><strong>Macro rows</strong>: {macroRows.map((s,i)=><span key={s.id}>{i>0&&" · "}<a href={docHref(s.id)}>{s.section}</a> ({s.entries.length})</span>)}</p>}
        {empty&&<p className="muted">Nothing matches &ldquo;{query}&rdquo;.</p>}
      </div>
    </Box>
    {sections.filter(s=>s.entries.length).map(s=><section key={s.id} id={`doc-${s.id}`} className="doc-section">
      <Box title={s.title} note={s.intro}>
        {s.entries.map(id=><Entry key={id} id={id} entry={ENTRIES[id]} focused={focus===id}/>)}
        {s.id==="employment"&&<p className="box-foot">Indeed occupation groups tracked: {INDEED_SECTORS.join(", ")}.</p>}
      </Box>
    </section>)}
    {macroRows.map(s=><section key={s.id} id={`doc-${s.id}`} className="doc-section">
      <Box title={`Macro: ${s.section}`} note="Each row's definition, why it matters, and what its colours mean">
        {s.entries.map(e=><Entry key={e.id} id={e.id} entry={e.entry} focused={focus===e.id}/>)}
      </Box>
    </section>)}
    {industries.length>0&&<section id="doc-industries" className="doc-section">
      <Box title="Industries" note="What each BLS industry on Pulse and Employment contains">
        <p className="box-body small-text">{AI_EXPOSED_NOTE} NAICS is the North American Industry Classification System; BLS assigns each workplace to one industry by its main activity, so a software engineer at a bank counts in banking, not in software.</p>
        <div className="table-wrap"><table className="tbl"><thead><tr><th>Industry</th><th>Group</th><th>Within</th><th>NAICS</th><th>What it contains</th><th>Notes</th></tr></thead><tbody>
          {industries.map(i=>{const d=INDUSTRY_DOCS[i.id];return <tr key={i.id} id={`doc-${i.id}`} className={focus===i.id?"doc-focus":undefined}>
            <td className="doc-wrap-narrow"><strong>{i.title}</strong><div className="muted small-text">{i.group==="combined"?"Calculated here":i.id}{i.fred?` · FRED ${i.fred}`:""}</div></td>
            <td>{GROUPS[i.group]}</td><td className="muted">{within(i)}</td><td>{d?.naics}</td>
            <td className="doc-wrap">{d?.contains}</td><td className="doc-wrap muted">{d?.note}</td>
          </tr>;})}
        </tbody></table></div>
      </Box>
    </section>}
  </>;
}

function Entry({id,entry,focused}:{id:DocId|`macro-${string}`;entry:DocEntry;focused:boolean}){
  return <article id={`doc-${id}`} className={focused?"doc-entry doc-focus":"doc-entry"}>
    <h3><a href={docHref(id)}>{entry.title}</a><span className="tag">{entry.where}</span></h3>
    <table className="kv"><tbody>{FIELDS.filter(([k])=>entry[k]).map(([k,label])=><tr key={k}><th>{entry.labels?.[k]??label}</th><td>{entry[k]}</td></tr>)}</tbody></table>
  </article>;
}
