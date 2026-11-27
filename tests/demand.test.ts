import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { OPENROUTER, OR_TOTAL, labOf, mergeWeeks, orLabSeriesId, parseApps, parseChart, parseModels, weekComplete, type Snapshot } from '../lib/openrouter';
import { regionShares, reportedUsage, splitWeeks, tokens, trend, weekPoints, type WeekPoint } from '../lib/demand';
import { buildCompanies, parseCsv } from '../lib/tracker/epoch';
import { emptyStatus, type Series } from '../lib/series';
import type { EconCompany } from '../lib/tracker/types';

// The Demand page: OpenRouter's token volumes (parsers, the stored history, the fetcher) and the trend read from them, and
// the usage the companies report.
const chart={data:{data:[{x:'2026-09-28',ys:{'deepseek/deepseek-v4':50,'anthropic/claude-opus-5.5':20,'qwen/qwen3.8-max':5,Others:25}},
  {x:'2026-10-05',ys:{'deepseek/deepseek-v4':60,'openai/gpt-6':30,Others:30}}],cachedAt:1}};
const models={data:[{date:'2026-10-29 00:00:00',model_permaslug:'old/model',total_prompt_tokens:1,total_completion_tokens:0,count:1},
  {date:'2026-10-30 00:00:00',model_permaslug:'deepseek/deepseek-v4',total_prompt_tokens:60,total_completion_tokens:10,count:7,change:0.5},
  {date:'2026-10-30 00:00:00',model_permaslug:'openai/gpt-6',total_prompt_tokens:20,total_completion_tokens:5,count:3,change:-0.1},
  {date:'2026-10-30 00:00:00',model_permaslug:'mistralai/large',total_prompt_tokens:4,total_completion_tokens:1,count:1},
  {date:'2026-10-30 00:00:00',model_permaslug:'newlab/thing',total_prompt_tokens:0,total_completion_tokens:0,count:0,change:null}]};
const app=(rank:number,title:string,total_tokens:string)=>({app_id:rank,total_tokens,total_requests:rank*10,rank,app:{title,main_url:`https://${title}.dev`,categories:['cli-agent']}});
const apps={data:{day:[app(3,'b','5')],week:[app(3,'claude-code','11'),app(4,'hermes','13')],month:[]}};

test('labs by model prefix, with where they are based; an unknown prefix keeps its name',()=>{
 assert.deepEqual(labOf('anthropic/claude-opus-5.5'),{id:'anthropic',name:'Anthropic',region:'US'});
 assert.deepEqual(labOf('qwen/qwen3.8-max'),{id:'alibaba-qwen',name:'Alibaba (Qwen)',region:'China'});
 assert.deepEqual(labOf('meta-llama/llama-4'),labOf('meta/muse'));
 assert.deepEqual(labOf('typesafe/jev'),{id:'typesafe',name:'typesafe',region:'Other'});
 assert.equal(labOf('Others').id,'others');
});

test('parsers: the weekly chart by lab, the trailing week\'s every model, the apps ranked by tokens',()=>{
 const {weeks,labs}=parseChart(chart);
 assert.deepEqual(weeks.map(w=>[w.date,w.total]),[['2026-09-28',100],['2026-10-05',120]]);
 assert.deepEqual(weeks[0].byLab,{deepseek:50,anthropic:20,'alibaba-qwen':5,others:25});
 assert.equal(labs.openai.region,'US');
 const s=parseModels(models,2);
 assert.deepEqual([s.day,s.total,s.models],['2026-10-30',100,4],'only the latest day\'s rows');
 assert.deepEqual(s.labs.map(l=>[l.id,l.tokens]),[['deepseek',70],['openai',25],['mistral',5],['newlab',0]]);
 assert.deepEqual(s.top.map(m=>[m.slug,m.change]),[['deepseek/deepseek-v4',0.5],['openai/gpt-6',-0.1]]);
 const a=parseApps(apps);
 assert.deepEqual(a.week.map(x=>[x.rank,x.title,x.tokens]),[[1,'hermes',13],[2,'claude-code',11]],'OpenRouter\'s rank skips hidden apps');
 assert.throws(()=>parseChart({data:{rows:[]}}),/weekly chart changed shape/);
 assert.throws(()=>parseModels({data:[]}),/model list changed shape/);
});

const S=(id:string,dates:string[],values:number[],meta?:Record<string,unknown>):Series=>({id,source:'openrouter',title:id,unit:'Tokens',frequency:'weekly',fetchedAt:'x',dates,values,meta});
test('weeks over the stored history: the larger value wins; the window\'s first (partial) week only when already stored',()=>{
 const fresh=[{date:'2026-09-28',value:10},{date:'2026-10-05',value:90},{date:'2026-10-12',value:40}];
 assert.deepEqual(mergeWeeks(undefined,fresh),{dates:['2026-10-05','2026-10-12'],values:[90,40]});
 const stored=S(OR_TOTAL,['2026-09-21','2026-09-28','2026-10-05','2026-10-12'],[70,80,90,25]);
 assert.deepEqual(mergeWeeks(stored,fresh),{dates:['2026-09-21','2026-09-28','2026-10-05','2026-10-12'],values:[70,80,90,40]},'the complete week keeps 80; the week in progress takes 40');
 assert.equal(weekComplete('2026-10-26','2026-11-01'),false);assert.equal(weekComplete('2026-10-26','2026-11-02'),true);
});

test('the trend: complete weeks only; four weeks against the four before; 13 weeks; a year or the earliest week',()=>{
 const dates=Array.from({length:14},(_,i)=>new Date(Date.UTC(2026,6,20+7*i)).toISOString().slice(0,10));
 const ws:WeekPoint[]=dates.map((date,i)=>({date,value:100+10*i,complete:i<13}));
 const t=trend(ws);
 assert.equal(t.lastFull!.date,'2026-10-12');assert.equal(t.current!.value,230);
 assert.equal(t.avg4,(190+200+210+220)/4);assert.equal(t.prior4,(150+160+170+180)/4);
 assert.equal(t.verdict,'Rising');
 assert.equal(t.quarter,null,'13 weeks back is before the history');
 assert.deepEqual(trend([{date:'2026-07-13',value:110,complete:true},...ws]).quarter,{from:'2026-07-13',change:1},'13 weeks before Oct 12 is Jul 13');
 assert.deepEqual(t.year,{from:'2026-07-20',multiple:2.2,weeks:12},'no year of history: the earliest complete week');
 const flat=trend(ws.map(w=>({...w,value:100})));assert.equal(flat.verdict,'Flat');assert.equal(flat.growth4,0);
 assert.equal(trend(ws.slice(0,5)).growth4,null);
 assert.deepEqual(weekPoints(S(OR_TOTAL,['2026-10-19','2026-10-26'],[5,6]),'2026-10-31').map(w=>w.complete),[true,false]);
});

test('weekly tokens split by named lab or by region; the trailing week by region',()=>{
 const ws:WeekPoint[]=[{date:'2026-10-05',value:120,complete:true},{date:'2026-10-12',value:50,complete:false}];
 const labs={deepseek:S(orLabSeriesId('deepseek'),['2026-10-05'],[60],{region:'China'}),openai:S(orLabSeriesId('openai'),['2026-10-05'],[30],{region:'US'}),
  nvidia:S(orLabSeriesId('nvidia'),['2026-10-05'],[5],{region:'US'}),others:S(orLabSeriesId('others'),['2026-10-05'],[25],{region:'Other'})};
 assert.deepEqual(splitWeeks(ws,labs,'lab'),[{date:'2026-10-05',deepseek:60,openai:30,other:30}],'complete weeks only; unnamed labs fold into other');
 assert.deepEqual(splitWeeks(ws,labs,'region'),[{date:'2026-10-05',china:60,us:35,other:25}]);
 const snap=parseModels(models) as Snapshot;
 assert.deepEqual(regionShares(snap).map(r=>[r.region,r.share]),[['China',0.7],['US',0.25],['Europe',0.05],['Other',0]]);
 assert.deepEqual(regionShares(undefined),[]);
});

test('the companies\' own figures: users, tokens and messages from Epoch, each against its own previous figure',()=>{
 const csv=parseCsv('Company,Active users,Active users time period,Daily tokens,Daily messages,Date,Source 1,Source 2,Graph note,Product,Confidence,Exclude from graph view,Source type\n'+
  'OpenAI,800000000,Weekly,,,2025-10-06,https://a.example/1,,,ChatGPT,Confident,,Company disclosure\n'+
  'OpenAI,1200000000,Weekly,,3000000000,2026-09-29,https://a.example/2,,,ChatGPT,Confident,,Company disclosure\n'+
  'Google,,,43000000000000,,2025-09-30,https://g.example,,All products,Google (all AI products),Likely,,Company disclosure\n'+
  'Hidden,5,Weekly,,,2025-01-01,,,,X,Likely,True,Other\n');
 const rows=buildCompanies({usage:csv,revenue:[],funding:[],staff:[],compute:[]}) as EconCompany[];
 assert.deepEqual(rows.map(r=>[r.company,r.metric,r.value,r.url]).sort(),[['Google','Daily tokens',43e12,'https://g.example'],['OpenAI','Daily messages',3e9,'https://a.example/2'],
  ['OpenAI','Weekly active users',1.2e9,'https://a.example/2'],['OpenAI','Weekly active users',8e8,'https://a.example/1']]);
 assert.equal((rows.find(r=>r.company==='Google') as EconCompany&{note?:string}).note,'All products');
 const r=reportedUsage(rows),wau=r.find(x=>x.metric==='Weekly active users')!;
 assert.deepEqual([wau.latest.value,wau.previous,wau.change],[1.2e9,{date:'2025-10-06',value:8e8},0.5]);
 assert.equal(r.find(x=>x.metric==='Daily tokens')!.change,null);
 assert.deepEqual([tokens(188.04e12),tokens(4.6e9,0),tokens(1.2e15),tokens(null)],['188.0T','5B','1.2Q','—']);
});

test('OpenRouter fetcher: the total and per-lab series, the model and app lists on the total; a failed list keeps the stored copy',async()=>{
 const now=new Date('2026-10-31T12:00:00Z'),calls:string[]=[];
 const answer=(fail:boolean):Fetch=>async url=>{calls.push(url);return url===OPENROUTER.chart?Response.json(chart):url===OPENROUTER.models?(fail?new Response('nope',{status:503}):Response.json(models)):Response.json(apps);};
 const out=await FETCHERS.openrouter({fetch:answer(false),now,status:emptyStatus('openrouter'),stored:{}});
 assert.deepEqual(calls,[OPENROUTER.chart,OPENROUTER.models,OPENROUTER.apps]);
 const total=out.series.find(s=>s.id===OR_TOTAL)!;
 assert.deepEqual([total.frequency,total.dates,total.values],['weekly',['2026-10-05'],[120]],'the window\'s first week is partial');
 assert.equal((total.meta!.snapshot as Snapshot).total,100);
 assert.deepEqual(out.series.map(s=>s.id).sort(),[OR_TOTAL,...['alibaba-qwen','anthropic','deepseek','openai','others'].map(orLabSeriesId)].sort());
 assert.equal(out.series.find(s=>s.id===orLabSeriesId('anthropic'))!.values[0],0,'not in that week\'s top 9');
 const again=await FETCHERS.openrouter({fetch:answer(true),now,status:emptyStatus('openrouter'),stored:{[OR_TOTAL]:total}});
 assert.match(again.warnings[0],/HTTP 503\. The stored model list is kept/);
 assert.equal((again.series.find(s=>s.id===OR_TOTAL)!.meta!.snapshot as Snapshot).total,100);
});
