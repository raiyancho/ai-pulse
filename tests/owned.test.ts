import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGMENTS, type Segment } from '../lib/chain';
import { basketCatalog, fetchWeights, heldPct, heldTitle, localUrl, ownedView, readOther, weightsSchema, type Weights } from '../lib/owned';

// Made-up symbols and weights only.
const company=(symbol:string)=>({symbol,name:`Company ${symbol}`,country:'US',what:'Things',ai:'Some'});
const segment=(id:string,symbols:string[]):Segment=>({id,color:'#123456',stage:'chips',title:`Basket ${id}`,blurb:'A basket',companies:symbols.map(company)});
const segments=[segment('s1',['ZZA','ZZB']),segment('s2',['ZZC','9999.T']),segment('s3',['ZZA'])];
const weights:Weights={version:1,asOf:'2026-10-30T20:00:00.000Z',names:[
 {symbol:'ZZA',weight:.3,options:.05},
 {symbol:'ZZC',weight:.1,options:0},
 {symbol:'ZZOTF',weight:.02,options:0,listing:'9999.T'},
 {symbol:'ZZF',weight:.2,options:0},
 {symbol:'ZZQ',weight:.15,options:0},
 {symbol:'ZZB',weight:.01,options:.01,listing:'ZZC'},
]};
const approx=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const ok=(body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});

test('held names: only those AI Pulse shows, by symbol or home listing, each counted once',()=>{
 const o=ownedView(weights,segments,['ZZF']);
 assert.deepEqual(Object.keys(o.names).sort(),['9999.T','ZZA','ZZB','ZZC','ZZF']);
 assert.deepEqual(o.names.ZZA,{weight:.3,options:.05});
 assert.deepEqual(o.names['9999.T'],{weight:.02,options:0});
 // ZZB is on the map itself, so its listing does not add it to ZZC as well.
 assert.deepEqual(o.names.ZZC,{weight:.1,options:0});
 assert.deepEqual(o.names.ZZB,{weight:.01,options:.01});
 assert.equal(o.asOf,weights.asOf);
});
test('basket totals: the sum of the held companies, options included, in every basket a company is in',()=>{
 const o=ownedView(weights,segments,['ZZF']);
 assert.equal(o.baskets.s1.count,2);approx(o.baskets.s1.weight,.31);approx(o.baskets.s1.options,.06);
 assert.equal(o.baskets.s2.count,2);approx(o.baskets.s2.weight,.12);
 assert.equal(o.baskets.s3.count,1);approx(o.baskets.s3.weight,.3);
 // A fund is marked on Markets but is in no basket.
 assert.deepEqual(Object.keys(o.baskets).sort(),['s1','s2','s3']);
 const none=ownedView({version:1,asOf:null,names:[{symbol:'ZZQ',weight:.5,options:0}]},segments,['ZZF']);
 assert.deepEqual(none,{asOf:null,names:{},baskets:{}});
});
test('the real map: funds from Markets and supply-chain companies can both be held',()=>{
 const o=ownedView({version:1,asOf:null,names:[]});
 assert.deepEqual(o,{asOf:null,names:{},baskets:{}});
 const c=basketCatalog();
 assert.equal(c.baskets.length,SEGMENTS.length);
 assert.equal(c.companies.length,new Set(SEGMENTS.flatMap(s=>s.companies.map(x=>x.symbol))).size);
 assert.ok(c.companies.every(x=>x.baskets.length>0&&x.baskets.every(id=>c.baskets.some(b=>b.id===id))));
 assert.ok(c.baskets.every(b=>/^#[0-9a-f]{6}$/i.test(b.color)));
});
test('basket list for Portfolio Lab: a company in two baskets is listed once with both',()=>{
 const c=basketCatalog(segments);
 assert.deepEqual(c.baskets.map(b=>b.id),['s1','s2','s3']);
 assert.deepEqual(c.companies.find(x=>x.symbol==='ZZA'),{symbol:'ZZA',name:'Company ZZA',baskets:['s1','s3']});
 assert.equal(c.companies.length,4);
});
test("Portfolio Lab's address: loopback only, defaulting to its usual port",()=>{
 assert.equal(localUrl(undefined,'http://127.0.0.1:5173'),'http://127.0.0.1:5173');
 assert.equal(localUrl('http://127.0.0.1:5191/','http://127.0.0.1:5173'),'http://127.0.0.1:5191');
 assert.equal(localUrl('http://[::1]:5191','x'),'http://[::1]:5191');
 assert.equal(localUrl('https://my-mac.tail1234.ts.net','x'),null);
 assert.equal(localUrl('nonsense','x'),null);
});
test('reading the weights: the right address and header, and null whenever Portfolio Lab is down or answers oddly',async()=>{
 const calls:{url:string;header:string|null}[]=[];
 const good=(async(url:string,init?:RequestInit)=>{calls.push({url,header:new Headers(init?.headers).get('X-Portfolio-Request')});return ok(weights);}) as typeof fetch;
 assert.deepEqual(await fetchWeights('http://127.0.0.1:5191',good),weights);
 assert.deepEqual(calls,[{url:'http://127.0.0.1:5191/api/weights',header:'1'}]);
 assert.equal(await fetchWeights('http://127.0.0.1:5191',(async()=>{throw new TypeError('fetch failed: connection refused');}) as typeof fetch),null);
 assert.equal(await fetchWeights('http://127.0.0.1:5191',(async()=>new Response('{"error":"x"}',{status:500})) as typeof fetch),null);
 assert.equal(await fetchWeights('http://127.0.0.1:5191',(async()=>new Response(null,{status:302,headers:{Location:'http://elsewhere/'}})) as typeof fetch),null);
 assert.equal(await fetchWeights('http://127.0.0.1:5191',(async()=>ok({...weights,names:[{symbol:'ZZA',weight:2,options:0}]})) as typeof fetch),null);
 assert.equal(await fetchWeights('http://127.0.0.1:5191',(async()=>ok({...weights,names:[{symbol:'ZZA',weight:.1,options:0,value:1000}]})) as typeof fetch).then(w=>w&&'value' in w.names[0]),false);
 const hang=((_url:string,init?:RequestInit)=>new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(init.signal!.reason)))) as typeof fetch;
 assert.equal(await readOther('http://127.0.0.1:5191/api/weights','X-Portfolio-Request',weightsSchema,hang,50),null);
});
test('held percentages: two decimals under 1%, and the options part on hover',()=>{
 assert.equal(heldPct(.024),'2.4%');assert.equal(heldPct(.0035),'0.35%');
 assert.equal(heldTitle({weight:.3,options:.05}),'30.0% of your portfolio, 5.0% of it in options');
 assert.equal(heldTitle({weight:.1,options:0}),'10.0% of your portfolio');
});
