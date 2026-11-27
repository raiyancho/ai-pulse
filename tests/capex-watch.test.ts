import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanTitle, fiscalQuarter, fiscalYear, newsQueries, newsUrl, outletKey, outletName, parseClaims, parseRss, periodLabel, periodSpan } from '../lib/news';
import { agree, companyOutlooks, guidanceHistory, guidanceTotal, statusOf, totalHistory, triangulate, claimRefs, type NewsItem } from '../lib/outlook';
import { DAILY_SCAN, EARNINGS, POLL_MS, dueBackfills, dueScan, lastEvent, nextEvent, openWindows, windowOf } from '../lib/earnings';

// Tonight's Google News feeds (Oct 28, 2026, after Alphabet's and Microsoft's calls), trimmed to titles, links, times and
// outlets: the parser's and the triangulation's fixtures.
const feed=(name:string)=>parseRss(readFileSync(new URL(`./fixtures/${name}`,import.meta.url),'utf8'));
const items=(name:string):NewsItem[]=>feed(name).map(it=>({id:it.link,feed:name,title:cleanTitle(it.title,it.source),link:it.link,outlet:it.source,
 outletKey:outletKey(it.source,it.sourceUrl),publishedAt:new Date(it.pubDate).toISOString(),seenAt:'2026-10-29T02:00:00.000Z'}));
const tonight='2026-10-28T22:10:00.000Z',after=new Date('2026-10-29T03:30:00Z');
const one=(title:string,at=tonight)=>{const c=parseClaims(title,at);assert.equal(c.length,1,`one claim from: ${title}`);return c[0];};

test('feed: items with outlet, time and link; titles lose the " - Outlet" suffix; one query per company',()=>{
 const a=feed('gn-Alphabet.xml'),m=feed('gn-Microsoft.xml');
 assert.equal(a.length,41);assert.equal(m.length,48);
 const tip=m.find(i=>i.source==='TipRanks')!;
 assert.equal(cleanTitle(tip.title,tip.source),'Microsoft sees FY26 capex about $170B vs. $175B prior view');
 assert.equal(tip.pubDate,'Wed, 28 Oct 2026 22:12:42 GMT');
 assert.match(tip.link,/^https:\/\/news\.google\.com\/rss\/articles\//);
 assert.equal(outletKey('CNBC','https://www.cnbc.com'),'cnbc.com');assert.equal(outletKey('Some Blog',null),'some blog');
 assert.deepEqual(newsQueries('MSFT',false),['Microsoft capex when:1d']);
 assert.deepEqual(newsQueries('GOOGL',true),['Alphabet capex when:1d','Alphabet capital expenditures when:1d','Alphabet capital spending when:1d','Google capex when:1d']);
 assert.equal(newsUrl('Alphabet capex when:1d'),'https://news.google.com/rss/search?q=Alphabet%20capex%20when%3A1d&hl=en-US&gl=US&ceid=US:en');
});

test('fiscal calendar: Microsoft\'s FY27 runs Jul 2026–Jun 2027 and Oct 28 is in its Q2; Oracle\'s year ends in May',()=>{
 assert.equal(fiscalYear('2026-10-28',6),2027);assert.equal(fiscalQuarter('2026-10-28',6),2);
 assert.equal(fiscalYear('2026-10-28',12),2026);assert.equal(fiscalQuarter('2026-10-28',12),4);
 assert.equal(fiscalYear('2026-06-30',6),2026);assert.equal(fiscalYear('2026-12-15',5),2027);assert.equal(fiscalQuarter('2026-12-15',5),3);
 assert.equal(periodLabel({kind:'year',fy:2027},'MSFT'),'FY27');assert.equal(periodLabel({kind:'quarter',fy:2027,q:2},'MSFT'),'FY27 Q2');
 assert.equal(periodLabel({kind:'quarter',fy:2026,q:3},'GOOGL'),'Q3 2026');
 assert.equal(periodSpan({kind:'year',fy:2027},'MSFT'),'Jul 2026–Jun 2027');assert.equal(periodSpan({kind:'year',fy:2026},'GOOGL'),'');
});

test('Microsoft: $170B for FY27 whatever the label ("FY26", "2026", "fiscal 2027", "this year"), cut from $175B',()=>{
 const tip=one('Microsoft sees FY26 capex about $170B vs. $175B prior view');
 assert.deepEqual({...tip,period:{...tip.period}},{ticker:'MSFT',kind:'guidance',period:{kind:'year',fy:2027,adjusted:true},low:170,high:170,bound:'about',prior:175,direction:'cut',attributed:true,speaker:null});
 const mba=one('Microsoft Lowers 2026 Capex View to $170B, Eyes New Funding');
 assert.equal(mba.period.fy,2027);assert.equal(mba.direction,'cut');assert.equal(mba.low,170);
 const il=one('Microsoft sees $170bn capex in fiscal 2027 but says it will stay cash flow positive');
 assert.equal(il.period.fy,2027);assert.equal(il.low,170);assert.equal(il.attributed,true);
 const cb=one('Microsoft CFO projects about $170 billion in capital expenditures this year');
 assert.equal(cb.period.fy,2027);assert.equal(cb.speaker,'CFO Amy Hood');
 const q2=one('Microsoft Expects Q2 Capex To Be Over $50 Billion, Total Revenue $96 Billion-$97.1 Billion');
 assert.deepEqual([q2.kind,q2.period,q2.low,q2.bound,q2.attributed],['guidance',{kind:'quarter',fy:2027,q:2},50,'over',true]);
 const bi=one('Microsoft cuts capex forecast on AI capacity delays');
 assert.deepEqual([bi.low,bi.direction,bi.attributed,bi.period.fy],[null,'cut',true,2027]);
});

test('Alphabet: the $195–205B range reaffirmed for 2026, and a significant increase for 2027 from the CFO',()=>{
 const tip=one('Alphabet backs FY26 capital expenditures view $195B-$205B');
 assert.deepEqual([tip.period,tip.low,tip.high,tip.direction,tip.attributed],[{kind:'year',fy:2026},195,205,'reaffirmed',true]);
 const cb=one('Alphabet reaffirms $195 billion to $205 billion capex guidance as AI spending climbs');
 assert.deepEqual([cb.low,cb.high,cb.direction],[195,205,'reaffirmed']);
 const tv=one('Alphabet CFO Says Significant Increase To 2027 Capex Still Expected');
 assert.deepEqual([tv.kind,tv.period.fy,tv.low,tv.direction,tv.attributed,tv.speaker],['guidance',2027,null,'increase',true,'CFO Anat Ashkenazi']);
 // Two claims in one headline: 2026 held, 2027 up; "it" is Alphabet speaking.
 const cnbc=parseClaims('Alphabet sinks 10% as it holds 2026 capex unchanged, expects significant increase in 2027',tonight);
 assert.deepEqual(cnbc.map(c=>[c.period.fy,c.direction,c.attributed]),[[2026,'reaffirmed',true],[2027,'increase',true]]);
});

test('reported figures, previews and the traps: gaps to forecasts, other companies, other topics, noun phrases',()=>{
 const fwm=one('Google Cloud Revenue Doubles to $30.7B as Capex Hits $51.4B');
 assert.deepEqual([fwm.ticker,fwm.kind,fwm.period,fwm.low],['GOOGL','actual',{kind:'quarter',fy:2026,q:3},51.4]);
 const az=one('Azure grew 48% in fiscal Q1 2027 as capex doubled to $39 billion');
 assert.deepEqual([az.ticker,az.kind,az.period,az.low],['MSFT','actual',{kind:'quarter',fy:2027,q:1},39]);
 assert.equal(one('Microsoft Q1 FY2027 Earnings Preview: Can Azure Reach $32B as Capex Tops $50B?').kind,'estimate');
 assert.deepEqual(parseClaims('Microsoft Q1 beats as Azure grows 48% and capex lands $6bn below forecast',tonight),[],'a gap to the forecast is not a capex figure');
 assert.deepEqual(parseClaims('Alphabet Capex Tops Its Operating Cash; Microsoft’s Is 68%',tonight),[],'two companies');
 assert.deepEqual(parseClaims('Nvidia Stock $217.94 Before MSFT, GOOGL Capex: Bull $243',tonight),[]);
 assert.deepEqual(parseClaims('Alphabet Tumbles 8% After Hours as Q3 Revenue Slightly Misses Estimates, Free Cash Flow Negative $9.065 Billion',tonight),[],'not about capex');
 assert.deepEqual(parseClaims('Alphabet posts its first ever $100 billion quarter as AI bets pay off',tonight),[]);
 assert.equal(one('Neocloud stocks drop as Microsoft’s lower capex signals slower data center growth.').attributed,false,'"Microsoft\'s lower capex" is not Microsoft speaking');
 // A lone press figure for a future year: guidance-like, attributed to nobody.
 const press=one('Meta capex could reach $300B in 2027');
 assert.deepEqual([press.kind,press.period.fy,press.low,press.attributed],['guidance',2027,300,false]);
});

test('tonight\'s live headlines: a range\'s top end, a projection, another metric\'s amount, a year about something else',()=>{
 const tu=parseClaims('Amit Kukreja: Google maintains $205 billion capex guidance for 2026, plans higher capex in 2027',tonight);
 assert.deepEqual(tu.map(c=>[c.ticker,c.period.fy,c.low,c.direction,c.attributed]),[['GOOGL',2026,205,'reaffirmed',true],['GOOGL',2027,null,'increase',true]]);
 const bb=one('Google Parent’s Buybacks Hit $0 in 2026 as Capex Hits $51.4B');
 assert.deepEqual([bb.kind,bb.period,bb.low],['actual',{kind:'quarter',fy:2026,q:3},51.4],'the reported quarter, not the buybacks\' year');
 const orcl=one('Oracle Expects CapEx To Decrease In FY29 Supporting $30 Billion+ Free Cash Flow');
 assert.deepEqual([orcl.ticker,orcl.period.fy,orcl.low,orcl.direction,orcl.attributed],['ORCL',2029,null,'decrease',true],'$30B is free cash flow');
 assert.equal(one('Amazon Earnings Preview: AWS Backlog Meets $220B Capex').kind,'estimate');
 const meta=one('Meta AI Capex Hits $115B+, Outrunning Cash Flow [2026]');
 assert.deepEqual([meta.kind,meta.period.fy,meta.low,meta.bound,meta.attributed],['guidance',2026,115,'over',false],'a year not yet over is a projection');
 // The top of the range agrees with the range: one group, two outlets, confirmed.
 const mk=(id:string,outlet:string,title:string,at:string):NewsItem=>({id,feed:'t',title,link:id,outlet,outletKey:outlet,publishedAt:at,seenAt:at});
 const g=triangulate(claimRefs([mk('a','Crypto Briefing','Alphabet reaffirms $195 billion to $205 billion capex guidance as AI spending climbs','2026-10-28T21:14:06Z'),
  mk('b','Traders Union','Amit Kukreja: Google maintains $205 billion capex guidance for 2026, plans higher capex in 2027','2026-10-28T21:20:00Z')])).filter(x=>x.period.fy===2026);
 assert.deepEqual(g.map(x=>[x.low,x.high,x.outlets.length,x.status]),[[195,205,2,'confirmed']]);
 // An unattributed figure never takes the headline slot.
 const {companies}=companyOutlooks([mk('m','shattered.io','Meta AI Capex Hits $115B+, Outrunning Cash Flow [2026]','2026-10-28T16:30:17Z')],after,[]);
 const m=companies.find(c=>c.ticker==='META')!;assert.equal(m.guidance,null);assert.deepEqual(m.otherYears.map(x=>[x.label,x.status]),[['2026','unconfirmed']]);
});

test('status: three outlets, or two with the company quoted, confirm; two are likely; one is single or unconfirmed',()=>{
 assert.equal(statusOf(3,false),'confirmed');assert.equal(statusOf(2,true),'confirmed');assert.equal(statusOf(2,false),'likely');
 assert.equal(statusOf(1,true),'single');assert.equal(statusOf(1,false),'unconfirmed');
 assert.ok(agree(170,171));assert.ok(!agree(170,175));assert.ok(agree(1.2,1.6));
 // One outlet's two items about the same flash count once.
 const mk=(id:string,outlet:string,title:string):NewsItem=>({id,feed:'t',title,link:id,outlet,outletKey:outlet.toLowerCase(),publishedAt:tonight,seenAt:tonight});
 const g=triangulate(claimRefs([mk('a','Wire','Meta capex could reach $300B in 2027'),mk('b','Wire','Meta capex could hit $300 billion in 2027'),mk('c','Other','Meta capex may top $301B in 2027')]));
 assert.equal(g.length,1);assert.deepEqual(g[0].outlets,['Wire','Other']);assert.equal(g[0].status,'likely');
});

const all=[...items('gn-Alphabet.xml'),...items('gn-Microsoft.xml')];
test('tonight\'s scan: Alphabet 2026 $195–205B reaffirmed and a 2027 increase; Microsoft FY27 ~$170B cut from ~$175B and FY27 Q2 >$50B',()=>{
 const {companies,history}=companyOutlooks(all,after,[]),by=(t:string)=>companies.find(c=>c.ticker===t)!;
 const g=by('GOOGL'),m=by('MSFT');
 assert.deepEqual([g.guidance!.label,g.guidance!.low,g.guidance!.high,g.guidance!.direction,g.guidance!.status],['2026',195,205,'reaffirmed','confirmed']);
 assert.deepEqual(g.guidance!.outlets.sort(),['Crypto Briefing','TipRanks']);
 assert.deepEqual(g.qualitative.map(x=>[x.label,x.direction,x.status,x.speaker,x.outlets.sort().join('+')]),[['2027','increase','confirmed','CFO Anat Ashkenazi','CNBC+TradingView']]);
 assert.deepEqual([m.guidance!.label,m.guidance!.low,m.guidance!.bound,m.guidance!.direction,m.guidance!.prior,m.guidance!.status],['FY27',170,'about','cut',175,'confirmed']);
 assert.deepEqual(m.guidance!.outlets.sort(),['Crypto Briefing','FourWeekMBA','TipRanks','investingLive']);
 assert.ok(m.guidance!.support.some(r=>r.outlet==='Business Insider'),'"cuts capex forecast" supports the cut');
 assert.deepEqual(m.quarters.map(x=>[x.label,x.low,x.bound,x.status,x.outlets.join()]),[['FY27 Q2',50,'over','single','TradingView']]);
 assert.ok(m.headlines.some(r=>r.claim.kind==='estimate'),'the preview is listed but not counted');
 assert.equal(by('AMZN').guidance,null);
 assert.deepEqual(history.map(h=>[h.ticker,h.label,h.low,h.high,h.direction,h.prior]),[['GOOGL','2026',195,205,'reaffirmed',null],['MSFT','FY27',170,170,'cut',175]]);
});

test('history: rebuilt from the confirmed figures in order, unchanged figures adding nothing, a new one recording the change',()=>{
 const groups=triangulate(claimRefs(all));
 assert.deepEqual(guidanceHistory(groups),guidanceHistory(triangulate(claimRefs([...all].reverse()))),'the same whatever order the headlines arrive in');
 const mk=(id:string,outlet:string):NewsItem=>({id,feed:'t',title:'Microsoft raises FY27 capex view to $185B',link:id,outlet,outletKey:outlet,publishedAt:'2027-01-28T22:30:00.000Z',seenAt:''});
 const later=guidanceHistory(triangulate(claimRefs([...all,mk('x','A'),mk('y','B')]))).filter(h=>h.ticker==='MSFT');
 assert.deepEqual(later.map(h=>[h.label,h.low,h.direction,h.prior]),[['FY27',170,'cut',175],['FY27',185,'raised',170]]);
});

test('earnings windows: release to 2½ hours after the call, confirmed dates only; scans every 5 minutes inside, daily outside',()=>{
 const t=(iso:string)=>new Date(iso);
 assert.deepEqual(openWindows(t('2026-10-28T21:00:00Z')).map(e=>e.ticker),['GOOGL','MSFT']);
 // 7:30 PM ET: Alphabet's window (call 4:30) has closed, Microsoft's (call 5:30) runs to 8:00.
 assert.deepEqual(openWindows(t('2026-10-28T23:30:00Z')).map(e=>e.ticker),['MSFT']);
 const amzn=EARNINGS.find(e=>e.ticker==='AMZN'&&e.date==='2026-10-29')!;
 assert.equal(windowOf(amzn).start.toISOString(),'2026-10-29T20:00:00.000Z');assert.equal(windowOf(amzn).end.toISOString(),'2026-10-29T23:30:00.000Z');
 assert.equal(nextEvent('AMZN',t('2026-10-29T02:00:00Z'))!.date,'2026-10-29');
 assert.equal(lastEvent('META',t('2026-10-29T02:00:00Z'))!.date,'2026-10-21');
 const orcl=EARNINGS.find(e=>e.ticker==='ORCL'&&e.date==='2026-12-09')!;
 assert.equal(orcl.confirmed,false);assert.deepEqual(openWindows(windowOf(orcl).start).map(e=>e.ticker),[],'an unannounced date opens no window');
 const tickers=['MSFT','GOOGL','AMZN','META','ORCL'],inWindow=t('2026-10-29T21:10:00Z'),daily={lastDaily:'2026-10-29T21:01:00Z'};
 assert.deepEqual(dueScan({lastScan:{},...daily},inWindow,tickers),{tickers:['AMZN'],daily:false});
 assert.deepEqual(dueScan({lastScan:{AMZN:new Date(inWindow.getTime()-60_000).toISOString()},...daily},inWindow,tickers),{tickers:[],daily:false});
 assert.deepEqual(dueScan({lastScan:{AMZN:new Date(inWindow.getTime()-POLL_MS).toISOString()},...daily},inWindow,tickers).tickers,['AMZN']);
 // The weekday evening scan covers every company once.
 assert.equal(DAILY_SCAN.time,'17:00');
 assert.deepEqual(dueScan({lastScan:{},lastDaily:'2026-10-30T21:30:00Z'},t('2026-10-31T15:00:00Z'),tickers),{tickers:[],daily:false},'Saturday: Friday evening\'s scan still counts');
 assert.deepEqual(dueScan({lastScan:{},lastDaily:'2026-10-30T21:30:00Z'},t('2026-11-02T22:30:00Z'),tickers),{tickers,daily:true},'Monday after 5 PM (EST from Nov 1)');
 assert.deepEqual(dueScan({lastScan:{},lastDaily:'2026-10-30T21:30:00Z'},t('2026-11-02T21:30:00Z'),tickers),{tickers:[],daily:false},'Monday 4:30 PM EST: not yet');
});

test('the guided total adds each company\'s current-year figure, ranges end to end, and lists who is missing',()=>{
 const {companies}=companyOutlooks(all,after,[]),t=guidanceTotal(companies);
 assert.deepEqual([t.low,t.high,t.approx,t.floor],[365,375,true,false]);
 assert.deepEqual(t.parts.map(p=>[p.ticker,p.label,p.low,p.high]),[['MSFT','FY27',170,170],['GOOGL','2026',195,205]]);
 assert.deepEqual(t.missing,['AMZN','META','ORCL']);
 assert.deepEqual(totalHistory(companies).map(x=>[x.low,x.high,x.count,x.change]),[[365,375,2,'MSFT FY27 lowered to $170B'],[195,205,1,'GOOGL 2026 reaffirmed at $195–205B']]);
 assert.deepEqual(guidanceTotal([]),{low:0,high:0,approx:false,floor:false,parts:[],missing:[],unconfirmed:[]});
});

// Meta's Oct 21 call, found by searching the days around it (Google News after:/before:).
const metaNight:[string,string,string][]=[
 ['Traders Union','Joe Weisenthal: META projects FY CAPEX in $135B to $145B range','2026-10-21T20:15:00Z'],
 ['BigGo Finance','Meta Lifts 2026 Capex Floor to $135 Billion, Plans New Non-Voting Share Class','2026-10-21T20:35:00Z'],
 ['tech-insider.org','Meta Hikes AI Capex to $145B as Tesla Cuts Spend [2026]','2026-10-22T04:37:00Z'],
 ['Analytics India Magazine','Meta Expects Up To $145 Billion In Capex As AI Investments Expand','2026-10-23T09:15:00Z'],
];
test('backfill: Meta\'s $135–145B for 2026 from four outlets, the range\'s ends agreeing with it, raised',()=>{
 const refs=claimRefs(metaNight.map(([outlet,title,at],i)=>({id:`m${i}`,feed:'META',title,link:`m${i}`,outlet,outletKey:outlet,publishedAt:new Date(at).toISOString(),seenAt:at})));
 assert.deepEqual(refs.map(r=>[r.claim.low,r.claim.high,r.claim.bound,r.claim.direction,r.claim.attributed]),[[135,145,null,null,true],[135,135,null,'raised',true],[145,145,null,'raised',true],[145,145,'under',null,true]]);
 const g=triangulate(refs).filter(x=>x.ticker==='META');
 assert.deepEqual(g.map(x=>[x.label,x.low,x.high,x.bound,x.direction,x.outlets.length,x.status]),[['2026',135,145,null,'raised',4,'confirmed']]);
});
test('backfill: every report since each fiscal year began, four per scan, newest first, once each, after its window',()=>{
 const tickers=['MSFT','GOOGL','AMZN','META','ORCL'],night=new Date('2026-10-29T03:00:00Z');
 const first=dueBackfills({lastScan:{},lastDaily:null},night,tickers);
 assert.deepEqual(first.map(b=>[b.key,b.after,b.before]),[['MSFT@2026-10-28','2026-10-27','2026-10-31'],['GOOGL@2026-10-28','2026-10-27','2026-10-31'],
  ['META@2026-10-21','2026-10-20','2026-10-24'],['ORCL@2026-09-10','2026-09-09','2026-09-13']]);
 const done=(bs:{key:string}[])=>({lastScan:{},lastDaily:null,backfilled:Object.fromEntries(bs.map(b=>[b.key,'x']))});
 assert.deepEqual(dueBackfills(done(first),night,tickers).map(b=>b.key),['AMZN@2026-07-30','MSFT@2026-07-29','META@2026-07-29','GOOGL@2026-07-22']);
 // Everything back to January: Oracle's June call (its FY27 guidance) and the calendar-year companies' February calls.
 const all=dueBackfills({lastScan:{},lastDaily:null},night,tickers,EARNINGS,Infinity);
 assert.equal(all.length,18);assert.ok(all.some(b=>b.key==='ORCL@2026-06-10'));assert.ok(all.some(b=>b.key==='GOOGL@2026-02-04'));
 assert.deepEqual(dueBackfills(done(all),night,tickers),[]);
 // Amazon tomorrow: not while its window is open, then once it closes.
 assert.deepEqual(dueBackfills(done(all),new Date('2026-10-29T22:00:00Z'),tickers),[]);
 assert.deepEqual(dueBackfills(done(all),new Date('2026-10-29T23:45:00Z'),tickers).map(b=>b.key),['AMZN@2026-10-29']);
 assert.deepEqual(newsQueries('META',true,{after:'2026-10-20',before:'2026-10-24'}),['Meta capex after:2026-10-20 before:2026-10-24','Meta capital expenditures after:2026-10-20 before:2026-10-24','Meta capital spending after:2026-10-20 before:2026-10-24']);
});

test('results-quarter labels and outsized "quarters": Amazon\'s and Meta\'s full-year capex, not a quarter\'s',()=>{
 const jul='2026-07-30T21:00:00Z';
 const csa=one('Amazon Q2 net sales jump 20%; capex to hit $220 billion',jul);
 assert.deepEqual([csa.kind,csa.period,csa.low],['guidance',{kind:'year',fy:2026},220]);
 const big=one('Amazon Capex Soars to $220 Billion as AWS Posts Fastest Growth in 18 Quarters',jul);
 assert.deepEqual([big.kind,big.period,big.low],['guidance',{kind:'year',fy:2026},220]);
 assert.deepEqual(one('Amazon beats Q2 estimates and raises capex as AWS revenue surges',jul).period,{kind:'year',fy:2026});
 const tk=one('Meta Q3 Net Profit Surges 264% YoY, Raises Full-Year Capex Slightly','2026-10-21T21:00:00Z');
 assert.deepEqual([tk.period,tk.direction,tk.attributed],[{kind:'year',fy:2026},'raised',true]);
 // A reported figure still takes the quarter the headline names; Microsoft's Q2 guidance stays a quarter.
 assert.deepEqual(one('Meta Headcount Falls 15% to 66,775 as Capex Hits $34.9B','2026-10-21T21:00:00Z').period,{kind:'quarter',fy:2026,q:3});
 assert.deepEqual(one('Microsoft Expects Q2 Capex To Be Over $50 Billion, Total Revenue $96 Billion-$97.1 Billion').period,{kind:'quarter',fy:2027,q:2});
 assert.equal(outletName('https://tech-insider.org/'),'tech-insider.org');assert.equal(outletName('CNBC'),'CNBC');
});
test('the total lists, without counting, a missing company\'s lone unattributed figure',()=>{
 const mk=(id:string,outlet:string,title:string,at:string):NewsItem=>({id,feed:'t',title,link:id,outlet,outletKey:outlet,publishedAt:at,seenAt:at});
 const {companies}=companyOutlooks([...all,mk('o','Stocktwits','DELL, HPE Stocks Lead S&P 500 Gains: Oracle’s $95B Capex Plan Lifts AI Stocks','2026-09-11T11:00:00Z')],after,[]);
 const t=guidanceTotal(companies);
 assert.deepEqual([t.low,t.high],[365,375]);assert.ok(t.missing.includes('ORCL'));
 // (tonight's Microsoft feed also carried shattered.io's unattributed "Meta AI Capex Hits $115B+")
 assert.deepEqual(t.unconfirmed.map(p=>[p.ticker,p.label,p.low,p.status]),[['META','2026',115,'unconfirmed'],['ORCL','FY27',95,'unconfirmed']]);
});

const news=(rows:[string,string,string][],prefix:string):NewsItem[]=>rows.map(([outlet,title,at],i)=>({id:`${prefix}${i}`,feed:'t',title,link:`${prefix}${i}`,outlet,outletKey:outlet,publishedAt:new Date(at).toISOString(),seenAt:at}));
test('a headline that leads with one company counts, minus the clauses naming another',()=>{
 const ceo=one('Oracle Backlog Swells Above Google, Microsoft: CEO Defends $95B Capex, Fresh Debt Raise As Stock Tumbles','2026-06-11T07:00:00Z');
 assert.deepEqual([ceo.ticker,ceo.kind,ceo.period,ceo.low,ceo.attributed],['ORCL','guidance',{kind:'year',fy:2027},95,true]);
 const ft=one('Oracle to spend $70bn on data centre build-out in coming year','2026-06-10T07:00:00Z');
 assert.deepEqual([ft.ticker,ft.period,ft.low,ft.attributed],['ORCL',{kind:'year',fy:2027},70,true]);
 assert.deepEqual(parseClaims('Nvidia Stock $217.94 Before MSFT, GOOGL Capex: Bull $243',tonight),[],'led by a company not tracked');
});
// Oracle's June call and its September follow-up: two figures for FY27, each from two outlets with Oracle quoted.
const oracle=news([
 ['Financial Times','Oracle to spend $70bn on data centre build-out in coming year','2026-06-10T07:00:00Z'],
 ['Yahoo Finance','Oracle Plans $70 Billion AI Spending After Cloud Revenue Jumps 93%','2026-06-11T07:00:00Z'],
 ['Yahoo Finance','Oracle Backlog Swells Above Google, Microsoft: CEO Defends $95B Capex, Fresh Debt Raise As Stock Tumbles','2026-06-11T07:00:00Z'],
 ['Business Insider','Oracle maintains its capex forecast and reports cloud growth, sending shares up 7%','2026-09-10T07:00:00Z'],
 ['Stocktwits','DELL, HPE Stocks Lead S&P 500 Gains: Oracle’s $95B Capex Plan Lifts AI Stocks','2026-09-11T07:00:00Z'],
],'o');
test('Oracle from headlines alone: FY27 counts, the newest well-supported figure ($95B) leading and the other ($70B) flagged',()=>{
 const {companies}=companyOutlooks([...all,...oracle],after,[]),o=companies.find(c=>c.ticker==='ORCL')!;
 assert.deepEqual([o.guidance!.label,o.guidance!.low,o.guidance!.status,o.guidance!.outlets.sort()],['FY27',95,'confirmed',['Stocktwits','Yahoo Finance']]);
 assert.deepEqual(o.otherYears.map(x=>[x.label,x.low,x.status]),[['FY27',70,'confirmed']]);
 const t=guidanceTotal(companies);
 assert.deepEqual([t.low,t.high,t.missing],[460,470,['AMZN','META']]);
 assert.deepEqual(t.parts.find(p=>p.ticker==='ORCL')!.alternatives,['$70B (confirmed, first seen 2026-06-10)']);
});
test('Oracle with its call transcripts: $90–95B reported capex, reaffirmed in September; $70B is labelled net cash capex',()=>{
 const {companies,history}=companyOutlooks([...all,...oracle],after),o=companies.find(c=>c.ticker==='ORCL')!,g=o.guidance!;
 assert.deepEqual([g.label,g.low,g.high,g.direction,g.status,g.speaker],['FY27',90,95,'reaffirmed','confirmed','CFO Hilary Maxson']);
 assert.deepEqual(g.outlets.sort(),['Call transcript','Stocktwits','Yahoo Finance'],'the $95B headlines agree with the range');
 assert.deepEqual(o.otherYears.map(x=>[x.low,x.measure]),[[70,'net cash capex (after customer prepayments)']]);
 const t=guidanceTotal(companies);
 assert.deepEqual([t.low,t.high],[455,470]);assert.deepEqual(t.parts.find(p=>p.ticker==='ORCL')!.alternatives,[],'a different measure is not a competing figure');
 assert.deepEqual(history.filter(h=>h.ticker==='ORCL').map(h=>[h.label,h.low,h.high,h.at.slice(0,10)]),[['FY27',90,95,'2026-06-10']]);
 // A transcript alone confirms; one not yet given (a later call) is not used.
 const alone=companyOutlooks([],after).companies.find(c=>c.ticker==='ORCL')!.guidance!;
 assert.deepEqual([alone.low,alone.high,alone.status,alone.outlets],[90,95,'confirmed',['Call transcript']]);
 assert.equal(companyOutlooks([],new Date('2026-06-01T00:00:00Z')).companies.find(c=>c.ticker==='ORCL')!.guidance,null);
});
test('the newest confirmed guidance replaces an earlier one, and the history records the change',()=>{
 const amzn=news([
  ['CNBC','Amazon expects $200 billion in capex for 2026','2026-02-05T22:30:00Z'],['Reuters','Amazon sees 2026 capex of about $200 billion','2026-02-05T22:40:00Z'],
  ['CNBC','Amazon raises 2026 capex forecast to $220 billion','2026-07-30T22:30:00Z'],['Financial Times','Amazon lifts capex plan to $220bn','2026-07-30T23:00:00Z'],
  // The old figure repeated later in a retrospective does not bring it back.
  ['Barron\'s','Amazon expects $200 billion capex in 2026, recap of the year','2026-08-15T12:00:00Z'],
 ],'a');
 const {companies,history}=companyOutlooks(amzn,after,[]),a=companies.find(c=>c.ticker==='AMZN')!;
 assert.deepEqual([a.guidance!.low,a.guidance!.direction],[220,'raised']);
 assert.deepEqual(a.otherYears.map(x=>x.low),[200]);
 assert.deepEqual(history.map(h=>[h.low,h.direction,h.prior]),[[200,null,null],[220,'raised',200]]);
});

test('changes, debt and industry totals are not capex levels',()=>{
 for(const [title,at] of [['Microsoft’s $15 Billion Capex Cut Isn’t a Cut at All','2026-07-30T20:00:00Z'],['Key facts: MSFT Q4 gains; $15B capex cut; multimodel AI stance','2026-07-31T07:00:00Z'],
  ['Amazon Raised 2026 CapEx by $20 Billion— but CEO Andy Jassy Won\'t Say How It\'s Paying for It','2026-08-01T07:00:00Z'],['Meta Raises 2026 Capex Floor by $5 Billion as AI Spending Weighs on Profit','2026-07-31T07:00:00Z'],
  ['Meta raises $25 billion in bond sale after lifting AI spending plan','2026-04-30T07:00:00Z'],['Microsoft’s Earnings Could Decide the Fate of a $700 Billion AI Spending Boom','2026-07-29T07:00:00Z']] as [string,string][])
  for(const c of parseClaims(title,at))assert.equal(c.low,null,`no level read from: ${title}`);
 // The direction survives: Amazon raised.
 assert.deepEqual(parseClaims('Amazon Raised 2026 CapEx by $20 Billion— but CEO Andy Jassy Won\'t Say How It\'s Paying for It','2026-08-01T07:00:00Z').map(c=>c.direction),['raised']);
});
test('a single figure joins the range it ends, given closest before it: Meta\'s October $135–145B, not April\'s $125–145B',()=>{
 const april=news([['Reuters','Meta raises 2026 capex forecast to $125 billion-$145 billion','2026-04-29T21:00:00Z'],['CNBC','Meta lifts 2026 capex outlook to $125B to $145B','2026-04-29T21:30:00Z']],'p');
 const october=news(metaNight,'q');
 const g=triangulate(claimRefs([...april,...october])).filter(x=>x.ticker==='META'&&x.low!=null);
 assert.deepEqual(g.map(x=>[x.low,x.high,x.outlets.length]),[[125,145,2],[135,145,4]]);
 const {companies,history}=companyOutlooks([...april,...october],after,[]);
 assert.deepEqual([companies.find(c=>c.ticker==='META')!.guidance!.low,companies.find(c=>c.ticker==='META')!.guidance!.high],[135,145]);
 assert.deepEqual(history.filter(h=>h.ticker==='META').map(h=>[h.low,h.high,h.direction]),[[125,145,'raised'],[135,145,'raised']]);
});

test('earlier guidance is history, not a conflict; a CEO is named as CEO',()=>{
 const amzn=news([['CNBC','Amazon expects $200 billion in capex for 2026','2026-02-05T22:30:00Z'],['Reuters','Amazon sees 2026 capex of about $200 billion','2026-02-05T22:40:00Z'],
  ['CNBC','Amazon raises 2026 capex forecast to $220 billion','2026-07-30T22:30:00Z'],['Financial Times','Amazon lifts capex plan to $220bn','2026-07-30T23:00:00Z']],'h');
 const t=guidanceTotal(companyOutlooks(amzn,after,[]).companies);
 assert.deepEqual(t.parts.find(p=>p.ticker==='AMZN')!.alternatives,[]);
 assert.equal(one('Alphabet CEO Sundar Pichai says 2026 capex will reach $185 billion','2026-02-04T22:00:00Z').speaker,'CEO Sundar Pichai');
});
