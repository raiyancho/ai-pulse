import { spawn,spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import './sites-env.mjs';
import { serve } from './serve.mjs';
import { startHealth } from './health.mjs';
import { RECYCLE,ownRequest,recycleDue,runtimeMb } from './recycle.mjs';
import { LIVE_CONFIG,build,stage,stale } from './build.mjs';
import { APP_URL as URL_,PORT,bootstrap,installed,kickstart,launchPlan,loaded,logPath,restartSelf } from './login-job.mjs';
// AI Pulse from its production build: npm run build when the code changed since the last one (a few seconds), the local
// database set up once, then npm start's server (scripts/serve.mjs) at http://127.0.0.1:5174/ until Control-C. The server runs
// from a copy of the build (scripts/build.mjs), so npm run server:restart can build while the old copy keeps serving.
// If it is already running (the login job, or another window), it only opens the page. With the login job installed
// (npm run server:install), a launcher window starts the job rather than serving itself, so that a restart can always replace
// the copy that serves (scripts/login-job.mjs); --here serves from the window anyway. --no-open skips the browser;
// --quiet leaves the server's per-request lines out of the output (the login job's log).
if(!existsSync('node_modules/vinext'))throw new Error('Install dependencies first. See README.md.');
const listening=port=>new Promise(resolve=>{const s=connect(port,'127.0.0.1'),done=up=>{s.destroy();resolve(up);};s.setTimeout(1500);s.once('connect',()=>done(true)).once('error',()=>done(false)).once('timeout',()=>done(false));});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),openPage=()=>{if(process.platform==='darwin'&&!process.argv.includes('--no-open'))spawn('open',[URL_],{stdio:'ignore',detached:true}).unref();};
const alreadyRunning=()=>{console.log('AI Pulse is already running at '+URL_+' (started at login or in another window).');openPage();process.exit(0);};
const background=process.argv.includes('--background'),here=process.argv.includes('--here');
// --background (the login job): an earlier copy may still be shutting down (a restart), so wait for the port before
// deciding another copy is serving.
if(background)for(let i=0;i<20&&await listening(PORT);i++)await wait(1000);
const plan=launchPlan({busy:await listening(PORT),background,here,jobInstalled:installed()});
if(plan==='open')alreadyRunning();
if(plan==='job'){
 console.log('Starting AI Pulse in the background (its login job), building first if the code changed…');
 if(!loaded())bootstrap();else kickstart();
 for(let i=0;i<180&&!await listening(PORT);i++)await wait(1000);
 if(!await listening(PORT)){console.log(`AI Pulse didn't start within 3 minutes. Its log: ${logPath}`);process.exit(1);}
 console.log(`AI Pulse is running at ${URL_}. It runs in the background, so this window can be closed (npm run server:stop stops it).`);
 openPage();process.exit(0);
}
const quiet=process.argv.includes('--quiet'),requestLine=/^[^\n]*\[wrangler:info\][^\n]*(?:GET|POST|PUT|HEAD|DELETE|PATCH|OPTIONS)(?:\x1b\[[0-9;]*m)?\s+\/[^\n]*(?:\n|$)/gm;
if(stale()&&!build())process.exit(1);
const db=spawnSync(process.execPath,['scripts/setup-db.mjs'],{stdio:'inherit'});if(db.status!==0)process.exit(db.status||1);
// Another copy may have started during the build: staging now would swap the build out from under it.
if(await listening(PORT))alreadyRunning();
stage();
console.log('\nAI Pulse runs only on this Mac. Keep this window open; press Control-C to stop.\n');
const child=serve('pipe',true,LIVE_CONFIG);
// The capex watch: once a minute, ask the server whether a news scan is due (every 5 minutes in an earnings window, once each
// weekday evening otherwise). The server decides; this only keeps it asking while no page is open. The health reporter
// (scripts/health.mjs) samples both apps' servers for the Health page and takes the nightly backups.
// After a tick, the login job checks the worker runtime's memory and restarts itself when it holds too much and nobody is using
// the app (scripts/recycle.mjs): the runtime never hands back what its downloads used. Checking after the tick keeps a restart
// from cutting the launcher's own scan short.
let lastUse=Date.now(),lastCheck=Date.now(),recycling=false;
async function recycle(){
 if(!background||recycling||Date.now()-lastCheck<RECYCLE.everyMs)return;
 lastCheck=Date.now();
 const mb=await runtimeMb(child.pid);
 if(!recycleDue({mb,lastUse,now:Date.now()}))return;
 recycling=true;
 console.log(`${new Date().toISOString()} Restarting the server to hand back memory: its worker runtime holds ${mb} MB (over ${RECYCLE.limitMb} MB) and the app has been idle for ${RECYCLE.quietMs/60_000} minutes.`);
 restartSelf(e=>{recycling=false;console.log(`The server could not be restarted: ${e instanceof Error?e.message:e}`);});
}
const tick=()=>fetch(URL_+'api/news',{method:'POST',headers:{'Content-Type':'application/json','X-Pulse-Request':'1'},body:'{}',signal:AbortSignal.timeout(60000)}).catch(()=>{}).then(recycle);
let opened=false,timer=null,health=null;
child.stdout.on('data',chunk=>{const text=chunk.toString();if((text.match(requestLine)??[]).some(l=>!ownRequest(l)))lastUse=Date.now();process.stdout.write(quiet?text.replace(requestLine,''):text);if(!opened&&text.includes('127.0.0.1:5174')){opened=true;timer=setInterval(tick,60_000);setTimeout(tick,5000);health=startHealth();if(process.platform==='darwin'&&!process.argv.includes('--no-open'))spawn('open',[URL_],{stdio:'ignore'});}});
child.on('exit',()=>{clearInterval(timer);health?.();});
// The server runs in its own process group, so stopping it stops Wrangler's worker runtime too (it can outlive Wrangler and
// keep the port); anything left after 5 seconds is killed.
const stop=signal=>{try{process.kill(-child.pid,signal);}catch{/* already gone */}setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{/* gone */}process.exit(0);},5000).unref();};
process.on('SIGINT',()=>stop('SIGINT'));
process.on('SIGTERM',()=>stop('SIGTERM'));
// Whatever ends the server, nothing of its process group is left holding the port.
child.on('exit',code=>{try{process.kill(-child.pid,'SIGKILL');}catch{/* none left */}process.exit(code??0);});
