import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import "./sites-env.mjs";
import { importSql, macroDocuments, macroExportSchema } from "../lib/macro";

// npm run macro:refresh: runs the market heat map pipeline in macro/ (`update`: incremental download, compute, render,
// validate; about two minutes) and imports its output (macro/output/market_heatmap.json) into AI Pulse's local database,
// where the Macro tab reads it. `npm run macro:refresh -- --import-only` imports the latest output without running the
// pipeline (for example after a scheduled run). Works whether or not AI Pulse is running; reload the Macro tab afterwards.
//
// The pipeline runs with macro/.venv/bin/python, or MACRO_PYTHON if set, always on macro/src (PYTHONPATH), so a virtualenv
// whose editable install points at another copy of the project still runs this one.
const MACRO=path.resolve("macro"),OUTPUT=path.join(MACRO,"output","market_heatmap.json");
const importOnly=process.argv.includes("--import-only");

function runPipeline(){
  const python=process.env.MACRO_PYTHON||path.join(MACRO,".venv","bin","python");
  if(!existsSync(python))throw new Error(`No Python for the pipeline at ${python}. Create macro/.venv (see README.md, "Macro") or set MACRO_PYTHON.`);
  console.log("Running the market heat map pipeline (update)…");
  const r=spawnSync(python,["-m","market_heatmap.cli","update"],{cwd:MACRO,stdio:"inherit",
    env:{...process.env,MH_ROOT:MACRO,PYTHONPATH:path.join(MACRO,"src"),MPLBACKEND:"Agg"}});
  // Exit 2: the run finished but validation failed; its outputs are written, but they are not imported automatically.
  if(r.status!==0)throw new Error(`The pipeline ${r.status===2?"failed validation":"failed"} (exit ${r.status??r.signal}); nothing was imported. Its log is macro/logs/market_heatmap.jsonl. To import what it wrote anyway: npm run macro:refresh -- --import-only`);
}

function importOutput(){
  if(!existsSync(OUTPUT))throw new Error("No pipeline output yet (macro/output/market_heatmap.json). Run npm run macro:refresh first.");
  if(!existsSync("dist/server/wrangler.json"))throw new Error("Build AI Pulse once first: double-click Launch AI Pulse.command, or npm run build.");
  const parsed=macroExportSchema.safeParse(JSON.parse(readFileSync(OUTPUT,"utf8")));
  if(!parsed.success)throw new Error(`macro/output/market_heatmap.json is not in the expected format (${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}).`);
  const at=new Date().toISOString(),docs=macroDocuments(parsed.data,at);
  const big=docs.find(d=>d.value.length>90_000);
  if(big)throw new Error(`${big.key} is ${big.value.length} bytes, too large for one database row.`);
  const file=path.resolve(".wrangler","macro-import.sql");
  writeFileSync(file,importSql(docs,at));
  try{
    const r=spawnSync(process.execPath,["--import","./scripts/sites-env.mjs","./node_modules/wrangler/bin/wrangler.js","d1","execute","DB","--local",
      "--config","dist/server/wrangler.json","--persist-to",".wrangler/state","--file",file],{encoding:"utf8"});
    if(r.status!==0)throw new Error(`Import into the local database failed: ${(r.stderr||r.stdout).trim()}`);
  }finally{rmSync(file,{force:true});}
  const live=parsed.data.quality.filter(q=>q.status==="OK"||q.status==="STALE").length;
  console.log(`Imported the heat map as of ${parsed.data.asof} (generated ${parsed.data.generatedAt}): ${parsed.data.indicators.length} rows, ${live} with live data, `+
    `${parsed.data.daily.columns.length} daily and ${parsed.data.weekly.columns.length} weekly columns. Reload the Macro tab to see it.`);
}

try{
  if(!importOnly)runPipeline();
  importOutput();
}catch(e){
  console.error(e instanceof Error?e.message:e);
  process.exit(1);
}
