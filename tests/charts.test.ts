import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_SITES, APPLE_CHART, APPLE_CHART_V2, APP_DAYS, SITES_TOP, TRANCO_API, appEntity, appSeriesId, chartsFetcher, chartsView, isAiApp, mergePoints, parseAppleChart, parseItunesChart,
  parseTrancoCsv, parseTrancoList, parseTrancoRanks, siteEntity, siteSeriesId, topMovers } from '../lib/charts';
import { FETCHERS } from '../lib/fetchers';
import { SOURCES } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

// Apple's feed as it came on November 27, 2026 (trimmed to four apps and the fields read).
const app=(id:string,name:string,artistName:string,genres:string[]=[],releaseDate='2026-09-08')=>({id,name,artistName,releaseDate,url:`https://apps.apple.com/us/app/x/id${id}`,
  artworkUrl100:'https://is1-ssl.mzstatic.com/x.png',kind:'apps',genres:genres.map(name=>({genreId:'6007',name,url:''}))});
const FEED={feed:{title:'Top Free Apps',updated:'Fri, 27 Nov 2026 05:22:17 +0000',results:[app('6741796873','TikTok Pro - Events','TikTok Ltd.',[],'2026-06-03'),
  app('6760173601','Muse from Meta','Meta Platforms, Inc.'),app('6448311069','ChatGPT','OpenAI OpCo, LLC',[],'2023-05-18'),
  app('6473753684','Claude by Anthropic','Anthropic PBC',['Productivity','Business'],'2024-05-01')]}};

// The iTunes feed's shape (the same chart, read first), trimmed: one link as a list, one as a lone object.
const entry=(id:string,name:string,artist:string,genre:string,released:string,list=true)=>{const link={attributes:{rel:'alternate',type:'text/html',href:`https://apps.apple.com/us/app/x/id${id}?uo=2`}};
  return {'im:name':{label:name},'im:artist':{label:artist},id:{label:'',attributes:{'im:id':id,'im:bundleId':'x'}},category:{attributes:{'im:id':'6007',label:genre}},
    'im:releaseDate':{label:`${released}T00:00:00-07:00`},link:list?[link,{attributes:{rel:'enclosure',href:'https://is1-ssl.mzstatic.com/x.png'}}]:link,summary:{label:'…'}};};
const ITUNES={feed:{updated:{label:'2026-11-26T21:39:10-07:00'},entry:[entry('6741796873','TikTok Pro - Events','TikTok Ltd.','Entertainment','2026-06-03'),
  entry('6760173601','Muse from Meta','Meta Platforms, Inc.','Productivity','2026-09-08'),entry('6448311069','ChatGPT','OpenAI OpCo, LLC','Productivity','2023-05-18',false),
  entry('6473753684','Claude by Anthropic','Anthropic PBC','Productivity','2024-05-01')]}};

test('Apple chart (iTunes feed): the same apps, ranks and dates as the newer feed',()=>{
  const {updated,apps}=parseItunesChart(ITUNES);
  assert.equal(updated,'2026-11-26T21:39:10-07:00');
  assert.deepEqual(apps.map(a=>[a.rank,a.id,a.name,a.developer,a.released]),parseAppleChart(FEED).apps.map(a=>[a.rank,a.id,a.name,a.developer,a.released]));
  assert.deepEqual([apps[1].url,apps[2].url,apps[1].genres],['https://apps.apple.com/us/app/x/id6760173601','https://apps.apple.com/us/app/x/id6448311069',['Productivity']]);
  assert.throws(()=>parseItunesChart({feed:{entry:[]}}),/changed shape/);
});

test('Apple chart: ranks in feed order, AI apps by developer or product name',()=>{
  const {updated,apps}=parseAppleChart(FEED);
  assert.equal(updated,'Fri, 27 Nov 2026 05:22:17 +0000');
  assert.deepEqual(apps.map(a=>[a.rank,a.name]),[[1,'TikTok Pro - Events'],[2,'Muse from Meta'],[3,'ChatGPT'],[4,'Claude by Anthropic']]);
  assert.deepEqual(apps[3].genres,['Productivity','Business']);assert.equal(apps[2].released,'2023-05-18');
  assert.deepEqual(apps.map(a=>isAiApp(a.name,a.developer)),[false,true,true,true]);
  assert.equal(isAiApp('Google Gemini','Google'),true);assert.equal(isAiApp('Google Maps','Google'),false);assert.equal(isAiApp('Instagram','Instagram, Inc.'),false);
  assert.throws(()=>parseAppleChart({feed:{results:[]}}),/changed shape/);
});

test('chart lines: one fixed colour slot per company, the same for apps and sites',()=>{
  assert.deepEqual(appEntity('Muse from Meta'),{key:'muse',label:'Muse (Meta)',company:'Meta',dashed:false});
  assert.equal(appEntity('Meta AI')?.dashed,true);assert.equal(appEntity('Meta AI')?.company,'Meta');
  assert.equal(appEntity('Google Gemini')?.company,'Google');assert.equal(appEntity('Claude by Anthropic')?.company,'Anthropic');
  assert.equal(appEntity('Character AI: Chat, Talk, Text'),null);
  assert.equal(siteEntity('meta.ai')?.company,appEntity('Muse from Meta')?.company);assert.equal(siteEntity('cursor.com'),null);
});

test('Tranco: rank history oldest first, list ids, the top list in rank order',()=>{
  assert.deepEqual(parseTrancoRanks({domain:'meta.ai',ranks:[{date:'2026-11-26',rank:5492},{date:'2026-11-25',rank:5508},{date:'2026-10-19',rank:7138}]}),
    {dates:['2026-10-19','2026-11-25','2026-11-26'],values:[7138,5508,5492]});
  assert.deepEqual(parseTrancoRanks({domain:'nowhere.example',ranks:[]}),{dates:[],values:[]});
  assert.throws(()=>parseTrancoRanks({error:'x'}),/changed shape/);
  assert.equal(parseTrancoList({list_id:'PY22J',available:true}),'PY22J');assert.equal(parseTrancoList({list_id:'X',available:false}),null);
  assert.deepEqual(parseTrancoCsv('2,cloudflare.com\r\n1,google.com\n\nbad line\n3,amazonaws.com\n'),['google.com','cloudflare.com','amazonaws.com']);
});

test('merging and movers',()=>{
  const stored={dates:['2026-11-25','2026-11-26'],values:[9,8]} as Series;
  assert.deepEqual(mergePoints(stored,['2026-11-26','2026-11-27'],[7,3]),{dates:['2026-11-25','2026-11-26','2026-11-27'],values:[9,7,3]});
  assert.deepEqual(mergePoints(undefined,['2026-11-27'],[3]),{dates:['2026-11-27'],values:[3]});
  const now=['a.com','b.com','new.com','c.com','d.com'],before=['b.com','a.com','x.com','y.com','z.com','w.com','v.com','u.com','t.com','d.com','c.com'];
  const {climbers,entrants}=topMovers(now,before);
  // c.com 11 → 4 (2.75×) and d.com 10 → 5 (2×) climbed; a.com 2 → 1 (2×) too; b.com fell; new.com is new
  assert.deepEqual(climbers.map(m=>[m.domain,m.rank,m.was]),[['c.com',4,11],['a.com',1,2],['d.com',5,10]]);
  assert.deepEqual(entrants,[{domain:'new.com',rank:3,was:null}]);
});

test('the daily read: Apple\'s top 100 per app, Tranco per site and the top list; partial failures kept as warnings',async()=>{
  const now=new Date('2026-11-27T23:30:00Z'),urls:string[]=[],waits:number[]=[];
  const csv=(n:number,shift=0)=>Array.from({length:n},(_,i)=>`${i+1},site${i+shift}.com`).join('\n');
  const answer=(url:string):Response=>{
    if(url===APPLE_CHART)return Response.json(ITUNES);
    if(url===`${TRANCO_API}/ranks/domain/meta.ai`)return Response.json({domain:'meta.ai',ranks:[{date:'2026-11-26',rank:5492},{date:'2026-11-25',rank:5508}]});
    if(url===`${TRANCO_API}/ranks/domain/poe.com`)return new Response('',{status:429});
    if(url===`${TRANCO_API}/ranks/domain/grok.com`)return urls.filter(u=>u===url).length>1?Response.json({domain:'grok.com',ranks:[{date:'2026-11-26',rank:1925}]}):new Response('',{status:429,headers:{'Retry-After':'2'}});
    if(url.includes('/ranks/domain/'))return Response.json({domain:'x',ranks:[]});
    if(url===`${TRANCO_API}/lists/date/2026-11-26`)return Response.json({list_id:'NEW',available:true});
    if(url===`${TRANCO_API}/lists/date/2026-10-29`)return Response.json({list_id:'OLD',available:true});
    if(url==='https://tranco-list.eu/download/NEW/1000')return new Response(csv(1000));
    if(url==='https://tranco-list.eu/download/OLD/1000')return new Response(csv(1000,3));
    return new Response('',{status:404});
  };
  const stored={[appSeriesId('6448311069')]:{id:appSeriesId('6448311069'),source:'charts',title:'',unit:'Rank',frequency:'daily',fetchedAt:'',dates:['2026-11-26'],values:[4]} as Series};
  const out=await chartsFetcher(async ms=>{waits.push(ms);})({fetch:async url=>{urls.push(url);return answer(url);},now,status:emptyStatus('charts'),stored});
  const by=Object.fromEntries(out.series.map(s=>[s.id,s]));
  assert.deepEqual(by[appSeriesId('6448311069')].dates,['2026-11-26','2026-11-27']);assert.deepEqual(by[appSeriesId('6448311069')].values,[4,3]);
  assert.equal(by[appSeriesId('6760173601')].meta?.ai,true);assert.equal(by[appSeriesId('6741796873')].meta?.ai,false);
  assert.deepEqual([by[APP_DAYS].dates,by[APP_DAYS].values],[['2026-11-27'],[4]]);
  assert.deepEqual(by[siteSeriesId('meta.ai')].values,[5508,5492]);assert.equal(by[siteSeriesId('chatgpt.com')],undefined);  // outside the top million: nothing stored
  const top=by[SITES_TOP].meta as {date:string;compared:string;entrants:unknown[];top:string[]};
  assert.deepEqual([top.date,top.compared,top.top.length,top.entrants.length],['2026-11-26','2026-10-29',100,3]);
  assert.match(out.warnings[0],/poe\.com \(Tranco \(poe\.com\) returned HTTP 429\.\)/);  // still refused after one retry
  assert.deepEqual(by[siteSeriesId('grok.com')].values,[1925]);assert.ok(waits.includes(2000),'a 429 waits as long as Retry-After asks');
  assert.ok(waits.length>=AI_SITES.length-1&&waits.every(ms=>ms>=1000),'Tranco is asked about once a second');
  await assert.rejects(()=>chartsFetcher(async()=>{})({fetch:async()=>new Response('',{status:503}),now,status:emptyStatus('charts'),stored:{}}),/No rankings came back/);
  // The iTunes feed down: the newer feed stands in
  const fallback=await chartsFetcher(async()=>{})({fetch:async url=>url===APPLE_CHART_V2?Response.json(FEED):new Response('',{status:503}),now,status:emptyStatus('charts'),stored:{}});
  assert.deepEqual(fallback.series.find(x=>x.id===APP_DAYS)?.values,[4]);
  assert.match(fallback.warnings[0],/^Could not refresh chatgpt\.com/);
  assert.equal(FETCHERS.charts.name,'fetchCharts');assert.equal(SOURCES.charts.short,'Rankings');
});

test('the view: moves since the last read and a week before, movers, AI lines in company order',()=>{
  const s=(id:string,dates:string[],values:number[],meta:Record<string,unknown>={}):Series=>({id,source:'charts',title:id,unit:'Rank',frequency:'daily',fetchedAt:'',dates,values,meta});
  const D=['2026-11-20','2026-11-26','2026-11-27'];
  const series:Record<string,Series>=Object.fromEntries(Object.values({  // keyed by id, as the store reads them
    days:s(APP_DAYS,D,[100,100,100]),
    a:s(appSeriesId('1'),D,[40,5,3],{name:'Muse from Meta',developer:'Meta Platforms, Inc.',ai:true}),
    b:s(appSeriesId('2'),D,[1,1,1],{name:'ChatGPT',developer:'OpenAI OpCo, LLC',ai:true}),
    c:s(appSeriesId('3'),['2026-11-27'],[2],{name:'TikTok Pro - Events',developer:'TikTok Ltd.',ai:false}),
    d:s(appSeriesId('4'),['2026-11-20','2026-11-26'],[2,50],{name:'Old Game',developer:'X',ai:false}),
    e:s(appSeriesId('5'),['2026-11-26','2026-11-27'],[9,12],{name:'Claude by Anthropic',developer:'Anthropic PBC',ai:true}),
    m:s(siteSeriesId('meta.ai'),['2026-10-29','2026-11-19','2026-11-26'],[7000,6000,5492],{domain:'meta.ai'}),
    g:s(siteSeriesId('chatgpt.com'),['2026-11-26'],[109],{domain:'chatgpt.com'}),
    t:s(SITES_TOP,['2026-11-26'],[1000],{date:'2026-11-26',compared:'2026-10-29',climbers:[{domain:'c.com',rank:4,was:11}],entrants:[]}),
  }).map(x=>[x.id,x]));
  const v=chartsView(series,'2026-11-27T23:30:00Z');
  assert.deepEqual([v.apps.day,v.apps.prevDay,v.apps.weekDay],['2026-11-27','2026-11-26','2026-11-20']);
  assert.deepEqual(v.apps.rows.map(r=>[r.name,r.rank,r.prev,r.week]),[['ChatGPT',1,1,1],['TikTok Pro - Events',2,null,null],['Muse from Meta',3,5,40],['Claude by Anthropic',12,9,null]]);
  assert.deepEqual(v.apps.climbers.map(r=>r.name),['Muse from Meta']);
  assert.deepEqual(v.apps.entrants.map(r=>r.name),['TikTok Pro - Events','Claude by Anthropic']);
  assert.deepEqual(v.apps.dropped.map(r=>[r.name,r.was]),[['Old Game',2]]);
  assert.deepEqual(v.apps.ai.map(l=>l.entity.company),['OpenAI','Anthropic','Meta']);  // fixed company order, not rank
  assert.deepEqual(v.sites.rows.map(r=>[r.domain,r.rank,r.week,r.month]),[['chatgpt.com',109,null,null],['meta.ai',5492,6000,7000]]);
  assert.deepEqual(v.sites.lines.map(l=>l.name),['chatgpt.com','meta.ai']);
  assert.equal(v.sites.top?.climbers[0].domain,'c.com');
  // One read so far: no comparison yet
  const first=chartsView({[APP_DAYS]:s(APP_DAYS,['2026-11-27'],[100]),[appSeriesId('2')]:s(appSeriesId('2'),['2026-11-27'],[1],{name:'ChatGPT',ai:true})});
  assert.deepEqual([first.apps.prevDay,first.apps.weekDay,first.apps.climbers.length,first.apps.rows[0].prev],[null,null,0,null]);
  assert.deepEqual(chartsView({}).apps.rows,[]);
});
