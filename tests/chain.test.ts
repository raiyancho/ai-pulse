import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { CHAIN_PRICES, CHAIN_SYMBOLS, SEGMENTS, STAGES, chainSeriesId, chainView } from '../lib/chain';
import { symbolsToFetch, unfetchedSymbols } from '../lib/etfs';
import { backfillFor } from '../lib/view';
import { SUPPLIERS, TAIWAN, revenueSeriesId, twseSeriesId } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

const now=new Date('2026-10-30T21:00:00Z');
const stub=(answer:(url:string)=>Response|Promise<Response>)=>{const calls:string[]=[];const fetch:Fetch=async url=>{calls.push(url);return answer(url);};return {fetch,calls};};
const daily=(symbol:string,pairs:[string,number][],currency='USD'):Series=>({id:chainSeriesId(symbol),source:'chain',title:symbol,unit:'',frequency:'daily',fetchedAt:'2026-10-30T20:31:00Z',
 dates:pairs.map(p=>p[0]),values:pairs.map(p=>p[1]),meta:{currency}});

test('chain catalog: every company listed once, with what it does, in a basket on a known stage',()=>{
 const all=SEGMENTS.flatMap(s=>s.companies);
 assert.equal(new Set(all.map(c=>c.symbol)).size,all.length,'no symbol twice');
 assert.equal(CHAIN_SYMBOLS.length,all.length);
 assert.equal(new Set(SEGMENTS.map(s=>s.id)).size,SEGMENTS.length);
 for(const s of SEGMENTS){assert.ok(STAGES.some(x=>x.id===s.stage),s.id);assert.ok(s.companies.length>0,s.id);}
 for(const st of STAGES)assert.ok(SEGMENTS.some(s=>s.stage===st.id),`${st.id} has a basket`);
 // Baskets run upstream to downstream: their stages never step back.
 const order=SEGMENTS.map(s=>STAGES.findIndex(x=>x.id===s.stage));
 assert.deepEqual(order,[...order].sort((a,b)=>a-b));
 for(const c of all){assert.ok(c.what.length>8&&c.ai.length>8,`${c.symbol} described`);assert.ok(/^[A-Z0-9.]+$/.test(c.symbol),`${c.symbol} is a Yahoo symbol`);}
 for(const c of all.filter(x=>x.sec))assert.ok(SUPPLIERS.some(s=>s.ticker===c.sec),`${c.symbol}: SEC revenue for ${c.sec} is tracked`);
 for(const c of all.filter(x=>x.twse))assert.ok(TAIWAN.some(t=>t.code===c.twse),`${c.symbol}: MOPS revenue for ${c.twse} is tracked`);
 const memory=SEGMENTS.find(s=>s.id==='memory')!.companies.map(c=>c.symbol);
 for(const t of ['000660.KS','005930.KS','MU'])assert.ok(memory.includes(t),`${t} in memory`);
});

test('chain view: returns per company, an equal-weighted basket, revenue from MOPS or SEC, the latest close date',()=>{
 const series:Record<string,Series>={
  [chainSeriesId('MU')]:daily('MU',[['2025-10-30',100],['2025-12-31',120],['2026-09-30',150],['2026-10-29',190],['2026-10-30',200]]),
  [chainSeriesId('000660.KS')]:daily('000660.KS',[['2025-10-30',200000],['2025-12-30',250000],['2026-10-29',480000],['2026-10-30',500000]],'KRW'),
  [revenueSeriesId('MU')]:{id:revenueSeriesId('MU'),source:'sec',title:'',unit:'USD',frequency:'quarterly',fetchedAt:'x',dates:['2025-08-28','2026-08-27'],values:[10e9,15e9]},
  [twseSeriesId('2330')]:{id:twseSeriesId('2330'),source:'twse',title:'',unit:'',frequency:'monthly',fetchedAt:'x',dates:['2025-09-01','2026-09-01'],values:[100,150]},
 };
 const v=chainView(series),memory=v.segments.find(s=>s.id==='memory')!;
 assert.equal(v.asOf,'2026-10-30');
 const mu=memory.companies.find(c=>c.symbol==='MU')!,hynix=memory.companies.find(c=>c.symbol==='000660.KS')!;
 assert.equal(mu.close,200);assert.equal(mu.currency,'USD');
 assert.ok(Math.abs(mu.returns['1D']!-200/190+1)<1e-12);assert.ok(Math.abs(mu.returns.YTD!-200/120+1)<1e-12);assert.ok(Math.abs(mu.returns['1Y']!-1)<1e-12);
 assert.equal(hynix.currency,'KRW');assert.ok(Math.abs(hynix.returns.YTD!-1)<1e-12);
 assert.deepEqual(mu.revenue,{label:'FY26 Q4',yoy:0.5,source:'SEC'});
 assert.equal(memory.priced,2);
 assert.ok(Math.abs(memory.basket.YTD!-((200/120-1)+1)/2)<1e-12,'the average of the priced members');
 assert.equal(hynix.revenue,null,'SK Hynix files no revenue AI Pulse stores');
 const tsmc=v.segments.find(s=>s.id==='foundry')!.companies.find(c=>c.symbol==='TSM')!;
 assert.deepEqual([tsmc.close,tsmc.revenue],[null,{label:'Sep 2026',yoy:0.5,source:'MOPS'}]);
 assert.deepEqual(v.segments.find(s=>s.id==='power')!.basket,{'1D':null,'1M':null,YTD:null,'1Y':null},'no prices: no basket return');
});

test('chain prices: stale or missing symbols are fetched, and a missing one makes the source due',()=>{
 const fresh=Object.fromEntries(CHAIN_SYMBOLS.map(s=>[chainSeriesId(s),daily(s,[['2026-10-30',1]])]));
 assert.deepEqual(symbolsToFetch(fresh,now,false,CHAIN_PRICES),[],'all stored after the 16:30 check');
 assert.equal(symbolsToFetch(fresh,now,true,CHAIN_PRICES).length,CHAIN_SYMBOLS.length,'forced: every one');
 const missing={...fresh};delete missing[chainSeriesId('VRT')];
 assert.deepEqual(unfetchedSymbols(missing,CHAIN_PRICES),['VRT']);
 assert.equal(backfillFor('chain',emptyStatus('chain'),missing,now),true);
 assert.equal(backfillFor('chain',emptyStatus('chain'),fresh,now),false);
 assert.equal(backfillFor('bls',emptyStatus('bls'),missing,now),false,'not a price source');
});

test('chain fetcher: two years of closes per symbol, the listing currency kept, failures as warnings',async()=>{
 const t=Date.UTC(2026,9,30,0,0)/1000;
 const {fetch,calls}=stub(url=>{
  if(url.includes('/8035.T?'))return Response.json({chart:{result:[{meta:{dataGranularity:'1d',currency:'JPY',exchangeTimezoneName:'Asia/Tokyo'},timestamp:[t],indicators:{quote:[{close:[31234.5]}]}}]}});
  if(url.includes('/NVDA?'))return Response.json({chart:{result:[{meta:{dataGranularity:'1d',currency:'USD',exchangeTimezoneName:'America/New_York'},timestamp:[t+48600],indicators:{quote:[{close:[201.123456]}]}}]}});
  return new Response('',{status:404});
 });
 const out=await FETCHERS.chain({fetch,now,status:emptyStatus('chain'),stored:{}});
 const charts=calls.filter(u=>u.includes('/v8/finance/chart/'));
 assert.equal(charts.length,CHAIN_SYMBOLS.length);
 assert.ok(charts.every(u=>Number(/period2=(\d+)/.exec(u)![1])-Number(/period1=(\d+)/.exec(u)![1])===2*366*86400),'two years');
 const by=Object.fromEntries(out.series.map(s=>[s.id,s]));
 assert.deepEqual([by['chain:8035.T'].dates,by['chain:8035.T'].values,by['chain:8035.T'].meta,by['chain:8035.T'].unit],[['2026-10-30'],[31234.5],{currency:'JPY'},'JPY, adjusted close']);
 assert.deepEqual([by['chain:NVDA'].values,by['chain:NVDA'].title],[[201.1235],'Nvidia']);
 assert.equal(out.series.length,2);assert.match(out.warnings[0],/Could not refresh .*HTTP 404/);
 assert.match(out.warnings[1],/Market caps were not refreshed \(Yahoo Finance did not start a session\)/,'no session: closes saved, caps skipped');
 await assert.rejects(FETCHERS.chain({fetch:stub(()=>new Response('',{status:500})).fetch,now,status:emptyStatus('chain'),stored:{}}),/every download failed/);
});

test('chain market caps: one session, quotes in batches, converted to dollars; the stored cap is kept when quotes fail',async()=>{
 const t=Date.UTC(2026,9,30,0,0)/1000,chart=(currency:string,tz:string,close:number)=>Response.json({chart:{result:[{meta:{dataGranularity:'1d',currency,exchangeTimezoneName:tz},timestamp:[t],indicators:{quote:[{close:[close]}]}}]}});
 const quotes:string[][]=[];
 const answer=(quotesOk:boolean)=>(url:string)=>{
  if(url.includes('/8035.T?'))return chart('JPY','Asia/Tokyo',9514);
  if(url.includes('/NVDA?'))return chart('USD','America/New_York',204.64);
  if(url.includes('/IQE.L?'))return chart('GBp','Europe/London',34.45);
  if(url.includes('/v8/finance/chart/'))return chart('USD','America/New_York',10);
  if(url==='https://fc.yahoo.com')return new Response('',{status:404,headers:{'set-cookie':'A3=abc; Path=/'}});
  if(url.includes('/v1/test/getcrumb'))return new Response('crumb1');
  if(url.includes('/v7/finance/quote')){
   if(!quotesOk)return new Response('',{status:500});
   const asked=decodeURIComponent(/symbols=([^&]+)/.exec(url)![1]).split(',');quotes.push(asked);
   assert.match(url,/crumb=crumb1/);
   const all=[{symbol:'8035.T',currency:'JPY',marketCap:21.6e12},{symbol:'NVDA',currency:'USD',marketCap:4.9e12},{symbol:'IQE.L',currency:'GBp',marketCap:459e6},
    {symbol:'JPYUSD=X',currency:'USD',regularMarketPrice:.0065},{symbol:'GBPUSD=X',currency:'USD',regularMarketPrice:1.34}];
   return Response.json({quoteResponse:{result:all.filter(q=>asked.includes(q.symbol))}});
  }
  return new Response('',{status:404});
 };
 const out=await FETCHERS.chain({fetch:stub(answer(true)).fetch,now,status:emptyStatus('chain'),stored:{}});
 assert.deepEqual(quotes.map(q=>q.length),[50,50,50,45,2],'the 195 symbols in batches of 50, then the two exchange rates');
 const meta=Object.fromEntries(out.series.map(s=>[s.id,s.meta]));
 assert.deepEqual(meta['chain:8035.T'],{currency:'JPY',marketCap:21.6e12,capCurrency:'JPY',marketCapUsd:21.6e12*.0065,capAt:now.toISOString()});
 assert.equal(meta['chain:NVDA']!.marketCapUsd,4.9e12);
 assert.equal(meta['chain:IQE.L']!.capCurrency,'GBP','pence-quoted shares give their cap in pounds');
 assert.ok(Math.abs((meta['chain:IQE.L']!.marketCapUsd as number)-459e6*1.34)<1);
 assert.equal(out.series.length,CHAIN_SYMBOLS.length);
 assert.equal(out.warnings.length,1);assert.match(out.warnings[0],/^No market cap from Yahoo for /);
 assert.equal(out.warnings[0].split(', ').length,CHAIN_SYMBOLS.length-3,'the stub gives caps for three symbols only');
 // Quotes refused the next day: the closes are saved with the caps they had.
 const stored=Object.fromEntries(out.series.map(s=>[s.id,s]));
 const later=await FETCHERS.chain({fetch:stub(answer(false)).fetch,now:new Date('2026-11-02T22:00:00Z'),status:emptyStatus('chain'),stored});
 const kept=Object.fromEntries(later.series.map(s=>[s.id,s.meta]));
 assert.equal(kept['chain:8035.T']!.marketCapUsd,21.6e12*.0065);assert.equal(kept['chain:8035.T']!.capAt,now.toISOString());
 assert.ok(later.warnings.some(w=>/Market caps were not refreshed \(HTTP 500 for quotes\)/.test(w)));
});

test('chain view: each basket lists its largest companies first, with the combined cap; companies without a cap come last',()=>{
 const capped=(symbol:string,usd:number|null)=>({...daily(symbol,[['2026-10-29',1],['2026-10-30',1]]),meta:usd==null?{currency:'USD'}:{currency:'USD',marketCap:usd,capCurrency:'USD',marketCapUsd:usd,capAt:'2026-10-30T20:31:00Z'}});
 const series=Object.fromEntries([capped('MU',1e12),capped('SNDK',2e11),capped('000660.KS',7e11),capped('STX',null)].map(s=>[s.id,s]));
 const memory=chainView(series).segments.find(s=>s.id==='memory')!;
 assert.deepEqual(memory.companies.slice(0,3).map(c=>c.symbol),['MU','000660.KS','SNDK']);
 assert.equal(memory.marketCap,1.9e12);
 const order=SEGMENTS.find(s=>s.id==='memory')!.companies.map(c=>c.symbol).filter(x=>!['MU','SNDK','000660.KS'].includes(x));
 assert.deepEqual(memory.companies.slice(3).map(c=>c.symbol),order,'the rest keep the catalog order');
 assert.deepEqual(memory.companies[0].capLocal,{value:1e12,currency:'USD'});
 assert.equal(chainView({}).segments[0].marketCap,null);
});
