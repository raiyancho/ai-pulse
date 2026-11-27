import test from 'node:test';
import assert from 'node:assert/strict';
import { DIGEST_PREFIX, KEEP_DAYS, expiredKeys, marketMoves, parseDigest, previousKey, whatChanged, type ChangesInput, type Digest } from '../lib/changes';
import { addDays, monthsBack, type Series, type SourceId, type SourceStatus } from '../lib/series';
import { SCALING_IDS } from '../lib/scaling';
import { MARKET_SYMBOLS } from '../lib/etfs';
import { TOTAL_NONFARM, blsSeriesId, secSeriesId, yahooSeriesId } from '../lib/sources';
import { cloudSeriesId } from '../lib/cloud';
import { SEED as MILESTONES } from '../lib/milestones/seed';
import { SEED as JOBS } from '../lib/job-headlines/seed';
import type { HistoryEntry } from '../lib/outlook';
import type { Change, House } from '../lib/tracker/types';
import type { Point } from '../lib/labs/types';

// Thursday Nov 5, 2026 at 6 PM in New York (yesterday's look) and Friday Nov 6 at 9 AM (today's).
const YESTERDAY=new Date('2026-11-05T23:00:00Z'),NOW=new Date('2026-11-06T14:00:00Z');
const mk=(id:string,source:Series['source'],dates:string[],values:number[],meta?:Record<string,unknown>):Series=>({id,source,title:id,unit:'',frequency:'monthly',fetchedAt:'2026-11-06T13:35:00Z',dates,values,...(meta?{meta}:{})});
const months=(from:string,n:number)=>Array.from({length:n},(_,i)=>monthsBack(from,-i));
const quarterEnds=['2024-09-30','2024-12-31','2025-03-31','2025-06-30','2025-09-30','2025-12-31','2026-03-31','2026-06-30','2026-09-30'];
const fetched=(id:SourceId,at:string):SourceStatus=>({source:id,fetchedAt:at,attemptedAt:at,error:null,warnings:[],etags:{}});
const input=(over:Partial<ChangesInput>={}):ChangesInput=>({now:NOW,series:{},status:{},guidance:null,tracker:null,labs:null,macro:null,milestones:[],jobs:[],...over});
const byId=(...list:Series[])=>Object.fromEntries(list.map(s=>[s.id,s]));
const drop=(s:Series,n=1):Series=>({...s,dates:s.dates.slice(0,-n),values:s.values.slice(0,-n)});
// Yesterday's digest from yesterday's input, as the store would have saved it.
const yesterday=(over:Partial<ChangesInput>):Digest=>whatChanged(input({now:YESTERDAY,...over}),null).digest;
const item=(view:ReturnType<typeof whatChanged>['view'],key:string)=>view.items.find(i=>i.key===key);

test('a new BLS release: the month\'s change against the one before, which was revised',()=>{
 const dates=months('2025-01-01',22),level=dates.map((_,i)=>159000+i*100);
 const now=mk(blsSeriesId(TOTAL_NONFARM),'bls',dates,level);
 // Yesterday the series ended in September, 20k higher (a first print of +120k, revised today to +100k).
 const then=drop(now);then.values=then.values.map((v,i,a)=>i===a.length-1?v+20:v);
 const {view}=whatChanged(input({series:byId(now),status:{bls:fetched('bls','2026-11-06T13:35:00Z')}}),yesterday({series:byId(then)}));
 assert.deepEqual(item(view,'bls:payrolls'),{key:'bls:payrolls',tier:1,src:'bls',source:'BLS',at:'2026-11-06T13:35:00Z',
  text:'Payrolls, Oct 2026: +100k · +0.8% on a year',was:'Sep 2026: +120k, revised to +100k',href:'#employment/emp-CES0000000001',added:false});
 // The same month with a new value is a revision, one tier lower.
 const revised={...now,values:now.values.map((v,i,a)=>i===a.length-1?v-10:v)};
 const r=whatChanged(input({series:byId(revised)}),yesterday({series:byId(now)})).view;
 assert.deepEqual([item(r,'bls:payrolls')?.tier,item(r,'bls:payrolls')?.text,item(r,'bls:payrolls')?.was],[2,'Payrolls, Oct 2026 revised: +90k','+100k']);
});

test('new SEC quarters: a hyperscaler\'s capex and a cloud\'s revenue, with growth on a year',()=>{
 const capex=mk(secSeriesId('MSFT'),'sec',quarterEnds,quarterEnds.map((_,i)=>(20+2*i)*1e9)),aws=mk(cloudSeriesId('aws','revenue'),'cloud',quarterEnds,quarterEnds.map((_,i)=>(30+i)*1e9));
 const {view}=whatChanged(input({series:byId(capex,aws),status:{sec:fetched('sec','2026-11-06T00:30:00Z'),cloud:fetched('cloud','2026-11-06T00:45:00Z')}}),yesterday({series:byId(drop(capex),drop(aws))}));
 assert.deepEqual(item(view,'sec:MSFT'),{key:'sec:MSFT',tier:1,src:'sec',source:'SEC',at:'2026-11-06T00:30:00Z',text:'Microsoft capex, quarter to Sep 2026: $36.0B · FY27 Q1, +28.6% on a year',
  was:'quarter to Jun 2026: $34.0B',href:'#compute-capex/capex-MSFT',added:false});
 assert.deepEqual([item(view,'cloud:aws')?.text,item(view,'cloud:aws')?.was,item(view,'cloud:aws')?.href],['AWS revenue, quarter to Sep 2026: $38.0B · Q3 2026, +11.8% on a year','quarter to Jun 2026: $37.0B','#pulse/cloud-aws']);
 assert.equal(view.items.filter(i=>i.src==='sec'||i.src==='cloud').length,2,'nothing for the companies that did not report');
});

test('levels and fingerprints: the house estimate, an Epoch file edited in place, and the heat map\'s import',()=>{
 const house=(lab:'Anthropic'|'OpenAI',low:number,mid:number,high:number):House=>({lab,as_of:'2026-11-06',low_gw:low,mid_gw:mid,high_gw:high,basis:''});
 const tracker=(h:House[])=>({changes:[],house:h,at:'2026-11-06T11:55:00Z'});
 const chips=(v:number)=>mk(SCALING_IDS.efficiency,'scaling',['2024-03-18','2025-03-18','2026-03-11'],[1e11,2e11,v],{names:['Chip A','Chip B','Chip C'],orgs:['','','']});
 const quality=(b:string)=>[{indicator_id:'a',label:'S&P 500',status:'OK'},{indicator_id:'b',label:'Brent crude',status:b},{indicator_id:'c',label:'France CDS',status:'UNAVAILABLE'}];
 const base=yesterday({tracker:tracker([house('Anthropic',2.5,3,3.5),house('OpenAI',3,3.5,4)]),series:byId(chips(4e11)),
  macro:{importedAt:'2026-11-04T23:46:00Z',asof:'2026-11-04',quality:quality('OK')}});
 const {view}=whatChanged(input({tracker:tracker([house('Anthropic',2.5,3.04,3.5),house('OpenAI',3.2,3.7,4.2)]),series:byId(chips(4.5e11)),
  macro:{importedAt:'2026-11-05T23:47:00Z',asof:'2026-11-05',quality:quality('STALE')}}),base);
 assert.deepEqual([item(view,'tracker:house:OpenAI')?.text,item(view,'tracker:house:OpenAI')?.was,item(view,'tracker:house:OpenAI')?.at],
  ['OpenAI house estimate: 3.2 / 3.7 / 4.2 GW','3.0 / 3.5 / 4.0 GW','2026-11-06T11:55:00Z']);
 assert.equal(item(view,'tracker:house:Anthropic'),undefined,'3.04 shows as 3.0: no visible change');
 assert.deepEqual([item(view,'scaling:hardware')?.text,item(view,'scaling:hardware')?.was],['Epoch hardware database: 3 accelerators · latest: Chip C (Mar 11, 2026)','3 accelerators'],'same count, edited value');
 assert.deepEqual([item(view,'macro:import')?.tier,item(view,'macro:import')?.text,item(view,'macro:import')?.was],[3,'Heat map imported: data to Nov 5, 2026, 1 of 2 rows current','data to Nov 4, 2026, 2 of 2 rows current']);
 assert.deepEqual([item(view,'macro:issues:b')?.tier,item(view,'macro:issues:b')?.text],[2,'Brent crude: stale']);
});

test('lists: guidance changes from the capex watch\'s history, the tracker\'s changelog, new milestones, job headlines and lab figures',()=>{
 const g=(ticker:string,label:string,fy:number,low:number,high:number,at:string,direction:HistoryEntry['direction']=null,prior:number|null=null):HistoryEntry=>
  ({ticker,period:{kind:'year',fy},label,low,high,bound:null,prior,direction,outlets:4,at});
 const before=[g('MSFT','FY27',2027,175,175,'2026-07-29T21:00:00Z'),g('GOOGL','2026',2026,195,205,'2026-07-22T21:00:00Z')];
 const cut=g('MSFT','FY27',2027,170,170,'2026-11-05T21:30:00Z','cut',175),reread=g('META','2026',2026,115,135,'2026-02-01T21:00:00Z');
 const current=(msft:number)=>[{ticker:'MSFT',low:msft,high:msft},{ticker:'GOOGL',low:195,high:205},{ticker:'AMZN',low:220,high:220},{ticker:'META',low:135,high:145},{ticker:'ORCL',low:90,high:95}];
 const ch=(id:string,date:string,item:string,change:string):Change=>({id,date,lab:'OpenAI',item,change,source:'',url:'https://example.com'});
 const pt=(id:string,value:number,extra:Partial<Point>={})=>({id,lab:'anthropic',metric:'run-rate',value,asOf:'2026-09-18',reported:'2026-10-01',sources:[],note:'',qualifier:null,period:null,projects:null,basis:null,...extra}) as Point;
 const ms=MILESTONES.milestones.slice(0,6).map((m,i)=>({...m,id:`m${i}`,checked:i?'2026-11-05':'2026-10-20'}));
 const jobs=JOBS.headlines.slice(0,2).map((h,i)=>({...h,id:`j${i}`,checked:'2026-11-05'}));
 const base=yesterday({guidance:{history:before,current:current(175)},tracker:{changes:[ch('c1','2026-11-04','Deal','Added X')],house:[],at:null},
  labs:[pt('p1',65e9)],milestones:ms.slice(0,1),jobs:jobs.slice(0,1)});
 const {view}=whatChanged(input({guidance:{history:[reread,...before,cut],current:current(170)},
  tracker:{changes:[ch('c1','2026-11-04','Deal','Added X'),ch('c2','2026-11-06','Site','Abilene 412 -> 618 MW'),ch('c3','2026-11-06','House estimate','Reviewed, no change: 3.0 GW')],house:[],at:'2026-11-06T11:55:00Z'},
  labs:[pt('p1',65e9),pt('p2',100e9,{added:'2026-11-06T05:30:00Z'})],milestones:ms,jobs}),base);
 assert.deepEqual(item(view,'news:history:MSFT:2027:170:170'),{key:'news:history:MSFT:2027:170:170',tier:1,src:'news',source:'Capex watch',at:'2026-11-05T21:30:00Z',
  text:'Microsoft FY27 capex guidance lowered to $170B (4 outlets)',was:'$175B',href:'#compute-capex/outlook-MSFT',added:false});
 assert.equal(view.items.some(i=>i.key.includes('META')),false,'an old figure read again is not news');
 assert.deepEqual([item(view,'news:total')?.text,item(view,'news:total')?.was],['Guided capex, this fiscal year: $810–835B (5 of 5 companies)','$815–840B (5 of 5 companies)']);
 assert.deepEqual([item(view,'tracker:changes:c2')?.tier,item(view,'tracker:changes:c2')?.text,item(view,'tracker:changes:c2')?.href],[2,'OpenAI, Site: Abilene 412 -> 618 MW','#compute-tracker/change-c2']);
 assert.equal(item(view,'tracker:changes:c3')?.tier,3,'a review with no change ranks last');
 assert.equal(item(view,'tracker:changes:c1'),undefined);
 assert.deepEqual([item(view,'labs:points:p2')?.tier,item(view,'labs:points:p2')?.text],[1,'Anthropic run-rate $100.0B at Sep 18, 2026']);
 // Five new milestones: the two newest, then one line for the rest.
 const shown=view.items.filter(i=>i.src==='milestones');
 assert.deepEqual(shown.map(i=>i.key),['milestones:m5','milestones:m4','milestones:more']);
 assert.deepEqual([shown[2].text,shown[2].href,shown[0].href,shown[0].added,shown[2].added],['3 more new milestones','#demand','#demand/milestone-m5',true,true]);
 assert.deepEqual(view.items.filter(i=>i.src==='jobs').map(i=>[i.key,i.href]),[['jobs:j1','#employment/jobnews-j1']]);
 // Most important first: guidance, then the lab's figure, then the tier-2 entries; the review last.
 assert.deepEqual(view.items.map(i=>i.tier),[...view.items.map(i=>i.tier)].sort());
 assert.deepEqual(view.items.slice(0,3).map(i=>i.key),['news:history:MSFT:2027:170:170','news:total','labs:points:p2']);
 assert.equal(view.items.at(-1)?.key,'tracker:changes:c3');
});

test('Taiwan: more companies filing the same month is minor; a new month for TSMC is a release',()=>{
 const dates=months('2025-01-01',21),tsmc=mk('twse:2330','twse',dates,dates.map((_,i)=>3e8+i*1e7)),umc=mk('twse:2303','twse',dates,dates.map(()=>2e7));
 const {view}=whatChanged(input({series:byId(tsmc,umc)}),yesterday({series:byId(drop(tsmc),drop(umc))}));
 assert.deepEqual([item(view,'twse:2330')?.text,item(view,'twse:2330')?.was],['TSMC revenue, Sep 2026: NT$500.0B · +31.6% on a year','Aug 2026: NT$490.0B']);
 assert.deepEqual([item(view,'twse:filed')?.tier,item(view,'twse:filed')?.text],[2,'Taiwan monthly revenue, Sep 2026: 2 of 27 companies filed']);
 const later=whatChanged(input({series:byId(tsmc,umc)}),yesterday({series:byId(tsmc,drop(umc))})).view;
 assert.deepEqual([item(later,'twse:filed')?.tier,item(later,'twse:filed')?.text,item(later,'twse:filed')?.was],[3,'Taiwan monthly revenue, Sep 2026 so far: 2 of 27 companies filed','1 of 27 companies filed']);
});

test('markets: a day beyond two standard deviations of the past year, per session since the last look',()=>{
 const days=Array.from({length:300},(_,i)=>addDays('2025-09-10',i));
 const path=(last:number)=>{const v=[100];for(let i=1;i<days.length;i++)v.push(v[i-1]*(i===days.length-1?1+last:1+(i%2?.01:-.01)));return v;};
 const series=byId(mk(yahooSeriesId('SPY'),'yahoo',days,path(.005)),mk(yahooSeriesId('SMH'),'yahoo',days,path(-.05)));
 const moves=marketMoves(series,days.at(-2)!,days.at(-1)!);
 assert.equal(moves.length,1);
 assert.match(moves[0].text,/^SMH −5\.0% on Jul 6, 2026 \(VanEck Semiconductor ETF\): a [45]\.\dσ day, against a typical ±1\.0%$/);
 assert.deepEqual([moves[0].href,moves[0].added],['#markets/etf-SMH',false]);
 assert.deepEqual(marketMoves(series,days.at(-1)!,days.at(-1)!),[],'no session since the last look');
 // Several funds on one session make one line.
 const many=byId(...MARKET_SYMBOLS.slice(0,5).map(s=>mk(yahooSeriesId(s),'yahoo',days,path(-.05))),mk(yahooSeriesId('SPY'),'yahoo',days,path(-.05)));
 const grouped=marketMoves(many,null,days.at(-1)!);
 assert.equal(grouped.length,1);
 assert.match(grouped[0].text,/^\d of 29 ETFs moved more than 2σ on Jul 6, 2026: /);
});

test('a quiet day: nothing new, and the sources refreshed since the last look are listed apart',()=>{
 const dates=months('2025-01-01',22),nf=mk(blsSeriesId(TOTAL_NONFARM),'bls',dates,dates.map((_,i)=>159000+i*100));
 const ms=MILESTONES.milestones.slice(0,3);
 const same={series:byId(nf),milestones:ms,status:{bls:fetched('bls','2026-11-05T14:00:00Z'),sec:fetched('sec','2026-11-06T00:30:00Z'),yahoo:fetched('yahoo','2026-11-06T13:00:00Z')}};
 const {view}=whatChanged(input(same),yesterday(same));
 assert.deepEqual(view.items,[]);
 assert.deepEqual(view.since,{day:'2026-11-05',at:'2026-11-05T23:00:00.000Z'});
 assert.deepEqual(view.routine,[{src:'sec',at:'2026-11-06T00:30:00Z',source:'SEC'},{src:'yahoo',at:'2026-11-06T13:00:00Z',source:'Markets'}],'BLS was fetched before the last look');
});

test('the first day: no figure to compare, only entries dated today, and today\'s fetches',()=>{
 const dates=months('2025-01-01',22),nf=mk(blsSeriesId(TOTAL_NONFARM),'bls',dates,dates.map((_,i)=>159000+i*100));
 const ms=MILESTONES.milestones.slice(0,2).map((m,i)=>({...m,checked:i?'2026-11-06':'2026-11-05'}));
 const {view,digest}=whatChanged(input({series:byId(nf),milestones:ms,tracker:{changes:[{id:'c1',date:'2026-11-06',lab:'Both',item:'AI economy tab',change:'Epoch refresh',source:'',url:'https://example.com'}],house:[],at:'2026-11-06T11:55:00Z'},
  status:{bls:fetched('bls','2026-11-06T13:35:00Z'),sec:fetched('sec','2026-11-05T22:30:00Z')}}),null);
 assert.equal(view.since,null);
 assert.deepEqual(view.items.map(i=>i.key),['tracker:changes:c1',`milestones:${ms[1].id}`]);
 assert.equal(view.items[0].text,'AI economy tab: Epoch refresh');
 assert.deepEqual(view.routine.map(r=>r.src),['bls'],'only what was fetched today, and not the tracker, which has an entry');
 assert.deepEqual(Object.keys(digest.figs),['bls:payrolls']);
 assert.deepEqual(digest.sets.milestones,ms.map(m=>m.id));
 assert.equal(digest.day,'2026-11-06');
});

test('the digest: carried over when a source is missing today, small, and read back',()=>{
 const sia=mk('sia:sales','sia',months('2024-01-01',32),Array.from({length:32},(_,i)=>(50+i)*1e9));
 const base=yesterday({series:byId(sia),tracker:{changes:[{id:'c1',date:'2026-11-04',lab:'OpenAI',item:'Deal',change:'Added',source:'',url:'https://example.com'}],house:[],at:null}});
 const {digest,view}=whatChanged(input(),base);
 assert.deepEqual(view.items,[]);
 assert.deepEqual(digest.figs['sia:sales'],base.figs['sia:sales'],'kept for tomorrow\'s comparison');
 assert.deepEqual(digest.sets['tracker:changes'],['c1']);
 // A full set of lists stays far below D1's 2 MB a row.
 const full=whatChanged(input({milestones:MILESTONES.milestones,jobs:JOBS.headlines,labs:Array.from({length:150},(_,i)=>({id:`anthropic-rr-2026-${i}`,lab:'anthropic',metric:'run-rate',value:1e9,asOf:'2026-01-01',reported:'2026-01-01',sources:[],note:'',qualifier:null,period:null,projects:null,basis:null}) as Point)}),base).digest;
 assert.ok(JSON.stringify(full).length<50_000);
 assert.deepEqual(parseDigest(JSON.stringify(full)),full);
 assert.equal(parseDigest('{"v":1}'),null);
 assert.equal(parseDigest('not json'),null);
});

test('pruning: rows older than KEEP_DAYS go, and the comparison is with the latest earlier day',()=>{
 const keys=[...Array.from({length:40},(_,i)=>`${DIGEST_PREFIX}${addDays('2026-09-28',i)}`),'pulse:other','series:bls:x'];
 assert.equal(KEEP_DAYS,30);
 assert.deepEqual(expiredKeys(keys,'2026-11-06'),Array.from({length:9},(_,i)=>`${DIGEST_PREFIX}${addDays('2026-09-28',i)}`),'Sep 28 to Oct 6 go; Oct 7, 30 days back, stays');
 assert.equal(previousKey(keys,'2026-11-06'),`${DIGEST_PREFIX}2026-11-05`,'not today\'s own row');
 assert.equal(previousKey(keys.filter(k=>!k.endsWith('11-05')&&!k.endsWith('11-06')),'2026-11-06'),`${DIGEST_PREFIX}2026-11-04`,'a missed day: the latest before it');
 assert.equal(previousKey(['pulse:other'],'2026-11-06'),null);
});
