import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeXml, newsSearchUrl, parseRss, type Headline } from '../lib/labs/news';
import { SECONDARY, parseHeadline } from '../lib/labs/claims';
import { clusterClaims, confidence, labSummary, pending, promote, runRateOn, runRateOnBasis } from '../lib/labs/triangulate';
import { epochClaims, outletOf } from '../lib/labs/epoch';
import { findingClaim, findingSchema } from '../lib/labs/findings';
import { QUERIES, rebuild, reparse, scan, scanDue } from '../lib/labs/scan';
import { SEED, mergeSeed } from '../lib/labs/seed';
import { emptyScan, type Claim, type Point, type Source } from '../lib/labs/types';

// Real Google News headlines (August–October 2026, plus three from 2025–26 for projections and past years), read as the
// scan reads them. Each expectation was written by hand from the headline.
const HEADLINES:Headline[]=JSON.parse(readFileSync(new URL('./fixtures/lab-headlines.json',import.meta.url),'utf8')).map((h:Omit<Headline,'id'|'outletUrl'>)=>({...h,id:h.url,outletUrl:null}));
const SEEN='2026-10-29T00:00:00.000Z';
const claimsOf=(i:number)=>parseHeadline(HEADLINES[i],SEEN);
type Want=Partial<Claim>&Pick<Claim,'lab'|'metric'|'value'|'asOf'|'origin'>;
const B=1e9;
const WANT:Record<number,Want>={
 0:{lab:'openai',metric:'run-rate',value:40*B,qualifier:'over',asOf:'2026-08-13',origin:'Bloomberg',attribution:'report'},
 1:{lab:'anthropic',metric:'run-rate',value:65*B,asOf:'2026-07-31',asOfText:'July',origin:'CNBC',attribution:'report'},
 2:{lab:'anthropic',metric:'run-rate',value:65*B,qualifier:'over',asOf:'2026-08-17',origin:'Reuters'},
 3:{lab:'openai',metric:'run-rate',value:70*B,qualifier:'under',asOf:'2026-09-29',origin:'Axios'},
 4:{lab:'openai',metric:'run-rate',value:70*B,qualifier:'under',asOf:'2026-09-29',origin:'Axios',outlet:'Bloomberg'},
 5:{lab:'openai',metric:'run-rate',value:70*B,qualifier:'under',asOf:'2026-09-29',origin:'Reuters'},
 6:{lab:'openai',metric:'run-rate',value:70*B,qualifier:'under',asOf:'2026-09-29',origin:SECONDARY},
 7:{lab:'openai',metric:'run-rate',value:70*B,asOf:'2026-09-29',origin:SECONDARY},
 8:{lab:'openai',metric:'run-rate',value:50*B,qualifier:'under',asOf:'2026-09-30',asOfText:'September',origin:'Reuters'},
 9:{lab:'openai',metric:'run-rate',value:50*B,qualifier:'under',asOf:'2026-10-08',origin:'The Information'},
 10:{lab:'openai',metric:'run-rate',value:50*B,asOf:'2026-10-08',origin:'Financial Times',outlet:'Investing'},
 11:{lab:'openai',metric:'run-rate',value:50*B,qualifier:'under',asOf:'2026-10-08',origin:'Bloomberg'},
 12:{lab:'openai',metric:'run-rate',value:50*B,asOf:'2026-10-08',origin:SECONDARY},
 13:{lab:'openai',metric:'run-rate',value:50*B,asOf:'2026-10-09',origin:SECONDARY},
 14:{lab:'openai',metric:'projection',projects:'run-rate',value:70*B,asOf:'2026-12-31',period:null,origin:'Bloomberg'},
 15:{lab:'openai',metric:'projection',projects:'run-rate',value:70*B,asOf:'2026-12-31',origin:'Bloomberg'},
 16:{lab:'anthropic',metric:'revenue',value:16.8*B,asOf:'2026-09-30',period:'2026-Q3',origin:'Anthropic',attribution:'company'},
 17:{lab:'anthropic',metric:'revenue',value:16.8*B,asOf:'2026-09-30',period:'2026-Q3',origin:'Financial Times'},
 18:{lab:'anthropic',metric:'revenue',value:16.8*B,asOf:'2026-09-30',period:'2026-Q3',origin:'Bloomberg'},
 19:{lab:'anthropic',metric:'revenue',value:17*B,qualifier:'under',asOf:'2026-09-30',period:'2026-Q3',origin:'Anthropic',attribution:'company'},
 20:{lab:'anthropic',metric:'revenue',value:16.8*B,asOf:'2026-09-30',period:'2026-Q3',origin:'CNBC',attribution:'report'},
 21:{lab:'anthropic',metric:'revenue',value:16.3*B,asOf:'2026-06-30',period:'2026-H1',origin:'Anthropic',attribution:'company'},
 22:{lab:'anthropic',metric:'revenue',value:16.3*B,asOf:'2026-06-30',period:'2026-H1',origin:'Anthropic',attribution:'company'},
 23:{lab:'anthropic',metric:'revenue',value:16.3*B,asOf:'2026-06-30',period:'2026-H1',origin:'The Wall Street Journal'},
 24:{lab:'anthropic',metric:'revenue',value:4.6*B,asOf:'2025-12-31',period:'2025',origin:'The Verge'},
 25:{lab:'openai',metric:'revenue',value:13*B,asOf:'2025-12-31',period:'2025',origin:SECONDARY},
 26:{lab:'anthropic',metric:'projection',projects:'revenue',value:70*B,asOf:'2028-12-31',period:'2028',origin:'The Information'},
 27:{lab:'openai',metric:'projection',projects:'run-rate',value:20*B,qualifier:'over',asOf:'2025-12-31',origin:'OpenAI',attribution:'company'},
 28:{lab:'openai',metric:'run-rate',value:20*B,qualifier:'over',asOf:'2025-12-31',origin:'OpenAI',attribution:'company'},
 29:{lab:'openai',metric:'run-rate',value:25*B,qualifier:'over',asOf:'2026-03-04',origin:'The Information',outlet:'Reuters'},
 // "closer to US$50 billion than reported US$70 billion: FT": the $70B is the figure it is compared with.
 47:{lab:'openai',metric:'run-rate',value:50*B,asOf:'2026-10-09',origin:'Financial Times',outlet:'The Business Times'},
};
// Headlines with dollar figures that are not a lab's revenue: a gap ("$20 billion less than"), a comparison ("falls short
// of"), an outsider's guess, a partner's revenue from a lab, a valuation, compute spending, a market size, a product's
// revenue, a figure with no metric, someone else's loss, a funding round, another company's revenue with the lab as object.
const NONE=[30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46];

test('Google News feed: items newest first, outlet split off the title, entities decoded',()=>{
 const items=parseRss(readFileSync(new URL('./fixtures/google-news-sample.xml',import.meta.url),'utf8'));
 assert.equal(items.length,3);
 assert.deepEqual(items.map(i=>i.outlet).sort(),['Axios','Financial Times','Yahoo Finance']);
 const ft=items.find(i=>i.outlet==='Financial Times')!;
 assert.equal(ft.title,'Anthropic tells investors quarterly revenue up nearly 50% to $16.8bn ahead of IPO');
 assert.equal(ft.outletUrl,'https://www.ft.com');
 assert.match(ft.url,/^https:\/\/news\.google\.com\/rss\/articles\//);
 assert.match(ft.published,/^\d{4}-\d{2}-\d{2}T/);
 assert.ok(items.every((x,i)=>i===0||items[i-1].published>=x.published));
 assert.equal(decodeXml('S&amp;P &#8217;26 &#x24;5B <![CDATA[a<b]]>'),'S&P ’26 $5B a<b');
 assert.equal(newsSearchUrl('OpenAI ARR'),'https://news.google.com/rss/search?q=OpenAI%20ARR%20when%3A7d&hl=en-US&gl=US&ceid=US:en');
});

test('Headlines: each real revenue headline gives one claim with its lab, metric, value, as-of day and origin',()=>{
 for(const [i,want] of Object.entries(WANT)){
  const got=claimsOf(Number(i)),h=HEADLINES[Number(i)].title;
  assert.equal(got.length,1,`${h}: ${got.length} claims`);
  const {outlet,...rest}=want;
  for(const [k,v] of Object.entries(rest))assert.deepEqual(got[0][k as keyof Claim],v,`${h}: ${k}`);
  if(outlet)assert.equal(got[0].outlet,outlet,`${h}: outlet`);
  if(!('qualifier' in want))assert.equal(got[0].qualifier,null,`${h}: qualifier`);
 }
});

test('Headlines: valuations, funding, spending, gaps, guesses and partners’ revenue give no claim',()=>{
 for(const i of NONE)assert.deepEqual(claimsOf(i),[],HEADLINES[i].title);
 // Two figures in one headline: only the revenue one counts.
 assert.deepEqual(claimsOf(13).map(c=>c.value),[50*B]);
 assert.deepEqual(claimsOf(22).map(c=>c.value),[16.3*B]);
 assert.deepEqual(claimsOf(25).map(c=>c.value),[13*B]);
});

const all=()=>HEADLINES.flatMap(h=>parseHeadline(h,SEEN));
const find=(cs:ReturnType<typeof clusterClaims>,lab:string,metric:string,value:number)=>cs.find(c=>c.lab===lab&&c.metric===metric&&Math.abs(c.value-value)/value<0.05)!;

test('Triangulation: distinct origins decide confidence; repeats of one report and secondary coverage add nothing',()=>{
 const clusters=clusterClaims(all(),[]);
 // OpenAI "nears $70B": Axios's scoop, Bloomberg citing Axios, Reuters's own source, plus aggregators → two origins.
 const seventy=find(clusters,'openai','run-rate',70*B);
 assert.equal(seventy.claims.length,5);
 assert.deepEqual([...seventy.origins].sort(),[SECONDARY,'Axios','Reuters']);
 assert.equal(seventy.confidence,'likely');
 // The correction a week later: Reuters, The Information, the FT (via Investing.com) and Bloomberg → confirmed.
 const fifty=find(clusters,'openai','run-rate',50*B);
 assert.equal(fifty.confidence,'confirmed');
 assert.deepEqual(fifty.origins.filter(o=>o!==SECONDARY).sort(),['Bloomberg','Financial Times','Reuters','The Information']);
 // Anthropic's Q3 revenue ($16.8B and "nearly $17B" are one figure): the company said it → confirmed.
 const q3=clusters.find(c=>c.lab==='anthropic'&&c.period==='2026-Q3')!;
 assert.equal(q3.claims.length,5);assert.equal(q3.confidence,'confirmed');
 // Bloomberg's year-end target and Yahoo repeating Bloomberg: one origin.
 const target=clusters.find(c=>c.lab==='openai'&&c.metric==='projection'&&c.asOf==='2026-12-31')!;
 assert.equal(target.claims.length,2);assert.deepEqual(target.origins,['Bloomberg']);assert.equal(target.confidence,'single');
 // Anthropic's $65B: CNBC (end of July) and Reuters (Aug 17) are one reading, two origins.
 assert.equal(find(clusters,'anthropic','run-rate',65*B).confidence,'likely');
 // The same headline under several outlets (syndication) is one origin.
 const synd=clusterClaims([0,1,2].map(n=>({...claimsOf(9)[0],id:`s${n}`,outlet:['Yahoo Finance','AOL','MSN'][n],origin:['Yahoo Finance','AOL','MSN'][n]})),[]);
 assert.equal(synd[0].origins.length,1);assert.equal(synd[0].confidence,'single');
});

const src=(origin:string,attribution:Source['attribution']='report'):Source=>({outlet:origin,url:`https://example.com/${encodeURIComponent(origin)}`,date:'2026-01-01',origin,attribution});
const point=(p:Partial<Point>&Pick<Point,'id'|'lab'|'value'|'asOf'>):Point=>({metric:'run-rate',qualifier:null,period:null,projects:null,reported:p.asOf,sources:[src('Bloomberg')],note:'',basis:null,...p});

test('Confidence rules: company statement, or 3 / 2 / 1 independent origins',()=>{
 assert.equal(confidence([src('Anthropic','company')]),'confirmed');
 assert.equal(confidence([src('Bloomberg'),src('Reuters'),src('The Information')]),'confirmed');
 assert.equal(confidence([src('Bloomberg'),src('Reuters')]),'likely');
 assert.equal(confidence([src('Bloomberg'),{...src('CNBC'),origin:'Bloomberg'}]),'single');
 assert.equal(confidence([src('Bloomberg'),src(SECONDARY)]),'single');
 assert.equal(confidence([src(SECONDARY)]),'single');
});

test('Promotion: confirmed figures join the history; repeats of a history point add new origins; the rest wait',()=>{
 const now=new Date(SEEN);
 const history=[point({id:'openai-70',lab:'openai',value:70*B,asOf:'2026-09-29',sources:[src('Axios')]})];
 const claims=all(),before=clusterClaims(claims,history);
 const {points,added,changed}=promote(before,history,now);
 // The $70B report gains Reuters (Bloomberg only repeated Axios) and becomes likely.
 assert.deepEqual(changed,['openai-70']);
 const seventy=points.find(p=>p.id==='openai-70')!;
 assert.deepEqual(seventy.sources.map(s=>s.origin),['Axios','Reuters']);
 assert.equal(seventy.sources[1].via,'scan');assert.equal(confidence(seventy.sources),'likely');
 // New confirmed figures: OpenAI's $50B, Anthropic's Q3 and H1 revenue, and Altman's and the CFO's statements on $20B.
 const got=points.filter(p=>added.includes(p.id));
 assert.deepEqual(got.map(p=>`${p.lab} ${p.metric} ${p.period??p.asOf} ${p.value/B}`).sort(),
  ['anthropic revenue 2026-H1 16.3','anthropic revenue 2026-Q3 16.8','openai projection 2025-12-31 20','openai run-rate 2025-12-31 20','openai run-rate 2026-10-08 50']);
 const fifty=got.find(p=>p.value===50*B)!;
 assert.equal(fifty.sources.length,4);assert.ok(fifty.sources.every(s=>s.via==='scan'&&s.origin!==SECONDARY));
 assert.equal(confidence(fifty.sources),'confirmed');
 // A second scan over the same headlines changes nothing.
 const again=promote(clusterClaims(claims,points),points,now);
 assert.deepEqual([again.added,again.changed],[[],[]]);
 // Pending: what is neither confirmed nor in the history and was seen in the last 60 days, newest first. OpenAI's $70B is in
 // the history now, so it is not pending; Anthropic's $65B (likely) waited until mid-October.
 const waiting=pending(clusterClaims(claims,points),points,now);
 assert.ok(waiting.length&&waiting.every(c=>c.confidence!=='confirmed'&&!c.match));
 assert.ok(waiting.every((c,i)=>i===0||waiting[i-1].last>=c.last));
 assert.ok(!waiting.some(c=>c.value===70*B&&c.metric==='run-rate'));
 assert.ok(!waiting.some(c=>c.value===65*B));
 assert.ok(pending(clusterClaims(claims,points),points,new Date('2026-10-15')).some(c=>c.lab==='anthropic'&&c.value===65*B&&c.confidence==='likely'));
 // Without the $70B point in the history, its claims wait, flagged as conflicting with the confirmed $50B.
 const without=points.filter(p=>p.id!=='openai-70'),flagged=pending(clusterClaims(claims,without),without,now).find(c=>c.value===70*B&&c.metric==='run-rate')!;
 assert.equal(flagged.conflict,fifty.id);
 // Claims older than 60 days drop out of pending.
 assert.ok(!pending(clusterClaims(claims,points),points,new Date('2027-03-01')).length);
});

test('Rebuild: a better parser corrects what earlier scans added; matches prefer the current point',()=>{
 const now=new Date(SEEN);
 // A point an earlier scan made from the "$20 billion less than previously reported" headline (once misread as a $20B
 // run-rate): the headline is still held but no longer gives a claim, so the point leaves.
 const gap=HEADLINES[30],stale=point({id:'scan-openai-run-rate-2026-10-08-2000',lab:'openai',value:20*B,asOf:'2026-10-08',
  sources:[{outlet:'Axios',url:gap.url,date:'2026-10-08',origin:'Axios',attribution:'report',via:'scan'}],added:'2026-10-28T00:00:00.000Z'});
 const old:Claim={...claimsOf(9)[0],id:'old',url:gap.url,title:gap.title,outlet:'Axios',value:20*B};
 assert.deepEqual(reparse([old]),[],'the stored headline read again gives nothing');
 const seed=[point({id:'rev-2025-press',lab:'anthropic',metric:'revenue',period:'2025',value:4.5*B,asOf:'2025-12-31',superseded:'rev-2025-s1'}),
  point({id:'rev-2025-s1',lab:'anthropic',metric:'revenue',period:'2025',value:4.585*B,asOf:'2025-12-31',sources:[src('Anthropic','company')]})];
 const out=rebuild([...seed,stale],reparse([old,...claimsOf(24)]),now,[gap.url,HEADLINES[24].url]);
 assert.deepEqual(out.removed,[stale.id]);
 // The Verge's "$4.6 billion last year" repeats the S-1's $4,585M, not the superseded press estimate of $4.5B.
 assert.deepEqual(out.changed,['rev-2025-s1']);
 assert.deepEqual(out.points.find(p=>p.id==='rev-2025-s1')!.sources.map(s=>s.origin),['Anthropic','The Verge']);
 // A scan point whose headlines aged out (not held any more) stays.
 assert.deepEqual(rebuild([...seed,stale],[],now,[]).removed,[]);
});

test('Growth: the latest confirmed run-rate against 6 and 12 months earlier, between reports on a log scale',()=>{
 const pts=[
  point({id:'a',lab:'anthropic',value:1*B,asOf:'2025-01-01',sources:[src('Anthropic','company')]}),
  point({id:'b',lab:'anthropic',value:4*B,asOf:'2025-07-01',sources:[src('Bloomberg'),src('Reuters')]}),
  point({id:'c',lab:'anthropic',value:16*B,asOf:'2026-01-01',sources:[src('Anthropic','company')]}),
  point({id:'d',lab:'anthropic',value:30*B,asOf:'2026-02-01',sources:[src('Moomoo')]}),
  point({id:'e',lab:'anthropic',value:99*B,asOf:'2025-10-01',sources:[src('Anthropic','company')],superseded:'c'}),
 ];
 assert.equal(runRateOn(pts,'anthropic','2025-07-01')!.value,4*B);
 const mid=runRateOn(pts,'anthropic','2025-04-01')!;
 assert.ok(Math.abs(mid.value-2*B)<0.02*B,'about halfway on a log scale');
 assert.deepEqual([mid.from.id,mid.to.id],['a','b']);
 assert.equal(runRateOn(pts,'anthropic','2024-06-01'),null);
 const s=labSummary(pts,'anthropic');
 assert.equal(s.latest!.id,'c');assert.equal(s.newer!.id,'d');
 assert.equal(s.back6!.day,'2025-07-01');assert.ok(Math.abs(s.back6!.growth-3)<1e-9);
 assert.equal(s.back12!.day,'2025-01-01');assert.ok(Math.abs(s.back12!.growth-15)<1e-9);
 assert.equal(labSummary(pts,'openai').latest,null);
});

test('Scan: every search is fetched, claims are kept once, and a failed search does not stop the others',async()=>{
 const xml=readFileSync(new URL('./fixtures/google-news-sample.xml',import.meta.url),'utf8');
 const urls:string[]=[];
 const fetch=async(url:string)=>{urls.push(url);return urls.length===2?new Response('busy',{status:503}):new Response(xml);};
 const out=await scan({fetch,now:new Date(SEEN),points:[],claims:[],status:emptyScan()});
 assert.equal(urls.length,QUERIES.length);
 assert.ok(urls.every(u=>u.includes('when%3A30d')),'the first scan looks back 30 days');
 assert.equal(out.queries[1].error,'Google News returned HTTP 503.');
 // The sample has two claims (the FT's Q3 figure and the S-1's $11.6B quarter); the Axios gap headline has none.
 assert.equal(out.claims.length,2);assert.equal(out.newClaims,2);
 const later=await scan({fetch:async(u:string)=>{urls.push(u);return new Response(xml);},now:new Date(SEEN),points:out.points,claims:out.claims,status:{...emptyScan(),scannedAt:SEEN}});
 assert.equal(later.newClaims,0);assert.ok(urls.at(-1)!.includes('when%3A7d'));
 await assert.rejects(scan({fetch:async()=>new Response('no',{status:500}),now:new Date(SEEN),points:[],claims:[],status:emptyScan()}),/every search failed/);
 // Due every 2.5 hours, or 30 minutes after a failure.
 const at=(min:number)=>new Date(Date.parse(SEEN)+min*60_000);
 assert.equal(scanDue(emptyScan(),at(0)),true);
 assert.equal(scanDue({...emptyScan(),attemptedAt:SEEN},at(149)),false);
 assert.equal(scanDue({...emptyScan(),attemptedAt:SEEN},at(150)),true);
 assert.equal(scanDue({...emptyScan(),attemptedAt:SEEN,error:'x'},at(30)),true);
});

test('Seed: loading keeps what the scan added and drops points no longer in the file',()=>{
 const seed=[point({id:'s1',lab:'openai',value:10*B,asOf:'2025-06-09'})];
 const stored=[{...seed[0],value:9*B,sources:[...seed[0].sources,{...src('Reuters'),via:'scan' as const}]},point({id:'old',lab:'openai',value:1,asOf:'2023-01-01'}),point({id:'scan-x',lab:'anthropic',value:5*B,asOf:'2025-08-01'})];
 const {points,removed}=mergeSeed(stored,seed);
 assert.deepEqual(points.map(p=>p.id),['s1','scan-x']);
 assert.equal(points[0].value,10*B,'the file wins');
 assert.deepEqual(points[0].sources.map(s=>s.origin),['Bloomberg','Reuters']);
 assert.deepEqual(removed,['old']);
});

test('Seed file: every point is sourced, typed and dated consistently',()=>{
 const pts=SEED.points;
 for(const p of pts){
  assert.ok(p.sources.every(s=>/^https:\/\//.test(s.url)),`${p.id}: https sources`);
  assert.ok(p.value<1e12,`${p.id}: no valuations`);
  assert.ok(p.reported>=p.asOf||p.metric==='projection'||p.metric==='run-rate'&&p.reported>=p.asOf.slice(0,7),`${p.id}: reported on or after its as-of day`);
  if(p.superseded)assert.ok(pts.some(q=>q.id===p.superseded),`${p.id}: superseded by a known point`);
 }
});

test('Bases: each lab\'s line and headline stay on its own basis; the other basis is read separately',()=>{
 const pts=[point({id:'op-net',lab:'openai',value:50*B,asOf:'2026-09-30',sources:[src('OpenAI','company')]}),
  point({id:'op-gross',lab:'openai',value:70*B,asOf:'2026-10-05',basis:'gross',sources:[src('Axios'),src('Reuters')]}),
  point({id:'an-old',lab:'anthropic',value:65*B,asOf:'2026-07-31',sources:[src('Anthropic','company')]}),
  point({id:'an-new',lab:'anthropic',value:100*B,asOf:'2026-09-18',sources:[src('The New York Times')]})];
 assert.equal(labSummary(pts,'openai').latest?.id,'op-net','the gross $70B is newer but on the other basis');
 assert.equal(runRateOn(pts,'openai','2026-10-05')?.value,undefined,'no own-basis point after Sep 30');
 assert.deepEqual([runRateOnBasis(pts,'openai','gross')?.point.id,runRateOnBasis(pts,'openai','gross')?.confidence],['op-gross','likely'],'no confirmed gross figure: the latest');
 const an=runRateOnBasis(pts,'anthropic','gross')!;
 assert.deepEqual([an.point.id,an.newer?.id],['an-old','an-new'],'the latest confirmed, with the newer single-source figure beside it');
 assert.equal(runRateOnBasis(pts,'anthropic','net'),null);
 assert.equal(SEED.points.find(p=>p.id==='openai-rr-2026-09-29-70b')?.basis,'gross');
 assert.equal(SEED.points.find(p=>p.id==='openai-rr-2026-09-29-70b')?.superseded,undefined,'on another basis, not wrong');
});

test('Epoch AI records: run-rates only, origin is the outlet Epoch cites (or the lab), never Epoch itself',()=>{
 const row=(id:string,o:Partial<{company:string;metric:string;definition:string;value:number;source_type:string;url:string;reported:string}>)=>({id,company:'OpenAI',metric:'Revenue',definition:'Annualized run rate',date:'2026-09-30',value:50*B,source_type:'Media report',url:'https://www.ft.com/content/x',...o});
 const c=epochClaims([row('a',{}),row('b',{company:'Anthropic',source_type:'Company disclosure',url:'https://www.anthropic.com/news/x',reported:'2026-10-02'}),
  row('c',{url:'https://epoch.ai/data/ai-companies'}),row('d',{url:'https://money.usnews.com/x'}),row('e',{definition:'Period interpolation'}),row('f',{company:'xAI'}),row('g',{metric:'Staff'})],SEEN);
 assert.deepEqual(c.map(x=>[x.id,x.lab,x.origin,x.attribution,x.outlet]),[['epoch:a','openai','Financial Times','report','Financial Times'],['epoch:b','anthropic','Anthropic','company','Anthropic'],
  ['epoch:c','openai',SECONDARY,'report','Epoch AI'],['epoch:d','openai',SECONDARY,'report','money.usnews.com']]);
 assert.equal(c[1].published,'2026-10-02','dated by when it became public');assert.equal(c[2].url,'https://epoch.ai/data/ai-companies#c','a link of its own');
 assert.equal(outletOf('https://www.theinformation.com/articles/x'),'The Information');
 // A record repeating a point adds its origin once, marked as Epoch's; it never adds a second copy of an origin already there.
 const fifty=point({id:'op-50',lab:'openai',value:50*B,asOf:'2026-09-30',sources:[src('Bloomberg')]});
 const out=promote(clusterClaims([c[0]],[fifty]),[fifty],new Date(SEEN));
 assert.deepEqual(out.points[0].sources.map(s=>[s.origin,s.via]),[['Bloomberg',undefined],['Financial Times','epoch']]);
 assert.deepEqual(promote(clusterClaims([c[0]],out.points),out.points,new Date(SEEN)).changed,[]);
});

test('Run finds: validated, origin by attribution and citation, referral codes dropped; a confirmed gross find keeps its basis',()=>{
 const f=findingSchema.parse({lab:'OpenAI',value_b:72,as_of:'2026-10-20',basis:'gross',outlet:'The Information',url:'https://www.theinformation.com/articles/x?rc=abc',
  title:'OpenAI gross run-rate $72B',published:'2026-10-21',attribution:'report'});
 const c=findingClaim(f,SEEN);
 assert.deepEqual([c.lab,c.value,c.origin,c.url,c.basis,c.id.startsWith('run:')],['openai',72*B,'The Information','https://www.theinformation.com/articles/x','gross',true]);
 assert.equal(findingClaim({...f,attribution:'report',outlet:'Yahoo Finance',cited:'Bloomberg'},SEEN).origin,'Bloomberg');
 assert.equal(findingClaim({...f,outlet:'Some Blog'},SEEN).origin,SECONDARY);
 const company=findingClaim({...f,attribution:'company',outlet:'OpenAI',url:'https://openai.com/index/x'},SEEN);
 const out=promote(clusterClaims([company],[]),[],new Date(SEEN));
 assert.equal(out.added.length,1);
 assert.deepEqual([out.points[0].basis,out.points[0].sources[0].via,out.points[0].note],['gross','run','From the compute tracker\'s daily run.']);
 assert.ok(!findingSchema.safeParse({...f,value_b:-1}).success);
});
