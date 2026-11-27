import test from 'node:test';
import assert from 'node:assert/strict';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { backlogFacts, backlogSeriesId, cloudChartRows, cloudQuarters, cloudRows, cloudSeriesId, conceptBacklog, filings, lineFacts, mergeFacts, mergeInstants, parseInstance, yearEarlier } from '../lib/cloud';
import { conceptUrl } from '../lib/sec';
import { emptyStatus, type Series } from '../lib/series';

// The big clouds' revenue from the companies' XBRL filings: contexts and facts, the line's member alone (Alphabet's neutral
// "operating segments" member allowed), Q4 from the 10-K, backlog totals, and the fetcher's read-once history.
const ctx=(id:string,members:[string,string][],period:string)=>`<xbrli:context id="${id}"><xbrli:entity><xbrli:identifier scheme="x">1</xbrli:identifier>${members.length?`<xbrli:segment>${members.map(([d,m])=>`<xbrldi:explicitMember dimension="${d}">${m}</xbrldi:explicitMember>`).join('')}</xbrli:segment>`:''}</xbrli:entity><xbrli:period>${period}</xbrli:period></xbrli:context>`;
const dur=(a:string,b:string)=>`<xbrli:startDate>${a}</xbrli:startDate><xbrli:endDate>${b}</xbrli:endDate>`,at=(d:string)=>`<xbrli:instant>${d}</xbrli:instant>`;
const SEG='us-gaap:StatementBusinessSegmentsAxis',AWS='amzn:AmazonWebServicesSegmentMember';
const REV='us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax';
const fact=(concept:string,ref:string,v:string)=>`<${concept} contextRef="${ref}" unitRef="usd" decimals="-6">${v}</${concept}>`;
const q3=`<xbrli:xbrl>${[
  ctx('c1',[[SEG,AWS]],dur('2026-07-01','2026-09-30')),ctx('c2',[[SEG,AWS]],dur('2025-07-01','2025-09-30')),ctx('c3',[[SEG,AWS]],dur('2026-01-01','2026-09-30')),
  ctx('c4',[[SEG,AWS],['srt:StatementGeographicalAxis','country:US']],dur('2026-07-01','2026-09-30')),
  ctx('c5',[['srt:ConsolidationItemsAxis','us-gaap:OperatingSegmentsMember'],[SEG,AWS]],dur('2026-07-01','2026-09-30')),
  ctx('i1',[],at('2026-09-30')),ctx('i2',[['x:Axis','amzn:OpenAIGroupPBCMember']],at('2026-03-31')),
].join('')}${fact(REV,'c1','45984000000')}${fact(REV,'c2','33006000000')}${fact(REV,'c3','125803000000')}${fact(REV,'c4','999')}
${fact('us-gaap:OperatingIncomeLoss','c5','17773000000')}${fact('us-gaap:RevenueRemainingPerformanceObligation','i1','578000000000')}${fact('us-gaap:RevenueRemainingPerformanceObligation','i2','38000000000')}</xbrli:xbrl>`;

test('instance facts: the member alone (or with the neutral segments member); geography splits left out',()=>{
 const inst=parseInstance(q3);
 assert.equal(inst.contexts.size,7);
 const rev=lineFacts(inst,AWS,'revenue',{form:'10-Q',filed:'2026-10-30'});
 assert.deepEqual(rev.map(f=>[f.start,f.end,f.val]).sort(),[['2025-07-01','2025-09-30',33006000000],['2026-01-01','2026-09-30',125803000000],['2026-07-01','2026-09-30',45984000000]]);
 assert.deepEqual(lineFacts(inst,AWS,'income',{form:'10-Q',filed:'x'}).map(f=>f.val),[17773000000],'Alphabet-style segment income');
 assert.deepEqual(lineFacts(inst,'goog:GoogleCloudMember','revenue',{form:'10-Q',filed:'x'}),[]);
 assert.deepEqual(backlogFacts(inst,null,'2026-10-30'),[{end:'2026-09-30',val:578e9,filed:'2026-10-30'}],'the total only, not a dimension');
});

test('quarters across filings: Q4 from the 10-K less nine months; a restated period takes the later filing',()=>{
 const f=(start:string,end:string,val:number,form:string,filed:string)=>({start,end,val,form,filed});
 const facts=mergeFacts([f('2025-01-01','2025-03-31',29,'10-Q','2025-05-01'),f('2025-01-01','2025-09-30',93,'10-Q','2025-10-31')],
  [f('2025-01-01','2025-12-31',128,'10-K','2026-02-06'),f('2025-01-01','2025-03-31',29.5,'10-Q','2026-04-30')]);
 assert.equal(facts.find(x=>x.end==='2025-03-31')!.val,29.5);
 const q=cloudQuarters(facts);
 assert.deepEqual(q.map(x=>[x.end,x.value,x.derived]),[['2025-03-31',29.5,false],['2025-12-31',35,true]]);
 assert.deepEqual(mergeInstants([{end:'a',val:1,filed:'1'}],[{end:'a',val:2,filed:'2'},{end:'b',val:3,filed:'1'}]),[{end:'a',val:2,filed:'2'},{end:'b',val:3,filed:'1'}]);
 assert.deepEqual(conceptBacklog({units:{USD:[{end:'2020-06-30',val:41,form:'10-Q',filed:'x'},{start:'2020-01-01',end:'2020-06-30',val:1,form:'10-Q'},{end:'2020-07-01',val:2,form:'8-K'}]}}),[{end:'2020-06-30',val:41,filed:'x'}]);
});

const SUB={filings:{recent:{form:['10-Q','8-K','10-K','10-Q'],accessionNumber:['0001-26-000040','0001-26-000039','0001-26-000004','0001-23-000001'],
  reportDate:['2026-09-30','2026-10-01','2025-12-31','2023-03-31'],filingDate:['2026-10-30','2026-10-02','2026-02-06','2023-04-28'],primaryDocument:['amzn-20260930.htm','x.htm','amzn-20251231.htm','old.htm']}}};
test('filings: 10-Qs and 10-Ks since a date, newest first, with the instance beside each',()=>{
 const f=filings(SUB,'0001018724','2023-11-01');
 assert.deepEqual(f.map(x=>[x.form,x.period]),[['10-Q','2026-09-30'],['10-K','2025-12-31']]);
 assert.equal(f[0].url,'https://www.sec.gov/Archives/edgar/data/1018724/000126000040/amzn-20260930_htm.xml');
 assert.throws(()=>filings({},'1','2020-01-01'),/submissions file changed shape/);
});

const S=(id:string,dates:string[],values:number[],title=id):Series=>({id,source:'cloud',title,unit:'USD',frequency:'quarterly',fetchedAt:'x',dates,values});
test('the latest quarter per cloud: growth on a year and on the quarter before (only a real quarter), margin, backlog',()=>{
 const series=Object.fromEntries([S(cloudSeriesId('aws','revenue'),['2025-06-30','2025-09-30','2026-06-30','2026-09-30'],[30,33,42,46]),S(cloudSeriesId('aws','income'),['2026-09-30'],[18.4]),
  S(cloudSeriesId('azure','revenue'),['2025-09-30','2026-09-30'],[22,33]),S(backlogSeriesId('amazon'),['2025-09-30','2026-09-30'],[200,578],'Amazon backlog (remaining performance obligations)')].map(s=>[s.id,s]));
 const rows=cloudRows(series),aws=rows.find(r=>r.line.id==='aws')!,az=rows.find(r=>r.line.id==='azure')!;
 assert.deepEqual([aws.label,aws.calendar,aws.yoy!.toFixed(4),aws.qoq!.toFixed(4),aws.margin!.toFixed(2),aws.runRate],['Q3 2026','2026Q3',(46/33-1).toFixed(4),(46/42-1).toFixed(4),'0.40',184]);
 assert.deepEqual(aws.backlog,{name:'Amazon',end:'2026-09-30',value:578,yoy:578/200-1});
 assert.equal(az.qoq,null,'its only earlier point is a year back');assert.equal(az.label,'FY27 Q1');
 assert.equal(yearEarlier(S('o',['2025-08-31','2026-08-31'],[1,2]),1),0);
 const chart=cloudChartRows({...series,o:S('o',['2025-08-31','2026-08-31'],[7.2e9,11.6e9])},[{key:'aws',id:cloudSeriesId('aws','revenue')},{key:'orcl',id:'o'}],'growth','2026-01-01');
 assert.deepEqual(chart.map(r=>[r.date,Math.round(Number(r.aws??0)),Math.round(Number(r.orcl??0))]),[['2026-06-30',40,0],['2026-09-30',39,61]],'Oracle\'s August quarter sits in calendar Q3');
});

test('cloud fetcher: reads each filing once, keeps the facts for later, adds the concept API\'s older backlog',async()=>{
 const calls:string[]=[];
 const fetch:Fetch=async url=>{calls.push(url);
  if(url.includes('/submissions/CIK0001018724'))return Response.json(SUB);
  if(url.includes('/submissions/'))return Response.json({filings:{recent:{form:[],accessionNumber:[],primaryDocument:[],reportDate:[],filingDate:[]}}});
  if(url.endsWith('amzn-20260930_htm.xml'))return new Response(q3);
  if(url.endsWith('amzn-20251231_htm.xml'))return new Response('<xbrli:xbrl></xbrli:xbrl>');
  if(url===conceptUrl('0001018724','RevenueRemainingPerformanceObligation'))return Response.json({units:{USD:[{end:'2020-06-30',val:41e9,form:'10-Q',filed:'2020-07-31'}]}});
  return new Response('',{status:404});};
 const now=new Date('2026-11-01T22:00:00Z');
 const out=await FETCHERS.cloud({fetch,now,status:emptyStatus('cloud'),stored:{},secUserAgent:'Test test@example.com'});
 const aws=out.series.find(s=>s.id===cloudSeriesId('aws','revenue'))!;
 assert.deepEqual(aws.dates,['2025-09-30','2026-09-30']);assert.deepEqual(aws.meta!.filings,['0001-26-000040','0001-26-000004']);
 assert.deepEqual(out.series.find(s=>s.id===backlogSeriesId('amazon'))!.values,[41e9,578e9]);
 const stored=Object.fromEntries(out.series.map(s=>[s.id,s]));calls.length=0;
 await FETCHERS.cloud({fetch,now,status:emptyStatus('cloud'),stored,secUserAgent:'Test test@example.com'});
 assert.ok(!calls.some(u=>u.endsWith('_htm.xml')),'nothing new to read');
 await assert.rejects(()=>FETCHERS.cloud({fetch,now,status:emptyStatus('cloud'),stored:{}}),/SEC_USER_AGENT/);
 await assert.rejects(()=>FETCHERS.cloud({fetch:async()=>new Response('',{status:403}),now,status:emptyStatus('cloud'),stored:{},secUserAgent:'x'}),/refused/);
});
