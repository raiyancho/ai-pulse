import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { calendarQuarter, fiscalLabel } from '../lib/sec';
import { MOPS_BACKFILL, filingMonth, mergePage, mopsUrl, parseMops, shiftMonth } from '../lib/twse';
import { acceleratorQuarters, combinedMonth, demandSupply, ntd, taiwanRows } from '../lib/supply';
import { companyCapex } from '../lib/capex';
import { COMPANIES, SUPPLIERS, TAIWAN, revenueSeriesId, secSeriesId, twseSeriesId } from '../lib/sources';
import { emptyStatus, monthsBack, type Series } from '../lib/series';

const now=new Date('2026-10-30T21:00:00Z');
const stub=(answer:(url:string)=>Response|Promise<Response>)=>{const calls:string[]=[];const fetch:Fetch=async url=>{calls.push(url);return answer(url);};return {fetch,calls};};
const mk=(id:string,dates:string[],values:number[],source:Series['source']='sec',frequency:Series['frequency']='quarterly'):Series=>({id,source,title:id,unit:'',frequency,fetchedAt:'x',dates,values});

test('suppliers\' fiscal quarters: own labels, counted in the calendar quarter holding most of them',()=>{
 const sup=(t:string)=>SUPPLIERS.find(s=>s.ticker===t)!.fyEnd;
 assert.deepEqual([fiscalLabel('2026-07-26',sup('NVDA')),calendarQuarter('2026-07-26')],['FY27 Q2','2026Q2'],'Nvidia: May–July');
 assert.deepEqual([fiscalLabel('2026-08-02',sup('AVGO')),calendarQuarter('2026-08-02')],['FY26 Q3','2026Q2'],'Broadcom: May–early August');
 assert.deepEqual([fiscalLabel('2026-09-03',sup('MU')),fiscalLabel('2026-05-28',sup('MU'))],['FY26 Q4','FY26 Q3'],'Micron: year ends around September 1');
 assert.equal(fiscalLabel('2026-07-26',sup('AMAT')),'FY26 Q3');assert.equal(fiscalLabel('2026-09-27',sup('LRCX')),'FY27 Q1');
 assert.equal(fiscalLabel('2026-09-26',sup('INTC')),'Q3 2026');
});

test('SEC revenue: both tags read and merged, the tag with the latest quarter winning where they overlap',async()=>{
 const fact=(start:string,end:string,val:number,form='10-Q',filed='2026-08-27')=>({start,end,val,form,filed});
 const nvda=SUPPLIERS.find(s=>s.ticker==='NVDA')!;
 const {fetch,calls}=stub(url=>{
  if(!url.includes(nvda.cik))return new Response('',{status:404});
  // The older tag stops at April 2026 with a different figure for that quarter; the newer tag's April figure wins.
  if(url.includes('RevenueFromContractWithCustomerExcludingAssessedTax'))return Response.json({units:{USD:[fact('2021-10-31','2022-01-30',7.6e9,'10-K','2022-03-18'),fact('2026-01-26','2026-04-26',80e9,'10-Q','2026-05-28')]}});
  if(url.includes('/Revenues.json'))return Response.json({units:{USD:[fact('2026-01-26','2026-04-26',81e9,'10-Q','2026-05-28'),fact('2026-04-27','2026-07-26',96.2e9)]}});
  return new Response('',{status:404});
 });
 const out=await FETCHERS.sec({fetch,now,status:emptyStatus('sec'),stored:{},secUserAgent:'Test Person test@example.com'});
 const s=out.series.find(x=>x.id===revenueSeriesId('NVDA'))!;
 assert.deepEqual([s.dates,s.values,s.meta?.concept],[['2022-01-30','2026-04-26','2026-07-26'],[7.6e9,81e9,96.2e9],'Revenues']);
 assert.ok(calls.some(u=>u.includes('PaymentsToAcquirePropertyPlantAndEquipment')),'capex is still fetched alongside');
 assert.ok(out.warnings[0].includes('AMD (no revenue facts filed)'));
});

const page=(rows:[string,string,number|null,number|null,number|null][])=>`<html><table>`+rows.map(([code,name,m,l,y])=>
 `<tr align=right><td align=center>${code}</td><td align=left>${name}</td><td nowrap> ${m?.toLocaleString('en-US')??''}</td><td nowrap> ${l?.toLocaleString('en-US')??''}</td><td nowrap> ${y?.toLocaleString('en-US')??''}</td><td nowrap> -0.57</td><Td nowrap> 54.64</td><td nowrap> 3,898,726,974</td></tr>`).join('')+`</table></html>`;
test('MOPS pages: the month\'s page by ROC year, the tracked rows parsed, the month being filed in Taipei time',()=>{
 assert.equal(mopsUrl('2026-09-01'),'https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_115_9_0.html');
 assert.equal(mopsUrl('2025-12-01'),'https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_114_12_0.html');
 assert.equal(mopsUrl('2026-09-01',true),'https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_115_9_1.html');
 assert.equal(mopsUrl('2026-09-01',false,true),'https://mopsov.twse.com.tw/nas/t21/otc/t21sc03_115_9_0.html','TPEx');
 assert.equal(filingMonth(new Date('2026-10-30T21:00:00Z')),'2026-09-01');
 assert.equal(filingMonth(new Date('2026-10-31T17:00:00Z')),'2026-10-01','already November 1 in Taipei');
 assert.equal(shiftMonth('2026-01-01',1),'2025-12-01');assert.equal(shiftMonth('2026-01-01',12),'2025-01-01');
 const rows=parseMops(page([['2330','TSMC',511857399,514805337,330980920],['1101','Cement',1,2,3],['2317','Hon Hai',null,700000000,600000000]]),new Set(['2330','2317']));
 assert.deepEqual(rows['2330'],{code:'2330',name:'TSMC',month:511857399,lastMonth:514805337,yearAgo:330980920});
 assert.equal(rows['2317'].month,null);assert.equal(rows['1101'],undefined);
});
test('MOPS merge: a month\'s own page wins; the month before and the year before fill gaps only',()=>{
 let s=mergePage(undefined,'2026-09-01',{code:'2330',name:'TSMC',month:500,lastMonth:490,yearAgo:330});
 assert.deepEqual(s,{dates:['2025-09-01','2026-08-01','2026-09-01'],values:[330,490,500],direct:['2026-09-01']});
 s=mergePage(s,'2026-10-01',{code:'2330',name:'TSMC',month:520,lastMonth:505,yearAgo:340});
 assert.deepEqual(s.values,[330,340,490,500,520],'September keeps its own page\'s 500, not the revised 505');
 s=mergePage(s,'2026-08-01',{code:'2330',name:'TSMC',month:488,lastMonth:480,yearAgo:320});
 assert.equal(s.values[s.dates.indexOf('2026-08-01')],488,'August\'s own page replaces the filled 490');
});

// A MOPS stand-in: TSMC and Hon Hai on every domestic TWSE page, Alchip on the foreign-company page and Phison on TPEx's,
// valued by month; Quanta never appears.
const value=(month:string)=>Number(month.slice(0,4))*100+Number(month.slice(5,7));
const monthOf=(url:string)=>{const m=url.match(/t21sc03_(\d+)_(\d+)_[01]/)!;return `${Number(m[1])+1911}-${String(m[2]).padStart(2,'0')}-01`;};
const mops=(missing:string[]=[])=>stub(url=>{const m=monthOf(url);if(missing.includes(m))return new Response('',{status:404});
 if(url.endsWith('_1.html'))return new Response(page([['3661','Alchip-KY',value(m)/10,value(shiftMonth(m,1))/10,value(shiftMonth(m,12))/10]]));
 if(url.includes('/otc/'))return new Response(page([['8299','Phison',value(m)/5,value(shiftMonth(m,1))/5,value(shiftMonth(m,12))/5]]));
 return new Response(page([['2330','TSMC',value(m),value(shiftMonth(m,1)),value(shiftMonth(m,12))],['2317','Hon Hai',value(m)*2,null,value(shiftMonth(m,12))*2]]));});
test('Taiwan fetcher: three years the first time, then the month being filed, then nothing until the next month',async()=>{
 const first=mops(),a=await FETCHERS.twse({fetch:first.fetch,now,status:emptyStatus('twse'),stored:{}});
 assert.equal(MOPS_BACKFILL,27);
 assert.equal(first.calls.length,27*3,'the filing month and the 26 before it, each with its foreign-company and TPEx pages');
 assert.equal(first.calls.filter(u=>u.includes('/otc/')&&u.endsWith('_1.html')).length,0,'no tracked company is a foreign-registered TPEx one');
 const tsmc=a.series.find(x=>x.id===twseSeriesId('2330'))!;
 assert.equal(tsmc.dates.length,39);assert.equal(tsmc.dates[0],'2023-07-01');assert.equal(tsmc.dates.at(-1),'2026-09-01');
 assert.deepEqual(tsmc.dates,Array.from({length:39},(_,i)=>shiftMonth('2026-09-01',38-i)),'no month missing');
 assert.equal(tsmc.values.at(-1),value('2026-09-01'));assert.equal(tsmc.frequency,'monthly');
 assert.deepEqual(a.etags,{mopsBackfill:'2026-09-01',mopsCodes:TAIWAN.map(c=>c.code).join(',')});
 assert.equal(a.series.find(x=>x.id===twseSeriesId('3661'))!.dates.length,39,'Alchip, from the foreign-company page');
 assert.equal(a.series.find(x=>x.id===twseSeriesId('8299'))!.values.at(-1),value('2026-09-01')/5,'Phison, from TPEx');
 assert.ok(!a.series.some(x=>x.id===twseSeriesId('2382')),'Quanta never appeared');
 const stored=Object.fromEntries(a.series.map(x=>[x.id,x])),status={...emptyStatus('twse'),etags:a.etags!};
 const again=mops(),b=await FETCHERS.twse({fetch:again.fetch,now,status,stored});
 assert.equal(again.calls.length,0,'every company that files has filed September');assert.deepEqual(b.series,[]);
 const forced=mops();await FETCHERS.twse({fetch:forced.fetch,now,status,stored,force:true});
 assert.equal(forced.calls.length,3);
 // A company added to the list since the backfill: the backfill runs again.
 const added=mops();await FETCHERS.twse({fetch:added.fetch,now,status:{...status,etags:{...status.etags,mopsCodes:'2330,2317'}},stored});
 assert.equal(added.calls.length,27*3);
 // November 2 in Taipei: October is due, but MOPS has no page for it yet.
 const nov=new Date('2026-11-02T01:00:00Z'),early=mops(['2026-10-01']),c=await FETCHERS.twse({fetch:early.fetch,now:nov,status,stored});
 assert.equal(early.calls.length,3);assert.match(c.warnings.at(-1)!,/MOPS has no page yet for 2026-10/);
});

test('demand vs supply: capex and accelerator revenue by calendar quarter, counted when every company has reported',()=>{
 const series:Record<string,Series>={};
 for(const c of COMPANIES)series[secSeriesId(c.ticker)]=mk(secSeriesId(c.ticker),['2026-03-31','2026-06-30'],[20e9,24e9]);
 series[secSeriesId('ORCL')]=mk(secSeriesId('ORCL'),['2026-02-28','2026-05-31','2026-08-31'],[10e9,12e9,28e9]);
 series[revenueSeriesId('NVDA')]=mk(revenueSeriesId('NVDA'),['2026-04-26','2026-07-26'],[81e9,96e9]);
 series[revenueSeriesId('AMD')]=mk(revenueSeriesId('AMD'),['2026-03-28','2026-06-27'],[10e9,11e9]);
 series[revenueSeriesId('AVGO')]=mk(revenueSeriesId('AVGO'),['2026-05-03','2026-08-02'],[25e9,29e9]);
 const rows=demandSupply(series),q2=rows.find(r=>r.quarter==='2026Q2')!;
 assert.deepEqual([q2.capex,q2.accelerators],[4*24e9+12e9,96e9+11e9+29e9]);
 assert.equal(q2.ratio,(96e9+11e9+29e9)/(4*24e9+12e9));
 assert.equal(rows.find(r=>r.quarter==='2026Q3')!.capex,null,'only Oracle has reported Q3');
 assert.deepEqual(acceleratorQuarters(series).map(r=>[r.quarter,r.complete]),[['2026Q1',true],['2026Q2',true]]);
 const nv=companyCapex(series,SUPPLIERS.filter(s=>s.ticker==='NVDA'),revenueSeriesId)[0];
 assert.deepEqual([nv.fiscal,nv.value,nv.qoq],['FY27 Q2',96e9,96/81-1]);
});

test('Taiwan rows: month on month, year on year, year to date and the latest three months against a year earlier',()=>{
 const months=Array.from({length:24},(_,i)=>shiftMonth('2026-09-01',23-i)),vals=months.map((_,i)=>100+i);
 const series={[twseSeriesId('2330')]:mk(twseSeriesId('2330'),months,vals,'twse','monthly'),[twseSeriesId('2317')]:mk(twseSeriesId('2317'),months.slice(0,-1),vals.slice(0,-1).map(v=>v*2),'twse','monthly')};
 const [t]=taiwanRows(series,TAIWAN.filter(c=>c.code==='2330'));
 assert.deepEqual([t.month,t.value,t.mom,t.yoy],['2026-09-01',123,123/122-1,123/111-1]);
 const ytd=(9*(115+123)/2)/(9*(103+111)/2)-1,three=(121+122+123)/(109+110+111)-1;
 assert.ok(Math.abs(t.ytd!-ytd)<1e-12);assert.ok(Math.abs(t.threeMonth!-three)<1e-12);
 // Combined: the latest month both have filed (Hon Hai is a month behind).
 assert.deepEqual(combinedMonth(series,['2330','2317']),{month:'2026-08-01',value:122+122*2,yoy:(122+244)/(110+220)-1});
 assert.equal(combinedMonth(series,['2330','2382']),null);
 assert.equal(ntd(511857399),'NT$511.9B');assert.equal(ntd(41234567),'NT$41.23B');assert.equal(ntd(2037412345),'NT$2,037.4B');
 assert.equal(monthsBack('2026-01-01',12),'2025-01-01');
});
