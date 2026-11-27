// The login job (the LaunchAgent that scripts/server-agent.mjs installs) as the launcher and the restart see it: whether it is
// installed and loaded, starting it, and whether the copy serving the port is its own. A copy started anywhere else (a launcher
// window before this, npm start) holds the port where npm run server:restart can't replace it: the job's new copy finds the
// port taken and leaves, and the old code keeps serving (Portfolio Lab ran old code from Oct 31 to Nov 1, 2026 that way).
import { spawn,spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const LABEL="local.ai-pulse.server",PORT=5174,APP_URL="http://127.0.0.1:5174/";
export const plistPath=path.join(homedir(),"Library/LaunchAgents",`${LABEL}.plist`);
export const logPath=path.join(homedir(),"Library/Logs/ai-pulse-server.log");
export const domain=`gui/${process.getuid?.()}`;
export const launchctl=(...args)=>spawnSync("launchctl",args,{encoding:"utf8"});
export const installed=()=>existsSync(plistPath);
export const loaded=()=>launchctl("print",`${domain}/${LABEL}`).status===0;
export const bootstrap=()=>{const r=launchctl("bootstrap",domain,plistPath);if(r.status!==0)throw new Error(`launchctl bootstrap failed: ${r.stderr.trim()}`);};
// kill: end the running copy first (a restart); without it, only start the job when it isn't running.
export const kickstart=(kill=false)=>{const r=launchctl("kickstart",...(kill?["-k"]:[]),`${domain}/${LABEL}`);if(r.status!==0)throw new Error(`launchctl kickstart failed: ${r.stderr.trim()}`);};
// The job restarting itself (the launcher's memory restart, scripts/recycle.mjs): launchctl runs on its own, outside the job's
// process group, and isn't waited on, so the launcher stays free to take launchd's SIGTERM and stop its server first. Waiting
// on it (kickstart) deadlocked: launchd killed the launcher at its timeout, the server kept the port, and the job's new copy
// found the port taken and left, with nothing running the schedule (November 26, 2026).
export function restartSelf(onError=()=>{}){
 const p=spawn("launchctl",["kickstart","-k",`${domain}/${LABEL}`],{detached:true,stdio:"ignore"});
 p.on("error",onError);p.unref();
}

// The job's running launcher, from launchctl print's "pid = N" line (none while it isn't running).
export const jobPidIn=text=>{const m=/^\s*pid = (\d+)\s*$/m.exec(text);return m?Number(m[1]):null;};
const jobPid=()=>{const r=launchctl("print",`${domain}/${LABEL}`);return r.status===0?jobPidIn(r.stdout):null;};
// Whether pid is root or runs under it. Wrangler and workerd stay children of the launcher that started them (in their own
// process group, but with the same parent), so the chain of parents leads back to it. parentOf: pid → parent pid or null.
export function descends(pid,root,parentOf){for(let p=pid,i=0;p&&p>1&&i<64;p=parentOf(p),i++)if(p===root)return true;return false;}
const parentOf=pid=>Number(spawnSync("ps",["-o","ppid=","-p",String(pid)],{encoding:"utf8"}).stdout.trim())||null;
const holder=port=>Number(spawnSync("lsof",["-nP",`-iTCP:${port}`,"-sTCP:LISTEN","-t"],{encoding:"utf8"}).stdout.trim().split("\n")[0])||null;
// Who serves the port: nobody, the job's own copy, or another copy (with its pid, start time and command, to say which).
export function server(port=PORT){
  const pid=holder(port);if(!pid)return {who:"none"};
  const job=jobPid();if(job&&descends(pid,job,parentOf))return {who:"job",pid};
  let p=pid;for(let up=parentOf(p);up&&up>1&&/^\S*\bnode(\s|$)/.test(command(up));up=parentOf(up))p=up; // the node process that started it
  return {who:"other",pid:p,started:spawnSync("ps",["-o","lstart=","-p",String(p)],{encoding:"utf8"}).stdout.trim(),command:command(p)};
}
const command=pid=>spawnSync("ps",["-o","command=","-p",String(pid)],{encoding:"utf8"}).stdout.trim();
export const otherCopy=s=>`Port ${PORT} is held by a copy of AI Pulse that the login job didn't start (pid ${s.pid}, started ${s.started}: ${s.command.slice(0,120)}), so a restart can't replace it and the old code would keep serving. Stop it (Control-C in its Terminal window, or kill ${s.pid}), then run npm run server:restart again.`;

// What a launch does. A server already up: only open the page. Otherwise a launcher window (the Dock or Finder launcher, or
// node scripts/launch.mjs) starts the login job when it's installed instead of serving from the window, so every copy is the
// job's and a restart can always replace it. The login job itself (background) and --here serve from this process.
export function launchPlan({busy,background,here,jobInstalled}){return busy?"open":!background&&!here&&jobInstalled?"job":"serve";}
