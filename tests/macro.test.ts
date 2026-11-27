import test from 'node:test';
import assert from 'node:assert/strict';
import { STALE_IMPORT, assembleMacro, blend, cellColor, cellText, colourNote, contractLabel, curveMonths, curveRule, curveScore, importSql, jumpTarget,
  macroDocuments, macroExportSchema, monthStarts, newestFirst, observationDate, pctText, roundHalfEven, terminalColor, usd, visibleRows, vsSpot,
  type Curve, type MacroExport, type Rule } from '../lib/macro';

const PALETTE={good:'#63BE7B',mid:'#FFFFFF',bad:'#F8696B',neutral_low:'#8EB4E3',neutral_high:'#F4B183',na:'#EDEDED'};
const RULE:Rule={scale:'fixed',lo:10,mid:20,hi:30,low:'#63BE7B',midColor:'#FFFFFF',high:'#F8696B'};
const ind=(id:string,section:string,label:string,unavailable=false)=>({id,section,label,unit:'index',classification:unavailable?'UNAVAILABLE':'EXACT_OR_CLOSE',
  frequency:'daily',direction:'down_good',unavailable,method:"VIX's close",provider:'Yahoo Finance',sourceSeries:'^VIX',why:'',define:''});
const cells=(status:string,note='')=>({note,rule:status==='uu'?null:RULE,text:[...status].map(s=>s==='n'||s==='u'?null:"1'0"),
  score:[...status].map(s=>s==='n'||s==='u'?null:-0.27),age:[...status].map((s,i)=>s==='u'?null:i),status});
// A small export in the pipeline's shape (macro/src/market_heatmap/rendering/json_export.py), with a quote in the text.
function sample(rows=2):MacroExport{
  const ids=Array.from({length:rows},(_,i)=>`row${i}`);
  return macroExportSchema.parse({version:1,generatedAt:'2026-10-28T22:31:19.693533-04:00',asof:'2026-10-28',colorMode:'directional',latestOn:'right',fixture:false,
    palette:PALETTE,sections:['Equities','Rates & Credit'],indicators:ids.map((id,i)=>ind(id,i%2?'Rates & Credit':'Equities',`Row ${i}`,i===1)),
    daily:{kind:'daily',columns:['2026-10-27','2026-10-28'],rows:ids.map((id,i)=>({id,...cells(i===1?'uu':'oc')}))},
    weekly:{kind:'weekly',columns:['2026-10-23'],rows:ids.map((id,i)=>({id,...cells(i===1?'u':'s')}))},
    quality:ids.map(id=>({indicator_id:id,section:'Equities',label:id,classification:'EXACT_OR_CLOSE',status:'OK',flags:'',latest_value:null,unit:'index',
      observation_date:'2026-10-28',staleness_days:0,stale_threshold_days:4,provider:'Yahoo Finance',source_series:'^VIX',failure_reason:''})),
    sources:[{series_key:'yahoo:^VIX:close',n_rows:1500}],markets:[{platform:'kalshi',rules:"Resolves 'Yes' if; the Fed hikes"}],notes:['Personal research use; not advice.']});
}

test('colours match the pipeline to the digit, including Python rounding halves to even',()=>{
  assert.equal(roundHalfEven(222.5),222);assert.equal(roundHalfEven(223.5),224);assert.equal(roundHalfEven(222.4),222);
  // Reference values from macro/src/market_heatmap/coloring.py's blend and ColorRule.
  assert.equal(blend('#FFFFFF','#63BE7B',0.5),'#B1DEBD');
  assert.equal(blend('#FFFFFF','#F8696B',0.123456789),'#FEECED');
  assert.equal(cellColor(RULE,-0.2699999999999999),'#D5EDDB');
  assert.equal(cellColor(RULE,0.5),'#FCB4B5');
  assert.equal(cellColor(RULE,1),'#F8696B');
  assert.equal(cellColor(RULE,null),undefined);assert.equal(cellColor(null,0.5),undefined);
});

test('the Terminal look keeps the scale in its own colours',()=>{
  assert.equal(terminalColor(RULE,0.5,PALETTE),'rgb(var(--heat-neg) / 0.500)');
  assert.equal(terminalColor(RULE,-1,PALETTE),'rgb(var(--heat-pos) / 1.000)');
  assert.equal(terminalColor({...RULE,low:'#8EB4E3',high:'#F4B183'},0.25,PALETTE),'rgb(var(--mh-high) / 0.250)');
  assert.equal(terminalColor(RULE,0,PALETTE),undefined);
  // A colour outside the palette (a customised rule) falls back to the exact blend.
  assert.equal(terminalColor({...RULE,high:'#000000'},1,PALETTE),'#000000');
});

test('stored rows round-trip to the export, and each stays small',()=>{
  const doc=sample(),docs=macroDocuments(doc,'2026-10-29T02:40:00.000Z');
  assert.deepEqual(docs.map(d=>d.key),['macro:row:row0','macro:row:row1','macro:quality','macro:sources','macro:meta']);
  const back=assembleMacro(Object.fromEntries(docs.map(d=>[d.key,JSON.parse(d.value)])));
  assert.deepEqual(back,{...doc,importedAt:'2026-10-29T02:40:00.000Z'});
  // A real export has 95 rows over ~200 sessions: every row must stay far below D1's 100 KB statement limit.
  const big=sample(1);big.daily.columns=Array.from({length:400},(_,i)=>`2026-${String(1+(i%12)).padStart(2,'0')}-01`);
  big.daily.rows[0]={id:'row0',...cells('o'.repeat(400))};big.daily.rows[0].score=big.daily.rows[0].score.map(()=>-0.2699999999999999);
  assert.ok(macroDocuments(big,'x').every(d=>d.value.length<90_000));
});

test('nothing stored reads as null; a partial or old-format import is reported',()=>{
  assert.equal(assembleMacro({}),null);
  const docs=Object.fromEntries(macroDocuments(sample(),'t').map(d=>[d.key,JSON.parse(d.value)]));
  delete docs['macro:row:row1'];
  assert.throws(()=>assembleMacro(docs),{message:STALE_IMPORT});
  assert.throws(()=>assembleMacro({'macro:meta':{version:0}}),{message:STALE_IMPORT});
});

test('the import SQL replaces every macro row in one file, with quotes escaped',()=>{
  const sql=importSql([{key:'macro:meta',value:`{"a":"it's; fine"}`}],'2026-10-29T02:40:00.000Z');
  assert.match(sql,/^CREATE TABLE IF NOT EXISTS documents/);
  assert.ok(sql.indexOf("DELETE FROM documents WHERE key LIKE 'macro:%'")<sql.indexOf('INSERT'));
  assert.ok(sql.includes(`VALUES ('macro:meta','{"a":"it''s; fine"}','2026-10-29T02:40:00.000Z');`));
});

test('cells: text with N/A, n/a and the stale dagger; observation dates from ages',()=>{
  const row=cells('ocsnu');
  assert.deepEqual([0,1,2,3,4].map(i=>cellText(row,i)),["1'0","1'0","1'0†",'N/A','n/a']);
  assert.equal(observationDate('2026-10-28',3),'2026-10-25');
  assert.equal(observationDate('2026-03-09',9),'2026-02-28');
  assert.equal(observationDate('2026-10-28',null),null);
});

test('month markers, jump targets and row filters',()=>{
  const cols=['2026-09-29','2026-09-30','2026-10-01','2026-10-02','2026-10-28'];
  assert.deepEqual(newestFirst(cols),[4,3,2,1,0]);assert.deepEqual(newestFirst([...cols].reverse()),[0,1,2,3,4]);
  // Newest first, each month is named at its latest date, the column beside the newer month.
  assert.deepEqual([...monthStarts(newestFirst(cols).map(k=>cols[k]))],['2026-10-28','2026-09-30']);
  assert.deepEqual([...monthStarts(cols)],['2026-09-29','2026-10-01']);
  assert.equal(jumpTarget(cols,'1M'),'2026-09-29');
  assert.equal(jumpTarget(['2025-12-31','2026-01-02','2026-03-31'],'YTD'),'2026-01-02');
  assert.equal(jumpTarget(['2026-02-27','2026-03-02','2026-03-31'],'1M'),'2026-03-02');  // Mar 31 less a month is Feb 28
  assert.equal(jumpTarget([],'3M'),null);
  const list=[ind('a','Equities','VIX'),ind('b','Equities','CNN Fear & Greed',true),ind('c','Politics','Fed hike')];
  assert.deepEqual(visibleRows(list,{},'',false).map(i=>i.id),['a','c']);
  assert.deepEqual(visibleRows(list,{},'',true).map(i=>i.id),['a','b','c']);
  assert.deepEqual(visibleRows(list,{c:'closed: yes'},'CLOSED',false).map(i=>i.id),['c']);
});

test('colour notes say which end is green and where the anchors come from',()=>{
  const rule={scale:'fixed',lo:-0.6,mid:0,hi:0.6,low:'#8EB4E3',midColor:'#FFFFFF',high:'#F4B183'};
  assert.equal(colourNote('neutral',rule,'corr'),'Blue when low, orange when high: no good or bad, just where it sits. Fixed scale: full colour at -0.6 and 0.6, white at 0.');
  assert.match(colourNote('up_good',{...rule,scale:'window',lo:6343.72,mid:7411.98,hi:7818.93},'index'),/^Green when higher.*low 6,344, median 7,412, high 7,819\.$/);
  assert.match(colourNote('down_good',rule,'%','percentile'),/^Red when low, green when high against its own history/);
  assert.match(colourNote('up_good',null,'%'),/^Not coloured/);
});

// Polymarket's compute curves, as the pipeline exports them (providers/compute_curve.py, export_curves).
const curve=(chip:string,months:[string,number][],spot:number|null=3.10):Curve=>({chip,series:`polymarket_compute:${chip}_12M`,date:'2026-11-26',
  retrievedAt:'2026-11-27T03:12:22+00:00',source:'live',target:'2027-11-26',horizon:2.73,spot,spotDate:spot==null?null:'2026-11-25',spotSeries:'ornn:H100_SXM',
  months:months.map(([month,pirp])=>({month,pirp,p25:pirp-0.2,p75:pirp+0.2}))});

test('compute curves: stored with the heat map, absent from older imports',()=>{
  assert.deepEqual(sample().curves,[]);  // an export from before the curves existed
  const doc=macroExportSchema.parse({...sample(),curves:[curve('H100',[['2026-12',3.05],['2027-12',2.71]])]});
  const back=assembleMacro(Object.fromEntries(macroDocuments(doc,'2026-11-26T22:30:00Z').map(d=>[d.key,JSON.parse(d.value)])));
  assert.deepEqual(back?.curves,doc.curves);
  assert.throws(()=>macroExportSchema.parse({...sample(),curves:[{...curve('H100',[]),months:[{month:'Dec 2026',pirp:3}]}]}));
});

test('compute curve: month columns, labels, gaps to now and colours',()=>{
  const curves=[curve('H100',[['2027-12',2.71],['2026-12',3.05]]),curve('H200',[['2026-12',6.47],['2028-12',4.29]],6.69)];
  assert.deepEqual(curveMonths(curves),['2026-12','2027-12','2028-12']);
  assert.deepEqual(['2026-12','2027-01','2028-12'].map(contractLabel),["Dec '26","Jan '27","Dec '28"]);
  assert.equal(usd(2.7051),'$2.71');assert.equal(usd(null),'–');
  // polymarket.com/compute's own numbers: H100 now $3.04, December '27 at $2.71 is -11%; B300 now $10.74, December '26 at $11.28 is +5%
  assert.equal(pctText(vsSpot(2.71,3.04)),'−11%');assert.equal(pctText(vsSpot(11.28,10.74)),'+5%');
  assert.equal(pctText(vsSpot(3.05,3.04)),'0%');assert.equal(vsSpot(3,null),null);assert.equal(pctText(null),'');
  assert.equal(curveScore(-45),-1);assert.equal(curveScore(15),0.5);assert.equal(curveScore(null),null);
  const rule=curveRule(PALETTE);
  assert.deepEqual([rule.low,rule.midColor,rule.high],[PALETTE.neutral_low,PALETTE.mid,PALETTE.neutral_high]);
  assert.equal(cellColor(rule,curveScore(-30)),PALETTE.neutral_low.toUpperCase());
});
