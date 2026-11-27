import test from 'node:test';
import assert from 'node:assert/strict';
import { BLS_MAX_SERIES } from '../lib/bls';
import { BLS_OTHER, BLS_PRICES, INDUSTRIES, blsSeriesId, type PriceSeries } from '../lib/sources';
import { aheadOfCpi, priceRows } from '../lib/prices';
import type { Series } from '../lib/series';

// AI price pressure: 12-month changes, the change a year before, since ChatGPT, and which rows beat headline CPI. Made-up
// index values.
const months=(from:string,n:number)=>Array.from({length:n},(_,i)=>{const d=new Date(from+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+i);return d.toISOString().slice(0,10);});
const series=(id:string,start:string,values:number[]):Series=>({id:blsSeriesId(id),source:'bls',title:id,unit:'Index',frequency:'monthly',fetchedAt:'2026-10-15T13:00:00Z',dates:months(start,values.length),values} as Series);
const P=(id:string,x:Partial<PriceSeries>={}):PriceSeries=>({id,group:'consumer',title:id,short:id,why:'',...x});
// 37 months from Sep 2023 to Sep 2026: the price index steps up once a year.
const steps=(a:number,b:number,c:number,d:number)=>[...Array(12).fill(a),...Array(12).fill(b),...Array(12).fill(c),d];
const LIST=[P('CUUR0000SA0',{benchmark:true}),P('MEMORY'),P('PHONES'),P('MISSING')];
const SERIES={[blsSeriesId('CUUR0000SA0')]:series('CUUR0000SA0','2023-09-01',steps(100,103,106,110)),
  [blsSeriesId('MEMORY')]:series('MEMORY','2023-09-01',steps(100,100,110,140)),[blsSeriesId('PHONES')]:series('PHONES','2023-09-01',steps(100,95,90,80))};

test('each row: latest month, 12-month change, the same change a year before, and since ChatGPT',()=>{
 const rows=priceRows(SERIES,LIST);
 assert.deepEqual(rows.map(r=>r.id),['CUUR0000SA0','MEMORY','PHONES'],'a series not stored yet is left out');
 const m=rows.find(r=>r.id==='MEMORY')!;
 assert.equal(m.date,'2026-09-01');assert.equal(m.value,140);
 assert.ok(Math.abs(m.ch12!-(140/110-1))<1e-12);
 assert.ok(Math.abs(m.ch12Before!-(110/100-1))<1e-12,'Sep 2025 against Sep 2024');
 assert.equal(m.sinceChatGPT,null,'November 2022 is before this made-up history');
});

test('since ChatGPT needs November 2022 stored; ahead of CPI lists the AI rows rising faster, largest first',()=>{
 const withNov=series('MEMORY','2022-11-01',[100,...Array(46).fill(150)]);
 assert.equal(priceRows({[blsSeriesId('MEMORY')]:withNov},[P('MEMORY')])[0].sinceChatGPT,0.5);
 const rows=priceRows(SERIES,LIST);
 assert.deepEqual(aheadOfCpi(rows).map(r=>r.id),['MEMORY'],'phones fell, the benchmark is not counted');
 assert.deepEqual(aheadOfCpi(rows.filter(r=>r.id!=='CUUR0000SA0')),[],'no headline CPI, no comparison');
});

test('a month with no year-earlier value (October 2025) holds the row on the month before',()=>{
 const s=series('GAP','2024-09-01',[100,100,100,100,100,100,100,100,100,100,100,100,110,120,130,140,150,160,160,160,160,160,160,160,170,180]);
 // Drop October 2025 (the 14th month) the way BLS's data lacks it.
 s.dates.splice(13,1);s.values.splice(13,1);
 const r=priceRows({[blsSeriesId('GAP')]:s},[P('GAP')])[0];
 assert.equal(r.skipped,'2026-10-01');assert.equal(r.date,'2026-09-01');
 assert.ok(Math.abs(r.ch12!-(170/110-1))<1e-12);
 assert.equal(priceRows(SERIES,LIST).every(x=>x.skipped===null),true,'nothing held back without a gap');
});

test('the price series are real BLS IDs and keep every BLS series within three requests',()=>{
 assert.equal(BLS_PRICES.length,12);
 assert.equal(new Set(BLS_PRICES.map(p=>p.id)).size,12);
 for(const p of BLS_PRICES)assert.match(p.id,/^(CUUR0000[A-Z0-9]+|PCU\d{6}[A-Z0-9]*|WPU\d+)$/);
 assert.ok(INDUSTRIES.length+BLS_OTHER.length+BLS_PRICES.length<=3*BLS_MAX_SERIES,'three requests of 25');
 assert.deepEqual(BLS_PRICES.filter(p=>p.benchmark).map(p=>p.id),['CUUR0000SA0','CUUR0000SA0L1E']);
});
