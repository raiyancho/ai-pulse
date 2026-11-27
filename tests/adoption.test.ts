import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { readXlsx, excelDate } from '../lib/xlsx';
import { BTOS, aiShares, censusId, latestPeriod, periods } from '../lib/census';
import { RAMP, RAMP_ADOPTION, RAMP_PEPM, RAMP_SHARE, objectAt, parseRamp, rampSizeId, rampVendorId } from '../lib/ramp';
import { sectorRows, shift } from '../lib/demand';
import { emptyStatus, type Series } from '../lib/series';

// Business adoption on the Demand page: the Census Bureau's BTOS workbooks (read by the app's own .xlsx reader) and Ramp's
// AI Index page. The fixtures are small copies of each in the published layout (tests/fixtures).
const file=(name:string)=>{const b=readFileSync(new URL(`./fixtures/${name}`,import.meta.url));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) as ArrayBuffer;};
const RAMP_HTML=readFileSync(new URL('./fixtures/ramp-ai-index.html',import.meta.url),'utf8');

test('the .xlsx reader: sheets by name, shared strings (stored part) and numbers (deflated parts), Excel dates',async()=>{
 const x=await readXlsx(file('btos-national.xlsx'));
 assert.deepEqual(x.names,['Response Estimates','Response Standard Errors','Collection and Reference Dates']);
 const rows=await x.sheet('Collection and Reference Dates');
 assert.deepEqual(rows[2].slice(3,6),['202621','46300','46313']);
 assert.deepEqual([excelDate('46300'),excelDate(46317),excelDate(''),excelDate('x')],['2026-10-05','2026-10-22',null,null]);
 await assert.rejects(()=>x.sheet('Nope'),/no sheet "Nope"/);
 await assert.rejects(()=>readXlsx(new TextEncoder().encode('not a zip').buffer as ArrayBuffer),/Not a zip file/);
});

test('BTOS: the AI questions found by their wording, dated by collection end, suppressed estimates left out',async()=>{
 const x=await readXlsx(file('btos-national.xlsx')),dates=periods(await x.sheet('Collection and Reference Dates'));
 assert.deepEqual(Object.keys(dates),['202620','202621'],'a period with no dates is skipped');
 assert.deepEqual(dates['202621'],{code:'202621',collectedFrom:'2026-10-05',collected:'2026-10-18',referenceTo:'2026-10-04',published:'2026-10-22'});
 const n=aiShares(await x.sheet('Response Estimates'),dates)[''];
 assert.deepEqual(n.use,{dates:['2026-10-04','2026-10-18'],values:[23.8,24.6]},'only "Yes"; 202619 has no dates');
 assert.deepEqual(n.expect,{dates:['2026-10-18'],values:[28.6]},'"." is suppressed');
 assert.equal(latestPeriod(dates,n.use)?.published,'2026-10-22');
 const y=await readXlsx(file('btos-sector.xlsx')),s=aiShares(await y.sheet('Response Estimates'),periods(await y.sheet('Collection and Reference Dates')));
 assert.deepEqual(Object.keys(s).sort(),['51','72']);assert.deepEqual(s['51'].use!.values,[45,46.4]);assert.equal(s['72'].expect,undefined);
 assert.throws(()=>periods([['a','b']]),/no Smpdt column/);
});

test('Ramp: the index object found in the page payload (braces inside strings ignored), as monthly series',()=>{
 assert.equal(objectAt('x{"a":"}{","b":{"c":1}}y',1),'{"a":"}{","b":{"c":1}}');assert.equal(objectAt('{"a":1',0),null);
 const r=parseRamp(RAMP_HTML),by=Object.fromEntries(r.map(s=>[s.id,s]));
 assert.deepEqual(by[RAMP_ADOPTION].values,[43.8,55.86]);assert.deepEqual(by[RAMP_ADOPTION].dates,['2025-09-01','2026-09-01']);
 assert.deepEqual((by[RAMP_ADOPTION].meta as {industries:{sector:string}[]}).industries.map(i=>i.sector),['Information','Retail Trade'],'the latest month, highest first');
 assert.deepEqual(by[rampVendorId('OpenAI')].values,[41,40.63],'sorted by month');
 assert.equal(rampVendorId('Mistral AI'),'ramp:vendor:mistral-ai');assert.ok(by[rampSizeId('Small businesses')]);
 assert.deepEqual(by[RAMP_PEPM].values,[15.7],'a month without a figure is left out');
 assert.equal(Math.round(by[RAMP_SHARE].values[0]*100)/100,5.77,'as a percentage');
 assert.throws(()=>parseRamp('<html>nothing</html>'),/no longer carries its adoption data/);
 assert.throws(()=>parseRamp('{"adoptionOverall":[{"date_month":"Sep","adoption_rate_pct":1}],"adoptionVendor":[]}'),/changed shape/);
});

const S=(id:string,dates:string[],values:number[]):Series=>({id,source:'census',title:id,unit:'%',frequency:'biweekly',fetchedAt:'x',dates,values});
test('shift: the latest against a year earlier, or the first point when the series is shorter; the sector table',()=>{
 assert.deepEqual(shift(S('a',['2025-09-01','2025-10-01','2026-09-01'],[40,42,55])),{latest:{date:'2026-09-01',value:55},base:{date:'2025-09-01',value:40},pp:15,yearAgo:true});
 assert.deepEqual(shift(S('a',['2025-11-30','2026-10-18'],[17.3,24.6]))?.yearAgo,false);
 assert.equal(shift(S('a',['2026-10-18'],[24.6])),null);assert.equal(shift(undefined),null);
 const rows=sectorRows({[censusId('use','51')]:S('',['2026-10-04','2026-10-18'],[45,46.4]),[censusId('expect','51')]:S('',['2026-10-18'],[51.1]),[censusId('use','72')]:S('',['2026-10-18'],[10.7])},{'72':'Food','51':'Information','11':'Farms'});
 assert.deepEqual(rows.map(r=>[r.code,r.use,r.expect,r.since?.pp]),[['51',46.4,51.1,46.4-45],['72',10.7,null,undefined]]);
});

test('Census fetcher: both workbooks with their content tags; an unchanged file costs a 304 and returns nothing',async()=>{
 const now=new Date('2026-11-01T16:00:00Z'),calls:{url:string;tag:string|null}[]=[];
 const fetch:Fetch=async(url,init)=>{const tag=new Headers(init?.headers).get('If-None-Match');calls.push({url,tag});
  if(tag)return new Response(null,{status:304});
  return new Response(file(url===BTOS.national?'btos-national.xlsx':'btos-sector.xlsx'),{headers:{etag:url===BTOS.national?'"n1"':'"s1"'}});};
 const out=await FETCHERS.census({fetch,now,status:emptyStatus('census'),stored:{}});
 assert.deepEqual(calls.map(c=>[c.url,c.tag]),[[BTOS.national,null],[BTOS.sector,null]]);
 assert.deepEqual(out.etags,{national:'"n1"',sector:'"s1"'});
 const use=out.series.find(s=>s.id===censusId('use'))!;
 assert.deepEqual([use.frequency,use.unit,use.values,(use.meta!.latest as {referenceTo:string}).referenceTo],['biweekly','% of businesses',[23.8,24.6],'2026-10-04']);
 assert.match(out.warnings[0],/no AI estimates for Agriculture/);
 const stored=Object.fromEntries(out.series.map(s=>[s.id,s]));calls.length=0;
 const again=await FETCHERS.census({fetch,now,status:{...emptyStatus('census'),etags:out.etags!},stored:{...stored,...Object.fromEntries(['11','21','22','23','31','42','44','48','52','53','54','55','56','61','62','71','81','XX'].map(c=>[censusId('use',c),S(censusId('use',c),['2026-10-18'],[1])]))}});
 assert.deepEqual(calls.map(c=>c.tag),['"n1"','"s1"']);assert.deepEqual(again.series,[]);
});

test('Ramp fetcher: one read of the page, every series monthly',async()=>{
 const calls:string[]=[];
 const out=await FETCHERS.ramp({fetch:async url=>{calls.push(url);return new Response(RAMP_HTML);},now:new Date('2026-11-02T15:00:00Z'),status:emptyStatus('ramp'),stored:{}});
 assert.deepEqual(calls,[RAMP.page]);
 assert.ok(out.series.every(s=>s.source==='ramp'&&s.frequency==='monthly'));
 await assert.rejects(()=>FETCHERS.ramp({fetch:async()=>new Response('',{status:403}),now:new Date(),status:emptyStatus('ramp'),stored:{}}),/Ramp returned HTTP 403/);
});
