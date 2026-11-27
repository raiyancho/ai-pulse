import test from 'node:test';
import assert from 'node:assert/strict';
import { jobsTree, squarify, type Rect } from '../lib/treemap';
import { BREAKDOWN, INDUSTRIES } from '../lib/sources';
import type { EmploymentRow } from '../lib/employment';

const area=(r:Rect)=>r.w*r.h;
const overlap=(a:Rect,b:Rect)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));

test('treemap: every item gets an area in proportion to its value, inside the box, with no overlaps',()=>{
 const box={x:10,y:20,w:800,h:440},values=[23500,30000,12800,22800,2900,9300,22600,26700,17200,6000,3000,0,-5];
 const placed=squarify(values.map((value,i)=>({item:i,value})),box),total=values.filter(v=>v>0).reduce((a,b)=>a+b,0);
 assert.equal(placed.length,11,'zero and negative values get no tile');
 assert.deepEqual(placed.map(p=>p.value),[...values].filter(v=>v>0).sort((a,b)=>b-a),'largest first');
 for(const p of placed){
  assert.ok(Math.abs(area(p.rect)-p.value/total*area(box))<1e-6,`item ${p.item} area`);
  assert.ok(p.rect.x>=box.x-1e-9&&p.rect.y>=box.y-1e-9&&p.rect.x+p.rect.w<=box.x+box.w+1e-6&&p.rect.y+p.rect.h<=box.y+box.h+1e-6,`item ${p.item} inside`);
 }
 for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++)assert.ok(overlap(placed[i].rect,placed[j].rect)<1e-6,`${i} and ${j} overlap`);
 const ratios=placed.map(p=>Math.max(p.rect.w/p.rect.h,p.rect.h/p.rect.w));
 assert.ok(Math.max(...ratios)<4,`tiles stay near square (worst ${Math.max(...ratios).toFixed(2)})`);
 assert.deepEqual(squarify([],box),[]);assert.deepEqual(squarify([{item:1,value:5}],{x:0,y:0,w:0,h:10}),[]);
 assert.deepEqual(squarify([{item:'a',value:5}],box)[0].rect,box,'a single item fills the box');
});

test('payroll tree: each supersector with the sub-sectors it is made of, those with data',()=>{
 const row=(id:string,level:number):EmploymentRow=>({...INDUSTRIES.find(i=>i.id===id)!,date:'2026-09-01',level,ch1:null,ch12:null,pct1:null,pct12:null,share:null,contrib12:null,sinceChatGPT:null});
 const info='CES5000000001',mining='CES1000000001',total='CES0000000001';
 const rows=[row(total,159000),row(info,2900),row(mining,620),...BREAKDOWN[info].slice(0,4).map((id,i)=>row(id,400+i)),row('CES5051320001',600)];
 const tree=jobsTree(rows);
 assert.deepEqual(tree.map(n=>n.row.id),[info,mining],'supersectors only (the layout sorts them by size)');
 assert.deepEqual(tree.find(n=>n.row.id===info)!.parts.map(p=>p.id),BREAKDOWN[info].slice(0,4),'its parts with data, not finer industries such as software publishers');
 assert.deepEqual(tree.find(n=>n.row.id===mining)!.parts,[],'no parts fetched: drawn as one tile');
});
