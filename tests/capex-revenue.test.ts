import test from 'node:test';
import assert from 'node:assert/strict';
import { OCF_CONCEPT, capexRevenue, fundingChart, fundingRows, fundingTotal, latestRatio, ocfSeriesId, span } from '../lib/capex-revenue';
import { quarterBack } from '../lib/capex';
import { cloudSeriesId, quarterEnd } from '../lib/cloud';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { COMPANIES, secSeriesId } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

const mk=(id:string,dates:string[],values:number[]):Series=>({id,source:'sec',title:id,unit:'USD',frequency:'quarterly',fetchedAt:'2026-11-01T13:00:00Z',dates,values});
// 2023Q1 … 2026Q3 at calendar quarter ends; Oracle's quarters end in August, November, February and May, from August 2024.
const ends=Array.from({length:15},(_,i)=>quarterEnd(quarterBack('2026Q3',14-i)));
const oracleEnds=['2024-08-31','2024-11-30','2025-02-28','2025-05-31','2025-08-31','2025-11-30','2026-02-28','2026-05-31','2026-08-31'];
const base:Record<string,Series>=Object.fromEntries([
 mk(secSeriesId('AMZN'),ends,ends.map((_,i)=>10+i)),mk(cloudSeriesId('aws','revenue'),ends,ends.map((_,i)=>20+i)),
 mk(secSeriesId('MSFT'),ends,ends.map((_,i)=>5+i)),mk(cloudSeriesId('microsoft-cloud','revenue'),ends,ends.map(()=>30)),
 mk(secSeriesId('ORCL'),oracleEnds,oracleEnds.map(()=>2)),mk(cloudSeriesId('oracle-cloud','revenue'),oracleEnds,oracleEnds.map((_,j)=>5+j)),
 mk(secSeriesId('META'),ends,ends.map(()=>7)),
].map(s=>[s.id,s]));
const at=(rows:ReturnType<typeof capexRevenue>,q:string)=>rows.find(r=>r.quarter===q)!;
const without=(s:Series,date:string):Series=>{const i=s.dates.indexOf(date);return {...s,dates:s.dates.filter((_,k)=>k!==i),values:s.values.filter((_,k)=>k!==i)};};

test('fiscal quarters line up with calendar quarters: Oracle\'s August quarter adds to Amazon\'s September one',()=>{
 const rows=capexRevenue(base,['AMZN','ORCL']);
 assert.equal(rows[0].quarter,'2023Q1','from the first quarter any cloud has');
 assert.deepEqual([at(rows,'2024Q3').capex,at(rows,'2024Q3').cloud,at(rows,'2024Q3').reported],[16+2,26+5,2],'June–August 2024 is Q3');
 assert.equal(at(rows,'2024Q4').cloud,27+6,'September–November is Q4');
 assert.equal(at(rows,'2025Q1').cloud,28+7,'December–February is Q1, not Q4');
 assert.equal(at(rows,'2025Q2').cloud,29+8,'March–May is Q2');
 assert.deepEqual([at(rows,'2024Q2').capex,at(rows,'2024Q2').cloud,at(rows,'2024Q2').reported,at(rows,'2024Q2').of],[null,null,1,2],'before Oracle\'s line starts');
 // Microsoft's and Oracle's own labels for the same calendar quarter.
 const s={...base,[ocfSeriesId('MSFT')]:mk(ocfSeriesId('MSFT'),ends,ends.map(()=>20)),[ocfSeriesId('ORCL')]:mk(ocfSeriesId('ORCL'),oracleEnds,oracleEnds.map(()=>3))};
 const f=fundingRows(s);
 assert.deepEqual(f.map(r=>[r.company.ticker,r.fiscal,r.latest.quarter,r.latest.end]),[['MSFT','FY27 Q1','2026Q3','2026-09-30'],['ORCL','FY27 Q1','2026Q3','2026-08-31']]);
});

test('trailing four quarters: complete quarters only, the ratio, and the year-on-year change in dollars',()=>{
 const big=capexRevenue(base,['AMZN','MSFT']);
 assert.equal(at(big,'2023Q3').capexTtm,null,'needs four quarters');
 assert.deepEqual([at(big,'2023Q4').capexTtm,at(big,'2023Q4').cloudTtm],[(10+11+12+13)+(5+6+7+8),(20+21+22+23)+120]);
 assert.ok(Math.abs(at(big,'2023Q4').ratio!-72/206)<1e-12);
 assert.deepEqual([at(big,'2026Q3').capexTtm,at(big,'2026Q3').cloudTtm],[90+70,130+120]);
 assert.deepEqual([at(big,'2024Q1').capexChange,at(big,'2024Q1').cloudChange,at(big,'2024Q1').perDollar],[(14+9)-(10+5),(24+30)-(20+30),2]);
 assert.equal(at(big,'2023Q4').capexChange,null,'no quarter a year earlier');
 // Oracle's line starts in Q3 2024, so the wider scope's first trailing figure is Q2 2025.
 const four=capexRevenue(base,['AMZN','MSFT','ORCL']);
 assert.equal(at(four,'2025Q1').capexTtm,null);
 assert.deepEqual([at(four,'2025Q2').capexTtm,at(four,'2025Q2').cloudTtm],[70+50+8,110+120+26]);
 // Meta's capex counts with no cloud against it.
 const five=capexRevenue(base,['AMZN','MSFT','ORCL','META']);
 assert.deepEqual([at(five,'2025Q2').capexTtm,at(five,'2025Q2').cloudTtm,at(five,'2025Q2').reported],[128+28,256,4]);
 const l=latestRatio(five)!;
 assert.deepEqual([l.now.quarter,l.then?.quarter,l.now.capexTtm,l.then?.capexTtm,l.now.cloudTtm,l.then?.cloudTtm],['2026Q3','2025Q3',196,164,296,264]);
 assert.ok(Math.abs(l.capexGrowth!-(196/164-1))<1e-12);
 // Cloud revenue that did not grow gives no capex per added dollar.
 const flat=capexRevenue({...base,[cloudSeriesId('aws','revenue')]:mk(cloudSeriesId('aws','revenue'),ends,ends.map(()=>20))},['AMZN','MSFT']);
 assert.deepEqual([at(flat,'2024Q1').cloudChange,at(flat,'2024Q1').perDollar],[0,null]);
});

test('missing quarters: a gap stays a gap, and a quarter in progress counts once every company has reported',()=>{
 const gapped={...base,[secSeriesId('MSFT')]:without(base[secSeriesId('MSFT')],'2025-06-30')};
 const rows=capexRevenue(gapped,['AMZN','MSFT']);
 assert.deepEqual([at(rows,'2025Q2').capex,at(rows,'2025Q2').cloud,at(rows,'2025Q2').reported],[null,(20+9)+30,1]);
 assert.deepEqual(['2025Q2','2025Q3','2025Q4','2026Q1','2026Q2'].map(q=>at(rows,q).capexTtm==null),[true,true,true,true,false]);
 assert.deepEqual(['2025Q2','2026Q2','2026Q3'].map(q=>at(rows,q).capexChange==null),[true,true,false]);
 const kept=span(rows,r=>r.ratio!=null);
 assert.deepEqual([kept[0].quarter,kept.at(-1)!.quarter,kept.length],['2023Q4','2026Q3',12],'the gap is kept, not closed up');
 assert.equal(kept.filter(r=>r.ratio==null).length,4);
 // A missing cloud quarter counts the company as not reported, even with its capex in.
 const noAws=capexRevenue({...base,[cloudSeriesId('aws','revenue')]:without(base[cloudSeriesId('aws','revenue')],'2024-03-31')},['AMZN','MSFT']);
 assert.deepEqual([at(noAws,'2024Q1').capex,at(noAws,'2024Q1').cloud,at(noAws,'2024Q1').reported],[14+9,null,1]);
 // Amazon has reported Q4 2026, Microsoft not yet.
 const early={...base,[secSeriesId('AMZN')]:mk(secSeriesId('AMZN'),[...ends,'2026-12-31'],[...ends.map((_,i)=>10+i),25]),[cloudSeriesId('aws','revenue')]:mk(cloudSeriesId('aws','revenue'),[...ends,'2026-12-31'],[...ends.map((_,i)=>20+i),35])};
 const now=capexRevenue(early,['AMZN','MSFT']);
 assert.deepEqual([now.at(-1)!.quarter,now.at(-1)!.reported,now.at(-1)!.capex,now.at(-1)!.capexTtm],['2026Q4',1,null,null]);
 assert.equal(latestRatio(now)!.now.quarter,'2026Q3');
 assert.deepEqual(capexRevenue({},['AMZN']),[],'nothing stored');
});

test('funding strain: capex as a share of operating cash flow and free cash flow after capex, per company and together',()=>{
 const s={...base,[ocfSeriesId('MSFT')]:mk(ocfSeriesId('MSFT'),ends.slice(-8),ends.slice(-8).map(()=>20)),
  [ocfSeriesId('ORCL')]:mk(ocfSeriesId('ORCL'),oracleEnds,oracleEnds.map(()=>3)),[ocfSeriesId('META')]:mk(ocfSeriesId('META'),ends,ends.map(()=>-1))};
 const rows=fundingRows(s),get=(t:string)=>rows.find(r=>r.company.ticker===t)!;
 assert.deepEqual(rows.map(r=>r.company.ticker),['MSFT','META','ORCL'],'Amazon has no operating cash flow stored');
 assert.deepEqual([get('MSFT').latest.ocf,get('MSFT').latest.capex,get('MSFT').latest.share,get('MSFT').latest.fcf],[80,70,70/80,10]);
 assert.deepEqual([get('MSFT').yearAgo?.quarter,get('MSFT').yearAgo?.capex,get('MSFT').yearAgo?.fcf],['2025Q3',54,26]);
 assert.deepEqual([get('ORCL').latest.share,get('ORCL').latest.fcf],[8/12,4]);
 assert.deepEqual([get('META').latest.share,get('META').latest.fcf],[null,-4-28],'no share of a negative cash flow');
 const msftOrcl=COMPANIES.filter(c=>c.ticker==='MSFT'||c.ticker==='ORCL'),t=fundingTotal(s,msftOrcl)!;
 assert.deepEqual([t.now.quarter,t.now.ocf,t.now.capex,t.now.fcf],['2026Q3',92,78,14]);
 assert.deepEqual([t.then?.quarter,t.then?.ocf,t.then?.capex,t.then?.fcf],['2025Q3',92,62,30]);
 assert.equal(fundingTotal(s),null,'Amazon\'s cash flow is missing, so there is no total for all five');
 const chart=fundingChart(s,msftOrcl),q3=chart.find(r=>r.quarter==='2026Q3')!;
 assert.deepEqual([q3.MSFT,Math.round(Number(q3.ORCL)*1e6)/1e6],[87.5,66.666667]);
 assert.equal(chart[0].quarter,'2025Q2','Oracle\'s first four quarters end in Q2 2025; Microsoft\'s cash flow starts in Q4 2024');
});

test('SEC: operating cash flow is read beside the capex, and a company without it is a warning',async()=>{
 const facts={units:{USD:[{start:'2025-07-01',end:'2025-09-30',val:45e9,form:'10-Q',filed:'2025-10-29'},{start:'2025-01-01',end:'2025-03-31',val:40e9,form:'10-Q',filed:'2025-04-30'}]}};
 const msft=COMPANIES.find(c=>c.ticker==='MSFT')!;
 const fetch:Fetch=async url=>url.includes(msft.cik)&&(url.includes('PaymentsToAcquirePropertyPlantAndEquipment')||url.includes(OCF_CONCEPT))?Response.json(facts):new Response('not found',{status:404});
 const out=await FETCHERS.sec({fetch,now:new Date('2026-11-01T14:00:00Z'),status:emptyStatus('sec'),stored:{},secUserAgent:'Test Person test@example.com'});
 const ocf=out.series.find(x=>x.id===ocfSeriesId('MSFT'))!;
 assert.deepEqual([ocf.title,ocf.meta?.concept,ocf.dates,ocf.values],['Microsoft operating cash flow',OCF_CONCEPT,['2025-03-31','2025-09-30'],[40e9,45e9]]);
 assert.match(out.warnings[0],/GOOGL operating cash flow \(no operating cash flow facts filed\)/);
});
