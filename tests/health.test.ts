import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, nyIso, parseEtime, parseLaunchctl, parseLsof, parseMacroLog, parseNetstat, parsePs, parseServerLog, parseSnapshotLog } from '../scripts/health.mjs';
import { POLICY, backupDue, retain } from '../scripts/backup.mjs';
import { LIMITS, ago, appendHistory, backupRow, bytes, diskView, duration, healthView, jobRow, network, pulseSources, serverRow, storageRow, type HistoryPoint, type HostReport, type JobReport } from '../lib/health';
import type { SourceView } from '../lib/view';

const NOW=new Date('2026-11-02T15:00:00Z'); // Monday 10:00 New York (EST)
const app=(id:'pulse'|'lab',o:Partial<HostReport['apps'][number]>={}):HostReport['apps'][number]=>({id,port:id==='pulse'?5174:5173,listening:true,pid:100,uptime:3600,workerd:[101],launcher:{pid:90,byLaunchd:true},connections:3,loopback:2,...o});
const report=(o:Partial<HostReport>={}):HostReport=>({version:1,at:NOW.toISOString(),apps:[app('pulse'),app('lab')],tcp:{states:{ESTABLISHED:180,CLOSE_WAIT:1,TIME_WAIT:15},ephemeral:{used:120,size:16384}},
  peak:{at:NOW.toISOString(),apps:{pulse:2,lab:2},closeWait:1,ephemeral:120},jobs:[],disk:{free:100e9,total:500e9},backups:{policy:POLICY,apps:[]},...o});
const job=(o:Partial<JobReport>={}):JobReport=>({id:'snapshot',label:'local.portfolio-lab.daily-snapshot',installed:true,loaded:true,state:'not running',pid:null,runs:0,lastExit:null,log:null,...o});
const point=(at:string,pulse=0,lab=0):HistoryPoint=>({at,pulse,lab,closeWait:0,ephemeral:0});
const up={ok:true,ms:12,error:null};

test('ps, lsof, netstat and launchctl output parse into counts',()=>{
 assert.equal(parseEtime('03:04'),184);
 assert.equal(parseEtime('15:28:34'),15*3600+28*60+34);
 assert.equal(parseEtime('2-01:00:00'),2*86400+3600);
 assert.equal(parseEtime('junk'),null);
 const ps=parsePs('  956   943   942    15:28:34 /Users/x/Substack Trader/node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd serve --binary\n87950     1 87950 01:38:07 /opt/homebrew/bin/node /x/scripts/launch.mjs --no-open\n');
 assert.deepEqual(ps.map((p:{pid:number;ppid:number;pgid:number;uptime:number|null})=>[p.pid,p.ppid,p.pgid,p.uptime]),[[956,943,942,55714],[87950,1,87950,5887]]);
 assert.match(ps[0].command,/Substack Trader.*workerd serve/,'paths with spaces stay whole');
 // Two processes: one loopback connection each way, one outside connection, and a listening socket (no arrow).
 const lsof=parseLsof('p956\nf11\nn127.0.0.1:5173\nf12\nn127.0.0.1:52344->127.0.0.1:61234\nf13\nn192.168.1.5:50000->151.101.1.1:443\np1087\nf9\nn[::1]:5000->[::1]:6000\n');
 assert.deepEqual(lsof,{956:{connections:2,loopback:1},1087:{connections:1,loopback:1}});
 const net=parseNetstat(['Active Internet connections (including servers)','Proto Recv-Q Send-Q  Local Address          Foreign Address        (state)',
  'tcp4       0      0  127.0.0.1.52344        127.0.0.1.61234        ESTABLISHED','tcp4       0      0  127.0.0.1.61234        127.0.0.1.52344        ESTABLISHED',
  'tcp4       0      0  127.0.0.1.52345        127.0.0.1.61234        TIME_WAIT','tcp6       0      0  *.5174                 *.*                    LISTEN',
  'tcp4      31      0  192.168.1.5.50001      151.101.1.1.443        CLOSE_WAIT','tcp4       0      0  127.0.0.1.5174         127.0.0.1.60000        ESTABLISHED'].join('\n'),[49152,65535]);
 assert.deepEqual(net.states,{ESTABLISHED:3,TIME_WAIT:1,LISTEN:1,CLOSE_WAIT:1});
 assert.deepEqual(net.ephemeral,{used:4,size:16384},'distinct local ports in the range, listening sockets and 5174 left out');
 assert.deepEqual(parseLaunchctl('gui/501/local.ai-pulse.server = {\n\tactive count = 1\n\tstate = running\n\tprogram = /opt/homebrew/bin/node\n\truns = 8\n\tpid = 87950\n\tlast exit code = 0\n}'),{state:'running',pid:87950,runs:8,lastExit:0});
 assert.deepEqual(parseLaunchctl('x = {\n\tstate = not running\n\truns = 0\n\tlast exit code = (never exited)\n}'),{state:'not running',pid:null,runs:0,lastExit:null});
 assert.equal(parseLaunchctl(''),null,'not loaded');
});

test('job logs give the last run, the last success and the last error',()=>{
 assert.equal(nyIso('2026-10-30 08:17:09'),'2026-10-30T12:17:09.000Z','EDT');
 assert.equal(nyIso('2026-11-02 07:01:00'),'2026-11-02T12:01:00.000Z','EST');
 const snap=parseSnapshotLog(['[2026-10-28 07:01:13] 2026-10-28: snapshot taken. (server started for this run)','[2026-10-28 07:02:18] pages warmed in 64s. (server started for this run)',
  '[2026-10-29 08:13:30] error: gave up after 20 minutes.','[2026-10-30 08:17:09] error: gave up after 20 minutes. (server started for this run)'].join('\n'));
 assert.equal(snap.lastOk,false);
 assert.equal(snap.lastRunAt,'2026-10-30T12:17:09.000Z');
 assert.equal(snap.lastOkAt,'2026-10-28T11:01:13.000Z');
 assert.equal(snap.lastError,'gave up after 20 minutes. (server started for this run)');
 assert.deepEqual(snap.recent,[true,false,false],'the warm-up line is not a run');
 const macro=parseMacroLog(['Running the market heat map pipeline (update)…','23:28:05 INFO    market_heatmap.pipeline: provider fred: 19/19 series ok in 11.2s',
  'Imported the heat map as of 2026-10-30 (generated 2026-10-30T23:29:24.628775-04:00): 95 rows, 92 with live data. Reload the Macro tab to see it.',
  'Running the market heat map pipeline (update)…','The pipeline failed (exit 1); nothing was imported.'].join('\n'));
 assert.equal(macro.lastOk,false);
 assert.equal(macro.lastError,'The pipeline failed (exit 1); nothing was imported.');
 assert.equal(macro.lastOkAt,'2026-10-31T03:29:24.628Z');
 assert.equal(macro.asOf,'2026-10-30');
 assert.deepEqual(macro.recent,[true,false]);
 assert.equal(parseMacroLog('Running the market heat map pipeline (update)…\nImported the heat map as of 2026-10-30 (generated 2026-10-30T23:29:24-04:00): 95 rows.').lastOk,true);
 const server=parseServerLog('\x1b[31m✘ [ERROR] Address already in use (127.0.0.1:5173).\x1b[0m\nPortfolio Lab is already running at http://127.0.0.1:5173/');
 assert.equal(server.lastError,'✘ [ERROR] Address already in use (127.0.0.1:5173).');
 assert.equal(parseServerLog('[ERROR] boom\n[wrangler:info] Ready on http://127.0.0.1:5174').lastError,null,'an error before the last start is over');
 assert.equal(clean('account 123456789 at 2026-10-30T23:29:24.628775'),'account # at 2026-10-30T23:29:24.628775');
});

test('backups keep the newest 14 days and the newest of each of the 8 newest weeks',()=>{
 const days=Array.from({length:90},(_,i)=>new Date(Date.UTC(2026,7,1+i)).toISOString().slice(0,10)); // Aug 1 – Oct 29, 2026
 const keep=retain(days,POLICY);
 assert.equal(days.at(-1),'2026-10-29');
 for(const d of days.slice(-14))assert.ok(keep.has(d),`daily ${d}`);
 // Weeks run Monday to Sunday: the newest backup of each of the 8 newest weeks, from the week of Oct 26 back to that of Sep 7.
 for(const d of ['2026-10-25','2026-10-18','2026-10-11','2026-10-04','2026-09-27','2026-09-20','2026-09-13'])assert.ok(keep.has(d),`weekly ${d}`);
 assert.ok(!keep.has('2026-09-06'),'the ninth week is not kept');
 assert.ok(!keep.has('2026-10-15')&&!keep.has('2026-09-12'),'nor the other days of older weeks');
 assert.equal(keep.size,14+5,'three of the eight weeks end among the daily ones');
 // Gaps (the Mac was off) don't shorten what is kept, and stray names are ignored.
 const sparse=['2026-01-05','2026-02-11','2026-03-20','2026-03-21','partial','2026-03-21.partial'];
 assert.deepEqual([...retain(sparse,{daily:2,weekly:2})].sort(),['2026-02-11','2026-03-20','2026-03-21']);
 assert.deepEqual([...retain(sparse,{daily:2,weekly:3})].sort(),['2026-01-05','2026-02-11','2026-03-20','2026-03-21']);
 assert.equal(retain([],POLICY).size,0);
});

test('a backup is due once a day after 2:30, at once when the last is over a day old, and an hour after a failure',()=>{
 const at=(h:number,m=0,d=2)=>new Date(2026,10,d,h,m);
 assert.equal(backupDue(at(2,29),'2026-11-01',null),false,'before 2:30 with yesterday\'s in place');
 assert.equal(backupDue(at(2,30),'2026-11-01',null),true);
 assert.equal(backupDue(at(9),'2026-11-02',null),false,'today\'s is done');
 assert.equal(backupDue(at(1),'2026-10-30',null),true,'yesterday\'s is missing too');
 assert.equal(backupDue(at(1),null,null),true,'never backed up');
 assert.equal(backupDue(at(9),'2026-11-01',at(8,30)),false,'tried 30 minutes ago');
 assert.equal(backupDue(at(9),'2026-11-01',at(7,59)),true);
});

test('servers warn from 1,000 loopback connections and fail from 8,000, or when down',()=>{
 const row=(loopback:number,history:HistoryPoint[]=[])=>serverRow('lab',report({apps:[app('pulse'),app('lab',{loopback})]}),history,up);
 assert.equal(row(LIMITS.loopback.warn-1).level,'ok');
 assert.equal(row(LIMITS.loopback.warn).level,'warn');
 assert.equal(row(LIMITS.loopback.bad).level,'bad');
 assert.equal(row(LIMITS.loopback.bad).status,'Connection flood');
 const burst=row(3,[point('2026-11-02T03:00:00Z',0,4200),point('2026-11-02T14:59:00Z',0,3)]);
 assert.equal(burst.level,'warn','a burst in the last 24 hours still shows');
 assert.equal(burst.peak,4200);
 assert.equal(burst.peakAt,'2026-11-02T03:00:00Z');
 const down=serverRow('lab',report(),[],{ok:false,ms:null,error:'Nothing answers on 127.0.0.1:5173.'});
 assert.deepEqual([down.level,down.status,down.note],['bad','Down','Nothing answers on 127.0.0.1:5173.']);
 assert.equal(serverRow('pulse',report(),[],up).startedBy,'Login job');
 assert.equal(serverRow('lab',report({apps:[app('pulse'),app('lab',{launcher:{pid:867,byLaunchd:false}})]}),[],up).startedBy,'Terminal window');
});

test('the Mac\'s sockets warn on CLOSE_WAIT and on the share of ephemeral ports taken',()=>{
 const net=(closeWait:number,used:number)=>network(report({tcp:{states:{CLOSE_WAIT:closeWait},ephemeral:{used,size:16384}}}),[]);
 assert.equal(net(1,120).level,'ok');
 assert.equal(net(LIMITS.closeWait.warn,120).level,'warn');
 assert.equal(net(LIMITS.closeWait.bad,120).level,'bad');
 assert.equal(net(1,Math.ceil(16384*LIMITS.ephemeral.warn)).level,'warn');
 assert.equal(net(1,Math.ceil(16384*LIMITS.ephemeral.bad)).level,'bad');
 assert.match(net(1,16000).note!,/98% of the Mac's ephemeral ports/);
});

test('jobs: failed runs, missed runs and a server started outside its login job',()=>{
 const r=report(),log={modifiedAt:'2026-10-30T12:17:09Z',lastRunAt:'2026-10-30T12:17:09.000Z',lastOk:false,lastOkAt:'2026-10-28T11:01:13.000Z',lastError:'gave up after 20 minutes.',recent:[true,true,false,true,false,false]};
 const failed=jobRow(job({log}),r,NOW);
 assert.deepEqual([failed.level,failed.status],['bad','Last run failed']);
 assert.equal(failed.note,'gave up after 20 minutes. 3 of the last 6 runs failed.');
 // Succeeded Friday; Monday's 7:00 run is due by 10:00 (three hours' grace).
 const fri={...log,lastOk:true,lastRunAt:'2026-10-30T11:01:00.000Z',recent:[true]};
 assert.equal(jobRow(job({log:fri}),r,new Date('2026-11-02T14:59:00Z')).level,'ok','before the grace ends');
 assert.equal(jobRow(job({log:fri}),r,NOW).status,'Missed');
 assert.equal(jobRow(job({log:{...fri,lastRunAt:'2026-11-02T12:01:00.000Z'}}),r,NOW).level,'ok');
 assert.equal(jobRow(job({installed:false}),r,NOW).status,'Not installed');
 assert.equal(jobRow(job({loaded:false}),r,NOW).status,'Not loaded');
 assert.equal(jobRow(job({state:'running'}),r,NOW).status,'Running now');
 // The macro log has no run times: its last run is when the log was written.
 assert.equal(jobRow(job({id:'macro',label:'com.market-heatmap.update',log:{modifiedAt:'2026-10-30T03:30:00Z',lastOk:true,recent:[true]}}),r,NOW).status,'Missed','Friday 18:45 has no run after it');
 const server=(o:Partial<JobReport>,lab=app('lab'))=>jobRow(job({id:'lab-server',label:'local.portfolio-lab.server',...o}),report({apps:[app('pulse'),lab]}),NOW);
 assert.equal(server({state:'running',pid:90}).status,'Running');
 const idle=server({state:'not running',lastExit:0},app('lab',{launcher:{pid:867,byLaunchd:false}}));
 assert.deepEqual([idle.level,idle.status],['warn','Idle']);
 assert.match(idle.note!,/served from a Terminal window.*won't restart it/);
 assert.equal(server({state:'not running',lastExit:1},app('lab',{listening:false,pid:null,launcher:null})).level,'bad');
});

test('storage warns on a row near D1\'s 2 MB limit and on low disk space; backups on age',()=>{
 const s=(big:number)=>storageRow('pulse',{bytes:8e6,rows:648,largest:{key:'news:items',bytes:big},families:[]});
 assert.equal(s(1.4e6).level,'ok');
 assert.equal(s(LIMITS.row.warn).level,'warn');
 assert.match(s(1.61e6).note!,/news:items is 1\.61 MB of D1's 2 MB limit/);
 assert.equal(s(LIMITS.row.bad).level,'bad');
 assert.equal(diskView({free:100e9,total:500e9}).level,'ok');
 assert.equal(diskView({free:11.4e9,total:482e9}).level,'warn');
 assert.equal(diskView({free:4e9,total:482e9}).level,'bad');
 const b=(hoursAgo:number|null,lastError?:string)=>backupRow('lab',{id:'lab',dir:'/x/backups',days:hoursAgo==null?[]:['2026-11-02'],latest:hoursAgo==null?null:'2026-11-02',
  latestAt:hoursAgo==null?null:new Date(NOW.getTime()-hoursAgo*3600_000).toISOString(),latestBytes:1,bytes:1,lastError},NOW);
 assert.equal(b(7).level,'ok');
 assert.equal(b(27).level,'warn');
 assert.equal(b(51).level,'bad');
 assert.equal(b(7,'Portfolio Lab is not running.').status,'Failing');
 assert.deepEqual([b(null).level,b(null).status],['warn','None yet']);
 assert.equal(b(null,'Portfolio Lab is not running.').level,'bad');
});

test('AI Pulse sources map to levels: failures are problems, setup and unfetched are not',()=>{
 const view=(o:Partial<SourceView>):SourceView=>({id:'bls',name:'BLS',short:'BLS',cadence:'Monthly',url:'',fetchedAt:'2026-11-02T14:00:00Z',attemptedAt:'2026-11-02T14:00:00Z',error:null,warnings:[],due:false,nextCheck:'',latest:'2026-10-01',series:3,setup:null,busy:false,...o});
 const rows=pulseSources([view({}),view({id:'sec',error:'HTTP 403',fetchedAt:'2026-10-01T00:00:00Z'}),view({id:'radar',setup:'Add a token',fetchedAt:null}),view({id:'yahoo',due:true})],[],
  {macro:{importedAt:'2026-10-31T03:30:00Z',asof:'2026-10-30'},macroError:null,news:{lastRun:'2026-11-02T14:00:00Z',error:'HTTP 503',computedAt:'2026-11-01T22:00:00Z'},labs:null});
 const by=Object.fromEntries(rows.map(r=>[r.id,r]));
 assert.deepEqual([by.bls.level,by.bls.status],['ok','Current']);
 assert.deepEqual([by.sec.level,by.sec.status,by.sec.errorAt],['bad','Failed','2026-11-02T14:00:00Z']);
 assert.deepEqual([by.radar.level,by.radar.status],['idle','Needs setup']);
 assert.deepEqual([by.yahoo.level,by.yahoo.status],['ok','Due']);
 assert.deepEqual([by.macro.level,by.macro.latest],['ok','2026-10-30']);
 assert.deepEqual([by.news.level,by.news.status],['warn','Failed'],'the last scan failed after the last good one');
 assert.equal(by.labs.level,'idle');
});

test('the page lists problems worst first and flags a missing or old launcher report',()=>{
 const pulse={sources:[],storage:{bytes:8e6,rows:648,largest:{key:'news:items',bytes:1.61e6},families:[]}};
 const lab={health:null,answer:{ok:false,ms:null,error:'Nothing answers on 127.0.0.1:5173.'},error:'Nothing answers on 127.0.0.1:5173.'};
 const v=healthView({now:NOW,report:report({disk:{free:11e9,total:482e9}}),history:[],pulse,lab});
 assert.equal(v.level,'bad');
 assert.deepEqual(v.problems.map(p=>[p.level,p.section,p.name]),[['bad','Servers','Portfolio Lab'],['bad','Sources','Portfolio Lab'],
  ['warn','Storage','AI Pulse'],['warn','Storage','Disk'],['warn','Backups','AI Pulse'],['warn','Backups','Portfolio Lab']]);
 const none=healthView({now:NOW,report:null,history:[],pulse,lab:{health:null,answer:up,error:null}});
 assert.equal(none.report.level,'warn');
 assert.deepEqual([none.jobs,none.backups,none.network],[[],[],null]);
 const old=healthView({now:NOW,report:report({at:new Date(NOW.getTime()-10*60_000).toISOString()}),history:[],pulse,lab:{health:null,answer:up,error:null}});
 assert.match(old.report.note!,/10 minutes old/);
});

test('the 24-hour history keeps one point a report and drops what is older',()=>{
 const h=[point('2026-11-01T14:00:00Z',5),point('2026-11-01T15:30:00Z',6),point('2026-11-02T14:59:00Z',7)];
 const next=appendHistory(h,{at:NOW.toISOString(),apps:{pulse:9,lab:1},closeWait:2,ephemeral:300},NOW);
 assert.deepEqual(next.map(p=>p.at),['2026-11-01T15:30:00Z','2026-11-02T14:59:00Z',NOW.toISOString()]);
 assert.deepEqual(next.at(-1),{at:NOW.toISOString(),pulse:9,lab:1,closeWait:2,ephemeral:300});
 assert.equal(appendHistory(next,{at:NOW.toISOString(),apps:{},closeWait:0,ephemeral:0},NOW).length,3,'a repeated report replaces its point');
});

test('ages, uptimes and sizes read briefly',()=>{
 const t=NOW.getTime();
 assert.deepEqual([ago(null,t),ago(NOW.toISOString(),t),ago('2026-11-02T14:48:00Z',t),ago('2026-11-02T10:00:00Z',t),ago('2026-10-30T15:00:00Z',t)],['—','now','12 min','5 h','3 d']);
 assert.deepEqual([duration(null),duration(600),duration(55714),duration(2*86400+4*3600)],['—','10 min','15 h 28 min','2 d 4 h']);
 assert.deepEqual([bytes(null),bytes(800),bytes(8.06e6),bytes(11.4e9)],['—','1 KB','8.1 MB','11.4 GB']);
});
