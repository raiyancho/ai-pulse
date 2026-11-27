import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBls } from '../lib/bls';
import { periodFor, periodLabel, nyfedKey } from '../lib/econ/catalog';
import { isoDay, parseEiaSchedule, parseFedCalendar, parseNyFed, parseTreasury, wpsrEvents } from '../lib/econ/calendars';
import { blsReleases, fomcStatements, parseBeaIncomePage, parseBeaRss, parseCensusRss, parseFomcStatement, parseWpsr } from '../lib/econ/figures';
import { calendarMonths, dueSources, econView, eventAt, mergeEvents, mergeReleases, CHASE_MS, GRACE_MS } from '../lib/econ/feed';
import { clock, decode, plain } from '../lib/econ/text';
import type { EconEvent, Release, SourceState } from '../lib/econ/types';

// Fixtures: the sources as read on Wednesday, November 4, 2026, trimmed to the parts the parsers read.
const F=(name:string)=>readFileSync(new URL(`./fixtures/econ/${name}`,import.meta.url),'utf8');
const SEEN='2026-11-04T23:00:00.000Z';
const byKey=<T extends {key:string|null}>(list:T[],key:string)=>list.filter(x=>x.key===key);
const fig=(r:Release|undefined,label:string)=>r?.figures.find(f=>f.label===label);

test('text helpers: entities, clock times and visible text',()=>{
  assert.equal(decode('T&uuml;rkiye &amp; &Uuml;mraniye &#8211; &rsquo;'),'Türkiye & Ümraniye – ’');
  assert.equal(clock('2:00 p.m.'),'14:00');assert.equal(clock('12:15 a.m.'),'00:15');assert.equal(clock('(08:30)'),'08:30');assert.equal(clock('12:00 PM'),'12:00');assert.equal(clock(''),null);
  assert.equal(plain('<p>Two-day&nbsp;meeting, <em>October</em> 27 - 28</p>'),'Two-day meeting, October 27 - 28');
  assert.equal(isoDay('February 3 , 2027'),'2027-02-03');assert.equal(isoDay('Sept. 4, 2026'),'2026-09-04');
});

test('periods from each release\'s usual lag, and their labels',()=>{
  assert.equal(periodFor('cpi','2026-11-10'),'2026-10');
  assert.equal(periodFor('jolts','2026-11-03'),'2026-09');
  assert.equal(periodFor('gdp-2','2026-11-25'),'2026-Q3');
  assert.equal(periodFor('gdp-1','2027-01-28'),'2026-Q4',"January's advance estimate is the year before's fourth quarter");
  assert.equal(periodFor('claims','2026-11-05'),'2026-10-31','Thursday claims: the week ending the Saturday before');
  assert.equal(periodFor('beige','2026-11-25'),null);
  assert.equal(periodLabel('2026-09','cpi','2026-10-14'),'September');
  assert.equal(periodLabel('2025-12','cpi','2026-01-13'),'December 2025');
  assert.equal(periodLabel('2026-Q3','gdp-1'),'Q3 2026');
  assert.equal(periodLabel('2026-10-30','wpsr'),'week to Oct 30');
  assert.equal(periodLabel('2026-10-28','fomc'),null);
  assert.equal(nyfedKey('ISM Non-Manufacturing'),'ism-services');assert.equal(nyfedKey('Productivity & Costs (Preliminary)'),'productivity-p');assert.equal(nyfedKey('Something new'),null);
});

test('the New York Fed calendar: each day\'s releases, times, links and periods',()=>{
  const {month,events}=parseNyFed(F('nyfed-i-nov26.html'));
  assert.equal(month,'2026-11');
  const nov4=events.filter(e=>e.day==='2026-11-04');
  assert.deepEqual(nov4.filter(e=>e.tier<3).map(e=>[e.time,e.key,e.period]),[['08:15','adp','2026-10'],['08:30','trade','2026-09'],['10:00','ism-services','2026-10']]);
  const jobs=byKey(events,'jobs')[0];
  assert.equal(jobs.day,'2026-11-06');assert.equal(jobs.time,'08:30');assert.equal(jobs.period,'2026-10');assert.equal(jobs.tier,1);assert.match(jobs.url!,/bls\.gov\/news\.release\/empsit/);
  assert.equal(byKey(events,'cpi')[0].day,'2026-11-10');
  assert.equal(byKey(events,'claims').length,4,'claims every Thursday');
  const nowcast=events.find(e=>/Staff Nowcast/.test(e.title))!;
  assert.equal(nowcast.kind,'research');assert.equal(nowcast.tier,3);assert.equal(nowcast.agency,'NY Fed');
  assert.ok(events.every(e=>e.id.startsWith('nyfed:2026-11-')));
  assert.throws(()=>parseNyFed('<html>nothing</html>'),/no month heading/);
});

test('the Fed Board calendar: speakers, the FOMC, minutes, the Beige Book and holidays',()=>{
  const {month,events}=parseFedCalendar(F('fed-2026-october.htm'),'https://www.federalreserve.gov/newsevents/2026-october.htm');
  assert.equal(month,'2026-10');
  const waller=events.find(e=>e.day==='2026-10-13'&&e.kind==='speech')!;
  assert.equal(waller.title,'Governor Christopher J. Waller in a discussion on AI');
  assert.equal(waller.note,'At the Bloomberg New Economy Forum 2026, New Delhi, India');assert.equal(waller.time,'03:45');assert.equal(waller.tier,2);
  const bowman=events.find(e=>e.day==='2026-10-14'&&e.time==='22:55')!;
  assert.equal(bowman.title,'Vice Chair for Supervision Michelle W. Bowman speaks on supervision and regulation');
  const chair=events.find(e=>/Chairman/.test(e.title))!;
  assert.equal(chair.tier,1,'the Chair is tier 1');assert.match(chair.note!,/^Topic: Conversation between IMF/,'a long topic is kept as written, in the note');
  assert.ok(events.some(e=>/Türkiye/.test(e.note??'')),'accented names are decoded');
  const fomc=byKey(events,'fomc')[0];
  assert.deepEqual([fomc.day,fomc.time,fomc.tier,fomc.period],['2026-10-28','14:00',1,'2026-10-28']);
  assert.equal(fomc.note,'Two-day meeting, October 27–28; press conference follows');
  const start=byKey(events,'fomc-start')[0];
  assert.deepEqual([start.day,start.time,start.title],['2026-10-27',null,'FOMC meeting begins (two-day)']);
  assert.equal(start.note,'Statement Wednesday, Oct 28 at 2:00 p.m.');
  assert.deepEqual(byKey(events,'minutes').map(e=>[e.day,e.note]),[['2026-10-07','Meeting of September 15–16']]);
  assert.deepEqual(byKey(events,'beige').map(e=>[e.day,e.time]),[['2026-10-14','14:00']]);
  assert.equal(byKey(events,'credit')[0].period,'2026-08');
  assert.ok(events.some(e=>e.kind==='holiday'&&e.title==='Federal holiday: Columbus Day'&&e.day==='2026-10-12'));
  assert.ok(!events.some(e=>/H\.15|H\.4\.1|Commercial Paper/.test(e.title)),'the daily and weekly H. releases are left out');
});

test('the next months\' pages: periods agree with what the publishers released, minutes name their meeting',()=>{
  const oct=parseNyFed(F('nyfed-i-oct26.html'));
  assert.equal(oct.month,'2026-10');
  const gdp=byKey(oct.events,'gdp-1')[0],bea=parseBeaRss(F('bea-rss.xml'),SEEN).releases.find(r=>r.key==='gdp-1')!;
  assert.deepEqual([gdp.day,gdp.time,gdp.period],['2026-10-29','08:30',bea.period],'the calendar\'s derived period matches BEA\'s');
  const census=parseCensusRss(F('census-indicator.xml'),SEEN);
  for(const key of ['durables','new-homes','starts','retail']){
    const e=byKey(oct.events,key)[0],r=census.find(x=>x.key===key)!;
    assert.equal(e?.period,r.period,`${key}: ${e?.day}`);
  }
  const nov=parseFedCalendar(F('fed-2026-november.htm')).events;
  assert.deepEqual(byKey(nov,'minutes').map(e=>[e.day,e.note]),[['2026-11-18','Meeting of October 27–28']]);
  assert.deepEqual(nov.filter(e=>e.kind==='holiday').map(e=>e.day),['2026-11-11','2026-11-26']);
  assert.equal(byKey(nov,'fomc').length,0,'no FOMC meeting in November');
});

test('EIA\'s weekly petroleum report: Wednesdays at 10:30, moved in holiday weeks',()=>{
  const ex=parseEiaSchedule(F('eia-wpsr-schedule.html'));
  assert.deepEqual(ex.get('2026-11-06'),{day:'2026-11-12',time:'12:00',holiday:'Veterans Day'});
  const weeks=wpsrEvents(ex,'2026-10-21','2026-11-18');
  assert.deepEqual(weeks.map(e=>[e.day,e.time,e.period]),[['2026-10-21','10:30','2026-10-16'],['2026-10-28','10:30','2026-10-23'],['2026-11-04','10:30','2026-10-30'],
    ['2026-11-12','12:00','2026-11-06'],['2026-11-18','10:30','2026-11-13']]);
  assert.equal(weeks[3].note,'Moved for Veterans Day');
  assert.throws(()=>parseEiaSchedule('<p>No schedule</p>'),/standard Wednesday/);
});

test('Treasury\'s refunding page: the estimates and the statement, and the next dates',()=>{
  const ev=parseTreasury(F('treasury-refunding.html'));
  assert.deepEqual(ev.map(e=>[e.key,e.day,e.time]).sort(),[['borrowing-estimates','2026-11-02','15:00'],['borrowing-estimates','2027-02-01',null],
    ['refunding','2026-11-04','08:30'],['refunding','2027-02-03',null]]);
});

test('BLS: the jobs report, CPI, PPI, JOLTS and import prices from the published series',()=>{
  const rel=blsReleases(parseBls(JSON.parse(F('bls-econ.json'))).series,SEEN),get=(k:string)=>rel.find(r=>r.key===k)!;
  assert.deepEqual(rel.map(r=>r.id),['jobs:2026-09','cpi:2026-09','ppi:2026-09','jolts:2026-09','import-prices:2026-09']);
  const jobs=get('jobs');
  assert.deepEqual(fig(jobs,'Payrolls'),{label:'Payrolls',value:'+29k',prior:'+133k',priorLabel:'Aug'});
  assert.deepEqual(fig(jobs,'Unemployment rate'),{label:'Unemployment rate',value:'4.2%',prior:'4.1%',priorLabel:'Aug'});
  assert.equal(jobs.read,'Payrolls rose 29,000 in September; the unemployment rate rose to 4.2% from 4.1%, and average hourly earnings rose 0.1%.');
  assert.equal(jobs.at,null,'BLS states no time: it comes from the calendar');
  assert.equal(fig(get('cpi'),'All items')?.value,'+0.6% m/m, 3.7% y/y');
  assert.equal(get('cpi').read,'Consumer prices rose 0.6% in September (core +0.3%); over 12 months they rose 3.7% (core 2.6%).');
  assert.equal(fig(get('jolts'),'Job openings')?.value,'7.52M');
  assert.match(get('ppi').read,/^Producer prices for final demand rose 1\.3% in September/);
});

test('Census: each indicator\'s sentence, % changes, levels and significance',()=>{
  const rel=parseCensusRss(F('census-indicator.xml'),SEEN),get=(k:string)=>rel.find(r=>r.key===k)!;
  const trade=get('trade');
  assert.deepEqual([trade.period,trade.at],['2026-09','2026-11-04T13:30:00.000Z']);
  assert.deepEqual(trade.figures,[{label:'Goods and services deficit',value:'$105.0B',prior:'$105.7B',priorLabel:'Aug, revised'}]);
  assert.match(trade.read,/^The nation's international trade deficit in goods and services decreased to \$105\.0 billion/);
  const starts=get('starts');
  assert.deepEqual(fig(starts,'Starts, m/m'),{label:'Starts, m/m',value:'−5.2%*',prior:'−5.9%*',priorLabel:'Aug, revised'});
  assert.deepEqual(fig(starts,'Annual rate'),{label:'Annual rate',value:'1.22M',prior:'1.29M',priorLabel:'Aug, revised'});
  assert.match(starts.read,/Census cannot tell the monthly change from zero/);
  assert.doesNotMatch(get('construction').read,/\+\/-/,'margins of error are left out of the sentence');
  assert.equal(get('retail').period,'2026-09');
  assert.ok(!rel.some(r=>r.key==='homeownership'),'indicators the feed does not track are skipped');
});

test('BEA: GDP and personal income from the feed, PCE prices from the release page',()=>{
  const {releases,pages}=parseBeaRss(F('bea-rss.xml'),SEEN);
  const gdp=releases.find(r=>r.key==='gdp-1')!;
  assert.deepEqual([gdp.period,gdp.at],['2026-Q3','2026-10-29T12:30:00.000Z']);
  assert.deepEqual(gdp.figures,[{label:'Real GDP, annual rate',value:'+3.4%',prior:'+2.2%',priorLabel:'Q2'}]);
  assert.equal(gdp.read,'Real GDP grew at a 3.4% annual rate in Q3 2026 (advance estimate); the rate in Q2 was 2.2%.');
  assert.ok(!releases.some(r=>r.key==='trade'),'trade comes from Census');
  assert.deepEqual(pages[0],{id:'pce:2026-09',url:'https://www.bea.gov/news/2026/personal-income-and-outlays-september-2026'});
  const page=parseBeaIncomePage(F('bea-personal-income-sep26.htm'),'2026-09')!;
  assert.deepEqual(page.figures[0],{label:'PCE prices',value:'+0.5% m/m, 3.6% y/y',prior:'+0.3% m/m',priorLabel:'Aug'});
  assert.equal(page.figures[1].value,'+0.3% m/m, 3.1% y/y');
  assert.equal(page.read,'PCE prices rose 0.5% in September and 3.6% over 12 months (core: +0.3%, 3.1% y/y); consumer spending rose 0.5% and personal income rose 0.2%.');
});

test('EIA table 1: commercial crude, gasoline and distillate stocks',()=>{
  const w=parseWpsr(F('wpsr-table1.csv'),SEEN)!;
  assert.equal(w.id,'wpsr:2026-10-30');
  assert.deepEqual(w.figures[0],{label:'Commercial crude',value:'409.8M bbl (−0.9M)',prior:'410.6M bbl',priorLabel:'Oct 23'});
  assert.equal(w.read,'Commercial crude inventories fell 0.9 million barrels to 409.8 million in the week to Oct 30; gasoline fell 0.2 million, distillates fell 3.6 million.');
});

test('FOMC: the decision, the range before it and the vote',()=>{
  assert.deepEqual(fomcStatements(F('fed-press-monetary.xml'))[0],{day:'2026-10-28',url:'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261028a.htm'});
  const hold=parseFomcStatement(F('fomc-statement-20261028.htm'),'2026-10-28','https://x',SEEN)!;
  assert.deepEqual(hold.figures,[{label:'Target range',value:'3.75–4.00%, unchanged',prior:null,priorLabel:null},{label:'Vote',value:'10–2',prior:null,priorLabel:null}]);
  assert.equal(hold.read,'The FOMC held the federal funds target range at 3.75–4.00% by a 10–2 vote; 2 members dissented, preferring to raise the range by 1/4 point.');
  assert.equal(hold.at,'2026-10-28T18:00:00.000Z','For release at 2:00 p.m. EDT');
  const cut=parseFomcStatement('<p>For release at 2:00 p.m. EST</p><p>The Federal Open Market Committee approved the following statement for release by a 12 - 0 vote: the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent.</p>','2026-12-09','https://x',SEEN)!;
  assert.deepEqual(cut.figures[0],{label:'Target range',value:'3.50–3.75%',prior:'3.75–4.00%',priorLabel:'before'});
  assert.equal(cut.read,'The FOMC cut the federal funds target range by 1/4 point to 3.50–3.75% by a 12–0 vote.');
  assert.equal(cut.at,'2026-12-09T19:00:00.000Z');
  assert.equal(parseFomcStatement('<p>No decision here.</p>','2026-12-09','https://x',SEEN),null);
});

// The feed's logic, on small hand-made rows.
const ev=(o:Partial<EconEvent>&{day:string;key:string|null}):EconEvent=>({id:`nyfed:${o.day}:${o.key??o.title}`,source:'nyfed',time:'08:30',title:o.key??'x',period:o.key?periodFor(o.key,o.day):null,
  agency:'BLS',kind:'data',tier:1,url:'https://example.gov',note:null,...o});
const rel=(o:Partial<Release>&{key:string;period:string}):Release=>({id:`${o.key}:${o.period}`,at:null,seenAt:SEEN,source:'bls',url:'https://example.gov',figures:[],read:'r',initial:false,...o});
const ok=(at:string):SourceState=>({fetchedAt:at,attemptedAt:at,error:null,validators:{}});

test('calendars replace what they cover; releases keep their first print',()=>{
  const old=[ev({day:'2026-11-06',key:'jobs'}),ev({day:'2026-12-04',key:'jobs'}),ev({day:'2026-08-01',key:'cpi'}),ev({day:'2026-11-10',key:'cpi',source:'fed',id:'fed:x'})];
  const merged=mergeEvents(old,'nyfed',[ev({day:'2026-11-07',key:'jobs'})],{months:['2026-11']},'2026-11-04');
  assert.deepEqual(merged.map(e=>e.id),['nyfed:2026-11-07:jobs','fed:x','nyfed:2026-12-04:jobs'],'the moved release replaces November\'s, December and other calendars stay, August (45+ days) goes');
  assert.deepEqual(calendarMonths('2026-11-04'),['2026-10','2026-11']);assert.deepEqual(calendarMonths('2026-11-20'),['2026-11','2026-12']);
  const now=new Date(SEEN),first=rel({key:'cpi',period:'2026-09',read:'first'}),later=rel({key:'cpi',period:'2026-09',read:'revised',at:'2026-10-14T12:30:00.000Z',seenAt:'2026-11-05T00:00:00.000Z'});
  const kept=mergeReleases([first],[later],now);
  assert.equal(kept[0].read,'first');assert.equal(kept[0].at,'2026-10-14T12:30:00.000Z','a time learned later is filled in');
  assert.equal(mergeReleases([first],[later],now,['cpi:2026-09'])[0].read,'revised','replace: completed figures win');
  assert.equal(mergeReleases([rel({key:'cpi',period:'2026-01',seenAt:'2026-06-01T00:00:00.000Z'})],[],now).length,0,'older than 120 days');
});

test('due: calendars once a New York day; figures after a scheduled release, chased while missing',()=>{
  const now=new Date('2026-11-06T13:40:00Z'); // 8:40 a.m. New York, ten minutes after the jobs report
  const cals={nyfed:ok('2026-11-06T12:00:00Z'),fed:ok('2026-11-05T21:00:00Z'),eia:ok('2026-11-06T12:00:00Z'),treasury:{...ok('2026-11-05T21:00:00Z'),error:'HTTP 500',attemptedAt:'2026-11-06T13:00:00Z'}};
  const figs={bls:ok('2026-11-05T14:00:00Z'),census:ok('2026-11-06T11:00:00Z'),bea:ok('2026-11-06T11:00:00Z'),wpsr:ok('2026-11-06T11:00:00Z'),fomc:ok('2026-11-06T11:00:00Z')};
  const jobs=ev({day:'2026-11-06',key:'jobs'});
  assert.deepEqual(dueSources({...cals,...figs},[jobs],[],now),['fed','bls'],'fed: not read today; treasury failed 40 minutes ago; bls: the jobs report came out since its last read');
  // Read at 8:33, but BLS had not posted it yet: asked again 30 minutes later, not before.
  const read=ok('2026-11-06T13:33:00Z');
  assert.ok(!dueSources({...cals,...figs,bls:read},[jobs],[],now).includes('bls'));
  assert.ok(dueSources({...cals,...figs,bls:read},[jobs],[],new Date(Date.parse(read.attemptedAt!)+CHASE_MS)).includes('bls'));
  assert.ok(!dueSources({...cals,...figs,bls:read},[jobs],[rel({key:'jobs',period:'2026-10'})],new Date(Date.parse(read.attemptedAt!)+CHASE_MS)).includes('bls'),'in: no more chasing');
  assert.ok(!dueSources({...cals,...figs,bls:ok('2026-11-01T14:00:00Z')},[],[],now).includes('bls'),'BLS\'s safety read is weekly');
  assert.ok(dueSources({...cals,...figs,census:ok('2026-11-05T11:00:00Z')},[],[],now).includes('census'),'others daily');
  assert.equal(dueSources({...cals,...figs},[jobs],[],now,true).length,9,'force: all');
  assert.equal(eventAt(jobs)+GRACE_MS,Date.parse('2026-11-06T13:32:00Z'));
});

test('the view: released with figures, pending, missed or link-only; coming up by day',()=>{
  const now=new Date('2026-11-04T23:00:00Z'),status={bls:ok('2026-11-04T15:05:00Z'),census:ok('2026-11-04T15:05:00Z'),wpsr:ok('2026-11-04T15:05:00Z')};
  const events=[
    ev({day:'2026-11-03',key:'jolts',time:'10:00'}),                       // figures stored (BLS: time from the calendar)
    ev({day:'2026-11-04',key:'adp',time:'08:15',agency:'ADP',tier:2}),      // no figures carried
    ev({day:'2026-11-04',key:'trade',time:'08:30'}),                        // Census figures, with their own time
    ev({day:'2026-10-28',key:'wpsr',time:'10:30',period:'2026-10-23'}),     // before the first read: missed
    ev({day:'2026-11-04',key:'wpsr',time:'10:30',period:'2026-10-30'}),     // read before 10:30: pending
    ev({day:'2026-11-04',key:'fomc-start',time:null}),                      // a meeting day, not a release
    ev({day:'2026-11-06',key:'jobs'}),ev({day:'2026-11-05',key:'claims'}),ev({day:'2026-11-05',key:null,title:'A speech',kind:'speech',time:'12:00',tier:2}),
    ev({day:'2026-11-25',key:'beige',time:'14:00'}),                         // beyond two weeks
  ];
  const releases=[rel({key:'jolts',period:'2026-09',figures:[{label:'Job openings',value:'7.52M',prior:'7.19M',priorLabel:'Aug'}]}),
    rel({key:'trade',period:'2026-09',source:'census',at:'2026-11-04T13:30:00.000Z'}),rel({key:'cpi',period:'2026-08',initial:true})];
  const v=econView(events,releases,{...status,wpsr:ok('2026-11-04T15:00:00Z')},now);
  assert.deepEqual(v.released.map(i=>[i.key,i.day,i.time,i.status]),[['wpsr','2026-11-04','10:30','pending'],['trade','2026-11-04','08:30','figures'],
    ['adp','2026-11-04','08:15','none'],['jolts','2026-11-03','10:00','figures'],['wpsr','2026-10-28','10:30','missed']],'newest first');
  const by=(k:string,d:string)=>v.released.find(i=>i.key===k&&i.day===d)!;
  assert.equal(by('jolts','2026-11-03').periodLabel,'September');assert.equal(by('jolts','2026-11-03').time,'10:00');
  assert.equal(by('adp','2026-11-04').why,"the publisher's own figures, not republished here");
  assert.equal(by('wpsr','2026-10-28').status,'missed');
  assert.equal(by('wpsr','2026-11-04').status,'pending','its source was last read at 10:00, before the release');
  assert.equal(by('trade','2026-11-04').status,'figures');
  assert.ok(!v.released.some(i=>i.key==='fomc-start'||i.key==='cpi'),'meeting days and releases first read with no known time are not listed');
  assert.deepEqual(v.upcoming.map(d=>[d.day,d.items.map(i=>i.key??i.title)]),[['2026-11-04',['fomc-start']],['2026-11-05',['claims','A speech']],['2026-11-06',['jobs']]],
    'today\'s untimed event stays under Coming up; the Beige Book on Nov 25 is beyond two weeks');
  assert.equal(v.upcoming[2].items[0].periodLabel,'October');
  assert.equal(v.sources.length,9);
});
