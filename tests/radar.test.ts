import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS } from '../lib/fetchers';
import { RADAR_QUERIES, RADAR_SETUP, RADAR_TOTAL, parseRadar, radarId } from '../lib/radar';
import { sourceViews } from '../lib/view';
import { emptyStatus } from '../lib/series';

// Cloudflare Radar, from the shapes in Cloudflare's API schema (result.serie_0: timestamps plus one array of numeric strings
// per group), read with the user's token and off until one is set.
const ok=(serie:Record<string,unknown>)=>({success:true,result:{meta:{normalization:'PERCENTAGE'},serie_0:serie}});
const TS=['2026-10-12T00:00:00Z','2026-10-19T00:00:00Z','2026-10-26T00:00:00Z'];
const ANSWERS:Record<string,unknown>={
 [RADAR_QUERIES.total]:ok({timestamps:TS,values:['60.5','71','100']}),
 [RADAR_QUERIES.agents]:ok({timestamps:TS,GPTBot:['30.1','31','32.5'],ClaudeBot:['20','inf','22']}),
 [RADAR_QUERIES.purpose]:ok({timestamps:TS,Training:['70','68','65'],'User action':['10','12','15']}),
 [RADAR_QUERIES.ranks]:ok({timestamps:TS,ChatGPT:[1,1,1],Claude:['4','3','3']}),
};

test('parse: each group as dates and values; "inf" and unreadable points left out; errors named',()=>{
 assert.deepEqual(parseRadar(ANSWERS[RADAR_QUERIES.agents]),{GPTBot:{dates:['2026-10-12','2026-10-19','2026-10-26'],values:[30.1,31,32.5]},ClaudeBot:{dates:['2026-10-12','2026-10-26'],values:[20,22]}});
 assert.deepEqual(parseRadar({success:true,result:{meta:{},renamed:{timestamps:TS.slice(0,1),values:['5']}}}),{values:{dates:['2026-10-12'],values:[5]}},'a renamed series');
 assert.throws(()=>parseRadar({success:false,result:{},errors:[{message:'Query is above max cost'}]}),/Query is above max cost/);
 assert.throws(()=>parseRadar({success:true,result:{meta:{}}}),/no series/);
 assert.throws(()=>parseRadar('nope'),/changed shape/);
});

test('fetcher: the token as a bearer, four reads; a refused token stops the source, another failure keeps that part',async()=>{
 const now=new Date('2026-11-01T14:00:00Z'),auth:string[]=[];
 const out=await FETCHERS.radar({fetch:async(url,init)=>{auth.push(new Headers(init?.headers).get('Authorization')??'');return Response.json(ANSWERS[url]);},now,status:emptyStatus('radar'),stored:{},radarToken:'t0k'});
 assert.deepEqual(auth,Array(4).fill('Bearer t0k'));
 const ids=out.series.map(s=>s.id).sort();
 assert.deepEqual(ids,[RADAR_TOTAL,radarId('agent','ClaudeBot'),radarId('agent','GPTBot'),radarId('purpose','Training'),radarId('purpose','User action'),radarId('rank','ChatGPT'),radarId('rank','Claude')].sort());
 assert.equal(radarId('purpose','User action'),'radar:purpose:user-action');
 assert.deepEqual(out.series.find(s=>s.id===radarId('rank','Claude'))!.values,[4,3,3]);
 const part=await FETCHERS.radar({fetch:async url=>url===RADAR_QUERIES.ranks?new Response('',{status:500}):Response.json(ANSWERS[url]),now,status:emptyStatus('radar'),stored:{},radarToken:'t'});
 assert.match(part.warnings[0],/Could not refresh ranks \(HTTP 500\)/);
 await assert.rejects(()=>FETCHERS.radar({fetch:async()=>new Response('',{status:403}),now,status:emptyStatus('radar'),stored:{},radarToken:'t'}),/refused the token \(HTTP 403\).*Radar › Read/);
 await assert.rejects(()=>FETCHERS.radar({fetch:async()=>Response.json({}),now,status:emptyStatus('radar'),stored:{}}),/CLOUDFLARE_API_TOKEN/);
});

test('without a token the Radar source shows its setup line and is never due',()=>{
 const now=new Date('2026-11-01T14:00:00Z');
 const off=sourceViews({},{},now,{secConfigured:true,radarConfigured:false,busy:[]}).find(s=>s.id==='radar')!;
 assert.deepEqual([off.setup,off.due],[RADAR_SETUP,false]);
 const on=sourceViews({},{},now,{secConfigured:true,radarConfigured:true,busy:[]}).find(s=>s.id==='radar')!;
 assert.deepEqual([on.setup,on.due],[null,true]);
});
