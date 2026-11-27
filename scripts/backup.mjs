import { copyFileSync,existsSync,mkdirSync,readdirSync,readFileSync,renameSync,rmSync,statSync,writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync,gzipSync } from 'node:zlib';
// Nightly backups of both apps' local databases, each into its own app's backups/ folder (git-ignored: they hold holdings).
// One folder a day, backups/YYYY-MM-DD/: database.json.gz is every row of the app's documents table as its GET /api/backup
// returned it (one query, so the copy is consistent while the app runs); Portfolio Lab's also has workspace.json, the
// saved workspace in the format of its Export backup, which Connections → Restore backup reads. The newest 14 days are
// kept, and the newest backup of each of the 8 newest weeks. The AI Pulse launcher takes them (scripts/health.mjs).
//   node scripts/backup.mjs                          back up both apps now
//   node scripts/backup.mjs restore lab 2026-11-01   put a backup's rows back (pulse or lab; stop that app first)
// --pulse-port, --lab-port and --lab-dir point it at copies of the apps (tests on spare ports).
export const POLICY={daily:14,weekly:8};
const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,'');
// The two apps: AI Pulse (this folder) and Portfolio Lab beside it, or the copies the flags name.
export function apps(argv=process.argv.slice(2)){
 const arg=name=>{const i=argv.indexOf(name);return i>=0?argv[i+1]:undefined;};
 return [{id:'pulse',name:'AI Pulse',port:Number(arg('--pulse-port'))||5174,dir:root},
  {id:'lab',name:'Portfolio Lab',port:Number(arg('--lab-port'))||5173,dir:path.resolve(arg('--lab-dir')??path.join(root,'../portfolio-dashboard'))}];
}
const DAY=/^\d{4}-\d{2}-\d{2}$/;
// This Mac's calendar day.
export const localDay=(at=new Date())=>`${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,'0')}-${String(at.getDate()).padStart(2,'0')}`;
const mondayOf=d=>{const t=Date.parse(d+'T00:00:00Z');return new Date(t-((new Date(t).getUTCDay()+6)%7)*86400_000).toISOString().slice(0,10);};
// The backup days to keep: the newest `daily`, and the newest of each of the newest `weekly` weeks (Monday to Sunday).
export function retain(days,{daily,weekly}=POLICY){
 const sorted=[...new Set(days.filter(d=>DAY.test(d)))].sort().reverse(),keep=new Set(sorted.slice(0,daily)),weeks=new Map();
 for(const d of sorted)if(!weeks.has(mondayOf(d)))weeks.set(mondayOf(d),d);
 for(const d of [...weeks.values()].slice(0,weekly))keep.add(d);
 return keep;
}
// Due once a day from 2:30 (this Mac's time), or straight away when yesterday's is missing too (the Mac was off); after a
// failed attempt, an hour later.
export function backupDue(now,latest,lastAttempt){
 const today=localDay(now),yesterday=localDay(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1,12));
 if(latest&&latest>=today)return false;
 if(lastAttempt&&now.getTime()-lastAttempt.getTime()<3600_000)return false;
 return now.getHours()*60+now.getMinutes()>=150||!latest||latest<yesterday;
}
const folder=app=>path.join(app.dir,'backups');
// What the Health page shows: the days kept, the newest, and their size on disk.
export function backupState(app){
 const dir=folder(app);let days=[],bytes=0,latestBytes=0,latestAt=null;
 try{
  days=readdirSync(dir).filter(d=>DAY.test(d)&&existsSync(path.join(dir,d,'database.json.gz'))).sort();
  for(const d of days){const size=readdirSync(path.join(dir,d)).reduce((s,f)=>s+statSync(path.join(dir,d,f)).size,0);bytes+=size;if(d===days.at(-1))latestBytes=size;}
  if(days.length)latestAt=statSync(path.join(dir,days.at(-1),'database.json.gz')).mtime.toISOString();
 }catch{/* no backups yet */}
 return {id:app.id,dir,days,latest:days.at(-1)??null,latestAt,latestBytes,bytes};
}
export function prune(app,policy=POLICY){
 const dir=folder(app),days=backupState(app).days,keep=retain(days,policy),removed=days.filter(d=>!keep.has(d));
 for(const d of removed)rmSync(path.join(dir,d),{recursive:true,force:true});
 return removed;
}
const header=app=>({[app.id==='lab'?'X-Portfolio-Request':'X-Pulse-Request']:'1'});
async function getJson(app,route){
 const r=await fetch(`http://127.0.0.1:${app.port}${route}`,{headers:header(app),signal:AbortSignal.timeout(120_000)}).catch(()=>{throw new Error(`${app.name} is not running on 127.0.0.1:${app.port}.`);});
 if(!r.ok)throw new Error(`${app.name} answered HTTP ${r.status} for ${route}.`);
 return r.json();
}
const isDump=d=>Array.isArray(d?.rows)&&d.rows.every(r=>typeof r?.key==='string'&&typeof r.value==='string'&&typeof r.updated_at==='string');
// Today's backup of one app, written beside the final folder and then moved into place (a second one the same day replaces
// it), then the old ones past the policy are removed.
export async function backupApp(app,now=new Date()){
 const dump=await getJson(app,'/api/backup');
 if(!isDump(dump)||!dump.rows.length)throw new Error(`${app.name} sent an empty or unreadable backup.`);
 const day=localDay(now),dir=path.join(folder(app),day),tmp=`${dir}.partial`;
 rmSync(tmp,{recursive:true,force:true});mkdirSync(tmp,{recursive:true,mode:0o700});
 writeFileSync(path.join(tmp,'database.json.gz'),gzipSync(JSON.stringify(dump)),{mode:0o600});
 if(app.id==='lab')writeFileSync(path.join(tmp,'workspace.json'),JSON.stringify(await getJson(app,'/api/portfolio')),{mode:0o600});
 rmSync(dir,{recursive:true,force:true});renameSync(tmp,dir);
 return {day,rows:dump.rows.length,removed:prune(app)};
}
const listening=port=>new Promise(resolve=>{const s=connect(port,'127.0.0.1'),done=up=>{s.destroy();resolve(up);};s.setTimeout(1500);s.once('connect',()=>done(true)).once('error',()=>done(false)).once('timeout',()=>done(false));});
// The local database file Wrangler keeps for the app (the one D1 database under .wrangler/state).
export function databaseFile(app){
 const dir=path.join(app.dir,'.wrangler/state/v3/d1/miniflare-D1DatabaseObject'),files=existsSync(dir)?readdirSync(dir).filter(f=>f.endsWith('.sqlite')&&f!=='metadata.sqlite'):[];
 if(files.length!==1)throw new Error(`Expected one local database in ${dir}, found ${files.length}.`);
 return path.join(dir,files[0]);
}
// Puts a backup's rows back in place of the current ones, in one transaction, while the app is stopped (nothing else then
// has the file open). The current file is copied to backups/before-restore-<time>.sqlite first.
export async function restore(app,day){
 if(!DAY.test(day))throw new Error('Give the backup day as YYYY-MM-DD.');
 if(await listening(app.port))throw new Error(`${app.name} is running on port ${app.port}. Stop it first (npm run server:stop), then run this again.`);
 const dump=JSON.parse(gunzipSync(readFileSync(path.join(folder(app),day,'database.json.gz'))).toString('utf8'));
 if(!isDump(dump))throw new Error('That backup is unreadable.');
 const file=databaseFile(app),copy=path.join(folder(app),`before-restore-${new Date().toISOString().replace(/[:.]/g,'-')}.sqlite`);
 copyFileSync(file,copy);
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(file);
 try{
  db.exec('BEGIN');db.exec('DELETE FROM documents');
  const insert=db.prepare('INSERT INTO documents (key,value,updated_at) VALUES (?,?,?)');for(const r of dump.rows)insert.run(r.key,r.value,r.updated_at);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 finally{db.close();}
 return {rows:dump.rows.length,copy};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  if(process.argv[2]==='restore'){
   const app=apps().find(a=>a.id===process.argv[3]);if(!app)throw new Error('Name the app to restore: pulse or lab.');
   const r=await restore(app,process.argv[4]??'');
   console.log(`Restored ${r.rows} rows into ${app.name}'s database. The previous file is at ${r.copy}. Start the app again.`);
  }else{
   let failed=false;
   for(const a of apps()){try{const b=await backupApp(a);console.log(`${a.name}: ${b.rows} rows in ${path.join(folder(a),b.day)}${b.removed.length?`; removed ${b.removed.join(', ')}`:''}.`);}catch(e){failed=true;console.error(`${a.name}: ${e instanceof Error?e.message:e}`);}}
   process.exitCode=failed?1:0;
  }
 }catch(e){console.error(e instanceof Error?e.message:e);process.exitCode=1;}
}
