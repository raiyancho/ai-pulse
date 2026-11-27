import { execFile } from 'node:child_process';
// Restarting the login job's server when its worker runtime holds too much memory. The runtime (workerd, the local Workers
// runtime Wrangler serves the app with) keeps the memory each download used after the app has let go of it, so the server's
// footprint ratchets up with every refresh and never comes back down. On November 26, 2026 the server held 2.5 GB after 45
// hours, almost all of it in swap, while a copy that had just run every source held 12 MB of live JavaScript after a full
// garbage collection (and 420 MB in all). Only a restart hands it back. The launcher (scripts/launch.mjs) checks after its
// news tick, every RECYCLE.everyMs; once the runtime is over RECYCLE.limitMb and nobody has used the app for RECYCLE.quietMs,
// it restarts the login job through launchd (a few seconds; the database is on disk, so nothing is lost).
export const RECYCLE={limitMb:1024,everyMs:10*60_000,quietMs:10*60_000};

// `footprint -p <pid> …`: each process's footprint in MB, from lines such as "workerd [1389]: 64-bit    Footprint: 2236 MB".
const UNIT={B:1/1048576,KB:1/1024,MB:1,GB:1024};
export function parseFootprint(text){
 const out={};
 for(const m of String(text).matchAll(/\[(\d+)\]:[^\n]*?Footprint:\s*([\d.]+)\s*(B|KB|MB|GB)\b/g))out[Number(m[1])]=Number(m[2])*UNIT[m[3]];
 return out;
}
// The worker runtime's processes: workerd in the server's process group, from `ps -ax -o pid=,pgid=,command=`.
export function runtimePids(psText,pgid){
 return String(psText).split('\n').flatMap(l=>{const m=/^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l);return m&&Number(m[2])===pgid&&/\/workerd\b/.test(m[3])?[Number(m[1])]:[];});
}
const ANSI=/\x1b\[[0-9;]*m/g;
// The launcher's own requests (its news tick and the health reporter's posts) aren't someone using the app; a page that's open
// asks for the same news scan once a minute, which doesn't count either.
export const ownRequest=line=>/\bPOST\s+\/api\/(?:news|health)\b/.test(String(line).replace(ANSI,''));
export const recycleDue=({mb,lastUse,now,limitMb=RECYCLE.limitMb,quietMs=RECYCLE.quietMs})=>
 typeof mb==='number'&&mb>limitMb&&now-lastUse>=quietMs;

const run=(cmd,args)=>new Promise(resolve=>execFile(cmd,args,{timeout:20_000,maxBuffer:16<<20,encoding:'utf8'},(e,stdout)=>resolve(e&&!stdout?null:String(stdout??''))));
// The runtime's footprint in MB (all its workerd processes), or null when it can't be read.
export async function runtimeMb(pgid){
 const pids=runtimePids(await run('ps',['-ax','-o','pid=,pgid=,command='])??'',pgid);
 if(!pids.length)return null;
 const f=parseFootprint(await run('footprint',pids.flatMap(p=>['-p',String(p)]))??'');
 return pids.some(p=>p in f)?Math.round(pids.reduce((s,p)=>s+(f[p]??0),0)):null;
}
