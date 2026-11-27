import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import tls from 'node:tls';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './sites-env.mjs';
// The production server (`npm start`, and the launcher's last step): Wrangler serving the build at 127.0.0.1:5174 with the
// local database in .wrangler/state. Settings in .dev.vars (SEC_USER_AGENT, PULSE_ALLOWED_HOSTS) are passed in directly,
// by absolute path, since Wrangler would otherwise look for them beside the built config (dist/server).
// detached: in its own process group, so the caller can stop the whole server (Wrangler's worker runtime included).
// config: the built config to serve; the launcher passes its copy of the build (scripts/build.mjs).
//
// Wrangler runs through its API (unstable_startWorker) rather than `wrangler dev`, only so its DevTools inspector can be
// turned off, which the command line can't do. With the inspector on, Wrangler's inspector proxy relays every DevTools event
// from the worker to Wrangler's node process as a separate loopback request, without waiting for the last one, and every
// chunk of a download is an event: the cloud source's first read (about 50 SEC filings of a few MB) opened some 17,000
// connections in seconds, used up the Mac's ephemeral ports and broke every other local fetch (November 1, 2026).
export function options(config='dist/server/wrangler.json',{port=5174,persist='.wrangler/state'}={}){
 return {config:path.resolve(config),envFiles:existsSync('.dev.vars')?[path.resolve('.dev.vars')]:undefined,
  dev:{remote:false,persist:path.resolve(persist),server:{hostname:'127.0.0.1',port},inspector:false,watch:false,liveReload:false}};
}
// The worker runtime checks HTTPS certificates against its own built-in roots, which lack some newer ones (Sectigo's and
// GlobalSign's R46, behind CAISO's and NYISO's sites, so every fetch there failed with "internal error"). Miniflare adds the
// roots listed in NODE_EXTRA_CA_CERTS, so the server hands it Node's own list (Mozilla's, which Node and curl trust), unless
// one is set already.
export function trustNodeRoots(dir='.wrangler'){
 if(process.env.NODE_EXTRA_CA_CERTS)return process.env.NODE_EXTRA_CA_CERTS;
 mkdirSync(dir,{recursive:true});
 const file=path.resolve(dir,'node-roots.pem');writeFileSync(file,tls.rootCertificates.join('\n'));
 process.env.NODE_EXTRA_CA_CERTS=file;return file;
}
export function serve(stdout='inherit',detached=false,config='dist/server/wrangler.json'){
 return spawn(process.execPath,['--import','./scripts/sites-env.mjs','./scripts/serve.mjs','--worker',config],{stdio:['inherit',stdout,'inherit'],detached});
}
// The server process itself (`serve.mjs --worker <config> [port]`; the port only to try a copy beside the running one).
// Wrangler prints the same lines as `wrangler dev` (Ready on http://127.0.0.1:5174, which the launcher waits for, then one
// per request); a signal stops Wrangler's runtime with it.
async function run(config,port){
 trustNodeRoots();
 const {unstable_startWorker}=await import('wrangler');
 const worker=await unstable_startWorker(options(config,port?{port}:{}));
 await worker.ready;
 const stop=()=>worker.dispose().finally(()=>process.exit(0));
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='--worker')await run(process.argv[3],Number(process.argv[4])||undefined);
 else{
  const child=serve();
  process.on('SIGINT',()=>child.kill('SIGINT'));process.on('SIGTERM',()=>child.kill('SIGTERM'));
  child.on('exit',code=>process.exit(code??0));
 }
}
