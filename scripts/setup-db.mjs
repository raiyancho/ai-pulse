import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import './sites-env.mjs';
// Creates the local documents table (drizzle/0000_documents.sql) once; later runs leave the stored data alone.
if(!existsSync('dist/server/wrangler.json'))throw new Error('Build the app first: npm run build');
const args=['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to','.wrangler/state'];
function execute(extra){const r=spawnSync(process.execPath,[...args,...extra],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout||'Local database command failed.');return r.stdout;}
const result=JSON.parse(execute(['--command',"SELECT name FROM sqlite_master WHERE type='table' AND name='documents'",'--json']));
if(result[0]?.results?.length){console.log('Local AI Pulse database is already initialized.');}
else{execute(['--file','drizzle/0000_documents.sql']);console.log('Local AI Pulse database initialized.');}
