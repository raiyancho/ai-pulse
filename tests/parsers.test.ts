import test from 'node:test';
import assert from 'node:assert/strict';
import { chunks, mergeMonthly, parseBls, yearWindows } from '../lib/bls';
import { eachLine, parseAggregate, sectorCollector } from '../lib/indeed';
import { calendarQuarter, fiscalLabel, parseConcept, quarterly } from '../lib/sec';
import { parseDailyChart } from '../lib/yahoo';

test('BLS: monthly values oldest first, annual averages skipped, preliminary months kept, refusals thrown',()=>{
 const json={status:'REQUEST_SUCCEEDED',message:['No Data Available for Series X','Unable to get Catalog Data for series Y'],Results:{series:[
  {seriesID:'CES0000000001',data:[
   {year:'2026',period:'M09',value:'159044',footnotes:[{code:'P',text:'preliminary'}]},
   {year:'2026',period:'M08',value:'159015',footnotes:[{code:'P'}]},
   {year:'2025',period:'M13',value:'158000',footnotes:[{}]},
   {year:'2026',period:'M07',value:'158990',footnotes:[null]},
   {year:'2026',period:'M06',value:'-',footnotes:[]},
  ]},
  {seriesID:'LNS14000036',data:[]},
 ]}};
 const {series,messages}=parseBls(json);
 assert.deepEqual(series.CES0000000001,{dates:['2026-07-01','2026-08-01','2026-09-01'],values:[158990,159015,159044],preliminary:['2026-08-01','2026-09-01']});
 assert.equal(series.LNS14000036,undefined);
 assert.deepEqual(messages,['No Data Available for Series X']);
 assert.throws(()=>parseBls({status:'REQUEST_NOT_PROCESSED',message:['Daily threshold for total number of requests allocated has been reached.']}),/Daily threshold/);
});

test('BLS requests: ten-year windows newest first, 25 series a request, fresh months laid over stored ones',()=>{
 assert.deepEqual(yearWindows(2005,2026),[[2017,2026],[2007,2016],[2005,2006]]);
 assert.deepEqual(yearWindows(2017,2026),[[2017,2026]]);
 assert.deepEqual(chunks([1,2,3,4,5],2),[[1,2],[3,4],[5]]);
 assert.deepEqual(mergeMonthly({dates:['2026-07-01','2026-08-01'],values:[1,2]},{dates:['2026-08-01','2026-09-01'],values:[20,30]}),{dates:['2026-07-01','2026-08-01','2026-09-01'],values:[1,20,30]});
 assert.deepEqual(mergeMonthly(undefined,{dates:['2026-09-01'],values:[3]}),{dates:['2026-09-01'],values:[3]});
});

const sectorCsv=['date,jobcountry,indeed_job_postings_index,variable,display_name',
 '2020-02-01,US,100,total postings,Accounting','2020-02-01,US,100,new postings,Software Development',
 '2020-02-02,US,99.5,total postings,Software Development','2020-02-01,US,100,total postings,Software Development',
 '2020-02-01,US,100,total postings,Nursing'].join('\n');
test('Indeed: all postings from the national file and the wanted sectors\' total postings from the sector file',()=>{
 const agg=parseAggregate('date,jobcountry,indeed_job_postings_index_SA,indeed_job_postings_index_NSA,variable\n2020-02-02,US,100.03,100.05,total postings\n2020-02-01,US,100,100,total postings\n2020-02-01,US,100,100,new postings\n');
 assert.deepEqual(agg,{dates:['2020-02-01','2020-02-02'],values:[100,100.03]});
 const c=sectorCollector(['Software Development','Accounting','Legal']);
 sectorCsv.split('\n').forEach(l=>c.line(l));
 assert.deepEqual(c.result(),{'Software Development':{dates:['2020-02-01','2020-02-02'],values:[100,99.5]},Accounting:{dates:['2020-02-01'],values:[100]}});
 assert.throws(()=>parseAggregate('date,value\n2020-02-01,1'),/no longer has the columns/);
});

test('Indeed: a streamed body is split into lines across chunk boundaries',async()=>{
 const bytes=new TextEncoder().encode(sectorCsv+'\n'),parts=[bytes.slice(0,7),bytes.slice(7,61),bytes.slice(61)];
 const body=new ReadableStream<Uint8Array>({start(ctrl){parts.forEach(p=>ctrl.enqueue(p));ctrl.close();}});
 const lines:string[]=[];await eachLine(body,l=>lines.push(l));
 assert.deepEqual(lines,sectorCsv.split('\n'));
});

// A Microsoft-like fiscal year (July–June): a 10-Q's first quarter, then six- and nine-month and full-year figures.
const fact=(start:string,end:string,val:number,form='10-Q',filed='2025-01-29')=>({start,end,val,form,filed,accn:'x',fy:2025,fp:'Q2'});
const concept={tag:'PaymentsToAcquirePropertyPlantAndEquipment',label:'Payments to acquire PP&E',units:{USD:[
 fact('2024-07-01','2024-09-30',14.9,'10-Q','2024-10-30'),
 fact('2024-07-01','2024-12-31',30.7,'10-Q','2025-01-29'),
 fact('2024-07-01','2025-03-31',47.3,'10-Q','2025-04-30'),
 fact('2024-07-01','2025-06-30',64.6,'10-K','2025-07-30'),
 // Repeated as a comparative a year later, restated: the later filing wins.
 fact('2024-07-01','2024-09-30',15.0,'10-Q','2025-10-29'),
 // Not from a 10-Q or 10-K, or not a duration: ignored.
 fact('2024-07-01','2024-12-31',99,'8-K','2025-02-01'),
 {end:'2024-12-31',val:5,form:'10-Q',filed:'2025-01-29'},
]}};
test('SEC: quarters from year-to-date figures (Q4 = year − nine months), latest filing per period',()=>{
 const {label,facts}=parseConcept(concept);
 assert.equal(label,'Payments to acquire PP&E');
 assert.equal(facts.length,4);
 const q=quarterly(facts).map(x=>({end:x.end,value:Math.round(x.value*10)/10,derived:x.derived,start:x.start}));
 assert.deepEqual(q,[
  {end:'2024-09-30',value:15,derived:false,start:'2024-07-01'},
  {end:'2024-12-31',value:15.7,derived:true,start:'2024-10-01'},
  {end:'2025-03-31',value:16.6,derived:true,start:'2025-01-01'},
  {end:'2025-06-30',value:17.3,derived:true,start:'2025-04-01'},
 ]);
});
test('SEC: a quarter filed as such wins over one derived for the same end; a six-month gap derives nothing',()=>{
 const facts=[fact('2025-01-01','2025-03-31',10),fact('2025-01-01','2025-06-30',25),fact('2025-04-01','2025-06-30',14),fact('2025-01-01','2025-12-31',60)];
 const q=quarterly(parseConcept({units:{USD:facts}}).facts);
 assert.deepEqual(q.map(x=>[x.end,x.value,x.derived]),[['2025-03-31',10,false],['2025-06-30',14,false]]);
});
test('SEC: fiscal quarters map to the calendar quarter holding most of them, and to the company\'s own label',()=>{
 assert.equal(calendarQuarter('2025-08-31'),'2025Q3');assert.equal(calendarQuarter('2026-02-28'),'2026Q1');
 assert.equal(calendarQuarter('2025-12-31'),'2025Q4');assert.equal(calendarQuarter('2025-10-01'),'2025Q3');
 assert.equal(fiscalLabel('2025-09-30',6),'FY26 Q1');assert.equal(fiscalLabel('2026-06-30',6),'FY26 Q4');
 assert.equal(fiscalLabel('2025-08-31',5),'FY26 Q1');assert.equal(fiscalLabel('2026-02-28',5),'FY26 Q3');
 assert.equal(fiscalLabel('2025-09-30',12),'Q3 2025');assert.equal(fiscalLabel('2025-12-31',12),'Q4 2025');
});

test('Yahoo: adjusted closes by New York day; a latest bar without a close takes the same-day quote',()=>{
 const t1=Date.UTC(2026,9,23,13,30)/1000,t2=Date.UTC(2026,9,26,13,30)/1000,t3=Date.UTC(2026,9,27,13,30)/1000;
 const json={chart:{result:[{meta:{dataGranularity:'1d',currency:'USD',regularMarketPrice:103,regularMarketTime:t3+23400},timestamp:[t1,t2,t3],
  indicators:{quote:[{close:[100,101.5,null]}],adjclose:[{adjclose:[99,101,null]}]}}]}};
 assert.deepEqual(parseDailyChart(json,'SPY'),{dates:['2026-10-23','2026-10-26','2026-10-27'],values:[99,101,103],currency:'USD'});
 assert.deepEqual(parseDailyChart({chart:{result:null}},'NOPE'),{dates:[],values:[],currency:null});
 assert.throws(()=>parseDailyChart({chart:{result:[{...json.chart.result[0],meta:{dataGranularity:'1wk'}}]}},'SPY'),/1wk/);
});
test('Yahoo: a Tokyo listing\'s sessions are keyed by Tokyo\'s date, not the New York evening they start on',()=>{
 const open=(d:number)=>Date.UTC(2026,9,d,0,0)/1000; // 9:00 in Tokyo, 20:00 the evening before in New York
 const json={chart:{result:[{meta:{dataGranularity:'1d',currency:'JPY',exchangeTimezoneName:'Asia/Tokyo'},timestamp:[open(26),open(27)],
  indicators:{quote:[{close:[30000,30600]}]}}]}};
 assert.deepEqual(parseDailyChart(json,'8035.T'),{dates:['2026-10-26','2026-10-27'],values:[30000,30600],currency:'JPY'});
});
