import test from 'node:test';
import assert from 'node:assert/strict';
import { relativeStrength, returnSince, sinceListing, spreadReturn, windowReturn } from '../lib/markets';
import { LAYERS, MARKET_SYMBOLS, SPREADS, backfillDue, symbolsToFetch, unfetchedSymbols } from '../lib/etfs';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { ETFS, yahooSeriesId } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

const mk=(symbol:string,dates:string[],values:number[],fetchedAt='2026-10-26T21:00:00Z'):Series=>({id:yahooSeriesId(symbol),source:'yahoo',title:symbol,unit:'USD',frequency:'daily',fetchedAt,dates,values});
const D=['2021-10-20','2025-10-27','2026-09-25','2026-10-23','2026-10-26','2026-10-27'];
const spy=mk('SPY',D,[50,100,110,112,111,115]),rsp=mk('RSP',D,[40,80,84,86,85,86]);

test('ETF list: three layers, all 11 sectors, the AI four kept, each symbol once; every spread uses listed funds',()=>{
 assert.deepEqual(LAYERS.map(l=>l.id),['A','B','C']);
 assert.equal(LAYERS[1].etfs.length,11);
 assert.equal(new Set(MARKET_SYMBOLS).size,MARKET_SYMBOLS.length);
 assert.ok(ETFS.every(e=>MARKET_SYMBOLS.includes(e.symbol)));
 assert.equal(MARKET_SYMBOLS.length,29,'SPY, FAI, SMH and IGV appear in the layers too');
 assert.ok(SPREADS.every(s=>MARKET_SYMBOLS.includes(s.a)&&MARKET_SYMBOLS.includes(s.b)));
 assert.ok(LAYERS.every(l=>l.etfs.every(e=>e.note)));
});

test('spreads: the return difference by period is a\'s return minus b\'s, blank when either fund is too young',()=>{
 assert.equal(spreadReturn(rsp,spy,'1Y'),(86/80-1)-(115/100-1));
 assert.equal(spreadReturn(rsp,spy,'1D'),(86/85-1)-(115/111-1));
 const young=mk('FAI',['2026-01-02','2026-10-26','2026-10-27'],[50,60,63]);
 assert.equal(spreadReturn(young,spy,'1Y'),null);
 assert.equal(spreadReturn(undefined,spy,'1M'),null);
});

test('relative strength: a ÷ b rebased to 100 at the window start; its end − 100 is the relative return',()=>{
 const rows=relativeStrength([{key:'RSP/SPY',a:rsp,b:spy}],'1Y');
 assert.deepEqual(rows.map(r=>r.date),D.slice(1));
 assert.equal(rows[0]['RSP/SPY'],100);
 const end=rows.at(-1)!['RSP/SPY'] as number;
 assert.ok(Math.abs(end-(86/115)/(80/100)*100)<1e-9);
 assert.ok(Math.abs(end/100-(1+windowReturn(rsp,'1Y')!)/(1+windowReturn(spy,'1Y')!))<1e-12);
 // A younger fund starts at 100 on the first day both have a close; days only one fund traded are skipped.
 const young=mk('XSD',['2026-09-25','2026-10-26','2026-10-27'],[20,22,23]);
 const rows2=relativeStrength([{key:'XSD/SPY',a:young,b:spy},{key:'RSP/SPY',a:rsp,b:spy}],'1Y');
 assert.equal(rows2.find(r=>r.date==='2026-09-25')!['XSD/SPY'],100);
 assert.equal(rows2.find(r=>r.date==='2026-10-23')!['XSD/SPY'],undefined);
 assert.ok(Math.abs((rows2.at(-1)!['XSD/SPY'] as number)-(23/115)/(20/110)*100)<1e-9);
});

test('since listing: only for funds younger than five years, from the first close; SPY over the same span to compare',()=>{
 assert.equal(sinceListing(spy),null,'five years of closes: the 5Y column says it');
 const fai=mk('FAI',['2024-11-20','2025-10-27','2026-10-27'],[20,25,30]);
 assert.deepEqual(sinceListing(fai),{date:'2024-11-20',value:30/20-1});
 assert.equal(returnSince(spy,'2024-11-20'),115/50-1,'the close on or before the listing day');
 assert.equal(returnSince(spy,'2020-01-01'),null);
 assert.equal(sinceListing(undefined),null);
});

// Monday Oct 26's close (16:30 ET check) is the latest release at 10:00 ET on Tuesday.
const now=new Date('2026-10-27T14:00:00Z');
const storedAll=(fetchedAt:string)=>Object.fromEntries(MARKET_SYMBOLS.map(s=>[yahooSeriesId(s),mk(s,D,[1,1,1,1,1,1],fetchedAt)]));
test('which symbols a refresh fetches: unstored or stored before the latest close; all when forced',()=>{
 const fresh=storedAll('2026-10-26T21:00:00Z');delete fresh[yahooSeriesId('XSD')];
 assert.deepEqual(symbolsToFetch(fresh,now),['XSD']);
 assert.deepEqual(symbolsToFetch(fresh,now,true),MARKET_SYMBOLS);
 assert.deepEqual(symbolsToFetch(storedAll('2026-10-26T19:00:00Z'),now),MARKET_SYMBOLS,'fetched before Monday\'s close');
 assert.deepEqual(unfetchedSymbols(fresh),['XSD']);
});

test('new symbols make Yahoo due on the next page load, retried at most hourly',()=>{
 const fresh=storedAll('2026-10-26T21:00:00Z');
 assert.equal(backfillDue(null,fresh,now),false,'nothing missing');
 delete fresh[yahooSeriesId('DTCR')];
 assert.equal(backfillDue(null,fresh,now),true);
 assert.equal(backfillDue({attemptedAt:'2026-10-27T13:30:00Z'},fresh,now),false,'tried half an hour ago');
 assert.equal(backfillDue({attemptedAt:'2026-10-27T12:30:00Z'},fresh,now),true);
});

test('Yahoo fetcher: a page load after adding symbols fetches just those; a failed backfill is a warning',async()=>{
 const t=Date.UTC(2026,9,27,13,30)/1000,chart={chart:{result:[{meta:{dataGranularity:'1d'},timestamp:[t],indicators:{quote:[{close:[2]}]}}]}};
 const stored=storedAll('2026-10-26T21:00:00Z');delete stored[yahooSeriesId('GRID')];delete stored[yahooSeriesId('XSW')];
 const urls:string[]=[];
 const fetch:Fetch=async url=>{urls.push(url);return url.includes('/XSW?')?new Response('',{status:404}):Response.json(chart);};
 const out=await FETCHERS.yahoo({fetch,now,status:emptyStatus('yahoo'),stored});
 assert.equal(urls.length,2);
 assert.deepEqual(out.series.map(s=>[s.id,s.title]),[['yahoo:GRID','First Trust NASDAQ Clean Edge Smart Grid Infrastructure Index Fund']]);
 assert.match(out.warnings[0],/XSW \(HTTP 404\)/);
 const none=await FETCHERS.yahoo({fetch:async()=>new Response('',{status:500}),now,status:emptyStatus('yahoo'),stored});
 assert.equal(none.series.length,0,'the stored funds are untouched, so the source has not failed');
 urls.length=0;
 await FETCHERS.yahoo({fetch,now,status:emptyStatus('yahoo'),stored,force:true});
 assert.equal(urls.length,MARKET_SYMBOLS.length,'Refresh data fetches every fund');
});
