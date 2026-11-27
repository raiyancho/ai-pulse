import test from 'node:test';
import assert from 'node:assert/strict';
import { EIA_IDS, builtCells, compareEditions, editionMonth, editionUrl, readEdition, sheetGens, shiftMonth } from '../lib/power/eia';
import { csvRows, day, ercotTrend, nyisoLoads, parseCaiso, parseErcot, parseMiso, parseNyiso, parseSpp, queueSeries, queueSeriesId, summarize, type Project } from '../lib/power/queues';
import { eiaFuel, gasKind, isoFuel, median, stateCode } from '../lib/power/fuels';
import { calendarQuarter, colOf, dealTotals, findings, latestOf, lbnlBuild, makerStatements, makersBuild, mixRows, pipelineBuild, queueBuild, readStored, stateRows, type EiaData, type PowerView, type QueueData } from '../lib/power/view';
import { SEED, seedSchema } from '../lib/power/seed';
import { FETCHERS } from '../lib/fetchers';
import { emptyStatus, type Series } from '../lib/series';
import type { Deal, Hurdle, MakerMetric } from '../lib/power/types';

// The Power page: EIA's Form 860M (planned generators, built and retired, and the year-on check), the five ISO queue files,
// the builds and tables made from them, and the curated seed's checks.

// A minimal .xlsx: stored (uncompressed) parts, inline strings, so the app's own reader can be tested end to end.
function xlsx(sheets:Record<string,string[][]>):ArrayBuffer{
  const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const col=(i:number)=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
  const names=Object.keys(sheets),parts:[string,string][]=[
    ['xl/workbook.xml',`<workbook><sheets>${names.map((n,i)=>`<sheet name="${esc(n)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels',`<Relationships>${names.map((_,i)=>`<Relationship Id="rId${i+1}" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`],
    ...names.map((n,i):[string,string]=>[`xl/worksheets/sheet${i+1}.xml`,`<worksheet><sheetData>${sheets[n].map((r,ri)=>`<row r="${ri+1}">${r.map((v,ci)=>v===''?'':`<c r="${col(ci)}${ri+1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`])];
  const enc=new TextEncoder(),locals:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;
  const u16=(v:number)=>[v&255,v>>8&255],u32=(v:number)=>[v&255,v>>8&255,v>>16&255,v>>>24&255];
  for(const [name,body] of parts){
    const n=enc.encode(name),d=enc.encode(body);
    locals.push(new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...n,...d]));
    central.push(new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...n]));
    offset+=locals.at(-1)!.length;
  }
  const cd=central.reduce((a,c)=>a+c.length,0),end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(parts.length),...u16(parts.length),...u32(cd),...u32(offset),...u16(0)]);
  const out=new Uint8Array(offset+cd+end.length);let p=0;for(const x of [...locals,...central,end]){out.set(x,p);p+=x.length;}
  return out.buffer;
}
// EIA's sheet layout: a title, a blank row, the header, the generators, then the notes.
const HEAD={planned:['Plant ID','Generator ID','Plant State','Nameplate Capacity (MW)','Technology','Energy Source Code','Planned Operation Month','Planned Operation Year','Status'],
  operating:['Plant ID','Generator ID','Plant State','Nameplate Capacity (MW)','Technology','Energy Source Code','Operating Month','Operating Year','Planned Retirement Month','Planned Retirement Year','Status'],
  retired:['Plant ID','Generator ID','Plant State','Nameplate Capacity (MW)','Technology','Energy Source Code','Operating Month','Operating Year','Retirement Month','Retirement Year'],
  canceled:['Plant ID','Generator ID','Plant State','Nameplate Capacity (MW)','Technology','Energy Source Code']};
const sheet=(title:string,head:string[],rows:string[][])=>[[title],[''],head,...rows,[''],['NOTES: capacity under 1 MW is excluded.']];
const workbook=(month:string,s:{planned:string[][];operating?:string[][];retired?:string[][];canceled?:string[][]})=>xlsx({
  Operating:sheet(`Inventory of Operating Generators as of ${month}`,HEAD.operating,s.operating??[]),Planned:sheet(`Inventory of Planned Generators as of ${month}`,HEAD.planned,s.planned),
  Retired:sheet(`Inventory of Retired Generators as of ${month}`,HEAD.retired,s.retired??[]),'Canceled or Postponed':sheet(`Inventory of Canceled or Indefinitely Postponed Projects as of ${month}`,HEAD.canceled,s.canceled??[])});
const P=(plant:string,st:string,mw:number,tech:string,m:number,y:number,status:string)=>[plant,'1',st,String(mw),tech,'',String(m),String(y),status];
const SUN='Solar Photovoltaic',CC='Natural Gas Fired Combined Cycle',BAT='Batteries';
const L='(L) Regulatory approvals pending. Not under construction',U='(U) Under construction, less than or equal to 50 percent complete',TS='(TS) Construction complete, but not yet in commercial operation',PL='(P) Planned for installation, but regulatory approvals not initiated';
// A year earlier: five generators due by September 2026, one planned for 2028.
const BEFORE=workbook('September 2025',{planned:[P('1','TX',100,SUN,6,2026,U),P('2','TX',200,CC,3,2026,U),P('3','VA',50,BAT,9,2026,L),P('4','AZ',80,SUN,1,2026,PL),P('5','OH',40,SUN,2,2026,PL),P('6','TX',500,CC,6,2028,L)]});
const AFTER=workbook('September 2026',{
  planned:[P('3','VA',50,BAT,3,2027,U),P('6','TX',500,CC,6,2028,TS),P('7','GA',300,'Nuclear',1,2030,PL)],
  operating:[['1','1','TX','100',SUN,'','5','2026','','','(OP) Operating'],['2','1','TX','200',CC,'','8','2026','','','(OP) Operating'],['9','1','PA','60',CC,'','4','2025','','','(OP) Operating'],['10','1','PA','400','Conventional Steam Coal','BIT','1','1980','6','2028','(OP) Operating']],
  retired:[['11','1','WV','90','Conventional Steam Coal','BIT','1','1970','3','2026']],
  canceled:[['4','1','AZ','80',SUN,'']]});

test('EIA 860M: edition month, workbook addresses, fuels and sheets read by header',async()=>{
 assert.equal(editionMonth('Inventory of Planned Generators as of September 2026'),'2026-09-01');assert.equal(editionMonth('no date'),null);
 assert.equal(editionUrl('2026-09-01',false),'https://www.eia.gov/electricity/data/eia860m/xls/september_generator2026.xlsx');
 assert.equal(editionUrl('2025-09-01',true),'https://www.eia.gov/electricity/data/eia860m/archive/xls/september_generator2025.xlsx');
 assert.deepEqual([shiftMonth('2026-09-01',1),shiftMonth('2026-01-01',-1),shiftMonth('2026-09-01',-12)],['2026-10-01','2025-12-01','2025-09-01']);
 assert.deepEqual([eiaFuel(SUN),eiaFuel(BAT),eiaFuel('Hydroelectric Pumped Storage'),eiaFuel(CC),eiaFuel('Onshore Wind Turbine'),eiaFuel('Conventional Steam Coal'),eiaFuel('','NUC'),eiaFuel('Geothermal'),eiaFuel('')],
  ['solar','storage','storage','gas','wind','coal','nuclear','other','unknown']);
 assert.deepEqual([gasKind(CC),gasKind('Natural Gas Fired Combustion Turbine'),gasKind('Natural Gas Internal Combustion Engine'),gasKind('Other Natural Gas')],['cc','ct','engine','other']);
 const e=await readEdition(AFTER);
 assert.equal(e.month,'2026-09-01');assert.deepEqual([e.planned.length,e.operating.length,e.retired.length,e.canceled.length],[3,4,1,1],'the notes row is skipped');
 assert.deepEqual(e.planned[1],{key:'6|1',state:'TX',fuel:'gas',gas:'cc',mw:500,y:2028,m:6,status:'TS',retireY:null,since:null});
 assert.deepEqual({y:e.retired[0].y,since:e.retired[0].since},{y:2026,since:1970},'the Retired sheet: retirement date, and the year it first ran');
 assert.throws(()=>sheetGens([['no header']],null),/no header row/);
});

test('EIA 860M: a year on, each generator is online (on time or late), slipped, canceled or dropped',async()=>{
 const before=await readEdition(BEFORE),after=await readEdition(AFTER),cells=compareEditions(before,after);
 const of=(plant:string)=>{const g=before.planned.find(x=>x.key===`${plant}|1`)!;return cells.find(c=>c.state===g.state&&c.fuel===g.fuel&&c.due===(g.y*12+g.m<=2026*12+9)&&c.mw>=g.mw)!;};
 assert.equal(of('1').outcome,'online','planned June, ran in May');
 assert.deepEqual([of('2').outcome,of('2').months],['late',5],'planned March, ran in August');
 assert.deepEqual([of('3').outcome,of('3').months],['slipped',6],'September 2026 to March 2027');
 assert.equal(of('4').outcome,'canceled');assert.equal(of('5').outcome,'dropped');
 const later=cells.find(c=>!c.due)!;assert.deepEqual([later.outcome,later.mw],['same',500],'not due yet, same date');
});

test('EIA 860M: built by first year (retired units too), retired, and planned retirements',async()=>{
 const e=await readEdition(AFTER),b=builtCells(e,2015);
 const get=(kind:string,year:number)=>b.filter(c=>c.kind===kind&&c.year===year).reduce((a,c)=>a+c.mw,0);
 assert.equal(get('added',2026),300);assert.equal(get('added',2025),60);assert.equal(get('added',1980),0,'before the window');
 assert.equal(get('retired',2026),90);assert.equal(get('retiring',2028),400);
});

test('EIA fetcher: finds the latest edition, adds the one a year earlier, then sends its content tag',async()=>{
 const calls:{url:string;tag:string|null}[]=[];
 const files:Record<string,ArrayBuffer>={[editionUrl('2026-09-01',false)]:AFTER,[editionUrl('2025-09-01',true)]:BEFORE};
 const fetch=async(url:string,init?:RequestInit)=>{
  const tag=(init?.headers as Record<string,string>)?.['If-None-Match']??null;calls.push({url,tag});
  if(tag==='"v1"')return new Response(null,{status:304});
  const f=files[url];return f?new Response(f,{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',etag:'"v1"'}}):new Response('<html>moved</html>',{headers:{'content-type':'text/html'}});
 };
 const a=await FETCHERS.eia({fetch,now:new Date('2026-11-03T15:00:00Z'),status:emptyStatus('eia'),stored:{}});
 assert.deepEqual(a.series.map(s=>s.id),[EIA_IDS.planned,EIA_IDS.built,EIA_IDS.slip]);
 assert.equal(a.series[0].meta!.edition,'2026-09-01');assert.equal(a.series[2].meta!.from,'2025-09-01');assert.equal(a.etags!.latest,'"v1"');
 assert.ok(calls.findIndex(c=>c.url.includes('october_generator2026'))<calls.findIndex(c=>c.url.includes('september_generator2026')),'the newest month is tried first');
 const stored=Object.fromEntries(a.series.map(s=>[s.id,s]));calls.length=0;
 const b=await FETCHERS.eia({fetch,now:new Date('2026-11-04T15:00:00Z'),status:{...emptyStatus('eia'),etags:a.etags!},stored});
 assert.deepEqual(b.series,[]);assert.deepEqual(calls.map(c=>[c.url.split('/').pop(),c.tag]),[['october_generator2026.xlsx',null],['october_generator2026.xlsx',null],['september_generator2026.xlsx','"v1"']]);
 await assert.rejects(FETCHERS.eia({fetch:async()=>new Response('x',{headers:{'content-type':'text/html'}}),now:new Date('2026-11-03T15:00:00Z'),status:emptyStatus('eia'),stored:{}}),/no Form 860M workbook/);
});

test('ISO files: dates, CSV, fuels and states as written',()=>{
 assert.deepEqual([day('46630'),day('10/1/2027'),day('2028-11-01T04:00:00+00:00'),day('06-2028'),day('1-2031'),day('11/2027'),day(''),day('n/a')],
  ['2027-08-31','2027-10-01','2028-11-01','2028-06-01','2031-01-01','2027-11-01',null,null]);
 assert.deepEqual(csvRows('a,"b,c",d\r\n"say ""hi""",2\n'),[['a','b,c','d'],['say "hi"','2']]);
 assert.deepEqual([isoFuel('Solar'),isoFuel('Battery Storage'),isoFuel('Solar/Storage'),isoFuel('Wind Turbine'),isoFuel('Natural Gas'),isoFuel('Diesel/Gas'),isoFuel('Solar','Battery'),isoFuel('Nuclear'),isoFuel(''),isoFuel('Hybrid')],
  ['solar','storage','hybrid','wind','gas','gas','hybrid','nuclear','unknown','hybrid']);
 assert.deepEqual([stateCode(' tx '),stateCode('Texas'),stateCode('ZZ')],['TX','TX','']);
 assert.equal(median([3,1,2]),2);assert.equal(median([4,1,2,3]),2.5);assert.equal(median([]),null);
});

test('MISO, SPP, CAISO, NYISO and ERCOT queues: what is still waiting, and at which stage',()=>{
 const miso=parseMiso([{projectNumber:'J1',queueDate:'2022-01-10T00:00:00+00:00',inService:'2025-06-01T04:00:00+00:00',state:'IN',summerNetMW:100,fuelType:'Solar',applicationStatus:'Active',postGIAStatus:''},
  {projectNumber:'J2',queueDate:'2020-01-01',inService:'2027-01-01',negInService:'2028-01-01',state:'MI',summerNetMW:200,fuelType:'Gas',applicationStatus:'Done',postGIAStatus:'Under Construction'},
  {projectNumber:'J3',queueDate:'2019-01-01',inService:'2024-01-01',state:'IL',summerNetMW:50,fuelType:'Wind',applicationStatus:'Done',postGIAStatus:'In Service'},
  {projectNumber:'J4',queueDate:'2025-10-01',inService:'2029-01-01',state:'',summerNetMW:300,fuelType:'',applicationStatus:'Withdrawn',postGIAStatus:''},
  {projectNumber:'J5',queueDate:'2025-10-01',inService:'2029-01-01',state:'',summerNetMW:400,fuelType:'',applicationStatus:'Active',postGIAStatus:''}]);
 assert.deepEqual(miso.map(p=>[p.id,p.stage,p.fuel,p.expected]),[['J1','study','solar','2025-06-01'],['J2','construction','gas','2028-01-01'],['J5','study','unknown','2029-01-01']]);
 const spp=parseSpp('"Last Updated On",10/30/2026,\nGeneration Interconnection Number,State,Capacity,Generation Type,Fuel Type,Request Received,In-Service Date,Commercial Operation Date,Status\n'+
  'G1,OK,150,Thermal,Gas,5/29/2024,10/1/2027,,DISIS STAGE\nG2,KS,200,Wind,,1/2/2019,1/1/2022,,IA FULLY EXECUTED/COMMERCIAL OPERATION\nG3,NE,90,Hybrid,Solar/Storage,1/2/2020,6/1/2027,12/1/2027,IA FULLY EXECUTED/ON SCHEDULE\n');
 assert.equal(spp.asOf,'2026-10-30');assert.deepEqual(spp.projects.map(p=>[p.id,p.fuel,p.stage,p.expected]),[['G1','gas','study','2027-10-01'],['G3','hybrid','agreement','2027-12-01']]);
 const ca=parseCaiso([['','Report Run Date: 11/02/2026'],[''],[''],['Project Name','Queue Position','Interconnection Request\r\nReceive Date','Application Status','Fuel-1','Fuel-2','Fuel-3','Net MWs to Grid','State','Proposed\r\nOn-line Date\r\n(as filed with IR)','Current\r\nOn-line Date','Interconnection Agreement \r\nStatus'],
  ['A','1400','44000','ACTIVE','Solar','Battery','','300','CA','45000','46500','Executed'],['B','1401','44300','ACTIVE','Wind Turbine','','','100','NV','46000','46000','']]);
 assert.equal(ca.asOf,'2026-11-02');assert.deepEqual(ca.projects.map(p=>[p.fuel,p.stage,p.original,p.expected]),[['hybrid','agreement','2023-03-15','2027-04-23'],['wind','study','2025-12-09','2025-12-09']]);
 const ny=parseNyiso([[['Queue Pos.','SP (MW)','Type/ Fuel','State','Project Status #','Date of IR','Proposed COD'],['0276','90','S','NY','11','39477','06-2028'],['0300','50','AC','NY','5','40000',''],['0301','40','ES','NY','14','40000',''],['0302','20','W','NY','12','41000','']],
  [['Queue Pos.','SP (MW)','Type/ Fuel','State','Project Status #','Date of IR','Proposed COD'],['C24-003','1321','OSW','NY','7','45505','8-2031']]]);
 assert.deepEqual(ny.map(p=>[p.id,p.fuel,p.stage,p.expected]),[['0276','solar','agreement','2028-06-01'],['0302','wind','construction',null],['C24-003','wind','study','2031-08-01']],'transmission and in-service rows are left out');
 assert.deepEqual(nyisoLoads([['Queue Number','Peak MW load','Project Status #'],['1','300','4'],['2','100','0'],['3','50','I/S'],['4','250','12']]),{mw:550,n:2});
 const er=parseErcot([['x'],['Project Attributes','','','','','','','','','','','    Changes from Last Report'],['INR','Project Name','GIM Study Phase','Interconnecting Entity','POI Location','County','CDR Reporting Zone','Projected COD','Fuel','Technology','Capacity (MW)','','','Screening Study Started','Screening Study Complete','FIS Requested','FIS Approved','Economic Study Required','IA Signed','','Air Permit','GHG Permit','Water Availability','Meets Planning','Meets All Planning','','Construction Start','Construction End','Approved for Energization','Approved for Synchronization','Comment'],
  ['26INR0001','Gas One','SS Completed, FIS Completed, IA','','','','','46630','GAS','CC','1400','COD  ','','45000','','','','','','','','','','','','','','','','',''],
  ['26INR0002','Batt','SS Completed, FIS Started, No IA','','','','','46000','OTH','BA','200','','','45500','','','','','','','','','','','','','','','','',''],
  ['26INR0003','Built','SS Completed, FIS Completed, IA','','','','','45000','SOL','PV','300','','','44000','','','','','','','','','','','','','','','','45900','']]);
 assert.deepEqual(er.projects.map(p=>[p.id,p.fuel,p.stage,p.changed,p.requested]),[['26INR0001','gas','agreement',true,'2023-03-15'],['26INR0002','storage','study',false,'2024-07-27']],'a project approved to synchronize is built');
 const t=ercotTrend([['','Natural Gas','Solar','Total Project Count'],['Oct-25','47.8','158.2','1999'],['Nov-25','52.7','159.5','1994']]);
 assert.deepEqual(t.history,[['2025-10-31',206000],['2025-11-30',212200]]);assert.deepEqual(t.byFuel[0],{month:'2025-10-31',gw:{'Natural Gas':47.8,Solar:158.2}});
});

test('Queue numbers: waiting time, overdue, slipped against the asked-for date, and the history kept across reads',()=>{
 const p=(id:string,o:Partial<Project>):Project=>({id,state:'TX',fuel:'solar',mw:100,stage:'study',requested:null,expected:null,original:null,changed:false,...o});
 const ps=[p('a',{requested:'2019-11-01',expected:'2026-01-01',original:'2022-01-01'}),p('b',{requested:'2023-11-01',expected:'2028-01-01',original:'2028-01-01',fuel:'gas',stage:'agreement'}),p('c',{requested:'2025-11-01',changed:true})];
 const {cells,stats}=summarize(ps,'2026-11-01',{original:true,changes:true});
 assert.deepEqual(cells.map(c=>[c.fuel,c.stage,c.mw]),[['solar','study',200],['gas','agreement',100]]);
 assert.equal(stats.medianYears,3);assert.deepEqual(stats.over5,{n:1,mw:100});assert.deepEqual(stats.overdue,{n:1,mw:100});
 assert.deepEqual(stats.slipped,{n:1,mw:100,of:2,medianMonths:48});assert.deepEqual(stats.changed,{n:1,mw:100});
 assert.equal(summarize(ps,'2026-11-01').stats.slipped,null,'only where the file keeps both dates');
 const first=queueSeries('ERCOT','2026-10-31',ps,undefined,'2026-11-03T12:00:00Z',{history:[['2026-09-30',250],['2026-10-31',999]]});
 assert.deepEqual([first.dates,first.values],[['2026-09-30','2026-10-31'],[250,300]],"the file's own trend fills earlier months; the projects give the latest");
 const next=queueSeries('ERCOT','2026-11-30',ps.slice(0,1),first,'2026-12-03T12:00:00Z');
 assert.deepEqual([next.dates,next.values],[['2026-09-30','2026-10-31','2026-11-30'],[250,300,100]]);assert.equal(next.id,queueSeriesId('ERCOT'));
});

// A small EIA edition and two queues, as the page receives them.
const eia:EiaData={edition:'2026-09-01',url:'u',
  planned:[{state:'TX',fuel:'solar',gas:'',status:'P',year:2027,mw:1000,n:2},{state:'TX',fuel:'gas',gas:'cc',status:'U',year:2026,mw:2000,n:1},{state:'VA',fuel:'storage',gas:'',status:'L',year:2028,mw:500,n:1},{state:'GA',fuel:'nuclear',gas:'',status:'TS',year:2026,mw:1100,n:1},{state:'AZ',fuel:'geothermal' as never,gas:'',status:'T',year:2032,mw:100,n:1}],
  built:[{kind:'added',state:'TX',fuel:'solar',gas:'',year:2025,mw:3000,n:5},{kind:'added',state:'TX',fuel:'gas',gas:'ct',year:2026,mw:400,n:1},{kind:'retired',state:'WV',fuel:'coal',gas:'',year:2025,mw:600,n:1},{kind:'retiring',state:'PA',fuel:'coal',gas:'',year:2028,mw:800,n:1}],
  slip:{from:'2025-09-01',fromUrl:'b',cells:[{state:'TX',fuel:'solar',due:true,outcome:'online',mw:600,n:3,months:0},{state:'TX',fuel:'solar',due:true,outcome:'slipped',mw:300,n:1,months:10},
    {state:'TX',fuel:'gas',due:true,outcome:'late',mw:100,n:1,months:4},{state:'VA',fuel:'storage',due:false,outcome:'slipped',mw:500,n:1,months:12},{state:'VA',fuel:'storage',due:false,outcome:'same',mw:500,n:1,months:0}]}};
const queue=(iso:'ERCOT'|'MISO',cells:QueueData['cells'],mw:number):QueueData=>({iso,asOf:'2026-10-31',url:'u',region:'r',cells,history:[],byFuel:[],loads:iso==='MISO'?null:{mw:2000,n:4},report:null,
  stats:{n:3,mw,medianYears:2.5,over5:{n:1,mw:100},overdue:{n:1,mw:50},slipped:null,changed:iso==='ERCOT'?{n:1,mw:20}:null}});
const qs=[queue('ERCOT',[{state:'TX',fuel:'solar',stage:'study',mw:3000,n:2},{state:'TX',fuel:'gas',stage:'agreement',mw:1000,n:1}],4000),queue('MISO',[{state:'IN',fuel:'unknown',stage:'study',mw:500,n:1}],500)];
const lbnl={...SEED.lbnl,history:[{year:2023,type:'total' as const,gw:2600},{year:2023,type:'earlier' as const,gw:1700},{year:2023,type:'new' as const,gw:900},
  {year:2024,type:'total' as const,gw:2300},{year:2024,type:'earlier' as const,gw:1800},{year:2024,type:'new' as const,gw:500},{year:2024,type:'solar' as const,gw:950},{year:2024,type:'storage' as const,gw:900}],states:[{state:'VA',gw:40}]};
const hurdle=(id:string,state:string,stance:Hurdle['stance'],date:string):Hurdle=>({id,state,place:'',date,body:'State commission',kind:'Large-load tariff',stance,title:id,what:'w',status:'Approved',reference:'',source:{title:'t',url:'https://example.gov'},quote:'q',checked:'2026-11-01'});
const line=(b:{lines:{ref:string;cells:(number|null)[]}[]},ref:string)=>b.lines.find(l=>l.ref===ref)!.cells;
const near=(a:number|null,b:number)=>assert.ok(a!=null&&Math.abs(a-b)<1e-9,`${a} ≠ ${b}`);

test('Build P: stages add up to the list, years add up to the same, and the year-on check',()=>{
 const b=pipelineBuild(eia),total=line(b,'P');
 assert.deepEqual(b.columns.map(c=>c.label),['Solar','Storage','Wind','Gas','Nuclear','Coal','Other','Total']);
 near(total[7],4.7);near(line(b,'P4')[3],2);near(line(b,'P5')[4],1.1);near(line(b,'P2')[1],0.5);
 const years=b.lines.filter(l=>/^Y\d/.test(l.ref));
 near(years.reduce((a,l)=>a+(l.cells[7]??0),0),total[7]!);assert.ok(years.some(l=>/after 2030/.test(l.label)),'the far years are grouped');
 near(line(b,'B1')[0],3);near(line(b,'B2')[3],0.4);near(line(b,'R1')[5],0.6);near(line(b,'R3')[5],0.8);
 near(line(b,'S1')[7],1);near(line(b,'S2')[7],0.6);near(line(b,'S')[0],0.6/0.9);near(line(b,'S')[7],0.6);
 near(b.lines.find(l=>/average delay/.test(l.label))!.cells[7],7);near(line(b,'P')[6],0.1);near(line(b,'T2')[1],0.5);
 assert.equal(colOf('hybrid'),'other');
});

test('Build Q and L, the state table, the mix by year and the makers by calendar quarter',()=>{
 const q=queueBuild(qs)!;
 assert.deepEqual(q.columns.map(c=>c.label),['ERCOT','MISO','Five ISOs']);
 near(line(q,'Q')[2],4.5);assert.ok(q.lines.some(l=>l.label==='Fuel not yet disclosed'));near(line(q,'G2')[0],1);near(line(q,'L1')[0],2);assert.equal(line(q,'W5')[1],null);
 assert.equal(queueBuild([]),null);
 const l=lbnlBuild(lbnl)!;
 assert.deepEqual(l.columns.map(c=>c.label),['2023','2024']);near(line(l,'N')[1],2300);near(line(l,'N1')[1]!+line(l,'N2')[1]!,2300);
 assert.deepEqual(line(l,'T1'),[null,950],'types only where LBNL gives them');near(l.lines.at(-1)!.cells[1],2300/2600-1);
 const rows=stateRows(eia,qs,lbnl,[hurdle('va-1','VA','pushback','2026-01-01'),hurdle('va-2','VA','enabling','2026-03-01'),hurdle('us-1','US','mixed','2026-02-01')]);
 const tx=rows.find(r=>r.state==='TX')!,va=rows.find(r=>r.state==='VA')!;
 near(tx.queue!,4);assert.equal(tx.queueFrom,'ERCOT');near(tx.planned,3);near(tx.building,2);near(tx.onTime!,0.6);near(tx.slipped!,0.4);near(tx.added,3.4);
 assert.equal(va.queue,null);near(va.lbnl!,40);assert.equal(tx.lbnl,null);near(va.pending,0.5);assert.equal(va.onTime,null);
 assert.deepEqual([va.pushback,va.enabling,va.latest?.id],[1,1,'va-2']);assert.ok(!rows.some(r=>r.state==='US'),'federal actions are not a state');
 const mix=mixRows(eia,2025);
 assert.deepEqual(mix.map(r=>[r.year,r.kind]),[[2025,'built'],[2026,'built'],[2026,'planned'],[2027,'planned'],[2028,'planned']]);near(mix[0].gw.solar,3);near(mix[2].gw.nuclear,1.1);
 const m=(company:string,period_end:string,metric:string,value:number,published=period_end):MakerMetric=>({id:`${company}${period_end}${metric}${published}`,company,period:'p',period_end,metric,value,unit:'GW',source:{title:'t',url:'https://x.com'},published,quote:'q',note:'',checked:'2026-11-01'});
 const reported=[m('GE Vernova','2026-06-30','Backlog',50),m('GE Vernova','2026-09-30','Backlog',60),m('GE Vernova','2026-09-30','Backlog',62,'2026-10-30'),m('Siemens Energy','2026-06-30','Orders',4),m('Siemens Energy','2026-09-30','Orders',5),m('GE Vernova','2026-09-30','Lead time',3)];
 const mk=makersBuild(reported)!;
 assert.deepEqual(mk.columns.map(c=>c.label),['2026 Q2','2026 Q3']);
 assert.deepEqual(mk.lines.map(x=>[x.label,x.cells]),[['GE Vernova',[null,null]],['Backlog',[50,62]],['Siemens Energy',[null,null]],['Orders',[4,5]]],'the latest publication wins a quarter');
 assert.deepEqual(makerStatements(reported).map(r=>r.metric),['Lead time'],'a one-off figure is a statement, not a line');
 assert.equal(latestOf(reported,'GE Vernova','Backlog')!.value,62);assert.equal(calendarQuarter('2026-03-31'),'2026 Q1');
 const deal=(id:string,status:Deal['status'],technology:string,mw:number|null,counted_mw:number|null=null):Deal=>({...SEED.onsite.deals[0],id,status,technology,mw,counted_mw});
 const t=dealTotals([deal('a','Framework','Solid-oxide fuel cell',2800,1600),deal('b','Contracted','Solid-oxide fuel cell',1200),deal('c','Framework','Gas reciprocating engines',null),deal('d','Restructured','Nuclear PPA',1920,0),deal('e','Operating','Gas turbines',400)]);
 assert.deepEqual(t.map(x=>[x.status,x.n,x.unsized,x.fuelCell,x.gas,x.nuclear,x.total]),[['Operating',1,0,0,400,0,400],['Contracted',1,0,1200,0,0,1200],['Framework',2,1,1600,0,0,1600],['Restructured',1,0,0,0,0,0]],'a framework counts only its uncontracted part');
});

test('Findings and the stored series read back',()=>{
 const v:PowerView={now:'2026-11-03T12:00:00Z',eia,queues:qs,seed:{...SEED,lbnl},fetched:{eia:null,queues:null}};
 const f=findings(v,[{publisher:'Grid Strategies',year:2030,kind:'Projection',metric:'Load growth',unit:'GW',low:65,high:90},{publisher:'NERC',year:2030,kind:'Projection',metric:'Load growth',unit:'GW',low:90,high:null,coverage:'AI only'}]);
 const text=(label:RegExp)=>f.find(x=>label.test(x.label))?.detail??'';
 assert.match(text(/Asks to connect/),/4\.5 GW .* in the 2 ISO queues .*LBNL counted 2,300 GW .* end of 2024.* added 3\.0 GW in 2025.*13% had reached operation/);
 assert.match(text(/arrives on time/),/Of the 1\.0 GW .* 60% came online on time and 10% late; 0\.3 GW is still waiting, pushed back 10 months/);
 assert.match(text(/demand forecasts/),/65–90 GW .*\(Grid Strategies\).* 3\.1 GW of gas and nuclear/);
 const empty=findings({...v,eia:null,queues:[],seed:{...SEED,lbnl:{...lbnl,history:[],stats:[]},makers:[],hurdles:[],onsite:{metrics:[],deals:[]}}});
 assert.deepEqual(empty,[],'no data, no findings');
 const s=(id:string,meta:Record<string,unknown>,source:'eia'|'queues'='eia'):Series=>({id,source,title:id,unit:'MW',frequency:'monthly',fetchedAt:'x',dates:['2026-09-01'],values:[1],meta});
 const back=readStored({[EIA_IDS.planned]:s(EIA_IDS.planned,{edition:'2026-09-01',url:'u',cells:eia.planned}),[EIA_IDS.built]:s(EIA_IDS.built,{edition:'2026-09-01',cells:eia.built}),
  [EIA_IDS.slip]:s(EIA_IDS.slip,{edition:'2026-08-01',from:'2025-08-01',cells:[]}),[queueSeriesId('SPP')]:s(queueSeriesId('SPP'),{asOf:'2026-10-30',cells:[],stats:qs[0].stats},'queues')});
 assert.equal(back.eia?.slip,null,'a comparison from another edition is not shown');assert.deepEqual(back.queues.map(q=>[q.iso,q.asOf,q.history.length]),[['SPP','2026-10-30',1]]);
});

test('The seed: it parses, and news links, repeated ids, bad states and late checks are refused',()=>{
 assert.ok(SEED.updated<= '2026-12-31');
 const base=JSON.parse(JSON.stringify(SEED)),h=hurdle('x-1','VA','pushback','2026-01-01');
 const issues=(s:unknown)=>{const r=seedSchema.safeParse(s);return r.success?[]:r.error.issues.map(i=>i.message);};
 assert.deepEqual(issues({...base,hurdles:[h]}),[]);
 assert.match(issues({...base,hurdles:[{...h,source:{title:'t',url:'https://www.utilitydive.com/news/x'}}]}).join(),/utilitydive\.com is news/);
 assert.match(issues({...base,hurdles:[h,{...h}]}).join(),/duplicate id/);
 assert.match(issues({...base,hurdles:[{...h,state:'ZZ'}]}).join(),/not a state/);
 assert.match(issues({...base,hurdles:[{...h,checked:'2099-01-01'}]}).join(),/checked after/);
 assert.match(issues({...base,hurdles:[{...h,source:{title:'t',url:'http://example.gov'}}]}).join(),/not https/);
 assert.deepEqual(issues({...base,hurdles:[{...h,state:'US'}]}),[],'US is federal');
});

