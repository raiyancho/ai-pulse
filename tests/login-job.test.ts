import test from 'node:test';
import assert from 'node:assert/strict';
import { descends,jobPidIn,launchPlan } from '../scripts/login-job.mjs';

// A launcher window must hand off to the login job when it's installed: a copy served from a window holds the port where
// npm run server:restart can't replace it, and the old code keeps serving.
test('a launcher window starts the login job instead of serving, unless told to serve here',()=>{
 const p=(o:Partial<{busy:boolean;background:boolean;here:boolean;jobInstalled:boolean}>)=>launchPlan({busy:false,background:false,here:false,jobInstalled:true,...o});
 assert.equal(p({}),'job');
 assert.equal(p({busy:true}),'open','a server already up only opens the page');
 assert.equal(p({background:true}),'serve','the login job itself serves');
 assert.equal(p({here:true}),'serve','--here serve from the window');
 assert.equal(p({jobInstalled:false}),'serve','without the login job the window serves, as before');
 assert.equal(p({busy:true,background:true}),'open');
});

test('the login job\'s running launcher is read from launchctl print',()=>{
 assert.equal(jobPidIn('gui/501/local.ai-pulse.server = {\n\tactive count = 1\n\tstate = running\n\tprogram = /opt/homebrew/bin/node\n\tpid = 36818\n\timmediate reason = speculative\n}'),36818);
 assert.equal(jobPidIn('gui/501/local.ai-pulse.server = {\n\tstate = not running\n\tlast exit code = 0\n}'),null);
});

test('a server process belongs to the job when its chain of parents leads to the job\'s launcher',()=>{
 // workerd → wrangler's worker process → wrangler → launcher → launchd, as on Nov 1, 2026.
 const parents=new Map([[956,943],[943,942],[942,867],[867,852],[852,1]]),parentOf=(p:number)=>parents.get(p)??null;
 assert.equal(descends(956,867,parentOf),true);
 assert.equal(descends(867,867,parentOf),true);
 assert.equal(descends(956,36818,parentOf),false,'a copy started from a Terminal window is not the job\'s');
 assert.equal(descends(956,867,()=>956),false,'a loop in the parents ends');
});
