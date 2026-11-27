import test from 'node:test';
import assert from 'node:assert/strict';
import { chipsPath, spendAdded } from '../lib/tracker/national';
import { PUE_DEFAULT, SCENARIOS, modelSummary, pick, quarterEnd, shipmentsBuild, spendBuild, trackedBuild, withDefaults, type Build } from '../lib/tracker/us-model';
import type { CapexQuarter } from '../lib/capex';
import type { EconChip, EconDcAll, UsParam } from '../lib/tracker/types';

// The US compute model laid out as builds: every line follows its formula, and the builds agree with national.ts in every
// scenario. Made-up shipments, capex and sites.
const chip=(quarter_end:string,designer:string,chip:string,units:number,watts:number|null,x:Partial<EconChip>={}):EconChip=>({id:`${quarter_end}-${designer}-${chip}`,quarter_end,
  quarter:quarter_end,designer,chip,incomplete:false,units,h100e:units,tdp_w:watts==null?null:units*watts,...x});
const CHIPS:EconChip[]=[
  chip('2024-03-31','Nvidia','X1',100000,700),chip('2024-06-30','Nvidia','X1',120000,700),chip('2024-09-30','Google','T1',80000,300),
  chip('2024-12-31','Nvidia','X2',150000,1000),chip('2025-03-31','Google','T2',90000,null),chip('2025-06-30','Nvidia','X2',160000,1000),
  chip('2025-06-30','Huawei','H1',50000,600),chip('2025-09-30','Nvidia','X3',200000,1400,{incomplete:true}),
];
const P=(id:string,value:number,low:number,high:number):UsParam=>({id,label:id,value,low,high,unit:'',rationale:'',source:'',url:'https://example.org/'});
const PARAMS=[P('it_overhead',1.6,1.4,1.8),P('us_share',0.7,0.6,0.8),P('energize_lag',1,0,2),P('capex_per_gw',50,40,60),P('capex_us_ai_share',0.6,0.5,0.7)];
const line=(b:Build,ref:string)=>{const l=b.lines.find(x=>x.ref===ref);assert.ok(l,`line ${ref}`);return l!.cells;};
const near=(a:number|null,b:number|null,eps=1e-9)=>assert.ok(a!=null&&b!=null&&Math.abs(a-b)<eps,`${a} ≈ ${b}`);

test('scenarios take each assumption at the end that lowers or raises the result',()=>{
 const p={value:1,low:0,high:2};
 assert.equal(pick(p,'base'),1);assert.equal(pick(p,'low'),0);assert.equal(pick(p,'high'),2);
 assert.equal(pick(p,'low',false),2,'a longer lag lowers the result');assert.equal(pick(p,'high',false),0);
 assert.equal(withDefaults(PARAMS).at(-1),PUE_DEFAULT);
 assert.equal(withDefaults([...PARAMS,P('pue',1.2,1.1,1.3)]).filter(x=>x.id==='pue').length,1,'a stored PUE row wins');
});

test('Build A: every line follows its formula, Chinese and incomplete rows left out',()=>{
 const b=shipmentsBuild(CHIPS,PARAMS,'base',()=>0.1)!;
 assert.deepEqual(b.columns.map(c=>c.label),['2024','2025']);
 assert.match(b.columns[1].sub,/Q1–Q2 shipped/);
 const A1=line(b,'A1'),A2=line(b,'A2'),A=line(b,'A'),B1=line(b,'B1'),C1=line(b,'C1'),C2=line(b,'C2'),C=line(b,'C');
 assert.deepEqual(A1,[370,160],'Nvidia thousands by year, the incomplete Q3 2025 row left out');
 assert.deepEqual(A2,[80,90]);
 near(A[0],A1[0]!+A2[0]!);near(C[1],C1[1]!+C2[1]!);
 near(C1[0],A1[0]!*B1[0]!/1e6,1e-6);near(C1[0],(100000*700+120000*700+150000*1000)/1e9);
 const D=line(b,'D'),E=line(b,'E'),F=line(b,'F'),G=line(b,'G'),H=line(b,'H'),I=line(b,'I'),J=line(b,'J'),K=line(b,'K'),L=line(b,'L');
 for(let i=0;i<2;i++){near(F[i],D[i]!-E[i]!);near(H[i],F[i]!*G[i]!);near(J[i],H[i]!*I[i]!);near(L[i],J[i]!*K[i]!);}
 near(D[1],C[0]!+C[1]!,1e-9);
 assert.equal(G[0],1.6);assert.equal(I[0],0.7);assert.equal(K[0],PUE_DEFAULT.value);
 assert.ok(b.lines.some(l=>/Chinese/.test(l.label)&&l.cells[1]===50),'Chinese designers shown as a memo');
 assert.ok(b.lines.some(l=>/incomplete/.test(l.label)&&l.cells[1]===200),'incomplete rows shown as a memo');
 assert.deepEqual(line(b,'N'),[0.1,0.1]);
});

test('Build A agrees with national.ts in every scenario',()=>{
 const path=chipsPath(CHIPS,PARAMS).at(-1)!;
 const ends=SCENARIOS.map(s=>line(shipmentsBuild(CHIPS,PARAMS,s)!,'J').at(-1)!);
 near(ends[0],path.low,0.01);near(ends[1],path.mid,0.01);near(ends[2],path.high,0.01);
 const lowE=shipmentsBuild(CHIPS,PARAMS,'low')!.lines.find(l=>l.ref==='E')!;
 assert.match(lowE.label,/last 2 quarters/,'the low case waits longest to energize');
});

test('Build B: capex × share ÷ cost per GW, agreeing with national.ts, beside Build A over the same quarters',()=>{
 const q=(quarter:string,total:number):CapexQuarter=>({quarter,byCompany:{MSFT:total*0.2e9,GOOGL:total*0.2e9,AMZN:total*0.3e9,META:total*0.2e9,ORCL:total*0.1e9},total:total*1e9,reported:5,complete:true,yoy:null,ttm:null,ttmYoy:null} as unknown as CapexQuarter);
 const capex=[q('2024Q3',80),q('2024Q4',90),q('2025Q1',100),q('2025Q2',110),q('2025Q3',120)];
 for(const s of SCENARIOS){
  const b=spendBuild(capex,PARAMS,s,CHIPS)!,ref=spendAdded(capex,PARAMS)!;
  near(line(b,'T').at(-1)!,{low:ref.low,base:ref.mid,high:ref.high}[s],0.01);
 }
 const b=spendBuild(capex,PARAMS,'base',CHIPS)!,Pt=line(b,'P'),R=line(b,'R'),T=line(b,'T');
 assert.deepEqual(b.columns.map(c=>c.label),['Q4 2024','Q1 2025','Q2 2025','Q3 2025','Last 4 quarters']);
 near(Pt.at(-1)!,90+100+110+120);near(R[0],Pt[0]!*0.6);near(T[0],R[0]!/50);
 assert.equal(quarterEnd('2025Q3'),'2025-09-30');
 assert.equal(spendBuild(capex.slice(0,3),PARAMS,'base',CHIPS),null,'needs four complete quarters');
});

test('Build C and the summary: the floor site by site, and the best estimate never below it',()=>{
 const all:EconDcAll[]=[...Array.from({length:20},(_,i)=>({site:`Site ${i}`,owner:'O',users:'U',country:'United States',current_mw:100+i})),{site:'Abroad',owner:'O',users:'U',country:'Norway',current_mw:999}];
 const c=trackedBuild(all,15);
 assert.equal(c.sites.length,15);assert.equal(c.sites[0].mw,119);assert.equal(c.rest.count,5);
 assert.equal(c.total.mw,c.sites.reduce((a,s)=>a+s.mw,0)+c.rest.mw);assert.equal(c.total.count,20);
 const s=modelSummary(CHIPS,PARAMS,[],0.05,null),best=s.rows.find(r=>r.label==='Best estimate')!,ship=s.rows.find(r=>r.label==='Shipments build')!;
 for(const k of SCENARIOS)assert.equal(best.cells[k],Math.max(0.05,ship.cells[k]!));
 const high=modelSummary(CHIPS,PARAMS,[],50,null).rows.find(r=>r.label==='Best estimate')!;
 assert.deepEqual(Object.values(high.cells),[50,50,50],'a floor above the build wins');
});
