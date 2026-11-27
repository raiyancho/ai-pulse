import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../lib/milestones/seed.json';
import { SEED, hostOf, seedSchema } from '../lib/milestones/seed';
import { KINDS, type Milestone } from '../lib/milestones/types';
import { ALL_MILESTONES, countBy, filterMilestones, milestoneSummary, strength, timelinePoints } from '../lib/demand';

// AI milestones: the hand-kept list's checks, the strength of each entry's evidence, the table's filters and the timeline.
const mk=(id:string,x:Partial<Milestone>={}):Milestone=>({id,date:'2025-01-01',kind:'productivity',domain:'coding',who:'Someone',headline:`Headline ${id}`,
  measured:'Something was measured.',figure:'+1%',source:{title:'A paper',venue:'Science',url:'https://www.science.org/doi/10.1126/x'},evidence:'peer-reviewed',
  randomized:false,status:'standing',statusNote:'',statusUrl:null,checked:'2026-11-01',...x});
const file=(milestones:Milestone[])=>({about:'',updated:'2026-11-01',milestones});
const problems=(milestones:Milestone[])=>{const r=seedSchema.safeParse(file(milestones));return r.success?[]:r.error.issues.map(i=>i.message);};

test('the seed file parses: unique ids, every kind present, contested entries linked to who said so, sources primary',()=>{
 assert.equal(SEED.milestones.length,(raw as {milestones:unknown[]}).milestones.length);
 assert.ok(SEED.milestones.length>=30,'a useful list');
 for(const k of KINDS)assert.ok(SEED.milestones.some(m=>m.kind===k),`at least one ${k} entry`);
 for(const m of SEED.milestones){
  assert.ok(m.status==='standing'||m.statusUrl,`${m.id}: ${m.status} needs its link`);
  assert.notEqual(hostOf(m.source.url),'en.wikipedia.org');
 }
});

test('the seed checks refuse duplicates, unlinked disputes, news sources and impossible dates',()=>{
 assert.deepEqual(problems([mk('a'),mk('b',{status:'disputed',statusNote:'Critics found X.',statusUrl:'https://doi.org/10.1/y'})]),[]);
 assert.match(problems([mk('a'),mk('a')])[0],/duplicate id/);
 assert.match(problems([mk('a',{status:'disputed'})])[0],/disputed needs a note and a link/);
 assert.match(problems([mk('a',{statusNote:'Fine.'})])[0],/standing result has no status/);
 assert.match(problems([mk('a',{source:{title:'t',venue:'Reuters',url:'https://www.reuters.com/tech/x'}})])[0],/reuters\.com is not a primary source/);
 assert.match(problems([mk('a',{source:{title:'t',venue:'Blog',url:'https://someone.substack.com/p/x'}})])[0],/someone\.substack\.com is not a primary source/);
 assert.match(problems([mk('a',{date:'2026-12-01',checked:'2026-12-02'})]).join(' '),/checked after the file's updated date/);
 assert.match(problems([mk('a',{date:'2026-10-02',checked:'2026-10-01'})])[0],/checked before it was published/);
 assert.match(problems([mk('a',{source:{title:'t',venue:'v',url:'http://example.org/x'}})])[0],/not https/);
 assert.equal(seedSchema.safeParse(file([{...mk('a'),kind:'vibes' as never}])).success,false,'kinds are a fixed list');
});

test('strength: peer-reviewed, independently checked, preprint, company claim; randomized half a step up; withdrawn last',()=>{
 const s=(x:Partial<Milestone>)=>strength(mk('a',x));
 assert.deepEqual(s({}),{label:'Peer-reviewed',rank:4});
 assert.deepEqual(s({randomized:true}),{label:'Peer-reviewed',rank:4.5});
 assert.deepEqual(s({evidence:'independent'}),{label:'Independently checked',rank:3});
 assert.deepEqual(s({evidence:'preprint',randomized:true}),{label:'Preprint',rank:2.5});
 assert.deepEqual(s({evidence:'company'}),{label:'Company claim',rank:1});
 assert.equal(s({status:'withdrawn',randomized:true}).rank,0);
 assert.equal(s({status:'disputed'}).rank,4,'a dispute is shown, not ranked');
});

test('filters: kind, domain, evidence, and every word of the search',()=>{
 const rows=[mk('rct',{randomized:true,headline:'Copilot made developers faster'}),mk('claim',{kind:'capability',domain:'math',evidence:'company',who:'OpenAI',figure:'35/42'}),
  mk('gone',{kind:'productivity',domain:'materials',evidence:'preprint',status:'withdrawn',statusNote:'MIT withdrew it.',statusUrl:'https://economics.mit.edu/x'}),
  mk('pending',{kind:'science',domain:'math',evidence:'company',status:'unconfirmed',statusNote:'Under review.',statusUrl:'https://example.org/x'})];
 const ids=(f:Partial<typeof ALL_MILESTONES>)=>filterMilestones(rows,{...ALL_MILESTONES,...f}).map(m=>m.id);
 assert.deepEqual(ids({}),['rct','claim','gone','pending']);
 assert.deepEqual(ids({kind:'productivity'}),['rct','gone']);
 assert.deepEqual(ids({domain:'math'}),['claim','pending']);
 assert.deepEqual(ids({evidence:'randomized'}),['rct']);
 assert.deepEqual(ids({evidence:'claims'}),['claim','pending']);
 assert.deepEqual(ids({evidence:'contested'}),['gone','pending']);
 assert.deepEqual(ids({evidence:'reviewed',kind:'capability'}),[]);
 assert.deepEqual(ids({q:'COPILOT faster'}),['rct'],'case-insensitive, all words');
 assert.deepEqual(ids({q:'copilot slower'}),[]);
 assert.deepEqual(ids({q:'openai 35/42'}),['claim'],'who and figure are searched');
 assert.deepEqual(ids({q:'  '}),['rct','claim','gone','pending'],'blank search is no filter');
 assert.deepEqual(countBy(rows,'domain'),[{value:'math',count:2},{value:'coding',count:1},{value:'materials',count:1}]);
 assert.deepEqual(countBy([],'kind'),[]);
});

test('timeline: one lane per kind in date order; close dots in a lane take the next free row',()=>{
 const pts=timelinePoints([mk('c',{date:'2025-01-20'}),mk('a',{date:'2025-01-01'}),mk('b',{date:'2025-01-10'}),mk('d',{date:'2025-01-30'}),
  mk('e',{date:'2025-03-01'}),mk('f',{date:'2025-01-05',kind:'jobs'})],45,0.25);
 const lane=KINDS.indexOf('productivity');
 assert.deepEqual(pts.map(p=>p.m.id),['a','f','b','c','d','e']);
 assert.deepEqual(pts.filter(p=>p.m.kind==='productivity').map(p=>p.y),[lane,lane+0.25,lane-0.25,lane,lane+0.25],'with every row taken, the middle row again');
 assert.equal(pts.find(p=>p.m.id==='f')!.y,KINDS.indexOf('jobs'),'another lane is unaffected');
 assert.equal(pts[0].t,Date.UTC(2025,0,1));
});

test('summary: counts by kind and by strength of evidence',()=>{
 const s=milestoneSummary([mk('a',{date:'2024-05-01',randomized:true}),mk('b',{date:'2021-07-15',kind:'science',evidence:'company'}),
  mk('c',{date:'2026-09-08',kind:'science',evidence:'company',status:'unconfirmed',statusNote:'n',statusUrl:'https://example.org'})]);
 assert.deepEqual([s.count,s.first,s.last,s.reviewed,s.randomized,s.claims,s.contested],[3,'2021-07-15','2026-09-08',1,1,2,1]);
 assert.deepEqual(s.kinds,[{value:'science',count:2},{value:'productivity',count:1}]);
 assert.deepEqual(milestoneSummary([]).first,null);
});
