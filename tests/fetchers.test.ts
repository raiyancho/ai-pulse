import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS, secRefused, type Fetch } from '../lib/fetchers';
import { BLS_URL } from '../lib/bls';
import { INDEED_AGGREGATE_URL, INDEED_SECTOR_URL } from '../lib/indeed';
import { BLS_OTHER, BLS_PRICES, COMPANIES, REVENUE_CONCEPTS, SUPPLIERS, INDEED_SECTORS, INDEED_SOFTWARE, INDEED_TOTAL, INDUSTRIES, TOTAL_NONFARM, blsSeriesId, indeedSeriesId } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

// Fetchers run against a stub: every request is recorded and answered by the test, nothing leaves the machine.
const now=new Date('2026-10-27T14:00:00Z');
type Call={url:string;init?:RequestInit};
const stub=(answer:(url:string,init?:RequestInit)=>Response|Promise<Response>)=>{const calls:Call[]=[];const fetch:Fetch=async(url,init)=>{calls.push({url,init});return answer(url,init);};return {fetch,calls};};
const header=(c:Call,name:string)=>new Headers(c.init?.headers).get(name);
const ALL_BLS=[...INDUSTRIES.map(i=>i.id),...BLS_OTHER.map(o=>o.id),...BLS_PRICES.map(p=>p.id)];

// BLS answers each requested series with January of the window's last year and of the year before, valued by year.
function blsAnswer(_url:string,init?:RequestInit){
 const body=JSON.parse(String(init?.body)) as {seriesid:string[];startyear:string;endyear:string};
 const years=[body.endyear,String(Number(body.endyear)-1)].filter(y=>y>=body.startyear);
 return Response.json({status:'REQUEST_SUCCEEDED',message:[],Results:{series:body.seriesid.map(id=>({seriesID:id,data:years.map(y=>({year:y,period:'M01',value:String(Number(y)-2000),footnotes:[]}))}))}});
}
test('BLS: the first fetch asks for the full history in 10-year windows, 25 series at a time',async()=>{
 const {fetch,calls}=stub(blsAnswer);
 const out=await FETCHERS.bls({fetch,now,status:emptyStatus('bls'),stored:{}});
 assert.equal(calls.length,9,'three batches × three windows (2017–26, 2007–16, 2005–06)');
 assert.ok(calls.every(c=>c.url===BLS_URL&&c.init?.method==='POST'&&header(c,'User-Agent')==='AI Pulse (local dashboard)'));
 const rest=ALL_BLS.length-50;
 assert.deepEqual(calls.map(c=>JSON.parse(String(c.init?.body)).seriesid.length),[25,25,25,25,25,25,rest,rest,rest]);
 assert.equal(out.series.length,ALL_BLS.length);
 const total=out.series.find(s=>s.id===blsSeriesId(TOTAL_NONFARM))!;
 assert.deepEqual(total.dates,['2005-01-01','2006-01-01','2015-01-01','2016-01-01','2025-01-01','2026-01-01']);
 assert.equal(total.frequency,'monthly');assert.equal(total.source,'bls');
});
test('BLS: later fetches ask for ten years only and keep the older stored months',async()=>{
 const stored:Record<string,Series>=Object.fromEntries(ALL_BLS.map(id=>[blsSeriesId(id),{id:blsSeriesId(id),source:'bls' as const,title:id,unit:'',frequency:'monthly' as const,fetchedAt:'x',dates:['2005-01-01','2025-01-01'],values:[1,999]}]));
 const {fetch,calls}=stub(blsAnswer);
 const out=await FETCHERS.bls({fetch,now,status:emptyStatus('bls'),stored});
 assert.equal(calls.length,3);
 assert.deepEqual(calls.map(c=>[JSON.parse(String(c.init?.body)).startyear,JSON.parse(String(c.init?.body)).endyear]),[['2017','2026'],['2017','2026'],['2017','2026']]);
 const total=out.series.find(s=>s.id===blsSeriesId(TOTAL_NONFARM))!;
 assert.deepEqual(total.dates,['2005-01-01','2025-01-01','2026-01-01']);
 assert.deepEqual(total.values,[1,25,26],'a revised month replaces the stored value');
});
test('BLS: a refused request (daily limit) fails the source',async()=>{
 const {fetch}=stub(()=>Response.json({status:'REQUEST_NOT_PROCESSED',message:['Daily threshold for total number of requests allocated has been reached.']}));
 await assert.rejects(FETCHERS.bls({fetch,now,status:emptyStatus('bls'),stored:{}}),/Daily threshold/);
});

const aggCsv='date,jobcountry,indeed_job_postings_index_SA,indeed_job_postings_index_NSA,variable\n2020-02-01,US,100,100,total postings\n2026-10-16,US,103.8,104,total postings\n';
const sectorCsv='date,jobcountry,indeed_job_postings_index,variable,display_name\n'+INDEED_SECTORS.map(s=>`2020-02-01,US,100,total postings,${s}\n2026-10-16,US,80,total postings,${s}`).join('\n')+'\n';
function indeedAnswer(url:string,init?:RequestInit){
 const tag=url===INDEED_AGGREGATE_URL?'"agg-1"':'"sec-1"';
 if(new Headers(init?.headers).get('If-None-Match')===tag)return new Response(null,{status:304});
 return new Response(url===INDEED_AGGREGATE_URL?aggCsv:sectorCsv,{headers:{etag:tag}});
}
test('Indeed: files are downloaded once, then skipped while their content tag is unchanged',async()=>{
 const first=stub(indeedAnswer),out=await FETCHERS.indeed({fetch:first.fetch,now,status:emptyStatus('indeed'),stored:{}});
 assert.deepEqual(first.calls.map(c=>c.url),[INDEED_AGGREGATE_URL,INDEED_SECTOR_URL]);
 assert.equal(out.series.length,1+INDEED_SECTORS.length);
 assert.deepEqual(out.etags,{aggregate:'"agg-1"',sector:'"sec-1"'});
 assert.deepEqual(out.series.find(s=>s.id===INDEED_SOFTWARE)!.values,[100,80]);
 const stored=Object.fromEntries(out.series.map(s=>[s.id,s]));
 const again=stub(indeedAnswer),unchanged=await FETCHERS.indeed({fetch:again.fetch,now,status:{...emptyStatus('indeed'),etags:out.etags!},stored});
 assert.equal(unchanged.series.length,0);assert.deepEqual(unchanged.etags,out.etags);
 // A tracked sector missing from the database forces the sector file down again.
 const {[indeedSeriesId('Legal')]:_,...withoutLegal}=stored;void _;
 const forced=stub(indeedAnswer),refetched=await FETCHERS.indeed({fetch:forced.fetch,now,status:{...emptyStatus('indeed'),etags:out.etags!},stored:withoutLegal});
 assert.equal(header(forced.calls[1],'If-None-Match'),null);
 assert.equal(refetched.series.filter(s=>s.id!==INDEED_TOTAL).length,INDEED_SECTORS.length);
});
test('Indeed: a sector no longer in the file is a warning, and its content tag is not kept',async()=>{
 const partial=sectorCsv.split('\n').filter(l=>!l.endsWith(',Legal')).join('\n');
 const {fetch}=stub(url=>new Response(url===INDEED_AGGREGATE_URL?aggCsv:partial,{headers:{etag:'"x"'}}));
 const out=await FETCHERS.indeed({fetch,now,status:emptyStatus('indeed'),stored:{}});
 assert.match(out.warnings[0],/no longer lists Legal/);
 assert.equal(out.etags!.sector,undefined);
});

const facts={units:{USD:[
 {start:'2025-07-01',end:'2025-09-30',val:19_000_000_000,form:'10-Q',filed:'2025-10-29'},
 {start:'2025-01-01',end:'2025-03-31',val:17_000_000_000,form:'10-Q',filed:'2025-04-30'},
]}};
test('SEC: requires a User-Agent, sends it, and falls back to the second capex tag when the first is missing',async()=>{
 await assert.rejects(FETCHERS.sec({fetch:stub(()=>Response.json({})).fetch,now,status:emptyStatus('sec'),stored:{}}),/SEC_USER_AGENT/);
 const {fetch,calls}=stub(url=>{
  if(url.includes(COMPANIES[0].cik)&&url.includes('PaymentsToAcquirePropertyPlantAndEquipment'))return Response.json(facts);
  if(url.includes(COMPANIES[2].cik)&&url.includes('PaymentsToAcquireProductiveAssets'))return Response.json(facts);
  return new Response('not found',{status:404});
 });
 const out=await FETCHERS.sec({fetch,now,status:emptyStatus('sec'),stored:{},secUserAgent:'Test Person test@example.com'});
 assert.ok(calls.every(c=>header(c,'User-Agent')==='Test Person test@example.com'));
 assert.equal(calls.length,COMPANIES.length*3+SUPPLIERS.length*REVENUE_CONCEPTS.length,'two capex tags and operating cash flow per hyperscaler, two revenue tags per supplier');
 assert.deepEqual(out.series.map(s=>[s.id,s.meta?.concept]),[['sec:MSFT','PaymentsToAcquirePropertyPlantAndEquipment'],['sec:AMZN','PaymentsToAcquireProductiveAssets']]);
 assert.deepEqual(out.series[0].dates,['2025-03-31','2025-09-30']);
 assert.match(out.warnings[0],/GOOGL \(no capex facts filed\)/);
});

test('SEC: a refusal stops the source at once and says what to check',async()=>{
 const {fetch,calls}=stub(()=>new Response('Your request has been identified as part of a network of automated tools',{status:403}));
 await assert.rejects(FETCHERS.sec({fetch,now,status:emptyStatus('sec'),stored:{},secUserAgent:'AI Pulse'}),(e:Error)=>e.message===secRefused(403)&&/real name and contact email/.test(e.message));
 assert.equal(calls.length,1,'no further companies are tried after a refusal');
});

test('Yahoo: one symbol failing is a warning; all failing fails the source',async()=>{
 const t=Date.UTC(2026,9,27,13,30)/1000,chart={chart:{result:[{meta:{dataGranularity:'1d'},timestamp:[t],indicators:{quote:[{close:[1.234567]}]}}]}};
 const {fetch}=stub(url=>url.includes('/SPY?')?Response.json(chart):new Response('',{status:500}));
 const out=await FETCHERS.yahoo({fetch,now,status:emptyStatus('yahoo'),stored:{}});
 assert.deepEqual(out.series.map(s=>[s.id,s.values]),[['yahoo:SPY',[1.2346]]]);
 assert.match(out.warnings[0],/FAI \(HTTP 500\)/);
 await assert.rejects(FETCHERS.yahoo({fetch:stub(()=>new Response('',{status:500})).fetch,now,status:emptyStatus('yahoo'),stored:{}}),/every download failed/);
});
