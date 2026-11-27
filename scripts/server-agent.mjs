// The macOS LaunchAgent that keeps AI Pulse running in the background: it starts at login (no Terminal window) through
// scripts/launch.mjs --no-open --quiet --background, which rebuilds first when the code changed, and launchd restarts it if it crashes.
// The Dock launcher still works: with the server up, it only opens the page, and with it down it starts this job rather than
// serving from its window, so the copy that serves is always one a restart can replace (scripts/login-job.mjs).
//   node scripts/server-agent.mjs            print the plist; installs nothing
//   node scripts/server-agent.mjs install    write it to ~/Library/LaunchAgents and start it now (and at every login)
//   node scripts/server-agent.mjs uninstall  stop it and delete that file (back to starting it by hand)
//   node scripts/server-agent.mjs stop       stop it until the next login, or until start
//   node scripts/server-agent.mjs start      start it again after stop
//   node scripts/server-agent.mjs restart    restart it, e.g. to pick up code changes: it builds first while the running copy
//                                            keeps serving, so the page is down only while the servers swap
import { spawnSync } from "node:child_process";
import { accessSync,constants,existsSync,rmSync,writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build,stale } from "./build.mjs";
import { APP_URL,LABEL,bootstrap,domain,kickstart,launchctl,loaded,logPath,otherCopy,plistPath,server } from "./login-job.mjs";

const root=fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/,"");
process.chdir(root);

// The first node on PATH, not this process's resolved binary, so a Homebrew upgrade keeps working.
function findNode(){
  const node=(process.env.PATH??"").split(":").filter(d=>!d.includes("node_modules")).map(d=>path.join(d,"node"))
    .find(f=>{try{accessSync(f,constants.X_OK);return true;}catch{return false;}})??process.execPath;
  const ok=spawnSync(node,["-e",'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)']).status===0;
  if(!ok)throw new Error(`${node} is older than Node.js 22.13. See README.md.`);
  return node;
}
const xml=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const string=s=>`<string>${xml(s)}</string>`;
function plist(node){
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>${string(LABEL)}
    <key>ProgramArguments</key>
    <array>${string(node)}${string(path.join(root,"scripts/launch.mjs"))}${string("--no-open")}${string("--quiet")}${string("--background")}</array>
    <key>WorkingDirectory</key>${string(root)}
    <key>EnvironmentVariables</key>
    <dict><key>PATH</key>${string(`${path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin`)}</dict>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
    <key>ThrottleInterval</key><integer>30</integer>
    <key>StandardOutPath</key>${string(logPath)}
    <key>StandardErrorPath</key>${string(logPath)}
  </dict>
</plist>
`;
}
// A copy the job didn't start can't be replaced by it, so start and restart stop here and say which one it is.
const ownPort=()=>{const s=server();if(s.who==="other")throw new Error(otherCopy(s));};

const command=process.argv[2]??"print";
if(command==="print"){process.stdout.write(plist(findNode()));}
else if(command==="install"){
  const node=findNode();
  if(loaded())launchctl("bootout",`${domain}/${LABEL}`); // a reinstall replaces the loaded copy
  writeFileSync(plistPath,plist(node));
  bootstrap();
  console.log(`Installed ${plistPath}\nAI Pulse now runs in the background at ${APP_URL} and starts at every login, with ${node}.\nLog: ${logPath}\nTurn it off: npm run server:uninstall`);
}
else if(command==="uninstall"){
  if(loaded())launchctl("bootout",`${domain}/${LABEL}`);
  rmSync(plistPath,{force:true});
  console.log("Removed the login job. AI Pulse is stopped; start it again with its launcher.");
}
else if(command==="stop"){if(loaded())launchctl("bootout",`${domain}/${LABEL}`);console.log("Stopped until the next login (npm run server:start starts it again).");}
else if(command==="start"){
  if(!existsSync(plistPath))throw new Error("Not installed: npm run server:install");
  ownPort();
  if(!loaded())bootstrap();else kickstart(); // loaded but stopped: run it again
  console.log(`Started: ${APP_URL}`);
}
else if(command==="restart"){
  if(!existsSync(plistPath))throw new Error("Not installed: npm run server:install");
  ownPort();
  // The server runs from its own copy of the build (scripts/build.mjs), so building here leaves it serving until the swap.
  if(stale()){console.log("Building while the running copy keeps serving…");if(!build())throw new Error("The build failed, so the running copy was left as it is. See the messages above.");}
  if(!loaded())bootstrap();
  else kickstart(true);
  console.log(`Restarting: ${APP_URL}`);
}
else throw new Error("Expected print, install, uninstall, start, stop or restart.");
