import { execFile } from 'node:child_process';
import { closeSync,existsSync,openSync,readSync,statSync,statfsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apps,backupApp,backupDue,backupState,POLICY } from './backup.mjs';
// The Health page's view of this Mac, which a Worker can't see: each app's server (its port, its uptime, and how many
// loopback connections its worker runtime holds), the system's TCP sockets, the LaunchAgents and their logs, free disk
// space and the nightly backups. The launcher (scripts/launch.mjs) samples the connections every 15 seconds and, once a
// minute, posts the latest sample with the minute's peak to POST /api/health (startHealth); it also takes the nightly
// backups (scripts/backup.mjs). Nothing here reads account data, and log lines are shortened with long numbers removed.
//   node scripts/health.mjs          print one report (JSON)
//   node scripts/health.mjs --post   post one report to the running server
// --pulse-port, --lab-port and --lab-dir point it at copies of the apps (tests on spare ports).
const LOGS=path.join(homedir(),'Library/Logs'),AGENTS=path.join(homedir(),'Library/LaunchAgents');
export const JOBS=[
 {id:'pulse-server',label:'local.ai-pulse.server',kind:'server',app:'pulse',log:'ai-pulse-server.log'},
 {id:'lab-server',label:'local.portfolio-lab.server',kind:'server',app:'lab',log:'portfolio-lab-server.log'},
 {id:'macro',label:'com.market-heatmap.update',kind:'macro',log:'ai-pulse-macro-refresh.log'},
 {id:'snapshot',label:'local.portfolio-lab.daily-snapshot',kind:'snapshot',log:'portfolio-lab-daily-snapshot.log'},
];
export const config=(argv=process.argv.slice(2))=>({apps:apps(argv),jobs:JOBS});

// ---- Parsers (pure, tested in tests/health.test.ts)
// ps's elapsed time, "1-02:03:04", "02:03:04" or "03:04", in seconds.
export function parseEtime(s){const m=/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(s).trim());return m?((Number(m[1]??0)*24+Number(m[2]??0))*60+Number(m[3]))*60+Number(m[4]):null;}
// `ps -ax -o pid=,ppid=,pgid=,etime=,command=`, one process a line.
export function parsePs(text){return text.split('\n').flatMap(l=>{const m=/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l);return m?[{pid:Number(m[1]),ppid:Number(m[2]),pgid:Number(m[3]),uptime:parseEtime(m[4]),command:m[5]}]:[];});}
// `lsof -nP -a -p <pids> -iTCP -F pn`: each process's TCP connections, and how many join two loopback addresses.
const LOOPBACK=/^(127\.\d+\.\d+\.\d+|\[::1\]):\d+$/;
export function parseLsof(text){
 const out={};let pid=null;
 for(const line of text.split('\n')){
  if(line[0]==='p'){pid=Number(line.slice(1));out[pid]??={connections:0,loopback:0};}
  else if(line[0]==='n'&&pid!==null&&line.includes('->')){const [a,b]=line.slice(1).split('->');out[pid].connections++;if(LOOPBACK.test(a)&&LOOPBACK.test(b))out[pid].loopback++;}
 }
 return out;
}
// `netstat -an -p tcp`: sockets by state, and how many ports of the ephemeral range [first, last] are taken (by any socket
// whose local port is in it, TIME_WAIT included). Running out of them broke every local fetch on November 1, 2026.
export function parseNetstat(text,[first,last]=[49152,65535]){
 const states={},ports=new Set();
 for(const l of text.split('\n')){
  const m=/^tcp\S*\s+\d+\s+\d+\s+(\S+)\s+\S+\s+([A-Z_0-9]+)\s*$/.exec(l);if(!m)continue;
  states[m[2]]=(states[m[2]]??0)+1;
  const port=Number(m[1].slice(m[1].lastIndexOf('.')+1));if(m[2]!=='LISTEN'&&port>=first&&port<=last)ports.add(port);
 }
 return {states,ephemeral:{used:ports.size,size:last-first+1}};
}
// `launchctl print gui/<uid>/<label>`: null when the job isn't loaded.
export function parseLaunchctl(text){
 if(!text||!/^\s*state = /m.test(text))return null;
 const get=re=>re.exec(text)?.[1]??null,exit=get(/^\s*last exit code = (-?\d+)/m),runs=get(/^\s*runs = (\d+)/m);
 return {state:get(/^\s*state = (.+)$/m),pid:Number(get(/^\s*pid = (\d+)$/m))||null,runs:runs===null?null:Number(runs),lastExit:exit===null?null:Number(exit)};
}
const ANSI=/\x1b\[[0-9;]*m/g;
export const clean=s=>String(s).replace(ANSI,'').replace(/\d{7,}/g,'#').trim().slice(0,240);
const NY=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
// A New York wall-clock time ("2026-10-30 08:17:09") as an instant.
export function nyIso(wall){
 const t=Date.parse(wall.replace(' ','T')+'Z'),offset=at=>{const p=Object.fromEntries(NY.formatToParts(new Date(at)).map(x=>[x.type,x.value]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-at;};
 let u=t-offset(t);u=t-offset(u);return new Date(u).toISOString();
}
// Portfolio Lab's scripts/daily-snapshot.mjs: one "[YYYY-MM-DD HH:MM:SS] outcome" line a run (New York time), then a line
// about warming the pages.
export function parseSnapshotLog(text){
 const runs=[...text.matchAll(/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] (.+)$/gm)].map(m=>({at:nyIso(m[1]),text:clean(m[2])})).filter(l=>!/^(pages warmed|warm-up skipped)/.test(l.text));
 const failed=l=>/^error:|^stopped by|\(busy\)/.test(l.text),ok=runs.filter(l=>!failed(l)).at(-1),bad=runs.filter(failed).at(-1);
 return {lastRunAt:runs.at(-1)?.at??null,lastOk:!!runs.length&&!failed(runs.at(-1)),lastOkAt:ok?.at??null,lastErrorAt:bad?.at??null,lastError:bad?.text.replace(/^error: /,'')??null,recent:runs.slice(-10).map(l=>!failed(l))};
}
// AI Pulse's scripts/macro-refresh.ts (the 18:45 job): each run starts "Running the market heat map pipeline", succeeds with
// "Imported the heat map as of …" and otherwise ends with the error it printed. The log has no dates of its own.
export function parseMacroLog(text){
 const lines=text.split('\n').map(clean).filter(Boolean),runs=[];
 for(const l of lines){if(/^Running the market heat map pipeline/.test(l)||!runs.length)runs.push([]);runs.at(-1).push(l);}
 const imported=l=>/^Imported the heat map as of/.test(l),last=runs.at(-1)??[],okLine=lines.findLast(imported);
 const generated=okLine?/\(generated ([^)]+)\)/.exec(okLine)?.[1]:null,okAt=generated&&!Number.isNaN(Date.parse(generated))?new Date(generated).toISOString():null;
 return {lastOk:last.some(imported),lastOkAt:okAt,asOf:okLine?/as of (\S+)/.exec(okLine)?.[1]??null:null,lastError:last.length&&!last.some(imported)?last.at(-1):null,recent:runs.slice(-10).map(r=>r.some(imported))};
}
// A server's log (launch.mjs --quiet, so no request lines): Wrangler's start-up and errors, and the launcher's messages.
export function parseServerLog(text){
 const lines=text.split('\n').map(clean).filter(Boolean),ready=lines.findLastIndex(l=>/Ready on http/.test(l)),err=lines.findLastIndex(l=>/\[ERROR\]|\bError\b/.test(l));
 return {lastError:err>ready?lines[err]:null,lastLine:lines.at(-1)??null};
}
const PARSERS={server:parseServerLog,macro:parseMacroLog,snapshot:parseSnapshotLog};

// ---- Collection
const run=(cmd,args)=>new Promise(resolve=>execFile(cmd,args,{timeout:10_000,maxBuffer:64<<20,encoding:'utf8'},(e,stdout)=>resolve(e&&(e.code==='ENOENT'||e.killed)?null:String(stdout??''))));
function tail(file,bytes=65536){
 const fd=openSync(file,'r');
 try{const size=statSync(file).size,start=Math.max(0,size-bytes),buf=Buffer.alloc(size-start);readSync(fd,buf,0,buf.length,start);const t=buf.toString('utf8');return start?t.slice(t.indexOf('\n')+1):t;}
 finally{closeSync(fd);}
}
// One sample of each app's server and the system's sockets. The launcher of an app is the scripts/launch.mjs process above
// its server; its parent is launchd (pid 1) when the login job started it, a shell when a Terminal window did.
export async function sample(cfg){
 const [ps,netstat,range,...listeners]=await Promise.all([run('ps',['-ax','-o','pid=,ppid=,pgid=,etime=,command=']),run('netstat',['-an','-p','tcp']),
  run('sysctl',['-n','net.inet.ip.portrange.first','net.inet.ip.portrange.last']),...cfg.apps.map(a=>run('lsof',['-nP','-t',`-iTCP:${a.port}`,'-sTCP:LISTEN']))]);
 const procs=parsePs(ps??''),byPid=new Map(procs.map(p=>[p.pid,p]));
 const apps=cfg.apps.map((a,i)=>{
  const pid=Number((listeners[i]??'').trim().split('\n')[0])||null,proc=pid?byPid.get(pid):undefined;
  const workerd=proc?procs.filter(p=>p.pgid===proc.pgid&&/workerd serve\b/.test(p.command)).map(p=>p.pid):[];
  let launcher=null;for(let p=proc,i=0;p&&i<8&&!launcher;p=byPid.get(p.ppid),i++)if(/scripts\/launch\.mjs\b/.test(p.command))launcher=p;
  return {id:a.id,port:a.port,listening:!!pid,pid,uptime:proc?.uptime??null,workerd,launcher:launcher?{pid:launcher.pid,byLaunchd:launcher.ppid===1}:null,connections:0,loopback:0};
 });
 const pids=apps.flatMap(a=>a.workerd),conns=pids.length?parseLsof(await run('lsof',['-nP','-a','-p',pids.join(','),'-iTCP','-F','pn'])??''):{};
 for(const a of apps)for(const p of a.workerd){a.connections+=conns[p]?.connections??0;a.loopback+=conns[p]?.loopback??0;}
 const bounds=(range??'').trim().split(/\s+/).map(Number);
 return {at:new Date().toISOString(),apps,tcp:parseNetstat(netstat??'',bounds.length===2&&bounds.every(Number.isFinite)?bounds:undefined)};
}
export async function jobs(cfg){
 const uid=process.getuid();
 return Promise.all(cfg.jobs.map(async j=>{
  const lc=parseLaunchctl(await run('launchctl',['print',`gui/${uid}/${j.label}`])),file=path.join(LOGS,j.log);
  let log=null;try{if(existsSync(file))log={modifiedAt:statSync(file).mtime.toISOString(),...PARSERS[j.kind](tail(file))};}catch{/* unreadable: shown as no log */}
  return {id:j.id,label:j.label,installed:existsSync(path.join(AGENTS,`${j.label}.plist`)),loaded:!!lc,state:lc?.state??null,pid:lc?.pid??null,runs:lc?.runs??null,lastExit:lc?.lastExit??null,log};
 }));
}
function disk(dir){try{const s=statfsSync(dir);return {free:s.bavail*s.bsize,total:s.blocks*s.bsize};}catch{return null;}}
const peakOf=(a,b)=>!a?{at:b.at,apps:Object.fromEntries(b.apps.map(x=>[x.id,x.loopback])),closeWait:b.tcp.states.CLOSE_WAIT??0,ephemeral:b.tcp.ephemeral.used}
 :{at:b.at,apps:Object.fromEntries(b.apps.map(x=>[x.id,Math.max(a.apps[x.id]??0,x.loopback)])),closeWait:Math.max(a.closeWait,b.tcp.states.CLOSE_WAIT??0),ephemeral:Math.max(a.ephemeral,b.tcp.ephemeral.used)};
export async function report(cfg,last=null,backups={}){
 const s=await sample(cfg);
 return {version:1,...s,peak:peakOf(last,s),jobs:await jobs(cfg),disk:disk(cfg.apps[0].dir),backups:{policy:POLICY,apps:cfg.apps.map(a=>({...backupState(a),...backups[a.id]}))}};
}
const post=(cfg,body)=>fetch(`http://127.0.0.1:${cfg.apps[0].port}/api/health`,{method:'POST',headers:{'Content-Type':'application/json','X-Pulse-Request':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(20_000)})
 .then(r=>{if(!r.ok)throw new Error(`HTTP ${r.status}`);});

// The launcher's loop: a sample every 15 seconds, a report every minute (a failed post keeps the peak for the next), and
// each app's backup once a day (backupDue). Returns a function that stops it.
export function startHealth(cfg=config([]),{every=15_000,reportEvery=4}={}){
 let peak=null,n=0,busy=false;const attempts={},backups={};
 const tick=async()=>{
  if(busy)return;busy=true;
  try{
   if(++n%reportEvery){const s=await sample(cfg);peak=peakOf(peak,s);return;}
   const r=await report(cfg,peak,backups);peak=r.peak;
   await post(cfg,r).then(()=>{peak=null;},()=>{});
   for(const a of cfg.apps)if(backupDue(new Date(),r.backups.apps.find(b=>b.id===a.id)?.latest??null,attempts[a.id]??null)){
    attempts[a.id]=new Date();
    try{const b=await backupApp(a);backups[a.id]={lastError:null,lastAttemptAt:attempts[a.id].toISOString()};console.log(`Backed up ${a.name}: ${b.rows} rows in backups/${b.day}.`);}
    catch(e){backups[a.id]={lastError:clean(e instanceof Error?e.message:e),lastAttemptAt:attempts[a.id].toISOString()};console.log(`${a.name} backup failed: ${backups[a.id].lastError}`);}
   }
  }catch{/* a failed sample is skipped */}
  finally{busy=false;}
 };
 const timer=setInterval(()=>void tick(),every);setTimeout(()=>{n=reportEvery-1;void tick();},3000);
 return ()=>clearInterval(timer);
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const cfg=config(),r=await report(cfg);
 if(process.argv.includes('--post')){await post(cfg,r);console.log(`Posted a report to 127.0.0.1:${cfg.apps[0].port}.`);}
 else console.log(JSON.stringify(r,null,1));
}
