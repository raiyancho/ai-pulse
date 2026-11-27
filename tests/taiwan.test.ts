import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FETCHERS, type Fetch } from '../lib/fetchers';
import { parseMops } from '../lib/twse';
import { SIA_SALES, mergeReleases, parsePosts, parseRelease, siaDueMonth } from '../lib/sia';
import { rollingYoy, taiwanChart } from '../lib/taiwan';
import { SEGMENTS, twseCode } from '../lib/chain';
import { TAIWAN, twseSeriesId } from '../lib/sources';
import { emptyStatus, type Series } from '../lib/series';

// Real pages and posts, cut down to a few companies and releases (tests/fixtures): MOPS's September 2026 pages for the TWSE,
// its foreign-registered companies and TPEx, its October page on November 2 (one early filer), and SIA's WordPress posts.
const fixture=(name:string)=>readFileSync(new URL(`./fixtures/${name}`,import.meta.url));
const big5=(name:string)=>new TextDecoder('big5').decode(fixture(name));
const stub=(answer:(url:string)=>Response|Promise<Response>)=>{const calls:string[]=[];const fetch:Fetch=async url=>{calls.push(url);return answer(url);};return {fetch,calls};};
const codes=new Set(TAIWAN.map(c=>c.code));
const mk=(id:string,dates:string[],values:number[],source:Series['source']='twse'):Series=>({id,source,title:id,unit:'',frequency:'monthly',fetchedAt:'x',dates,values});

test('MOPS fixtures: the TWSE page, its foreign-registered page and TPEx\'s, as published (Big5)',()=>{
 const sii=parseMops(big5('mops-sii-115-9-0.html'),codes);
 assert.deepEqual(sii['2330'],{code:'2330',name:'台積電',month:511857399,lastMonth:514805337,yearAgo:330980920});
 assert.deepEqual(Object.keys(sii).sort(),['2317','2330','2382','2454','3711','6669'],'cement (1101) is on the page but not tracked');
 assert.deepEqual([sii['6669'].month,sii['6669'].lastMonth,sii['6669'].yearAgo],[172620352,144311808,86316601]);
 const ky=parseMops(big5('mops-sii-115-9-1.html'),codes);
 assert.deepEqual(Object.keys(ky).sort(),['3661','4958']);assert.equal(ky['3661'].name,'世芯-KY');assert.equal(ky['4958'].month,26357777);
 const otc=parseMops(big5('mops-otc-115-9-0.html'),codes);
 assert.deepEqual(otc['8299'],{code:'8299',name:'群聯',month:30638984,lastMonth:28275661,yearAgo:6515278});
 assert.equal(otc['6488'].yearAgo,5903533);
 for(const c of [...Object.values(sii),...Object.values(ky),...Object.values(otc)])assert.ok(c.month&&c.lastMonth&&c.yearAgo,`${c.code} has all three months`);
 // Each company sits on the page for its market and registration.
 for(const [code,c] of Object.entries({...sii,...ky,...otc})){const t=TAIWAN.find(x=>x.code===code)!;assert.equal(!!t.foreign,code in ky,c.name);assert.equal(!!t.otc,code in otc,c.name);}
 assert.deepEqual(parseMops(big5('mops-sii-115-10-0.html'),codes),{},'October\'s page holds one early filer, none tracked');
});

test('Taiwan fetcher over the fixtures: one page per market and registration; the month being filed is not a failure',async()=>{
 const tracked=TAIWAN.map(c=>c.code).join(','),status={...emptyStatus('twse'),etags:{mopsBackfill:'2026-09-01',mopsCodes:tracked}};
 const pages:Record<string,string>={'sii/t21sc03_115_9_0':'mops-sii-115-9-0.html','sii/t21sc03_115_9_1':'mops-sii-115-9-1.html','otc/t21sc03_115_9_0':'mops-otc-115-9-0.html','sii/t21sc03_115_10_0':'mops-sii-115-10-0.html'};
 const answer=(url:string)=>{const k=Object.keys(pages).find(p=>url.endsWith(`/${p}.html`));return k?new Response(fixture(pages[k])):new Response('',{status:404});};
 const sep=stub(answer),a=await FETCHERS.twse({fetch:sep.fetch,now:new Date('2026-10-15T12:00:00Z'),status,stored:{}});
 assert.deepEqual(sep.calls.map(u=>u.replace('https://mopsov.twse.com.tw/nas/t21/','')).sort(),['otc/t21sc03_115_9_0.html','sii/t21sc03_115_9_0.html','sii/t21sc03_115_9_1.html']);
 assert.equal(a.series.length,10);
 const phison=a.series.find(s=>s.id===twseSeriesId('8299'))!;
 assert.deepEqual([phison.dates,phison.values],[['2025-09-01','2026-08-01','2026-09-01'],[6515278,28275661,30638984]]);
 assert.match(a.warnings.join(' '),/^Not yet filed for 2026-09: Wistron, Accton, Delta Electronics, GUC,/,'the companies cut from the fixtures count as not filed');
 assert.ok(!a.warnings.some(w=>w.startsWith('Could not read')));
 // November 2 in Taipei: October's page has one early filer, none of them tracked; the other two pages are not up yet.
 const stored=Object.fromEntries(a.series.map(s=>[s.id,s])),oct=stub(answer),b=await FETCHERS.twse({fetch:oct.fetch,now:new Date('2026-11-02T01:00:00Z'),status,stored});
 assert.equal(oct.calls.length,3);
 assert.deepEqual(b.warnings.length,1);assert.match(b.warnings[0],/^Not yet filed for 2026-10: TSMC, Hon Hai/);
});

test('SIA releases: the month, the month before and a year earlier, whatever the wording; the latest release wins',()=>{
 const posts=parsePosts(JSON.parse(fixture('sia-posts.json').toString('utf8')));
 const by=Object.fromEntries(posts.map(p=>[p.date.slice(0,10),parseRelease(p.content.rendered)]));
 assert.deepEqual(by['2026-10-05'],{'2026-08-01':159.7e9,'2026-07-01':147.9e9,'2025-08-01':65.4e9});
 assert.deepEqual(by['2026-02-06'],{'2025-12-01':78.9e9},'the annual release: "for the month of December 2025 were"');
 assert.deepEqual(by['2024-08-05'],{'2024-06-01':50e9,'2024-05-01':49.1e9},'"Sales in June 2024 were"');
 assert.deepEqual(by['2026-08-06'],{'2026-06-01':134.5e9},'the quarterly release; the quarter\'s total is left out');
 assert.deepEqual(by['2024-05-07'],{},'percentages only');assert.deepEqual(by['2026-09-23'],{},'not a sales release');
 const m=mergeReleases({dates:['2024-04-01'],values:[46.4e9]},posts);
 assert.equal(m.dates[0],'2024-04-01','stored months are kept');
 assert.equal(m.values[m.dates.indexOf('2026-07-01')],147.9e9,'July as revised in the August release, not 146.8');
 assert.equal(m.values[m.dates.indexOf('2026-06-01')],137.9e9);
 assert.equal(m.latest!.date,'2026-10-05T08:00:17');
 assert.equal(siaDueMonth(new Date('2026-11-01T16:00:00Z')),'2026-09-01');
});

test('SIA fetcher: the backlog once, then the latest posts until the month due is in, then nothing until the next',async()=>{
 const json=fixture('sia-posts.json').toString('utf8'),now=new Date('2026-11-03T22:30:00Z');
 const first=stub(()=>new Response(json)),a=await FETCHERS.sia({fetch:first.fetch,now,status:emptyStatus('sia'),stored:{}});
 assert.match(first.calls[0],/wp-json\/wp\/v2\/posts\?search=global%20semiconductor%20sales&per_page=40/);
 const s=a.series[0];
 assert.deepEqual([s.id,s.source,s.unit,s.dates.at(-1),s.values.at(-1)],[SIA_SALES,'sia','USD','2026-08-01',159.7e9]);
 assert.equal(s.meta?.release,'https://www.semiconductors.org/year-to-date-global-semiconductor-sales-top-1-trillion-through-august/');
 assert.deepEqual(a.warnings,['No release for 2026-09 yet (due in the first week of the month).']);
 const again=stub(()=>new Response(json));await FETCHERS.sia({fetch:again.fetch,now,status:emptyStatus('sia'),stored:{[SIA_SALES]:s}});
 assert.match(again.calls[0],/per_page=5&/,'the latest five once the backlog is stored');
 const current={...s,dates:[...s.dates,'2026-09-01'],values:[...s.values,170e9]};
 const quiet=stub(()=>new Response(json));assert.deepEqual(await FETCHERS.sia({fetch:quiet.fetch,now,status:emptyStatus('sia'),stored:{[SIA_SALES]:current}}),{series:[],warnings:[]});
 assert.equal(quiet.calls.length,0,'September is in; October is due in December');
 const forced=stub(()=>new Response(json));await FETCHERS.sia({fetch:forced.fetch,now,status:emptyStatus('sia'),stored:{[SIA_SALES]:current},force:true});
 assert.equal(forced.calls.length,1);
 await assert.rejects(FETCHERS.sia({fetch:stub(()=>new Response('[]')).fetch,now,status:emptyStatus('sia'),stored:{}}),/wording/);
 await assert.rejects(FETCHERS.sia({fetch:stub(()=>new Response('',{status:503})).fetch,now,status:emptyStatus('sia'),stored:{}}),/HTTP 503/);
});

test('Taiwan chart: three-month and single-month growth on a year earlier, or revenue, with SIA beside the growth',()=>{
 const months=Array.from({length:27},(_,i)=>`${2024+Math.floor((i+6)/12)}-${String((i+6)%12+1).padStart(2,'0')}-01`);
 const tsmc=mk(twseSeriesId('2330'),months,months.map((_,i)=>100e6+i*1e6));
 const world=mk(SIA_SALES,['2025-06-01','2026-06-01','2026-07-01'],[60e9,90e9,100e9],'sia');
 assert.equal(months[0],'2024-07-01');assert.equal(months.at(-1),'2026-09-01');
 const three=(100+26+100+25+100+24)/(100+14+100+13+100+12)-1;
 assert.ok(Math.abs(rollingYoy(tsmc,'2026-09-01',3)!-three)<1e-12);
 assert.equal(rollingYoy(tsmc,'2025-07-01',3),null,'May and June 2024 are not stored');
 const rows=taiwanChart([tsmc],'2026-06-01','3-mo Y/Y',world);
 assert.deepEqual(rows.map(r=>r.date),['2026-06-01','2026-07-01','2026-08-01','2026-09-01']);
 assert.ok(Math.abs(Number(rows[3][tsmc.id])-three*100)<1e-9);
 assert.equal(rows[0][SIA_SALES],50,'SIA: June against June a year earlier, already a three-month average');
 assert.equal(rows[1][SIA_SALES],undefined,'no July 2025 figure stored');
 assert.ok(Math.abs(Number(taiwanChart([tsmc],'2026-09-01','Y/Y')[0][tsmc.id])-((126/114-1)*100))<1e-9);
 const revenue=taiwanChart([tsmc],'2026-09-01','Revenue',world);
 assert.deepEqual(revenue,[{date:'2026-09-01',[tsmc.id]:126}],'NT$ billions; SIA left out');
});

test('supply-chain map: every Taiwan company that files on MOPS is tracked, and every tracked one is on the map',()=>{
 const all=SEGMENTS.flatMap(s=>s.companies),mapped=new Set(all.flatMap(c=>{const code=twseCode(c);return code?[code]:[];}));
 assert.equal(twseCode({symbol:'8299.TWO',name:'',country:'',what:'',ai:''}),'8299');
 assert.equal(twseCode({symbol:'TSM',name:'',country:'',what:'',ai:'',twse:'2330'}),'2330');
 assert.equal(twseCode({symbol:'SIMO',name:'',country:'',what:'',ai:''}),undefined,'Silicon Motion files with the SEC');
 assert.deepEqual([...mapped].sort(),TAIWAN.map(c=>c.code).sort());
 assert.equal(TAIWAN.length,27);assert.equal(new Set(TAIWAN.map(c=>c.color)).size,TAIWAN.length,'a colour each');
});
