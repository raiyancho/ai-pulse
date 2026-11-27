import { env } from "cloudflare:workers";
import { assembleMacro, MACRO_PREFIX, type MacroData } from "./macro";

// The Macro tab's rows in the documents table (macro:*, see lib/macro.ts). Read only: scripts/macro-refresh.ts is the
// only writer, so a page load never runs the Python pipeline.
export async function readMacro():Promise<MacroData|null>{
  if(!env.DB)throw new Error("Local database is not configured.");
  const {results}=await env.DB.prepare("SELECT key,value FROM documents WHERE key LIKE ?").bind(`${MACRO_PREFIX}%`).all<{key:string;value:string}>();
  const docs:Record<string,unknown>={};
  for(const r of results){try{docs[r.key]=JSON.parse(r.value);}catch{/* a damaged row: assembleMacro reports it */}}
  return assembleMacro(docs);
}
