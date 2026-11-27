import { readFileSync } from 'node:fs';
import path from 'node:path';
// Reads saved Google News RSS files into the running app's capex watch, through the same parser as a live scan:
//   npm run news:import -- GOOGL saved-alphabet.xml MSFT saved-microsoft.xml
// For headlines that have since dropped out of the live feed. AI Pulse must be running (Launch AI Pulse.command).
const args=process.argv.slice(2);
if(!args.length||args.length%2)throw new Error('Usage: npm run news:import -- TICKER file.xml [TICKER file.xml …]');
const feeds=[];
for(let i=0;i<args.length;i+=2)feeds.push({ticker:args[i].toUpperCase(),xml:readFileSync(path.resolve(process.env.INIT_CWD??process.cwd(),args[i+1]),'utf8')});
const r=await fetch('http://127.0.0.1:5174/api/news',{method:'POST',headers:{'Content-Type':'application/json','X-Pulse-Request':'1'},body:JSON.stringify({feeds})});
const d=await r.json();
if(!r.ok)throw new Error(d.error??`HTTP ${r.status}`);
console.log(`Read ${feeds.length} feed${feeds.length===1?'':'s'}: ${d.scan.added} new headlines.`);
for(const c of d.companies){const g=c.guidance;if(g)console.log(`${c.ticker}: ${g.label} ${g.low===g.high?`$${g.low}B`:`$${g.low}–${g.high}B`} ${g.direction??''} (${g.status}, ${g.outlets.length} outlets)`);}
