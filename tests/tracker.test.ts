import test from 'node:test';
import assert from 'node:assert/strict';
import { bridge, bridgeWriteup, checkTracker, chipQuarters, identifiedPath, judgedGrowth, labRevenue, labSummary, summaryLines, unitEcon, withHouse } from '../lib/tracker/calc';
import { SEED as LAB_SEED } from '../lib/labs/seed';
import { SEED, epochDue, planApply, planEpoch, seedSets, trackerSources, upsert } from '../lib/tracker/apply';
import { buildChips, buildCompanies, buildTimelines, buildTopSites, cleanUrl, parseCsv } from '../lib/tracker/epoch';
import { DATASET_IDS, DATASET_SOURCES, parseDatasets, type Datasets } from '../lib/tracker/types';

// The import from the claude.ai AI Compute Tracker (lib/tracker/seed.json), its arithmetic, the daily run's checks and writes,
// and the Epoch AI builders.
const sets=seedSets(),seed=Object.fromEntries(DATASET_IDS.map(id=>[id,sets[id].rows])) as Datasets;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
const near=(a:number,b:number,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} ≠ ${b}`);

test('the import: every dataset parses, passes the daily run\'s checks, and has its dashboard stamp; history covers each day it ran',()=>{
 assert.equal(SEED.datasets.arr,undefined,'run-rate revenue lives in Frontier labs');
 assert.deepEqual(parseDatasets(SEED.datasets).problems,[]);
 assert.deepEqual(checkTracker(seed),[]);
 assert.equal(seed.sites.length,29);assert.equal(seed.changes.length,77);assert.equal(seed.econ_chips.length,171);
 assert.equal(sets.house.updated.at,'2026-10-30T10:55:18Z');
 assert.equal(SEED.history.length,40,'20 days × two labs');
 assert.deepEqual(SEED.history.filter(h=>h.lab==='OpenAI').map(h=>h.mid_gw).slice(-2),[3.5,3.7],'OpenAI raised on Oct 30');
 assert.ok(!/[?&]rc=/.test(JSON.stringify(SEED.datasets)),'referral codes stripped');
});

const revenue=labRevenue(LAB_SEED.points);
test('lab summary and revenue per GW match the dashboard: identified sites, targets, pipeline, gross and net',()=>{
 const s=labSummary(seed.sites,seed.estimates,seed.deals),an=s.find(x=>x.lab==='Anthropic')!,op=s.find(x=>x.lab==='OpenAI')!;
 assert.deepEqual([an.confident_gw,an.speculative_gw,an.identified_gw,an.shared_gw],[1.42,0.62,2.04,0.95]);
 assert.deepEqual([op.identified_gw,op.shared_gw,an.ye26_target_gw,an.ye27_target_gw,op.ye27_target_gw],[2.7,0,5,9.5,10]);
 assert.deepEqual([an.pipeline_gw,op.pipeline_gw],[14.4,26.75]);
 const u=unitEcon(revenue,seed.house,s);
 assert.equal(u[0].arr_per_gw_b,21.7);assert.equal(u[0].arr_per_gw_net_b,null,'Anthropic net not reported');
 assert.deepEqual([u[1].arr_per_gw_b,u[1].arr_per_gw_net_b],[18.9,13.5]);
 assert.equal(u[0].share_of_ye26_target,0.6);
 assert.match(summaryLines(seed,revenue)[1],/^OpenAI: house 3.2 \/ 3.7 \/ 4.2 GW · identified 2.7 GW · gap 1 GW = implied 0.78 \+ judgment 0.23 GW/);
});

test('the bridge: by site and by date both reach the identified total; methodology starts from the reported end-2025 total',()=>{
 const b=bridge(seed.sites,seed.site_steps,seed.house,seed.estimates),pick=(lab:string,view:string,kind:string)=>b.find(x=>x.lab===lab&&x.view===view&&x.kind===kind)!;
 for(const lab of ['Anthropic','OpenAI']){
  const site=pick(lab,'site','Subtotal').gw,timeline=pick(lab,'timeline','Subtotal').gw;
  near(site,timeline,0.002);
  near(pick(lab,'site','Judgment').end,pick(lab,'site','Total').gw,1e-6);
 }
 // The gap from tracked sites to the house mid is never one black box: what the reported end-2025 total implies (0.49 GW for
 // Anthropic: 1.45 reported less 0.96 tracked then), then the judgment (0.47), the same judgment as the reported-total view.
 near(pick('Anthropic','site','Implied').gw,0.493);near(pick('Anthropic','site','Judgment').gw,0.468);
 near(pick('Anthropic','timeline','Judgment').gw,pick('Anthropic','method','Judgment').gw,0.002);
 near(pick('OpenAI','site','Implied').gw,0.777);
 assert.deepEqual(b.filter(x=>x.lab==='Anthropic'&&x.view==='method').map(x=>x.kind),['Subtotal','Site','Site','Site','Site','Site','Subtotal','Judgment','Total']);
 assert.equal(judgedGrowth(seed.house[0]),'mainly the >1 GW Google TPU tranche due in 2026');
 assert.equal(judgedGrowth({...seed.house[0],judged_growth:'Google TPU tranche'} as typeof seed.house[0]),'Google TPU tranche');
 assert.equal(b.find(x=>x.id==='an-m-base')!.gw,1.45);assert.equal(b.find(x=>x.id==='an-m-sourced')!.gw,2.532);
 assert.equal(b.find(x=>x.id==='op-m-sourced')!.gw,3.471);near(b.find(x=>x.id==='op-m-judgment')!.gw,0.229);
 const sites=b.filter(x=>x.lab==='OpenAI'&&x.view==='site'&&x.kind==='Site');
 assert.ok(sites.every((x,i)=>i===0||x.gw<=sites[i-1].gw),'largest first');
 const path=identifiedPath(seed.site_steps,'Anthropic');
 near(path.at(-1)!.gw,pick('Anthropic','timeline','Subtotal').gw,0.002);
 assert.ok(path.every((p,i)=>i===0||p.date>path[i-1].date));
});

test('checks: the run\'s invariants catch bad edits',()=>{
 const d=clone(seed);
 d.house[0].low_gw=3.2;
 d.sites[0].counted_mw+=50;
 d.estimates.push({...d.estimates[0]});
 d.site_steps=d.site_steps.filter(s=>s.site!=='Colossus 1');
 const p=checkTracker(d);
 assert.ok(p.some(x=>/house: Anthropic needs low ≤ mid ≤ high/.test(x)));
 assert.ok(p.some(x=>/counted_mw .* ≠ current_it_mw × counted_share/.test(x)));
 assert.ok(p.some(x=>/estimates: duplicate id/.test(x)));
 assert.ok(p.some(x=>/site_steps: Colossus 1 \(Anthropic\) steps add up to 0 MW/.test(x)));
 const e=clone(seed);e.deals.push({...e.deals[0],id:'new-deal',url:null});
 const q=checkTracker(e,seed);
 assert.ok(q.some(x=>x==='deals: new row new-deal has no url'));
 assert.ok(!checkTracker(e).some(x=>/new row/.test(x)),'without the stored copy there is nothing to call new');
});

const NOW=new Date('2026-10-31T11:05:00Z');
test('applying a run: changed datasets stamped, unchanged ones checked, history extended, the changelog merged by id',()=>{
 const state={datasets:seed,history:SEED.history};
 const house=clone(seed.house);house.forEach(h=>h.as_of='2026-10-31');house[0].mid_gw=3.1;house[0].high_gw=3.6;
 const app={...seed.changes[0],id:'2026-10-31-ai-economy',item:'AI economy tab'};
 const before={...state,datasets:{...seed,changes:[...seed.changes,app]}};
 const entry={id:'2026-10-31-house',date:'2026-10-31',lab:'Anthropic' as const,item:'House estimate',change:'Anthropic house mid 3.0 -> 3.1 GW',source:'Test',url:'https://example.com/a'};
 const plan=planApply(before,{datasets:{house,changes:[...seed.changes,entry],sites:seed.sites},checked:['deals']},NOW);
 assert.deepEqual(plan.problems,[]);
 assert.deepEqual(plan.changed.sort(),['changes','house']);assert.deepEqual(plan.checked.sort(),['deals','sites']);
 assert.equal(plan.sets.house!.updated.by,'Daily tracker run');assert.equal(plan.sets.sites!.updated.by,'Daily tracker run (checked, no change)');
 const log=plan.sets.changes!.rows as {id:string}[];
 assert.ok(log.some(c=>c.id==='2026-10-31-ai-economy'),'an entry the app wrote meanwhile is kept');assert.equal(log.at(-1)!.id,'2026-10-31-house');
 assert.deepEqual(plan.history.filter(h=>h.date==='2026-10-31').map(h=>[h.lab,h.mid_gw]),[['Anthropic',3.1],['OpenAI',3.7]]);
 assert.equal(plan.sets.estimates,undefined,'not sent, not named: left alone');
 const bad=planApply(state,{datasets:{house:[{...house[0],low_gw:9},house[1]],econ_chips:[]}},NOW);
 assert.equal(Object.keys(bad.sets).length,0);
 assert.ok(bad.problems.some(p=>/econ_chips: built by the app/.test(p)));
 assert.ok(planApply(state,{datasets:{sites:[{site:'x'}]}},NOW).problems[0].startsWith('sites[0'));
 assert.deepEqual(planApply(state,{datasets:{arr:[]}},NOW).problems,['arr: run-rate revenue lives in Frontier labs now; send new figures with npm run tracker -- revenue']);
 assert.deepEqual(upsert([{id:'a',v:1},{id:'b',v:1}],[{id:'b',v:2},{id:'c',v:1}]),[{id:'a',v:1},{id:'b',v:2},{id:'c',v:1}]);
 assert.equal(withHouse(SEED.history,seed.house).length,SEED.history.length,'today\'s estimate replaces the same day\'s row');
});

test('an Epoch refresh: changed datasets logged once in the changelog, unchanged ones stamped as checked',()=>{
 const state={datasets:seed,history:[]},chips=clone(seed.econ_chips);chips[0].units=1;chips.push({...chips[1],id:'2026-12-31-nvidia-x'});
 const out=planEpoch(state,{econ_chips:chips,econ_dc_sites:seed.econ_dc_sites},NOW);
 assert.deepEqual(out.changed,['econ_chips']);assert.equal(out.sets.econ_dc_sites!.updated.by,'Epoch AI refresh (checked, no change)');
 const log=out.sets.changes!.rows as {id:string;change:string;lab:string}[],entry=log.at(-1)!;
 assert.equal(entry.id,'2026-10-31-ai-economy');assert.equal(entry.lab,'Both');
 assert.equal(entry.change,'Refreshed from Epoch AI: chip sales (1 new, 1 revised).');
 const again=planEpoch({...state,datasets:{...seed,changes:log as Datasets['changes']}},{econ_chips:chips},NOW);
 assert.equal((again.sets.changes!.rows as {id:string}[]).at(-1)!.id,'2026-10-31-ai-economy-2');
 assert.equal(planEpoch(state,{econ_chips:seed.econ_chips.map(c=>Object.fromEntries(Object.entries(c).reverse()) as typeof c)},NOW).sets.changes,undefined,'field order is not a change');
 assert.equal(epochDue({fetchedAt:'2026-10-30T12:00:00Z',attemptedAt:'2026-10-30T12:00:00Z',error:null,warnings:[]},new Date('2026-10-31T10:30:00Z')),false,'6:30 ET: not yet');
 assert.equal(epochDue({fetchedAt:'2026-10-30T12:00:00Z',attemptedAt:'2026-10-30T12:00:00Z',error:null,warnings:[]},new Date('2026-10-31T11:30:00Z')),true,'after 7:00 ET');
});

test('Epoch CSVs: quoted fields, and the four AI economy datasets built from them',()=>{
 assert.deepEqual(parseCsv('﻿a,b,c\n1,"x, ""y""\nz",3\r\n\n4,,6\n'),[{a:'1',b:'x, "y"\nz',c:'3'},{a:'4',b:'',c:'6'}]);
 assert.equal(cleanUrl('https://www.theinformation.com/articles/x?rc=abc123'),'https://www.theinformation.com/articles/x');
 assert.equal(cleanUrl('https://a.com/x?rc=1&utm=2'),'https://a.com/x?utm=2');
 const chips=buildChips(parseCsv('Name,Chip manufacturer,Start date,End date,Incomplete,Number of Units,Compute estimate in H100e (median),Chip type,Total TDP (W)\nQ1 2022 - A100,Nvidia,2022-01-01,2022-03-31,,212120,66883.0,A100,84848000\nQ3 2026 - TPU v8i,Google,2026-07-01,2026-09-30,checked,14596,74493,TPU v8i,\n'));
 assert.deepEqual(chips.map(c=>[c.id,c.quarter,c.incomplete,c.units,c.tdp_w]),[['2022-03-31-nvidia-a100','Q1 2022',false,212120,84848000],['2026-09-30-google-tpu-v8i','Q3 2026',true,14596,null]]);
 assert.deepEqual(chipQuarters(chips).map(q=>[q.designer,q.h100e]),[['All',66883],['Nvidia',66883]],'incomplete quarters left out');
 const centers=parseCsv('Name,Current power (MW),Owner,Users,Country\nColossus 2,946,SpaceXAI #confident,"Anthropic #confident, Cursor #confident",United States\nDayOne Kempas,421.687,,,Malaysia\nSmall,10,X,,US\n');
 const top=buildTopSites(centers);
 assert.deepEqual(top.map(t=>[t.rank,t.site,t.owner,t.users,t.current_mw]),[[1,'Colossus 2','SpaceXAI','Anthropic, Cursor',946],[2,'DayOne Kempas','Not disclosed','Not disclosed',421.69],[3,'Small','X','Not disclosed',10]]);
 const tl=buildTimelines(parseCsv('Data center,Date,IT power (MW)\nColossus 2,2025-02-28,0.0\nColossus 2,2026-06-15,946\nColossus 2,2026-11-01,1200\nSmall,2026-01-01,10\n'),centers,'2026-10-30');
 assert.deepEqual(tl.map(r=>[r.id,r.status]),[['colossus-2-2025-02-28','Observed'],['colossus-2-2026-06-15','Observed'],['colossus-2-2026-11-01','Projected']]);
 const co=buildCompanies({
  revenue:parseCsv('Company,Date,Annualized revenue (USD),Annualized revenue type,Scope,Confidence,Source 1,Source type\nOpenAI,2026-09-30,50000000000.0,Annualized run rate,Full company,Likely,https://www.theinformation.com/a?rc=zz,Media report\nOpenAI,2026-09-30,1e9,Annualized run rate,Product/division,Likely,,\n'),
  funding:parseCsv('Company,Close date,Funding (equity),Funding (debt),Valuation (post-money),Type,Confidence,Exclude from graph view\nAnthropic,2021-05-28,124000000,,674000000,Primary,Confident,\nOpenAI,2024-02-16,,,86000000000,Secondary,Confident,\nOpenAI,2025-01-01,1,,2,Primary,Confident,True\n'),
  staff:parseCsv('Company,Staff count,Date,Type,Confidence\nAnthropic,50,2022-08-15,Full company,Likely\nGoogle,75,2013-12-31,Division/role,Likely\n'),
  compute:parseCsv('Company,Date,Confidence,Inference compute spend,R&D compute spend,Total compute spend\nAnthropic,2025-12-31,Likely,2700000000.0,,\n'),
  usage:parseCsv('Company,Active users,Active users time period,Date,Product,Confidence\nOpenAI,800000000,Weekly,2025-10-06,ChatGPT,Confident\nGoogle,,,2025-04-30,Google (all AI products),\n'),
 });
 assert.deepEqual(co.map(r=>[r.id,r.value]),[
  ['compute-spend-anthropic-inference-2025-12-31',2.7e9],['funding-raised-anthropic-primary-2021-05-28',124e6],['staff-anthropic-full-company-2022-08-15',50],
  ['valuation-post-money-anthropic-primary-2021-05-28',674e6],['revenue-openai-annualized-run-rate-2026-09-30',5e10],
  ['valuation-post-money-openai-secondary-2024-02-16',86e9],['weekly-active-users-openai-chatgpt-2025-10-06',8e8]]);
 assert.equal(co.find(r=>r.metric==='Revenue')!.url,'https://www.theinformation.com/a');
});

test('revenue per GW reads Frontier labs: the latest confirmed figure per basis, else the latest; a newer unconfirmed one noted',()=>{
 const [an,op]=revenue;
 assert.deepEqual([an.gross?.value_b,an.gross?.as_of,an.gross?.confidence],[65,'2026-07-31','confirmed']);
 assert.deepEqual([an.gross?.newer?.value_b,an.gross?.newer?.confidence],[100,'single'],'NYT\'s >$100B is newer but unconfirmed');
 assert.equal(an.net,null,'Anthropic has never reported net');
 assert.deepEqual([op.gross?.value_b,op.gross?.confidence,op.net?.value_b,op.net?.confidence],[70,'likely',50,'confirmed']);
});

test('sources: every dataset says what it is, where from and how often; the Data sources list gains Epoch AI and the daily run',()=>{
 assert.ok(DATASET_IDS.every(id=>DATASET_SOURCES[id].description&&DATASET_SOURCES[id].from.length&&DATASET_SOURCES[id].cadence));
 const fetched={fetchedAt:'2026-10-31T11:10:00Z',attemptedAt:'2026-10-31T11:10:00Z',error:null,warnings:[]};
 const updated={house:{at:'2026-10-31T11:05:00Z',by:'Daily tracker run'},econ_chips:{at:'2026-10-31T11:10:00Z',by:'Epoch AI refresh (checked, no change)'},econ_dc:{at:'2026-10-29T11:10:00Z',by:'Epoch AI refresh'}};
 const [epoch,run]=trackerSources({updated,houseAsOf:'2026-10-31',epoch:fetched},new Date('2026-10-31T15:00:00Z'));
 assert.deepEqual([epoch.state.text,epoch.latest,epoch.nextCheck],['Current','2026-10-29','2026-11-01T12:00:00.000Z'],'latest: the last day Epoch\'s files changed something; next: 7:00 EST, after the clocks go back');
 assert.deepEqual([run.state.text,run.latest,run.fetchedAt,run.note],['Current','2026-10-31','2026-10-31T11:05:00Z','Daily tracker run']);
 const later=trackerSources({updated,houseAsOf:'2026-10-31',epoch:{...fetched,error:'Epoch AI: every download failed'}},new Date('2026-11-02T15:00:00Z'));
 assert.deepEqual(later.map(x=>x.state.text),['Failed','Stale']);
 assert.match(later[1].note!,/check the scheduled task/);
 assert.deepEqual(trackerSources({updated:{},houseAsOf:null,epoch:{fetchedAt:null,attemptedAt:null,error:null,warnings:[]}},new Date('2026-10-31T15:00:00Z')).map(x=>x.state.text),['Due','Not run']);
});

test('the bridge written out: start total and what it holds, why each addition is new, the judgment and its checks',()=>{
 const w=bridgeWriteup(seed,'Anthropic')!;
 assert.deepEqual([w.base.gw,w.base.date,w.base.trackedThen,w.base.elsewhere,w.sourced,w.judgment.gw],[1.45,'2025-12-31',0.957,0.493,2.532,0.468]);
 assert.deepEqual(w.additions.map(a=>[a.site,a.gw,a.kind]),[['Anthropic-Amazon New Carlisle',0.411,'new'],['Colossus 1',0.34,'acquired'],['Amazon Ridgeland',0.228,'new'],['AWS Berwick',0.061,'new'],['Anthropic Lake Mariner',0.042,'new']]);
 assert.match(w.additions[1].why,/^Not Anthropic's on Dec 31, 2025: Became Anthropic's/);
 const berwick=w.additions.find(a=>a.site==='AWS Berwick')!;
 assert.equal(berwick.caveats.length,3,'expected, speculative, and dated within a month of the start');
 assert.ok(w.checks.every(c=>c.ok));
 const semi=w.checks.find(c=>/SemiAnalysis/.test(c.label))!;
 assert.match(semi.detail,/1\.48 GW, so 0\.52–1\.02 GW of untracked growth had already come by then .*the house estimate is conservative/);
 assert.deepEqual(w.judgment.deals.map(x=>x.partner),['Google Cloud','Amazon (AWS)'],'Colossus 1 is a tracked site, so its deal is not context');
 const o=bridgeWriteup(seed,'OpenAI')!;
 assert.deepEqual([o.base.gw,o.sourced,o.judgment.gw],[1.9,3.471,0.229]);
 assert.equal(bridgeWriteup({...seed,estimates:seed.estimates.filter(e=>e.source_type==='Analyst estimate')},'OpenAI'),null,'no reported total to start from');
});
