import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { parseCsv } from '../lib/tracker/epoch';
import { OPENROUTER_MODELS, PUBLISHED, SCALING_IDS, TRENDS_PAGE, chipSeries, eciSeries, fitTrend, fmt, hardwareSeries, modelKey, modelSeries, parseEci, parsePrices,
  parseTrendsPage, predict, rateText, recordSeries, scalingView, verdict } from '../lib/scaling';
import { emptyStatus, seriesSchema, type Series, type SourceStatus } from '../lib/series';

// Real Epoch AI files and pages, cut to a few rows (and to the columns AI Pulse reads) in tests/fixtures: the ML hardware
// database, the frontier models, chip sales by quarter, data-center timelines and ECI scores as downloaded on November 1, 2026,
// OpenRouter's model list from the same day, and Epoch's Trends page with its scripts and attributes stripped.
const fixture=(name:string)=>readFileSync(new URL(`./fixtures/${name}`,import.meta.url),'utf8');
const csv=(name:string)=>parseCsv(fixture(name));
const AT='2026-11-01T12:00:00Z',TODAY='2026-11-01';
const FILES:Record<string,string>={'ml_hardware.csv':'epoch-ml-hardware.csv','frontier_ai_models.csv':'epoch-frontier-models.csv','ai_chip_sales_timelines_by_chip.csv':'epoch-chip-sales.csv',
  'data_center_timelines.csv':'epoch-dc-timelines.csv','eci_scores.csv':'epoch-eci.csv'};
const byId=(ss:Series[])=>Object.fromEntries(ss.map(s=>[s.id,s]));
const names=(s:Series)=>s.meta?.names as string[];
const close=(a:number,b:number,tol=1e-3)=>assert.ok(Math.abs(a/b-1)<tol,`${a} ≈ ${b}`);

// A server for the fixtures: Epoch's files with content tags (a matching If-None-Match gets a 304), OpenRouter and the Trends page
// without. down: URLs that answer 503. models: OpenRouter's list to serve instead of the fixture's.
function server(down:string[]=[],models?:unknown){
  const calls:{url:string;tag:string|null}[]=[];
  const fetch:Fetch=async(url,init)=>{
    const tag=new Headers(init?.headers).get('If-None-Match');calls.push({url,tag});
    if(down.some(d=>url.includes(d)))return new Response('',{status:503});
    if(url===OPENROUTER_MODELS)return Response.json(models??JSON.parse(fixture('openrouter-models.json')));
    if(url===TRENDS_PAGE)return new Response(fixture('epoch-trends.html'));
    const name=url.split('/').pop()!,etag=`"${name}-1"`;
    if(!FILES[name])return new Response('',{status:404});
    return tag===etag?new Response(null,{status:304}):new Response(fixture(FILES[name]),{headers:{etag}});
  };
  return {fetch,calls};
}

test('ML hardware: 16-bit-equivalent FLOP/s per watt and bandwidth since 2008; a blank TPP is worked out from the formats',()=>{
 const s=byId(hardwareSeries(csv('epoch-ml-hardware.csv'),AT));
 const eff=s[SCALING_IDS.efficiency],bw=s[SCALING_IDS.bandwidth],flops=s[SCALING_IDS.flops];
 for(const x of [eff,bw,flops])assert.ok(seriesSchema.safeParse(x).success,x.id);
 const h100=names(eff).indexOf('NVIDIA H100 SXM5 80GB');
 close(eff.values[h100],1979e12*8/16/700);
 assert.equal(eff.dates[h100],'2022-09-20');
 // B300's derived TPP is blank in Epoch's file: FP4 × 4 bits, as Epoch computes it.
 close(flops.values[names(flops).indexOf('NVIDIA B300 (Blackwell Ultra)')],5.4e16/16);
 assert.ok(names(flops).includes('NVIDIA VR200 (Vera Rubin)'));
 assert.ok(!names(eff).includes('NVIDIA VR200 (Vera Rubin)'),'no TDP published yet, so no efficiency');
 assert.equal(names(bw).length,15);assert.equal(names(eff).length,12);
 assert.deepEqual(eff.dates,[...eff.dates].sort(),'in release order');
});

test('Frontier models: compute, power and run length, with the chips they were trained on',()=>{
 const s=byId(modelSeries(csv('epoch-frontier-models.csv'),AT));
 const compute=s[SCALING_IDS.compute],power=s[SCALING_IDS.power],hours=s[SCALING_IDS.duration];
 assert.deepEqual([compute.values.length,power.values.length,hours.values.length],[16,13,11]);
 assert.equal(names(power).at(-1),'GPT-6 Astra');close(power.values.at(-1)!,232668778.58);
 assert.equal(names(compute)[0],'GPT-3 175B (davinci)');
 assert.deepEqual(compute.meta?.trainedOn,['Google TPU v3','Google TPU v4','NVIDIA A100 SXM4 40 GB','NVIDIA A100 SXM4 80 GB','NVIDIA GB200','NVIDIA H100 SXM5 80GB','NVIDIA Tesla V100 DGXS 32 GB']);
});

test('Chip sales: 8-bit performance per dollar by chip, and each quarter weighted by spending; unpriced chips are left out',()=>{
 const s=byId(chipSeries(csv('epoch-chip-sales.csv'),AT)),q=s[SCALING_IDS.quarters],c=s[SCALING_IDS.chips];
 assert.ok(!names(c).includes('Trainium1'),'Epoch has no price for Trainium1');
 const h100=names(c).indexOf('H100/H200');close(c.values[h100],26000/25000,1e-2);
 assert.equal(q.dates.length,16);assert.equal(q.dates.at(-1),'2026-09-30');
 assert.deepEqual((q.meta?.incomplete as boolean[]).map((x,i)=>x?q.dates[i]:null).filter(Boolean),['2026-09-30']);
 // A quarter is Σ H100e ÷ Σ dollars: 2024's quarters sold only H100s here, so they sit at the H100's own figure.
 close(q.values[q.dates.indexOf('2024-06-30')],c.values[names(c).indexOf('H100/H200')],1e-3);
 close(q.values.at(-1)!,2.082,1e-3);
});

test('Data-center records: each milestone that beat every one before it, by IT power and by H100-equivalents',()=>{
 const s=byId(recordSeries(csv('epoch-dc-timelines.csv'),AT)),p=s[SCALING_IDS.dcPower],h=s[SCALING_IDS.dcCompute];
 assert.deepEqual(names(p).slice(2),['Google Papillion','Colossus 1','Anthropic-Amazon New Carlisle','Anthropic-Amazon New Carlisle','Anthropic-Amazon New Carlisle','Colossus 2','Anthropic-Amazon New Carlisle']);
 assert.ok(p.values.every((v,i)=>i===0||v>p.values[i-1]),'strictly rising');
 // Records still ahead are Epoch's projections, kept beside the observed ones so the series ends today.
 assert.equal(p.dates.at(-1),'2026-10-19');
 assert.deepEqual((p.meta?.projected as {value:number}[]).map(r=>r.value),[1531,1632,1925]);
 assert.equal(names(h).at(-1),'Colossus 2');
 // Two sites on one day: only the larger sets the record.
 assert.equal(h.dates.filter(d=>d==='2026-06-14').length,1);
});

test('OpenRouter prices: blended 3:1, free and variant listings left out, matched to Epoch names by key',()=>{
 const p=parsePrices(JSON.parse(fixture('openrouter-models.json')));
 assert.deepEqual(p.get('gpt4'),{id:'openai/gpt-4',usd:37.5});
 close(p.get('glm53flash')!.usd,0.04445);
 assert.ok([...p.values()].every(x=>!x.id.includes(':')));
 assert.equal(p.get('gpt5')!.id,'openai/gpt-5','not the :batch listing');
 assert.deepEqual(['OpenAI: GPT-4','GPT-4 (Mar 2023)','meta-llama/llama-3.3-70b-instruct','Llama 3.3 70B','google/gemini-3.1-pro-preview','openai/gpt-5:batch'].map(modelKey),
  ['gpt4','gpt4','llama3370b','llama3370b','gemini31pro','gpt5']);
 assert.throws(()=>parsePrices({models:[]}),/changed shape/);
});

test('ECI with prices: a model that leaves OpenRouter keeps the price stored for it',()=>{
 const rows=parseEci(csv('epoch-eci.csv')),p=parsePrices(JSON.parse(fixture('openrouter-models.json')));
 const first=eciSeries(rows,p,undefined,AT),price=(s:Series,n:string)=>(s.meta?.price as (number|null)[])[names(s).indexOf(n)];
 assert.equal(rows.length,19);assert.equal(price(first,'GPT-4 (Mar 2023)'),37.5);
 assert.equal(price(first,'Claude 3.5 Sonnet'),null,'retired from OpenRouter before tracking began');
 p.delete('gpt4');
 const later=eciSeries(rows,p,first,AT);
 assert.equal(price(later,'GPT-4 (Mar 2023)'),37.5);assert.equal(price(later,'GPT-5'),3.4375);
 assert.equal(price(eciSeries(rows,null,first,AT),'GPT-5'),3.4375,'the price list failed: stored prices stand');
});

test('Epoch\'s Trends page: the cards\' rates and 90% CIs, and the Updated date',()=>{
 const t=parseTrendsPage(fixture('epoch-trends.html'));
 assert.equal(t.updated,'2026-02-05');
 assert.deepEqual(t.cards,[{key:'efficiency',value:1.34,unit:'×/year',low:1.29,high:1.39},{key:'bandwidth',value:1.28,unit:'×/year',low:1.24,high:1.33},
  {key:'ppd',value:1.49,unit:'×/year',low:1.36,high:1.66},{key:'compute',value:5,unit:'×/year',low:4,high:6},{key:'eci',value:14,unit:'ECI/year',low:12,high:17}]);
 assert.deepEqual(parseTrendsPage('<html><body><p>Trends in AI</p></body></html>'),{updated:null,cards:[]});
});

test('Fits: log-linear rate with a t-based 90% CI; a linear fit for the ECI frontier; how ours compares with Epoch\'s',()=>{
 const doubling=['2020-01-01','2021-01-01','2022-01-01','2023-01-01'].map((date,i)=>({date,value:100*2**i}));
 const f=fitTrend(doubling)!;
 close(f.rate,2,2e-3);close(f.months!,12,2e-3);assert.equal(f.n,4);
 close(predict(f,'2024-01-01'),1600,5e-3);
 const noisy=fitTrend([{date:'2020-01-01',value:1},{date:'2021-01-01',value:3},{date:'2022-01-01',value:3},{date:'2023-01-01',value:9}])!;
 assert.ok(noisy.low<noisy.rate&&noisy.rate<noisy.high);
 assert.equal(fitTrend(doubling.slice(0,2)),null,'two points give no fit');
 const lin=fitTrend([{date:'2025-01-01',value:140},{date:'2026-01-01',value:154},{date:'2027-01-01',value:168}],false)!;
 close(lin.rate,14,2e-3);assert.equal(lin.months,null);
 assert.equal(verdict(f,PUBLISHED.dcPower),'in line','2 against 1.9–2.7');
 assert.equal(verdict({...f,rate:5,low:4.5,high:5.5},PUBLISHED.dcPower),'faster');
 assert.equal(verdict({...f,rate:1/1000,low:1/1200,high:1/950},PUBLISHED.price),'faster','prices falling faster than 900× a year');
 assert.equal(verdict(null,PUBLISHED.price),null);
 assert.deepEqual([rateText(1.381),rateText(1/27),rateText(15.6,false)],['1.38×/yr','÷27/yr','+15.6/yr']);
 assert.deepEqual([fmt('watts',2.33e8),fmt('mw',1037),fmt('h100e',1.11e6),fmt('flop',9.4e26),fmt('flopsw',1.414e12),fmt('usd',0.04445)],['233 MW','1 GW','1.1M H100e','9.4e26 FLOP','1.4 TFLOP/s per W','$0.044']);
});

test('Scaling fetcher: five tagged files, OpenRouter and the Trends page; then 304s, kept prices, a weekly page and failures',async()=>{
 const first=server(),a=await FETCHERS.scaling({fetch:first.fetch,now:new Date(AT),status:emptyStatus('scaling'),stored:{}});
 assert.equal(first.calls.length,7);assert.ok(first.calls.every(c=>c.tag===null));
 assert.deepEqual(a.series.map(s=>s.id).sort(),Object.values(SCALING_IDS).sort());
 assert.deepEqual(a.warnings,[]);assert.deepEqual(Object.keys(a.etags!).sort(),['chips','eci','hardware','models','timelines']);
 for(const s of a.series)assert.ok(seriesSchema.safeParse(s).success,s.id);
 // The next weekday: every file unchanged (a 304 each), the prices read again, the Trends page not yet due.
 const stored=byId(a.series),status:SourceStatus={...emptyStatus('scaling'),etags:a.etags!};
 const gone=JSON.parse(fixture('openrouter-models.json'));gone.data=gone.data.filter((m:{id:string})=>m.id!=='openai/gpt-4');
 const again=server([],gone),b=await FETCHERS.scaling({fetch:again.fetch,now:new Date('2026-11-02T12:30:00Z'),status,stored});
 assert.equal(again.calls.length,6);assert.ok(!again.calls.some(c=>c.url===TRENDS_PAGE));
 assert.ok(again.calls.filter(c=>c.url.startsWith('https://epoch.ai/data/')).every(c=>c.tag!==null));
 assert.deepEqual(b.series.map(s=>s.id),[SCALING_IDS.eci],'only the ECI prices are rebuilt');
 const eci=b.series[0];assert.equal((eci.meta?.price as number[])[names(eci).indexOf('GPT-4 (Mar 2023)')],37.5,'GPT-4 left OpenRouter but keeps its price');
 // A week on, the Trends page is read again; Refresh data downloads everything whole.
 const week=server(),c=await FETCHERS.scaling({fetch:week.fetch,now:new Date('2026-11-08T12:00:00Z'),status,stored});
 assert.ok(week.calls.some(x=>x.url===TRENDS_PAGE));assert.ok(c.series.some(s=>s.id===SCALING_IDS.published));
 const forced=server();await FETCHERS.scaling({fetch:forced.fetch,now:new Date(AT),status,stored,force:true});
 assert.equal(forced.calls.length,7);assert.ok(forced.calls.every(x=>x.tag===null));
 // One file down: a warning, its tag and stored series kept; every download down: an error.
 const partial=server(['ml_hardware']),d=await FETCHERS.scaling({fetch:partial.fetch,now:new Date(AT),status:emptyStatus('scaling'),stored:{}});
 assert.match(d.warnings[0],/^Could not refresh ml_hardware\.csv \(HTTP 503\); the stored copy is kept\.$/);
 assert.ok(!d.series.some(s=>s.id===SCALING_IDS.efficiency));assert.ok(!('hardware' in d.etags!));
 await assert.rejects(FETCHERS.scaling({fetch:server(['epoch.ai','openrouter.ai']).fetch,now:new Date(AT),status:emptyStatus('scaling'),stored:{}}),/^Error: Every download failed/);
});

test('Scaling page: fits against Epoch\'s rates, the leading chips, projected records, quarters and price levels',async()=>{
 const {series}=await FETCHERS.scaling({fetch:server().fetch,now:new Date(AT),status:emptyStatus('scaling'),stored:{}});
 const v=scalingView(byId(series),new Date(AT),TODAY,AT),t=v.trends;
 assert.equal(v.publishedLive,true);assert.equal(v.publishedAsOf,'2026-02-05');
 assert.equal(t.efficiency.published.live,true);assert.equal(t.dcPower.published.live,undefined,'not on the Trends page: the written-in rate');
 assert.equal(t.efficiency.fit!.n,12);close(t.efficiency.fit!.rate,1.3898,1e-3);assert.equal(t.efficiency.verdict,'in line');
 assert.deepEqual(t.efficiency.points.filter(p=>p.kind==='record').map(p=>p.label),['NVIDIA Tesla V100 DGXS 32 GB','Google TPU v3','NVIDIA A100 SXM4 40 GB','Google TPU v4','NVIDIA H100 SXM5 80GB','NVIDIA GB200']);
 assert.equal(t.leading.fit!.n,6);
 // Records after today are projections and stay out of the fit.
 assert.deepEqual(t.dcPower.points.filter(p=>p.kind==='projected').map(p=>p.date),['2027-02-25','2028-01-01','2028-03-17']);
 assert.equal(t.dcPower.fit!.to,'2026-10-19');assert.equal(t.dcPower.latest!.label,'Anthropic-Amazon New Carlisle');
 // Performance per dollar: fitted to complete quarters since 2023; the latest is the last complete one.
 assert.equal(t.ppd.fit!.n,14);assert.equal(t.ppd.latest!.date,'2026-06-30');assert.equal(t.ppd.verdict,'slower');
 assert.ok(t.ppd.points.every(p=>p.size!>0));
 assert.equal(t.eci.fit!.log,false);close(t.eci.fit!.rate,15.98,1e-3);
 assert.equal(t.compute.recent!.n,1);assert.equal(t.compute.recent!.above,0);
 const gpt4=v.levels.find(l=>l.anchor==='GPT-4 (Mar 2023)')!;
 assert.deepEqual(gpt4.records.map(r=>r.label),['GPT-4 (Mar 2023)','GPT-4o (May 2024)','GPT-4o mini','Llama 3.3 70B','Phi-4','gpt-oss-120b']);
 close(1/gpt4.fit!.rate,26.5,1e-2);assert.equal(gpt4.verdict,'in line');
 assert.equal(v.levels.find(l=>l.anchor==='o3')!.fit,null,'three records: too few to fit');
 assert.deepEqual(v.eciCoverage,{models:19,priced:16});
});
