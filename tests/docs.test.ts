import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES, INDUSTRY_DOCS, SECTIONS, docHref, filterDocs, macroDocs, type DocId } from '../lib/docs';
import type { MacroData } from '../lib/macro';
import { BREAKDOWN, COMBINED, INDUSTRIES } from '../lib/sources';

test('every tracked industry has a definition, and every definition is a tracked industry',()=>{
  const all=[...INDUSTRIES,...COMBINED];
  assert.deepEqual(all.map(i=>i.id).filter(id=>!INDUSTRY_DOCS[id]),[]);
  assert.deepEqual(Object.keys(INDUSTRY_DOCS).filter(id=>!all.some(i=>i.id===id)),[]);
  for(const [id,d] of Object.entries(INDUSTRY_DOCS))assert.ok(d.naics&&d.contains.length>20,id);
});

test('every entry sits in exactly one section and says what it is',()=>{
  const listed=SECTIONS.flatMap(s=>s.entries);
  assert.equal(new Set(listed).size,listed.length);
  assert.deepEqual(Object.keys(ENTRIES).filter(id=>!listed.includes(id as DocId)),[]);
  for(const id of listed)assert.ok(ENTRIES[id].what.length>40,id);
});

test('links and search',()=>{
  assert.equal(docHref('payrolls'),'#documentation/payrolls');
  assert.deepEqual(filterDocs('').map(s=>s.entries.length),SECTIONS.map(s=>s.entries.length));
  const hits=filterDocs('qcew').flatMap(s=>s.entries);
  assert.ok(hits.includes('payroll-survey'));
  assert.deepEqual(filterDocs('zzzz-nothing').flatMap(s=>s.entries),[]);
});

test('every supersector breaks into tracked parts that name it as their parent',()=>{
  const supers=INDUSTRIES.filter(i=>i.group==='supersector').map(i=>i.id);
  assert.deepEqual(Object.keys(BREAKDOWN).sort(),[...supers].sort());
  for(const [id,parts] of Object.entries(BREAKDOWN))for(const p of parts){
    const ind=INDUSTRIES.find(i=>i.id===p);
    assert.ok(ind,`${p} is tracked`);assert.equal(ind!.parent,id,`${p} sits in ${id}`);
  }
  assert.equal(new Set(INDUSTRIES.map(i=>i.id)).size,INDUSTRIES.length,'no industry is listed twice');
  for(const c of COMBINED)for(const p of c.parts)assert.ok(INDUSTRIES.some(i=>i.id===p),`${p} is tracked`);
});

test('every Macro row becomes an entry with its definition, why it matters and colours, filterable',()=>{
  const ind=(id:string,section:string,direction:string,why:string,unavailable=false)=>({id,section,label:id.toUpperCase(),unit:'%',classification:unavailable?'UNAVAILABLE':'EXACT_OR_CLOSE',
    frequency:'daily',direction,unavailable,method:`Method of ${id}.`,provider:'FRED',sourceSeries:'DGS10',why,define:''});
  const rule={scale:'history',lo:3.5,mid:4.1,hi:4.8,low:'#63BE7B',midColor:'#FFFFFF',high:'#F8696B'};
  const cells={note:'',text:[],score:[],age:[],status:''};
  const data={sections:['Rates & Credit','Equities'],colorMode:'directional',indicators:[ind('ust10y','Rates & Credit','down_good','The anchor for borrowing costs.'),ind('cds','Equities','neutral','No source.',true)],
    daily:{kind:'daily',columns:[],rows:[{id:'ust10y',...cells,rule},{id:'cds',...cells,rule:null}]}} as unknown as MacroData;
  const docs=macroDocs(data);
  assert.deepEqual(docs.map(s=>[s.id,s.entries.map(e=>e.id)]),[['macro-rates-credit',['macro-ust10y']],['macro-equities',['macro-cds']]]);
  const e=docs[0].entries[0].entry;
  assert.equal(e.what,'Method of ust10y.');assert.equal(e.how,'The anchor for borrowing costs.');
  assert.match(e.read!,/^Green when lower, red when higher/);assert.match(e.read!,/10th percentile 3\.5, median 4\.1, 90th percentile 4\.8 %/);
  assert.equal(docs[1].entries[0].entry.read,undefined,'unavailable rows have no colours');
  assert.deepEqual(macroDocs(data,'borrowing').map(s=>s.entries.length),[1]);
  assert.equal(docHref('macro-ust10y'),'#documentation/macro-ust10y');
});
