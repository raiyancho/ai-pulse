import { z } from "zod";
import { lastRelease, type Schedule } from "./schedule";
import type { ExtraSource, SourceView } from "./view";

// The Health page: whether both apps (AI Pulse and Portfolio Lab) are up and their data, jobs, storage and backups are in order,
// with a warning before something breaks. Pure (no database): lib/health-store.ts gathers the inputs, the launcher's report
// (scripts/health.mjs) brings what only this Mac's processes can see, and Portfolio Lab sends its own sources (its
// GET /api/health). Levels: ok, warn (look soon), bad (broken or about to be), idle (not in use, nothing to do).
export type Level="ok"|"warn"|"bad"|"idle";
const RANK:Record<Level,number>={idle:0,ok:1,warn:2,bad:3};
export const worst=(levels:Level[]):Level=>levels.reduce<Level>((w,l)=>RANK[l]>RANK[w]?l:w,"ok");

// Thresholds. On November 1, 2026 AI Pulse's worker runtime held about 17,000 loopback connections (Wrangler's inspector relayed
// every download chunk as its own), which used up the Mac's ephemeral ports and broke every local fetch.
export const LIMITS={
  loopback:{warn:1000,bad:8000},     // one app's worker runtime: connections between two loopback addresses
  closeWait:{warn:200,bad:1000},     // the whole Mac: sockets whose other end closed and this end didn't
  ephemeral:{warn:.5,bad:.8},        // the whole Mac: share of the ephemeral port range (16,384 ports) taken
  disk:{warn:20e9,bad:5e9},          // free bytes on the volume the apps live on
  row:{warn:1.5e6,bad:1.9e6},        // one database row, against D1's 2 MB limit for a row
  reportMs:3*60_000,                 // the launcher reports every minute
  backupMs:{warn:26*3600_000,bad:50*3600_000}, // nightly
};
export const HISTORY_MS=24*3600_000;

// ---- The launcher's report (scripts/health.mjs report()).
const logSchema=z.object({modifiedAt:z.string(),lastRunAt:z.string().nullish(),lastOk:z.boolean().optional(),lastOkAt:z.string().nullish(),lastErrorAt:z.string().nullish(),
  lastError:z.string().nullish(),lastLine:z.string().nullish(),asOf:z.string().nullish(),recent:z.array(z.boolean()).optional()});
const jobSchema=z.object({id:z.string(),label:z.string(),installed:z.boolean(),loaded:z.boolean(),state:z.string().nullable(),pid:z.number().nullable(),runs:z.number().nullable(),lastExit:z.number().nullable(),log:logSchema.nullable()});
const appSampleSchema=z.object({id:z.enum(["pulse","lab"]),port:z.number().int().min(1024).max(65535),listening:z.boolean(),pid:z.number().nullable(),uptime:z.number().nullable(),
  workerd:z.array(z.number()),launcher:z.object({pid:z.number(),byLaunchd:z.boolean()}).nullable(),connections:z.number(),loopback:z.number()});
const backupSchema=z.object({id:z.string(),dir:z.string(),days:z.array(z.string()),latest:z.string().nullable(),latestAt:z.string().nullish(),latestBytes:z.number(),bytes:z.number(),
  lastError:z.string().nullish(),lastAttemptAt:z.string().nullish()});
export const reportSchema=z.object({version:z.literal(1),at:z.string(),apps:z.array(appSampleSchema),
  tcp:z.object({states:z.record(z.string(),z.number()),ephemeral:z.object({used:z.number(),size:z.number()})}),
  peak:z.object({at:z.string(),apps:z.record(z.string(),z.number()),closeWait:z.number(),ephemeral:z.number()}),
  jobs:z.array(jobSchema),disk:z.object({free:z.number(),total:z.number()}).nullable(),
  backups:z.object({policy:z.object({daily:z.number(),weekly:z.number()}),apps:z.array(backupSchema)})});
export type HostReport=z.infer<typeof reportSchema>;
export type JobReport=z.infer<typeof jobSchema>;
// One point a report: the minute's peak loopback connections per app, CLOSE_WAIT sockets and ephemeral ports taken.
export type HistoryPoint={at:string;pulse:number;lab:number;closeWait:number;ephemeral:number};
export function appendHistory(history:HistoryPoint[],peak:HostReport["peak"],now:Date):HistoryPoint[]{
  return [...history.filter(p=>now.getTime()-Date.parse(p.at)<HISTORY_MS&&p.at<peak.at),{at:peak.at,pulse:peak.apps.pulse??0,lab:peak.apps.lab??0,closeWait:peak.closeWait,ephemeral:peak.ephemeral}];
}

// ---- Each app's sources and storage, as both apps send them (Portfolio Lab's GET /api/health).
const levelSchema=z.enum(["ok","warn","bad","idle"]);
export const sourceHealthSchema=z.object({id:z.string(),name:z.string(),cadence:z.string(),okAt:z.string().nullable(),errorAt:z.string().nullable(),error:z.string().nullable(),
  latest:z.string().nullable(),level:levelSchema,status:z.string(),note:z.string().nullable()});
export type SourceHealth=z.infer<typeof sourceHealthSchema>;
export const storageSchema=z.object({bytes:z.number().nullable(),rows:z.number(),largest:z.object({key:z.string(),bytes:z.number()}).nullable(),
  families:z.array(z.object({family:z.string(),rows:z.number(),bytes:z.number()}))});
export type Storage=z.infer<typeof storageSchema>;
export const labHealthSchema=z.object({app:z.literal("lab"),now:z.string(),sources:z.array(sourceHealthSchema),storage:storageSchema});
export type LabHealth=z.infer<typeof labHealthSchema>;

// AI Pulse's own sources: the release-scheduled ones and the compute tracker's (lib/view.ts), the macro heat map import, the
// capex watch's news scan and the frontier labs' scan.
export type PulseExtras={macro:{importedAt:string|null;asof:string|null}|null;macroError:string|null;news:{lastRun:string|null;error:string|null;computedAt:string|null}|null;
  labs:{scannedAt:string|null;attemptedAt:string|null;error:string|null}|null};
export function pulseSources(views:SourceView[],extra:ExtraSource[],x:PulseExtras):SourceHealth[]{
  const view=(s:SourceView):SourceHealth=>{
    const [level,status,note]:[Level,string,string|null]=s.busy?["ok","Refreshing",null]:s.setup?["idle","Needs setup",s.setup]:s.error?["bad","Failed",s.error]
      :s.due?["ok","Due","Fetched on the next page load."]:s.fetchedAt?["ok","Current",s.warnings[0]??null]:["idle","Not fetched",null];
    return {id:s.id,name:s.name,cadence:s.cadence,okAt:s.fetchedAt,errorAt:s.error?s.attemptedAt:null,error:s.error,latest:s.latest,level,status,note};
  };
  const other=(e:ExtraSource):SourceHealth=>({id:e.id,name:e.name,cadence:e.cadence,okAt:e.fetchedAt,errorAt:null,error:e.state.cls==="failed"?e.note:null,latest:e.latest,
    level:e.state.cls==="failed"?"bad":e.state.text==="Stale"?"warn":e.state.cls==="ok"?"ok":"idle",status:e.state.text,note:e.note});
  const failed=(okAt:string|null,errorAt:string|null,error:string|null)=>!!error&&(!okAt||!errorAt||errorAt>=okAt);
  const m=x.macro,n=x.news,l=x.labs;
  return [...views.map(view),...extra.map(other),
    {id:"macro",name:"Macro heat map (Python pipeline)",cadence:"Weekdays 18:45 (LaunchAgent)",okAt:m?.importedAt??null,errorAt:null,error:x.macroError,latest:m?.asof??null,
      level:x.macroError?"bad":m?"ok":"warn",status:x.macroError?"Unreadable":m?"Current":"Never imported",note:x.macroError??(m?null:"Run npm run macro:refresh once.")},
    {id:"news",name:"Capex watch · Google News",cadence:"Every 5 min in earnings windows, else weekday evenings",okAt:n?.computedAt??null,errorAt:n?.error?n.lastRun:null,error:n?.error??null,latest:null,
      ...(failed(n?.computedAt??null,n?.lastRun??null,n?.error??null)?{level:"warn" as const,status:"Failed",note:n!.error}:n?.computedAt?{level:"ok" as const,status:"Current",note:null}:{level:"idle" as const,status:"Not scanned",note:null})},
    {id:"labs",name:"Frontier labs · news scan",cadence:"Daily",okAt:l?.scannedAt??null,errorAt:l?.error?l.attemptedAt:null,error:l?.error??null,latest:null,
      ...(failed(l?.scannedAt??null,l?.attemptedAt??null,l?.error??null)?{level:"warn" as const,status:"Failed",note:l!.error}:l?.scannedAt?{level:"ok" as const,status:"Current",note:null}:{level:"idle" as const,status:"Not scanned",note:null})},
  ];
}

// ---- Servers and the Mac's sockets.
export const APPS={pulse:{name:"AI Pulse",port:5174},lab:{name:"Portfolio Lab",port:5173}} as const;
export type AppId=keyof typeof APPS;
export type Answer={ok:boolean;ms:number|null;error:string|null};
export type ServerRow={id:AppId;name:string;port:number;level:Level;status:string;note:string|null;uptime:number|null;startedBy:string|null;
  loopback:number|null;connections:number|null;peak:number|null;peakAt:string|null;responseMs:number|null};
export function serverRow(id:AppId,report:HostReport|null,history:HistoryPoint[],answer:Answer):ServerRow{
  const s=report?.apps.find(a=>a.id===id)??null,top=history.reduce<HistoryPoint|null>((m,p)=>!m||p[id]>m[id]?p:m,null);
  const startedBy=!s?.listening?null:!s.launcher?"Not the launcher":s.launcher.byLaunchd?"Login job":"Terminal window";
  const base={id,name:APPS[id].name,port:s?.port??APPS[id].port,uptime:s?.uptime??null,startedBy,loopback:s?.loopback??null,connections:s?.connections??null,
    peak:top?.[id]??null,peakAt:top?.at??null,responseMs:answer.ms};
  if(!answer.ok)return {...base,level:"bad",status:"Down",note:answer.error??`Nothing answers on 127.0.0.1:${base.port}.`};
  const n=s?.loopback??0,peak=top?.[id]??0;
  if(n>=LIMITS.loopback.bad)return {...base,level:"bad",status:"Connection flood",note:`Its worker runtime holds ${n.toLocaleString("en-US")} loopback connections; past about 16,000 the Mac runs out of ports and every local fetch fails. Restart it (npm run server:restart).`};
  if(n>=LIMITS.loopback.warn)return {...base,level:"warn",status:"Many connections",note:`${n.toLocaleString("en-US")} loopback connections (warns from ${LIMITS.loopback.warn.toLocaleString("en-US")}). Watch whether they fall back.`};
  if(peak>=LIMITS.loopback.warn)return {...base,level:"warn",status:"Up",note:`Peaked at ${peak.toLocaleString("en-US")} loopback connections in the last 24 hours.`};
  return {...base,level:"ok",status:"Up",note:null};
}
export type NetworkView={level:Level;note:string|null;closeWait:number;timeWait:number;established:number;ephemeral:{used:number;size:number};peakCloseWait:number;peakEphemeral:number};
export function network(report:HostReport,history:HistoryPoint[]):NetworkView{
  const st=report.tcp.states,closeWait=st.CLOSE_WAIT??0,{used,size}=report.tcp.ephemeral,share=size?used/size:0;
  const peakCloseWait=Math.max(closeWait,...history.map(p=>p.closeWait)),peakEphemeral=Math.max(used,...history.map(p=>p.ephemeral));
  const notes:[Level,string][]=[];
  if(closeWait>=LIMITS.closeWait.bad)notes.push(["bad",`${closeWait.toLocaleString("en-US")} sockets in CLOSE_WAIT: a process isn't closing its connections.`]);
  else if(closeWait>=LIMITS.closeWait.warn)notes.push(["warn",`${closeWait.toLocaleString("en-US")} sockets in CLOSE_WAIT (warns from ${LIMITS.closeWait.warn}).`]);
  if(share>=LIMITS.ephemeral.bad)notes.push(["bad",`${Math.round(share*100)}% of the Mac's ephemeral ports are taken; new connections will soon fail.`]);
  else if(share>=LIMITS.ephemeral.warn)notes.push(["warn",`${Math.round(share*100)}% of the Mac's ephemeral ports are taken.`]);
  return {level:worst(notes.map(n=>n[0])),note:notes.map(n=>n[1]).join(" ")||null,closeWait,timeWait:st.TIME_WAIT??0,established:st.ESTABLISHED??0,ephemeral:{used,size},peakCloseWait,peakEphemeral};
}

// ---- Scheduled jobs (LaunchAgents). Times are New York's, the Mac's own zone, which launchd's calendar times follow.
const WEEKDAYS=[1,2,3,4,5];
type JobInfo={name:string;cadence:string;app?:AppId;schedule?:Schedule;graceMs?:number;install:string};
export const JOB_INFO:Record<string,JobInfo>={
  "pulse-server":{name:"AI Pulse server",cadence:"At login; restarted if it stops",app:"pulse",install:"npm run server:install (AI Pulse)"},
  "lab-server":{name:"Portfolio Lab server",cadence:"At login; restarted if it stops",app:"lab",install:"npm run server:install (Portfolio Lab)"},
  macro:{name:"Macro heat map refresh",cadence:"Weekdays 18:45",schedule:{time:"18:45",days:WEEKDAYS},graceMs:2*3600_000,install:"see README.md, Macro"},
  snapshot:{name:"Portfolio Lab daily snapshot",cadence:"Weekdays 7:00",schedule:{time:"07:00",days:WEEKDAYS},graceMs:3*3600_000,install:"npm run snapshot:install (Portfolio Lab)"},
};
export type JobRow={id:string;name:string;label:string;cadence:string;level:Level;status:string;note:string|null;lastRunAt:string|null;lastOkAt:string|null};
export function jobRow(j:JobReport,report:HostReport,now:Date):JobRow{
  const info=JOB_INFO[j.id]??{name:j.label,cadence:"",install:""},log=j.log;
  const lastRunAt=log?.lastRunAt??log?.modifiedAt??null,lastOkAt=log?.lastOkAt??null;
  const row=(level:Level,status:string,note:string|null):JobRow=>({id:j.id,name:info.name,label:j.label,cadence:info.cadence,level,status,note,lastRunAt,lastOkAt});
  if(!j.installed)return row("bad","Not installed",`Install it: ${info.install}.`);
  if(!j.loaded)return row("bad","Not loaded",`Its plist is in ~/Library/LaunchAgents but launchd hasn't loaded it (launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/${j.label}.plist).`);
  if(info.app){
    const app=report.apps.find(a=>a.id===info.app);
    if(j.state==="running"&&app?.launcher?.pid===j.pid)return row("ok","Running",null);
    if(app?.listening)return row("warn","Idle",`Port ${app.port} is served from ${app.launcher?"a Terminal window":"another process"}, not this job, so launchd won't restart it if it stops. Close that window, then npm run server:start.`);
    return row("bad","Not running",j.lastExit?`Last exit code ${j.lastExit}.`:"Start it: npm run server:start.");
  }
  if(j.state==="running")return row("ok","Running now",null);
  if(!log)return row("warn","No log yet","It hasn't run since it was installed.");
  const recent=log.recent??[],fails=recent.filter(ok=>!ok).length,history=fails?` ${fails} of the last ${recent.length} runs failed.`:"";
  if(log.lastOk===false)return row("bad","Last run failed",`${log.lastError??"See its log."}${history}`);
  if(info.schedule&&lastRunAt&&Date.parse(lastRunAt)<lastRelease(info.schedule,new Date(now.getTime()-(info.graceMs??0))).getTime())
    return row("warn","Missed","No run since its last scheduled time: the Mac may have been asleep or off then. It runs at the next wake.");
  return row("ok","Succeeded",history.trim()||null);
}

// ---- Storage and backups.
export type StorageRow={id:AppId;name:string;level:Level;note:string|null;bytes:number|null;rows:number;largest:{key:string;bytes:number}|null;families:Storage["families"]};
export function storageRow(id:AppId,s:Storage):StorageRow{
  const big=s.largest?.bytes??0,mb=(n:number)=>`${(n/1e6).toFixed(2)} MB`;
  const [level,note]:[Level,string|null]=big>=LIMITS.row.bad?["bad",`${s.largest!.key} is ${mb(big)}, at D1's 2 MB limit for one row: writing it will soon fail.`]
    :big>=LIMITS.row.warn?["warn",`${s.largest!.key} is ${mb(big)} of D1's 2 MB limit for one row.`]:["ok",null];
  return {id,name:APPS[id].name,level,note,bytes:s.bytes,rows:s.rows,largest:s.largest,families:s.families.slice(0,4)};
}
export type DiskView={level:Level;free:number;total:number;note:string|null};
export function diskView(d:{free:number;total:number}):DiskView{
  const gb=(n:number)=>`${(n/1e9).toFixed(1)} GB`;
  const [level,note]:[Level,string|null]=d.free<LIMITS.disk.bad?["bad",`Only ${gb(d.free)} free: the databases and backups can't grow much more.`]
    :d.free<LIMITS.disk.warn?["warn",`${gb(d.free)} free (warns below ${gb(LIMITS.disk.warn)}).`]:["ok",null];
  return {level,note,...d};
}
export type BackupRow={id:AppId;name:string;level:Level;status:string;note:string|null;latest:string|null;latestAt:string|null;latestBytes:number;bytes:number;count:number;dir:string};
export function backupRow(id:AppId,b:HostReport["backups"]["apps"][number]|undefined,now:Date):BackupRow{
  const base={id,name:APPS[id].name,latest:b?.latest??null,latestAt:b?.latestAt??null,latestBytes:b?.latestBytes??0,bytes:b?.bytes??0,count:b?.days.length??0,dir:b?.dir??""};
  const age=base.latestAt?now.getTime()-Date.parse(base.latestAt):Infinity,err=b?.lastError?` The last attempt failed: ${b.lastError}`:"";
  if(!base.latest)return {...base,level:err?"bad":"warn",status:"None yet",note:(err||"The launcher takes the first one after 2:30 AM, or run npm run backup now.").trim()};
  if(age>=LIMITS.backupMs.bad)return {...base,level:"bad",status:"Out of date",note:`No backup in over two days.${err}`};
  if(age>=LIMITS.backupMs.warn||err)return {...base,level:"warn",status:err?"Failing":"Late",note:(err||"Last night's backup is missing.").trim()};
  return {...base,level:"ok",status:"Current",note:null};
}

// ---- The page.
export type Check={section:string;name:string;level:Level;text:string};
export type SourceGroup={id:AppId;name:string;error:string|null;rows:SourceHealth[]};
export type HealthView={now:string;level:Level;problems:Check[];report:{at:string|null;level:Level;note:string|null};servers:ServerRow[];network:NetworkView|null;
  history:HistoryPoint[];sources:SourceGroup[];jobs:JobRow[];storage:StorageRow[];disk:DiskView|null;backups:BackupRow[];policy:{daily:number;weekly:number}|null};
export function healthView(i:{now:Date;report:HostReport|null;history:HistoryPoint[];pulse:{sources:SourceHealth[];storage:Storage};lab:{health:LabHealth|null;answer:Answer;error:string|null}}):HealthView{
  const {now,report,history}=i,age=report?now.getTime()-Date.parse(report.at):null;
  const reportState:HealthView["report"]=!report?{at:null,level:"warn",note:"No report from the launcher yet, so servers, jobs and backups can't be checked. Start AI Pulse with its launcher or login job (npm run server:restart)."}
    :age!>LIMITS.reportMs?{at:report.at,level:"warn",note:`The launcher's last report is ${Math.round(age!/60_000)} minutes old; the figures below are from then.`}:{at:report.at,level:"ok",note:null};
  const servers=[serverRow("pulse",report,history,{ok:true,ms:null,error:null}),serverRow("lab",report,history,i.lab.answer)];
  const net=report?network(report,history):null,jobs=report?report.jobs.map(j=>jobRow(j,report,now)):[];
  const sources:SourceGroup[]=[{id:"pulse",name:"AI Pulse",error:null,rows:i.pulse.sources},
    {id:"lab",name:"Portfolio Lab",error:i.lab.health?null:i.lab.error??"Portfolio Lab didn't answer.",rows:i.lab.health?.sources??[]}];
  const storage=[storageRow("pulse",i.pulse.storage),...(i.lab.health?[storageRow("lab",i.lab.health.storage)]:[])];
  const disk=report?.disk?diskView(report.disk):null,backups=report?(["pulse","lab"] as const).map(id=>backupRow(id,report.backups.apps.find(b=>b.id===id),now)):[];
  const problems:Check[]=[
    ...(reportState.note?[{section:"Launcher",name:"Health report",level:reportState.level,text:reportState.note}]:[]),
    ...servers.map(s=>({section:"Servers",name:s.name,level:s.level,text:s.note??s.status})),
    ...(net?[{section:"Servers",name:"This Mac's connections",level:net.level,text:net.note??""}]:[]),
    ...sources.flatMap(g=>g.error?[{section:"Sources",name:g.name,level:"bad" as Level,text:g.error}]:g.rows.map(r=>({section:"Sources",name:`${g.name} · ${r.name}`,level:r.level,text:`${r.status}${r.note?`: ${r.note}`:""}`}))),
    ...jobs.map(j=>({section:"Jobs",name:j.name,level:j.level,text:`${j.status}${j.note?`: ${j.note}`:""}`})),
    ...storage.map(s=>({section:"Storage",name:s.name,level:s.level,text:s.note??""})),
    ...(disk?[{section:"Storage",name:"Disk",level:disk.level,text:disk.note??""}]:[]),
    ...backups.map(b=>({section:"Backups",name:b.name,level:b.level,text:`${b.status}${b.note?`: ${b.note}`:""}`})),
  ].filter(c=>c.level==="warn"||c.level==="bad").sort((a,b)=>RANK[b.level]-RANK[a.level]);
  return {now:now.toISOString(),level:worst(problems.map(p=>p.level)),problems,report:reportState,servers,network:net,history,sources,jobs,storage,disk,backups,policy:report?.backups.policy??null};
}

// ---- Formatting for the page.
// How long ago: "now", "12 min", "5 h", "3 d"; "—" for never.
export function ago(iso:string|null|undefined,now:number){
  if(!iso)return "—";
  const s=Math.max(0,(now-Date.parse(iso))/1000);
  return s<60?"now":s<3600?`${Math.floor(s/60)} min`:s<86400?`${Math.floor(s/3600)} h`:`${Math.floor(s/86400)} d`;
}
// An uptime in seconds: "38 min", "15 h 28 min", "2 d 4 h".
export const duration=(s:number|null)=>s==null?"—":s<3600?`${Math.floor(s/60)} min`:s<86400?`${Math.floor(s/3600)} h ${Math.floor(s%3600/60)} min`:`${Math.floor(s/86400)} d ${Math.floor(s%86400/3600)} h`;
export const bytes=(n:number|null|undefined)=>n==null?"—":n>=1e9?`${(n/1e9).toFixed(1)} GB`:n>=1e6?`${(n/1e6).toFixed(1)} MB`:`${Math.round(n/1e3)} KB`;
