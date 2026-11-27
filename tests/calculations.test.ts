import test from 'node:test';
import assert from 'node:assert/strict';
import { CHATGPT, chartRows, employmentRows, sumSeries, withCombined } from '../lib/employment';
import { capexQuarters, companyCapex, latestComplete, quarterBack } from '../lib/capex';
import { rebased, windowReturn, windowStart } from '../lib/markets';
import { postingsRow, weeklyRows } from '../lib/postings';
import { jobs, pp, signed, usdB } from '../lib/format';
import { monthsBack, sameDayMonthsBack, valueOnOrBefore, type Series } from '../lib/series';
import type { Company, Industry } from '../lib/sources';

const mk=(id:string,dates:string[],values:number[],source:Series['source']='bls',frequency:Series['frequency']='monthly'):Series=>({id,source,title:id,unit:'',frequency,fetchedAt:'2026-10-27T13:00:00Z',dates,values});
const months=(from:string,n:number)=>Array.from({length:n},(_,i)=>monthsBack(from,-i));

test('date helpers: months back, same day months back (clamped), latest value on or before a day',()=>{
 assert.equal(monthsBack('2026-01-01',1),'2025-12-01');assert.equal(monthsBack('2026-09-01',12),'2025-09-01');
 assert.equal(sameDayMonthsBack('2026-03-31',1),'2026-02-28');assert.equal(sameDayMonthsBack('2026-10-27',12),'2025-10-27');
 const s=mk('x',['2026-10-23','2026-10-26','2026-10-27'],[1,2,3],'yahoo','daily');
 assert.deepEqual(valueOnOrBefore(s,'2026-10-25'),{date:'2026-10-23',value:1});
 assert.equal(valueOnOrBefore(s,'2026-10-01'),null);
});

// Two supersectors that make up a 100-job total, and one finer industry inside the first.
const dates=months('2021-09-01',61);// Sep 2021 … Sep 2026
const total=mk('bls:T',dates,dates.map((_,i)=>100+i*0.5));
const a=mk('bls:A',dates,dates.map((_,i)=>60+i*0.5)),b=mk('bls:B',dates,dates.map(()=>40)),fine=mk('bls:F',dates.slice(0,-1),dates.slice(0,-1).map((_,i)=>10-i*0.1));
const industries:Industry[]=[{id:'T',title:'Total',short:'Total',group:'total'},{id:'A',title:'A',short:'A',group:'supersector'},{id:'B',title:'B',short:'B',group:'supersector'},{id:'F',title:'F',short:'F',group:'ai',parent:'A'},{id:'Z',title:'Missing',short:'Z',group:'ai'}];
const series={'bls:T':total,'bls:A':a,'bls:B':b,'bls:F':fine};
test('employment rows: level, 1- and 12-month changes, share and contributions that add up to total growth',async t=>{
 // employmentRows reads total nonfarm by its BLS id; point the fixture's total at it.
 const {TOTAL_NONFARM}=await import('../lib/sources');
 const rows=employmentRows({...series,[`bls:${TOTAL_NONFARM}`]:total},industries);
 assert.deepEqual(rows.map(r=>r.id),['T','A','B','F']);
 const rA=rows.find(r=>r.id==='A')!,rB=rows.find(r=>r.id==='B')!,rT=rows.find(r=>r.id==='T')!,rF=rows.find(r=>r.id==='F')!;
 assert.equal(rA.level,90);assert.equal(rA.ch1,0.5);assert.equal(rA.ch12,6);
 assert.ok(Math.abs(rA.share!-90/130)<1e-12);
 assert.ok(Math.abs(rA.contrib12!+rB.contrib12!-rT.pct12!)<1e-12,'supersector contributions sum to total growth');
 assert.equal(rB.ch12,0);
 // A finer industry a month behind reports at its own latest month.
 assert.equal(rF.date,'2026-08-01');
 const then=dates.indexOf(CHATGPT);assert.ok(Math.abs(rF.sinceChatGPT!-((10-(dates.length-2)*0.1)/(10-then*0.1)-1))<1e-12);
 await t.test('sums and chart rows',()=>{
  const sum=sumSeries([a,fine],'core','Core')!;
  assert.equal(sum.dates.length,60);assert.equal(sum.values[0],70);
  const idx=chartRows([a],'2026-08-01','index');
  assert.deepEqual(idx.map(r=>r['bls:A']),[100,90/89.5*100]);
  const yoy=chartRows([b],'2026-09-01','yoy');assert.deepEqual(yoy,[{date:'2026-09-01','bls:B':0}]);
  assert.deepEqual(chartRows([b],'2021-09-01','yoy').length,49,'no 12-month change before a year of data');
 });
});

const companies:Company[]=[{ticker:'AAA',name:'A Co',cik:'1',fyEnd:12,color:'#000'},{ticker:'ORC',name:'Oracle-like',cik:'2',fyEnd:5,color:'#111'}];
// AAA: calendar quarters 2024Q1–2026Q2. ORC: fiscal quarters ending Feb–Nov (calendar Q1–Q4), one quarter ahead of AAA at the end.
const aaa=mk('sec:AAA',['2024-03-31','2024-06-30','2024-09-30','2024-12-31','2025-03-31','2025-06-30','2025-09-30','2025-12-31','2026-03-31','2026-06-30'],[7,8,9,10,11,12,13,14,15,16],'sec','quarterly');
const orc=mk('sec:ORC',['2024-02-29','2024-05-31','2024-08-31','2024-11-30','2025-02-28','2025-05-31','2025-08-31','2025-11-30','2026-02-28','2026-05-31','2026-08-31'],[.25,.5,.75,1,2,3,4,5,6,7,8],'sec','quarterly');
test('capex: calendar quarters, partial quarters flagged, like-for-like growth, trailing four quarters',()=>{
 assert.equal(quarterBack('2025Q1',1),'2024Q4');assert.equal(quarterBack('2025Q1',4),'2024Q1');assert.equal(quarterBack('2025Q4',3),'2025Q1');
 const rows=capexQuarters({'sec:AAA':aaa,'sec:ORC':orc},companies),q=(k:string)=>rows.find(r=>r.quarter===k)!;
 assert.equal(rows[0].quarter,'2024Q1');assert.equal(rows.at(-1)!.quarter,'2026Q3');assert.equal(rows.length,11);
 assert.equal(q('2026Q3').complete,false);assert.equal(q('2026Q3').reported,1);assert.equal(q('2026Q3').total,8);
 // Like for like: only ORC is in both 2026Q3 and 2025Q3.
 assert.equal(q('2026Q3').yoy,8/4-1);
 assert.equal(q('2025Q4').yoy,(14+5)/(10+1)-1);
 assert.equal(q('2025Q3').ttm,(11+2)+(12+3)+(13+4)+(10+1));
 assert.equal(q('2026Q2').ttm,(14+5)+(15+6)+(16+7)+(13+4));
 assert.equal(q('2025Q2').ttm,(9+.75)+(10+1)+(11+2)+(12+3));
 assert.equal(q('2026Q2').ttmYoy,80/48.75-1);
 assert.equal(q('2024Q3').ttm,null,'no trailing total before four complete quarters');
 assert.equal(q('2026Q3').ttm,null,'a partial quarter has no trailing total');
 assert.equal(latestComplete(rows)!.quarter,'2026Q2');
 const byCo=companyCapex({'sec:AAA':aaa,'sec:ORC':orc},companies);
 assert.deepEqual(byCo.map(c=>[c.ticker,c.quarter,c.fiscal,c.value]),[['AAA','2026Q2','Q2 2026',16],['ORC','2026Q3','FY27 Q1',8]]);
 assert.equal(byCo[0].yoy,16/12-1);assert.equal(byCo[0].ttm,13+14+15+16);assert.equal(byCo[0].ttmYoy,(13+14+15+16)/(9+10+11+12)-1);
});

const spy=mk('yahoo:SPY',['2024-12-31','2025-10-27','2026-09-25','2026-10-23','2026-10-26','2026-10-27'],[100,110,120,125,124,126],'yahoo','daily');
const young=mk('yahoo:FAI',['2026-01-02','2026-10-26','2026-10-27'],[50,60,63],'yahoo','daily');
test('markets: window starts, returns (blank when the fund is younger), and lines rebased to 100',()=>{
 assert.equal(windowStart(spy,'1D'),'2026-10-26');assert.equal(windowStart(spy,'YTD'),'2025-12-31');assert.equal(windowStart(spy,'1M'),'2026-09-27');
 assert.equal(windowReturn(spy,'1D'),126/124-1);
 assert.equal(windowReturn(spy,'YTD'),126/110-1,'YTD starts from the last close of the prior year');
 assert.equal(windowReturn(spy,'1Y'),126/110-1);
 assert.equal(windowReturn(young,'1Y'),null);
 assert.equal(windowReturn(undefined,'1Y'),null);
 const rows=rebased([spy,young],'YTD');
 assert.deepEqual(rows[0],{date:'2025-10-27','yahoo:SPY':100});
 assert.deepEqual(rows.find(r=>r.date==='2026-01-02'),{date:'2026-01-02','yahoo:FAI':100});
 assert.equal(rows.at(-1)!['yahoo:FAI'],63/50*100);
});

test('postings: index relative to all postings, 3- and 12-month changes, weekly chart points',()=>{
 const d=['2025-10-16','2026-07-17','2026-10-16'],tot=mk('indeed:total',d,[100,102,104],'indeed','daily'),sw=mk('indeed:software-development',d,[70,75,78],'indeed','daily');
 const r=postingsRow(sw,tot)!;
 assert.equal(r.relative,78/104);assert.equal(r.ch12,78/70-1);assert.equal(r.ch3,78/75-1);assert.equal(r.relativeYearAgo,70/100);
 const days=mk('x',['2026-10-15','2026-10-16','2026-10-17','2026-10-19'],[1,2,3,4],'indeed','daily');
 assert.deepEqual(weeklyRows([days],'2026-10-01'),[{date:'2026-10-16',x:2},{date:'2026-10-19',x:4}]);
});

test('formats: jobs in k and M, signed changes without a sign on zero, billions, percentage points',()=>{
 assert.equal(jobs(159044),'159.0M');assert.equal(jobs(2355.4),'2.36M');assert.equal(jobs(453.8),'454k');assert.equal(jobs(29,true),'+29k');
 assert.equal(jobs(-4.36,true),'−4.4k');assert.equal(jobs(-0.02,true),'0.0k');assert.equal(jobs(null),'—');
 assert.equal(pp(-0.004,2),'0.00 pp');assert.equal(pp(0.7),'+0.7 pp');assert.equal(signed(-0.0123),'−1.2%');
 assert.equal(usdB(112_400_000_000),'$112.4B');
});

test('all education adds private schools and colleges to state and local government education, month by month',()=>{
 const m=['2026-07-01','2026-08-01','2026-09-01'];
 const series={'bls:CES6561000001':mk('bls:CES6561000001',m,[4000,4010,4046.4]),'bls:CES9092161101':mk('bls:CES9092161101',m,[2600,2601,2601.8]),
  'bls:CES9093161101':mk('bls:CES9093161101',m.slice(1),[8200,8204.9])};
 const out=withCombined(series),edu=out['bls:EDU_ALL'];
 assert.deepEqual(edu.dates,['2026-08-01','2026-09-01'],'only months every part has');
 assert.ok(Math.abs(edu.values[1]-14853.1)<1e-9);assert.equal(edu.id,'bls:EDU_ALL');
 assert.equal(withCombined({'bls:CES6561000001':series['bls:CES6561000001']})['bls:EDU_ALL'],undefined,'not shown until every part is stored');
});
