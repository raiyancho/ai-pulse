import { spawnSync } from 'node:child_process';
import { cpSync,existsSync,readdirSync,rmSync,statSync } from 'node:fs';
import path from 'node:path';
// The production build, and the copy of it the server runs from. The server serves dist-live/, copied from dist/ just before
// it starts, so building (npm run server:restart builds before it restarts) never changes the files under a running server,
// and a failed build leaves it as it was. Paths are relative to the app folder.
export const BUILT='dist/server/wrangler.json',LIVE_CONFIG='dist-live/server/wrangler.json';
const SOURCES=['app','components','lib','hooks','public','worker','package.json','next.config.ts','vite.config.ts','tsconfig.json','postcss.config.mjs'];
// The newest modification time among the source files (directories walked; node_modules and dot-folders skipped).
function newest(p){
  if(!existsSync(p))return 0;
  const s=statSync(p);if(!s.isDirectory())return s.mtimeMs;
  return Math.max(s.mtimeMs,...readdirSync(p).filter(n=>!n.startsWith('.')&&n!=='node_modules').map(n=>newest(path.join(p,n))));
}
export const stale=()=>!existsSync(BUILT)||SOURCES.some(p=>newest(p)>statSync(BUILT).mtimeMs);
export const build=()=>spawnSync(process.execPath,['scripts/run-framework.mjs','build'],{stdio:'inherit'}).status===0;
// Replaces dist-live/ with the current build. Only while no server runs from it.
export function stage(){rmSync('dist-live',{recursive:true,force:true});cpSync('dist','dist-live',{recursive:true});}
