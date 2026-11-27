import test from 'node:test';
import assert from 'node:assert/strict';
import { addedOverYear, beyond, chipPowerByQuarter, chipsPath, epochUs, latestActuals, pacePerYear, param, projections, publishedDay, shiftQuarter, spendAdded, spread, studyGw, triangulate } from '../lib/tracker/national';
import { buildAllSites, buildUsSteps, parseCsv } from '../lib/tracker/epoch';
import { SEED, planApply, seedSets } from '../lib/tracker/apply';
import { checkUs } from '../lib/tracker/calc';
import { DATASET_IDS, type Datasets } from '../lib/tracker/types';
import type { CapexQuarter } from '../lib/capex';
import type { EconChip, EconDcAll, EconDcUsStep, UsParam, UsStudy } from '../lib/tracker/types';

// The US compute page's estimates: the tracked floor, shipments turned into power, spend turned into capacity, and the
// comparison between them.
const chip=(quarter_end:string,designer:string,tdp_w:number|null,h100e:number,incomplete=false):EconChip=>({id:`${quarter_end}-${designer}-${tdp_w}`,quarter_end,quarter:'',designer,chip:'x',incomplete,units:1,h100e,tdp_w});
const P=(id:string,value:number,low:number,high:number):UsParam=>({id,label:id,value,low,high,unit:'',rationale:'',source:'',url:null});
const params=[P('it_overhead',1.5,1.5,1.5),P('us_share',0.5,0.5,0.5),P('energize_lag',0,0,0),P('capex_per_gw',50,40,60),P('capex_us_ai_share',0.6,0.5,0.7)];
const near=(a:number,b:number,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} ≠ ${b}`);

test('quarter ends move by whole quarters, across years',()=>{
 assert.equal(shiftQuarter('2026-03-31',1),'2026-06-30');assert.equal(shiftQuarter('2026-12-31',1),'2027-03-31');
 assert.equal(shiftQuarter('2026-06-30',-4),'2025-06-30');assert.equal(shiftQuarter('2026-09-30',0),'2026-09-30');
 assert.deepEqual(param([],'us_share'),{value:0.7,low:0.6,high:0.84},'a missing row falls back to the default');
});

test('chip power by quarter: Chinese designers and incomplete rows left out; a missing rating valued per H100e',()=>{
 const q=chipPowerByQuarter([chip('2026-03-31','Nvidia',2e9,4e6),chip('2026-03-31','Huawei',1e9,1e6),chip('2026-06-30','Google',null,2e6),chip('2026-06-30','Nvidia',3e9,6e6),chip('2026-09-30','Nvidia',1e9,1e6,true)]);
 // Rated rows: 5e9 W over 1e7 H100e = 500 W each, so Google's 2e6 H100e count as 1e9 W.
 assert.deepEqual(q.map(x=>[x.quarter_end,x.gw]),[['2026-03-31',2],['2026-06-30',4]]);
});

test('shipments to power: cumulative, lagged, times overhead and US share; low and high pair the extremes',()=>{
 const chips=[chip('2026-03-31','Nvidia',2e9,4e6),chip('2026-06-30','Nvidia',4e9,8e6)];
 const path=chipsPath(chips,params);
 assert.deepEqual(path.map(p=>[p.quarter_end,p.mid]),[['2026-03-31',1.5],['2026-06-30',4.5],['2026-09-30',4.5]],'(2) then (2+4) × 1.5 × 0.5; the quarter after the data repeats it');
 const lagged=chipsPath(chips,[P('it_overhead',1.5,1.4,1.9),P('us_share',0.5,0.5,0.5),P('energize_lag',1,0,2)]);
 const last=lagged.at(-1)!;
 near(last.mid,4.5);near(last.low,(2)*1.4*0.5);near(last.high,6*1.9*0.5);
 assert.deepEqual(addedOverYear([{quarter_end:'2025-09-30',low:1,mid:2,high:3},{quarter_end:'2026-09-30',low:4,mid:7,high:9}]),{low:3,mid:5,high:6,to:'2026-09-30'});
 assert.equal(addedOverYear([{quarter_end:'2026-09-30',low:1,mid:2,high:3}]),null);
});

const all:EconDcAll[]=[{site:'A',owner:'',users:'',country:'United States',current_mw:600},{site:'B',owner:'',users:'',country:'United States',current_mw:400},{site:'C',owner:'',users:'',country:'Malaysia',current_mw:250}];
const steps:EconDcUsStep[]=[{id:'a1',site:'A',date:'2025-06-15',it_mw:200,status:'Observed'},{id:'a2',site:'A',date:'2026-05-01',it_mw:600,status:'Observed'},{id:'a3',site:'A',date:'2027-03-01',it_mw:900,status:'Projected'},
 {id:'b1',site:'B',date:'2026-02-01',it_mw:400,status:'Observed'}];
test('Epoch\'s US sites: the floor now, its share of what Epoch tracks, the path and the projections',()=>{
 const e=epochUs(all,steps,'2026-10-31');
 assert.deepEqual([e.floor,e.sites,e.usShareOfTracked],[1,2,0.8]);
 assert.deepEqual(e.path.map(p=>[p.date,p.gw]),[['2025-06-30',0.2],['2025-09-30',0.2],['2025-12-31',0.2],['2026-03-31',0.6],['2026-06-30',1],['2026-09-30',1],['2026-10-31',1]]);
 assert.deepEqual(e.projected,[{date:'2026-12-31',gw:1},{date:'2027-12-31',gw:1.3},{date:'2028-12-31',gw:1.3}],'projected entries count toward the projections only');
});

const cq=(quarter:string,total:number,complete=true):CapexQuarter=>({quarter,byCompany:{},total,reported:5,complete,yoy:null,ttm:null,ttmYoy:null} as CapexQuarter);
test('spend to capacity: four complete quarters of capex × the US AI share ÷ cost per GW',()=>{
 const s=spendAdded([cq('2025Q4',100e9),cq('2026Q1',100e9),cq('2026Q2',100e9),cq('2026Q3',100e9),cq('2026Q4',50e9,false)],params)!;
 assert.deepEqual([s.capex_b,s.from,s.to],[400,'2025Q4','2026Q3']);
 near(s.mid,400*0.6/50,0.01);near(s.low,400*0.5/60,0.01);near(s.high,400*0.7/40,0.01);
 assert.equal(spendAdded([cq('2026Q3',1e9)],params),null);
 assert.deepEqual(studyGw({unit:'TWh',low:176,high:null} as never),{low:20.09,high:null});
 assert.deepEqual(studyGw({unit:'GW',low:74,high:132} as never),{low:74,high:132});
});

test('triangulation: the best estimate never falls below the tracked floor; checks flag disagreement',()=>{
 const chips=[chip('2025-09-30','Nvidia',1e9,1e6),chip('2026-09-30','Nvidia',2e9,2e6)];
 const capex=[cq('2025Q4',100e9),cq('2026Q1',100e9),cq('2026Q2',100e9),cq('2026Q3',100e9)];
 const t=triangulate({econ_chips:chips,econ_dc_all:all,econ_dc_us_steps:steps,us_params:params,us_disclosures:[]},capex,'2026-10-31');
 assert.equal(t.chips!.mid,2.25);assert.equal(t.epoch.floor,1);assert.equal(t.best.mid,2.25);
 assert.ok(t.checks.find(c=>/above the tracked floor/.test(c.label))!.ok);
 const spendCheck=t.checks.find(c=>/agree on a year/.test(c.label))!;
 assert.equal(spendCheck.ok,false,'1.5 GW from shipments against 4.8 GW from spend');assert.match(spendCheck.detail,/Spend runs ahead of shipments/);
 const small=triangulate({econ_chips:[chip('2026-06-30','Nvidia',0.5e9,1e6)],econ_dc_all:all,econ_dc_us_steps:steps,us_params:params,us_disclosures:[]},[],'2026-10-31');
 assert.equal(small.best.mid,1,'floored at the tracked sites');assert.equal(small.checks[0].ok,false);
});

test('Epoch builders: every site with its country; US site timelines observed up to today, projected after',()=>{
 const centers=parseCsv('Name,Current power (MW),Owner,Users,Country\nA,600,X #confident,Y #likely,United States\nC,250,,,Malaysia\n');
 assert.deepEqual(buildAllSites(centers).map(s=>[s.site,s.country,s.current_mw,s.users]),[['A','United States',600,'Y'],['C','Malaysia',250,'Not disclosed']]);
 const tl=parseCsv('Data center,Date,IT power (MW)\nA,2026-05-01,600\nA,2027-03-01,900\nC,2026-01-01,250\n');
 assert.deepEqual(buildUsSteps(tl,centers,'2026-10-31').map(s=>[s.id,s.status]),[['a-2026-05-01','Observed'],['a-2027-03-01','Projected']]);
});

test('the seeded US datasets: every assumption with a range around its value, every study and disclosure sourced',()=>{
 const s=seedSets();
 const ps=s.us_params.rows as UsParam[];
 assert.deepEqual(ps.map(p=>p.id).sort(),['capex_per_gw','capex_us_ai_share','energize_lag','it_overhead','us_share']);
 assert.ok(ps.every(p=>p.low<=p.value&&p.value<=p.high&&p.rationale.length>40));
 assert.ok((s.us_studies.rows as {url:string|null}[]).every(r=>r.url));
 assert.ok((s.us_disclosures.rows as {url:string|null;metric:string;gw:number|null}[]).every(r=>r.url&&(r.metric!=='Added'||r.gw!=null)));
});

test('the run\'s checks cover the US datasets: ranges, duplicate ids, links on new rows',()=>{
 const sets=seedSets(),seed=Object.fromEntries(DATASET_IDS.map(id=>[id,sets[id].rows])) as Datasets;
 assert.deepEqual(checkUs(seed,seed),[]);
 const bad={...seed,us_params:[...seed.us_params,{...seed.us_params[0]}].map((p,i)=>i===0?{...p,value:p.high+1}:p),us_grid:[...seed.us_grid,{...seed.us_grid[0],id:'new-queue',url:null}]};
 const problems=checkUs(bad,seed);
 assert.ok(problems.some(p=>/us_params: it_overhead needs low ≤ value ≤ high/.test(p)));
 assert.ok(problems.some(p=>/us_params: duplicate id it_overhead/.test(p)));
 assert.ok(problems.includes('us_grid: new row new-queue has no url'));
 const plan=planApply({datasets:seed,history:SEED.history},{datasets:{us_grid:bad.us_grid}},new Date('2026-10-31T12:00:00Z'));
 assert.deepEqual(plan.problems,['us_grid: new row new-queue has no url']);
});

const S=(id:string,o:Partial<UsStudy>):UsStudy=>({id,publisher:'P',title:'T',published:'2026',year:2030,kind:'Projection',metric:'Electricity use',unit:'TWh',low:0,high:null,scope:'',source:'',url:'https://x',note:'',...o});
test('projections to 2030: grouped by what they measure, each against its publisher\'s own latest actual figure',()=>{
 const studies=[S('epri-2024',{publisher:'EPRI',kind:'Actual',year:2024,low:170,high:190}),S('epri-2030',{publisher:'EPRI',low:360,high:720}),
  S('lbnl-2023',{publisher:'LBNL',title:'R',kind:'Actual',year:2023,low:176}),S('lbnl-2028',{publisher:'LBNL',title:'R',year:2028,low:325,high:580}),
  S('x-2030-gw',{publisher:'X',metric:'Power demand',unit:'GW',low:80}),S('ai-2030',{publisher:'Y',metric:'Power demand',unit:'GW',low:50,coverage:'AI only'}),
  S('grid-2030',{publisher:'G',metric:'Load growth',unit:'GW',low:65,high:90}),S('bnef-2035',{publisher:'B',unit:'GW',metric:'Power demand',year:2035,low:194}),S('old',{year:2027,low:1})];
 const ps=projections(studies);
 assert.deepEqual(ps.map(p=>[p.study.id,p.group]),[['lbnl-2028','Electricity use'],['epri-2030','Electricity use'],['x-2030-gw','Power demand'],['ai-2030','AI only'],['grid-2030','Load growth']],'2028–2030 only, by group then size');
 const epri=ps.find(p=>p.study.id==='epri-2030')!;
 assert.deepEqual(epri.gw,{low:41.1,mid:61.65,high:82.19},'TWh as average GW');
 assert.deepEqual([epri.base!.year,epri.base!.multiple],[2024,{low:2,high:4}],'against the midpoint of its own 2024 range');
 near(epri.base!.growth.low,Math.pow(2,1/6)-1);
 assert.equal(ps.find(p=>p.study.id==='grid-2030')!.base,null,'growth has no baseline');
 assert.equal(ps.find(p=>p.study.id==='ai-2030')!.base,null,'no actual from the same publisher');
 const lbnl=ps[0].gw,sp=spread(ps.filter(p=>p.group==='Electricity use'))!;
 assert.deepEqual([sp.low,sp.high],[37.1,82.19]);near(sp.mid,(lbnl.mid+epri.gw.mid)/2,0.006);
 assert.equal(spread([]),null);
 assert.equal(pacePerYear(20,'2026-12-31',60,2030),10);assert.equal(pacePerYear(20,'2031-01-01',60,2030),null);
});

test('projections take each publisher\'s latest edition and its central case; latest actuals one per publisher',()=>{
 assert.deepEqual(['Dec 20, 2024','Feb 2026','2026','July 2026','n/a'].map(publishedDay),['2024-12-20','2026-02-01','2026-01-01','2026-07-01','']);
 const studies=[S('l24-2028',{publisher:'L',title:'2024',published:'Dec 20, 2024',year:2028,low:325,high:580}),S('l24-2023',{publisher:'L',title:'2024',published:'Dec 20, 2024',kind:'Actual',year:2023,low:176}),
  S('l25-2028',{publisher:'L',title:'2025',published:'Jun 18, 2026',year:2028,low:464}),S('l25-2030',{publisher:'L',title:'2025',published:'Jun 18, 2026',low:521,high:843,central:649}),
  S('l25-2024',{publisher:'L',title:'2025',published:'Jun 18, 2026',kind:'Actual',year:2024,low:192}),S('l25-2024-gw',{publisher:'L',title:'2025',published:'Jun 18, 2026',kind:'Actual',year:2024,metric:'Power demand',unit:'GW',low:40}),
  S('d-2035',{publisher:'D',metric:'Power demand',unit:'GW',year:2035,low:176}),S('d-2024',{publisher:'D',metric:'Power demand',unit:'GW',kind:'Actual',year:2024,low:33}),
  S('d-ai-2024',{publisher:'D',metric:'Power demand',unit:'GW',kind:'Actual',year:2024,low:4,coverage:'AI only'})];
 const ps=projections(studies);
 assert.deepEqual(ps.map(p=>p.study.id),['l25-2030'],'the 2024 edition and the 2025 edition\'s 2028 figure give way');
 assert.equal(ps[0].gw.mid,74.09,'the reference case (649 TWh), not the midpoint of the range');
 assert.deepEqual([ps[0].base!.year,ps[0].base!.multiple],[2024,{low:2.71,high:4.39}],'against its own report\'s 2024 figure');
 assert.deepEqual(latestActuals(studies).map(s=>s.id),['d-2024','d-ai-2024','l25-2024'],'electricity use over GW in the same year; AI apart');
 assert.deepEqual(beyond(studies),['D']);
});
