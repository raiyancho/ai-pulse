import test from 'node:test';
import assert from 'node:assert/strict';
import { RETRY_MS, isDue, lastRelease, newYorkDay, newYorkTime, nextRelease } from '../lib/schedule';
import { SOURCES } from '../lib/sources';
import { sourceViews, SEC_SETUP } from '../lib/view';

const weekdays={time:'09:00',days:[1,2,3,4,5]};
const at=(iso:string)=>new Date(iso);

test('New York wall-clock times convert to instants in both EST and EDT',()=>{
 assert.equal(newYorkTime(2026,10,27,9,0).toISOString(),'2026-10-27T13:00:00.000Z');
 assert.equal(newYorkTime(2026,1,15,9,0).toISOString(),'2026-01-15T14:00:00.000Z');
 // The Monday after the November switch back to EST.
 assert.equal(newYorkTime(2026,11,2,9,0).toISOString(),'2026-11-02T14:00:00.000Z');
 assert.equal(newYorkDay(at('2026-10-28T02:00:00Z')),'2026-10-27');
});

test('the latest release is today after the release time, otherwise the previous weekday',()=>{
 assert.equal(lastRelease(weekdays,at('2026-10-27T14:00:00Z')).toISOString(),'2026-10-27T13:00:00.000Z');
 assert.equal(lastRelease(weekdays,at('2026-10-27T12:59:00Z')).toISOString(),'2026-10-26T13:00:00.000Z');
 // Saturday and Monday before 9:00 both point back to Friday.
 assert.equal(lastRelease(weekdays,at('2026-10-31T16:00:00Z')).toISOString(),'2026-10-30T13:00:00.000Z');
 assert.equal(lastRelease(weekdays,at('2026-11-02T13:00:00Z')).toISOString(),'2026-10-30T13:00:00.000Z');
 assert.equal(nextRelease(weekdays,at('2026-10-30T14:00:00Z')).toISOString(),'2026-11-02T14:00:00.000Z');
 assert.equal(nextRelease(SOURCES.yahoo.schedule,at('2026-10-27T15:00:00Z')).toISOString(),'2026-10-27T20:30:00.000Z');
});

test('a source is due once per release: never fetched, or fetched before the latest release',()=>{
 const now=at('2026-10-27T15:00:00Z');
 assert.equal(isDue(null,weekdays,now),true);
 assert.equal(isDue({fetchedAt:'2026-10-27T12:00:00Z',attemptedAt:'2026-10-27T12:00:00Z',error:null},weekdays,now),true);
 assert.equal(isDue({fetchedAt:'2026-10-27T13:05:00Z',attemptedAt:'2026-10-27T13:05:00Z',error:null},weekdays,now),false);
 // Opened again on Saturday: Friday's fetch after its release still counts.
 assert.equal(isDue({fetchedAt:'2026-10-30T13:30:00Z',attemptedAt:'2026-10-30T13:30:00Z',error:null},weekdays,at('2026-10-31T15:00:00Z')),false);
});

test('a failed attempt is retried an hour later, not on every page load',()=>{
 const tried='2026-10-27T13:30:00Z',failed={fetchedAt:'2026-10-26T13:30:00Z',attemptedAt:tried,error:'HTTP 503'};
 assert.equal(isDue(failed,weekdays,new Date(Date.parse(tried)+RETRY_MS-1000)),false);
 assert.equal(isDue(failed,weekdays,new Date(Date.parse(tried)+RETRY_MS)),true);
 assert.equal(isDue({...failed,error:null},weekdays,new Date(Date.parse(tried)+2*RETRY_MS)),false);
});

test('source views: SEC without a User-Agent needs setup and is never due; latest is the newest observation',()=>{
 const series={'yahoo:SPY':{id:'yahoo:SPY',source:'yahoo' as const,title:'SPY',unit:'USD',frequency:'daily' as const,fetchedAt:'x',dates:['2026-10-26','2026-10-27'],values:[1,2]}};
 const views=sourceViews({},series,at('2026-10-27T21:00:00Z'),{secConfigured:false,busy:['bls']});
 const sec=views.find(v=>v.id==='sec')!,yahoo=views.find(v=>v.id==='yahoo')!,bls=views.find(v=>v.id==='bls')!;
 assert.equal(sec.setup,SEC_SETUP);assert.equal(sec.due,false);
 assert.equal(yahoo.latest,'2026-10-27');assert.equal(yahoo.series,1);assert.equal(yahoo.due,true);
 assert.equal(bls.busy,true);
 assert.equal(sourceViews({},series,at('2026-10-27T21:00:00Z'),{secConfigured:true,busy:[]}).find(v=>v.id==='sec')!.due,true);
});
