import test from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_KEY, ROW_ITEMS, packItems, unpackItems } from '../lib/news-rows';
import type { NewsItem } from '../lib/outlook';

// A Google News link as the feed gives it: about 290 characters, and the item's id is the same string.
const link=(n:number)=>`https://news.google.com/rss/articles/CBMi${'x'.repeat(240)}${String(n).padStart(6,'0')}?oc=5`;
const item=(n:number):NewsItem=>({id:link(n),feed:'MSFT',title:`Microsoft raises capex guidance ${n}`,link:link(n),outlet:'Reuters',outletKey:'reuters.com',publishedAt:new Date(Date.UTC(2026,9,31)-n*3600_000).toISOString(),seenAt:'2026-11-01T12:00:00.000Z'});

test('headlines go into rows of 500, newest first, and come back the same',()=>{
 const items=Array.from({length:1203},(_,i)=>item(i)),rows=packItems(items);
 assert.deepEqual(rows.map(r=>r.key),['news:items:0','news:items:1','news:items:2']);
 assert.deepEqual(unpackItems(rows),items);
 assert.deepEqual(unpackItems([...rows].reverse()),items,'rows are read by number, whatever order the database returns');
 assert.deepEqual(packItems([]),[]);
});

test('the 4,000 headlines the store keeps fit well under D1\'s 2 MB a row, without the id written twice',()=>{
 const rows=packItems(Array.from({length:4000},(_,i)=>item(i)));
 assert.equal(rows.length,4000/ROW_ITEMS);
 for(const r of rows){assert.ok(r.value.length<400_000,`${r.key} is ${r.value.length} bytes`);assert.ok(!r.value.includes('"id"'));}
});

test('the single row from before is read until the first scan replaces it',()=>{
 const items=[item(1),item(2)],legacy={key:LEGACY_KEY,value:JSON.stringify({items})};
 assert.deepEqual(unpackItems([legacy,{key:'news:state',value:'{}'}]),items);
 assert.deepEqual(unpackItems([legacy,...packItems([item(3)])]),[item(3)],'split rows win once written');
 assert.deepEqual(unpackItems([{key:'news:items:0',value:'not json'},...packItems([item(4)]).map(r=>({...r,key:'news:items:1'}))]),[item(4)],'a broken row is skipped');
 assert.deepEqual(unpackItems([]),[]);
});
