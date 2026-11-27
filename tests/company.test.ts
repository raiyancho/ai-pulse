import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGMENTS, type Segment } from '../lib/chain';
import { companyNames, companyView, findCompany, jobsFor, mentions, newsFor, secFilings, seriesIds } from '../lib/company';
import type { NewsItem } from '../lib/outlook';
import type { Headline } from '../lib/job-headlines/types';
import { revenueSeriesId, twseSeriesId } from '../lib/sources';
import { monthsBack, type Series } from '../lib/series';

// Real symbols from the map with made-up figures and headlines.
const mk=(id:string,dates:string[],values:number[],meta?:Record<string,unknown>,source:Series['source']='sec',frequency:Series['frequency']='quarterly'):Series=>({id,source,title:id,unit:'',frequency,fetchedAt:'x',dates,values,...(meta?{meta}:{})});
const item=(title:string,publishedAt:string,feed='MSFT'):NewsItem=>({id:title,feed,title,link:`https://news.example/${encodeURIComponent(title)}`,outlet:'Outlet',outletKey:'outlet',publishedAt,seenAt:publishedAt});
const headline=(id:string,company:string,text:string,date:string):Headline=>({id,date,company,kind:'cuts',jobs:1000,jobsNote:'about',share:null,aiLink:'cited',headline:text,detail:'Made up.',
 source:{title:'A memo',venue:'Newsroom',url:'https://example.com/memo',type:'company'},alsoSee:null,checked:'2026-11-01'});

test('the map\'s company: by symbol, by home listing, by the other share class, else none',()=>{
 const segs:Segment[]=[{id:'s1',color:'#123456',stage:'chips',title:'Basket one',blurb:'x',companies:[{symbol:'ZZA',name:'Zeta',country:'US',what:'w',ai:'a'},{symbol:'9999.T',name:'Zeta Tokyo',country:'Japan',what:'w',ai:'a'}]}];
 assert.equal(findCompany('ZZA',null,segs)?.name,'Zeta');
 assert.equal(findCompany('ZZOTF','9999.T',segs)?.name,'Zeta Tokyo');
 assert.equal(findCompany('ZZQ',null,segs),null);
 assert.equal(findCompany('GOOG')?.symbol,'GOOGL');
});

test('names in headlines: whole words, as written or in capitals, with the part in brackets',()=>{
 assert.deepEqual(companyNames('2317.TW','Hon Hai (Foxconn)'),['Hon Hai','Foxconn']);
 assert.deepEqual(companyNames('NVDA','Nvidia'),['Nvidia','NVDA']);
 const intel=mentions(companyNames('INTC','Intel'));
 assert.ok(intel('Intel to cut 15% of staff'));assert.ok(intel('INTEL SHARES JUMP'));
 assert.ok(!intel('Artificial Intelligence spending'));assert.ok(!intel('intel briefing'));
 const meta=mentions(['Meta']);
 assert.ok(meta('Meta raises capex'));assert.ok(!meta('metadata vendors'));assert.ok(!meta('Metaverse unit'));
});

test('capex watch headlines: newest first, one per title, by name or the watch\'s own aliases',()=>{
 const items=[item('Microsoft lifts capex as Nvidia orders grow','2026-10-29T12:00:00Z'),item('Azure demand lifts spending','2026-10-30T12:00:00Z'),
  item('Microsoft lifts capex as Nvidia orders grow','2026-10-29T13:00:00Z'),item('Amazon capex steady','2026-10-28T12:00:00Z','AMZN')];
 const nv=newsFor(items,'NVDA',['Nvidia','NVDA']);
 assert.deepEqual(nv.items.map(i=>i.title),['Microsoft lifts capex as Nvidia orders grow']);assert.equal(nv.count,1);
 // Azure names Microsoft by the capex watch's aliases.
 assert.deepEqual(newsFor(items,'MSFT',['Microsoft','MSFT']).items.map(i=>i.title),['Azure demand lifts spending','Microsoft lifts capex as Nvidia orders grow']);
 assert.equal(newsFor(items,'ZZQ',['Zeta']).count,0);
});

test('job headlines: the company by its name in the list, or named in the headline',()=>{
 const rows=[headline('a','Intel','Intel cuts about 1,000 jobs','2025-04-01'),headline('b','Other Co','Other Co cites Intel deal in cuts','2026-01-01'),headline('c','Other Co','Other Co trims staff','2026-02-01')];
 assert.deepEqual(jobsFor(rows,['Intel']).map(j=>j.id),['b','a']);
 const j=jobsFor(rows,['Intel'])[1];
 assert.equal(j.jobs,'about 1,000');assert.equal(j.kind,'Job cuts');assert.equal(j.aiLink,'AI among reasons');
});

test('SEC filings: the filing dates stored, each with its own quarter, form and figures',()=>{
 // Each quarter carries the latest filing that reported it: the 2025 quarters were last reported as 2026's comparatives.
 const rev=mk(revenueSeriesId('NVDA'),['2024-07-28','2025-04-27','2025-07-27','2026-01-25','2026-04-26','2026-07-26'],[30,40,45,60,70,90],
  {filed:['2025-08-27','2026-05-20','2026-08-26','2026-02-25','2026-05-20','2026-08-26'],derived:[false,false,false,true,false,false]});
 const f=secFilings([{label:'Revenue',series:rev}],1);
 // The August 2025 filing kept its date only on its comparative (July 2024); its own quarter is July 2025's.
 assert.deepEqual(f.map(x=>[x.filed,x.end,x.fiscal,x.form]),[['2026-08-26','2026-07-26','FY27 Q2','10-Q'],['2026-05-20','2026-04-26','FY27 Q1','10-Q'],['2026-02-25','2026-01-25','FY26 Q4','10-K'],
  ['2025-08-27','2025-07-27','FY26 Q2','10-Q']]);
 assert.equal(f[3].figures[0].value,45);assert.equal(f[3].figures[0].yoy,.5);
 assert.equal(f[0].figures[0].value,90);assert.equal(f[0].figures[0].yoy,1);
 assert.equal(f[2].figures[0].yoy,null);
 // A cloud series' facts give the form as filed.
 const cloud=mk('cloud:x:revenue',['2026-09-30'],[5],{facts:[{start:'2026-07-01',end:'2026-09-30',val:5,form:'10-Q/A',filed:'2026-11-02'}]},'cloud');
 assert.equal(secFilings([{label:'Cloud',series:cloud}],6)[0].form,'10-Q/A');
 assert.deepEqual(secFilings([{label:'None',series:undefined}],12),[]);
});

test('company view: map row with baskets, SEC filings and headlines; Taiwan revenue for a MOPS filer; nothing for an unknown symbol',()=>{
 const nvdaBaskets=SEGMENTS.filter(s=>s.companies.some(c=>c.symbol==='NVDA')).map(s=>s.id);
 assert.ok(seriesIds(findCompany('NVDA'),'NVDA').includes(revenueSeriesId('NVDA')));
 const series:Record<string,Series>={
  [revenueSeriesId('NVDA')]:mk(revenueSeriesId('NVDA'),['2025-07-27','2026-07-26'],[45,90],{filed:['2026-08-26','2026-08-26']}),
  'chain:NVDA':mk('chain:NVDA',['2026-10-29','2026-10-30'],[100,110],{currency:'USD',marketCapUsd:2.5e12},'chain','daily'),
 };
 const v=companyView({symbol:'NVDA',series,items:[item('Nvidia supply tightens','2026-10-30T12:00:00Z')],headlines:[]});
 assert.equal(v.company?.name,'Nvidia');assert.deepEqual(v.company?.baskets.map(b=>b.id),nvdaBaskets);
 assert.equal(v.company?.close,110);assert.equal(v.company?.marketCap,2.5e12);
 assert.equal(v.sec?.filings[0].figures[0].label,'Revenue');assert.match(v.sec!.edgar,/CIK=0001045810/);
 assert.equal(v.news.length,1);assert.equal(v.taiwan,null);
 const months=Array.from({length:14},(_,i)=>monthsBack('2026-02-01',13-i));
 const tw=mk(twseSeriesId('2330'),months,months.map((_,i)=>100+i*10),{direct:[]},'twse','monthly');
 const t=companyView({symbol:'TSM',series:{[tw.id]:tw},items:[],headlines:[]});
 assert.equal(t.taiwan?.code,'2330');assert.equal(t.taiwan?.month,'2026-02-01');assert.equal(t.taiwan?.months.length,13);
 assert.ok(Math.abs(t.taiwan!.yoy!-(230/110-1))<1e-12);
 const none=companyView({symbol:'ZZQ',series:{},items:[item('Nvidia supply tightens','2026-10-30T12:00:00Z')],headlines:[]});
 assert.deepEqual([none.company,none.taiwan,none.sec,none.news,none.jobs],[null,null,null,[],[]]);
});
