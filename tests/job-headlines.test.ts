import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../lib/job-headlines/seed.json';
import { SEED, seedSchema } from '../lib/job-headlines/seed';
import { KINDS, type Headline } from '../lib/job-headlines/types';
import { ALL_HEADLINES, LANES, dotRadius, filterHeadlines, headlinePoints, jobsText, shareText, yearTotals } from '../lib/job-headlines/view';

// AI job headlines: the hand-kept list's checks, the jobs figure as stated, the filters, the yearly floor and the timeline.
// Made-up companies only, apart from the check that the real list parses.
const mk=(id:string,x:Partial<Headline>={}):Headline=>({id,date:'2025-03-01',company:'Zeta Corp',kind:'cuts',jobs:1000,jobsNote:'',share:.1,aiLink:'replaced',
  headline:`Headline ${id}`,detail:'Zeta said AI agents now do the work.',source:{title:'A memo',venue:'Zeta newsroom',url:'https://zeta.example/news/memo',type:'company'},
  alsoSee:null,checked:'2026-11-01',...x});
const file=(headlines:Headline[])=>({about:'',updated:'2026-11-01',headlines});
const problems=(headlines:Headline[])=>{const r=seedSchema.safeParse(file(headlines));return r.success?[]:r.error.issues.map(i=>i.message);};

test('the seed file parses: unique ids, sources checked, a useful spread of kinds and years',()=>{
 assert.equal(SEED.headlines.length,(raw as {headlines:unknown[]}).headlines.length);
 assert.ok(SEED.headlines.length>=25,'a useful list');
 for(const k of ['cuts','freeze','plan','reversal','tally'] as const)assert.ok(SEED.headlines.some(h=>h.kind===k),`at least one ${k} entry`);
 assert.ok(new Set(SEED.headlines.map(h=>h.date.slice(0,4))).size>=3,'several years');
});

test('the seed checks refuse duplicates, news links for company announcements, missing numbers and impossible dates',()=>{
 assert.deepEqual(problems([mk('a'),mk('b',{kind:'freeze',jobs:null,share:null})]),[]);
 assert.match(problems([mk('a'),mk('a')])[0],/duplicate id/);
 assert.match(problems([mk('a',{source:{title:'t',venue:'Reuters',url:'https://www.reuters.com/business/x',type:'company'}})])[0],/reuters\.com is a news outlet/);
 assert.deepEqual(problems([mk('a',{source:{title:'CEO interview',venue:'Bloomberg',url:'https://www.bloomberg.com/news/x',type:'interview'}})]),[],'an interview may link the outlet');
 assert.deepEqual(problems([mk('a',{source:{title:'Leaked memo',venue:'TechCrunch',url:'https://techcrunch.com/x',type:'press'}})]),[],'so may a memo only the press printed');
 assert.deepEqual(problems([mk('a',{source:{title:'CEO post',venue:'LinkedIn',url:'https://www.linkedin.com/posts/x',type:'company'}})]),[],'a company may post its own record on LinkedIn');
 assert.deepEqual(problems([mk('a',{kind:'plan',jobs:null,share:null})]),[],'a plan may give no number');
 assert.deepEqual(problems([mk('a',{jobs:null,share:null})]),[],'cuts with an undisclosed number');
 assert.match(problems([mk('a',{kind:'tally',jobs:null,share:null})])[0],/a tally needs its count/);
 assert.match(problems([mk('a',{jobsNote:'roughly'})])[0],/jobs note "roughly"/);
 assert.deepEqual(problems([mk('a',{jobs:4000,jobsNote:'4,000–6,000'}),mk('b',{jobsNote:'over'})]),[]);
 assert.match(problems([mk('a',{jobs:null,jobsNote:'about'})])[0],/jobs note without a number/);
 assert.match(problems([mk('a',{date:'2026-12-01',checked:'2026-11-01'})])[0],/checked before it was announced/);
 assert.match(problems([mk('a',{alsoSee:{title:'t',venue:'v',url:'http://zeta.example/x'}})])[0],/not https/);
});

test('jobs as stated: exact, "about" or "up to", a range as written; shares to the nearest point',()=>{
 assert.equal(jobsText({jobs:14000,jobsNote:''}),'14,000');
 assert.equal(jobsText({jobs:1800,jobsNote:'about'}),'about 1,800');
 assert.equal(jobsText({jobs:55000,jobsNote:'up to'}),'up to 55,000');
 assert.equal(jobsText({jobs:4000,jobsNote:'4,000–6,000'}),'4,000–6,000');
 assert.equal(jobsText({jobs:null,jobsNote:''}),'—');
 assert.equal(shareText(.16),'16%');assert.equal(shareText(.085),'8.5%');assert.equal(shareText(null),'—');
});

test('filters: by kind, by how AI was tied in, and every search word',()=>{
 const rows=[mk('a'),mk('b',{kind:'freeze',company:'Omega Ltd',aiLink:'reinvest'}),mk('c',{aiLink:'denied',detail:'Omega said it was culture, not AI.'})];
 assert.deepEqual(filterHeadlines(rows,ALL_HEADLINES).map(h=>h.id),['a','b','c']);
 assert.deepEqual(filterHeadlines(rows,{...ALL_HEADLINES,kind:'freeze'}).map(h=>h.id),['b']);
 assert.deepEqual(filterHeadlines(rows,{...ALL_HEADLINES,link:'denied'}).map(h=>h.id),['c']);
 assert.deepEqual(filterHeadlines(rows,{...ALL_HEADLINES,q:'omega culture'}).map(h=>h.id),['c']);
});

test('the yearly floor counts announced cuts tied to AI only, a range at its low end, each company once',()=>{
 const rows=[mk('a',{date:'2024-02-01',jobs:500}),mk('b',{date:'2024-09-01',jobs:300}),mk('c',{date:'2024-11-01',company:'Omega Ltd',jobs:4000,jobsNote:'4,000–6,000'}),
  mk('d',{date:'2024-05-01',aiLink:'denied',jobs:9000}),mk('e',{date:'2024-06-01',kind:'plan',jobs:20000}),mk('f',{date:'2025-01-10',jobs:null,share:.3}),
  mk('g',{date:'2025-02-01',kind:'tally',jobs:50000})];
 assert.deepEqual(yearTotals(rows),[{year:'2024',cuts:3,jobs:4800,companies:2},{year:'2025',cuts:1,jobs:0,companies:1}]);
});

test('the timeline: a lane per kind (tallies left out), bigger dots for more roles, close entries moved apart',()=>{
 assert.equal(LANES.length,KINDS.length-1);assert.ok(!(LANES as readonly string[]).includes('tally'));
 assert.equal(dotRadius(null),3.5);assert.equal(dotRadius(100),3.5);assert.ok(dotRadius(10000)>dotRadius(1000));assert.equal(dotRadius(1e7),16);
 const p=headlinePoints([mk('a',{date:'2025-01-01'}),mk('b',{date:'2025-01-10'}),mk('c',{date:'2025-06-01'}),mk('t',{kind:'tally'})]);
 assert.deepEqual(p.map(x=>x.h.id),['a','b','c']);
 assert.equal(p[0].y,0);assert.notEqual(p[1].y,0);assert.equal(p[2].y,0);
});
