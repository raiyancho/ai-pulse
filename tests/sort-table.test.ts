import test from 'node:test';
import assert from 'node:assert/strict';
import { compareValues,nextSort,sortRows,type Column } from '../components/sort-table';

type Row={name:string;value:number|null};
const rows:Row[]=[{name:'b',value:2},{name:'A10',value:null},{name:'a2',value:5},{name:'c',value:2}];
const columns:Column<Row>[]=[{key:'name',label:'Name',value:r=>r.name},{key:'value',label:'Value',num:true,value:r=>r.value},{key:'bar',label:'Bar'}];
const order=(key:string|null,dir:'asc'|'desc'='asc')=>sortRows(rows,columns,key?{key,dir}:null).map(o=>o.row.name);

test('rows sort by number or text, ties keep their order, and blanks stay last in either direction',()=>{
 assert.deepEqual(order('value','desc'),['a2','b','c','A10']);
 assert.deepEqual(order('value','asc'),['b','c','a2','A10']);
 assert.deepEqual(order('name','asc'),['a2','A10','b','c']);
 assert.deepEqual(order(null),['b','A10','a2','c']);
 assert.deepEqual(order('bar'),['b','A10','a2','c']);
 assert.equal(compareValues(null,undefined,'asc'),0);assert.ok(compareValues(Number.NaN,1,'desc')>0);
});

test('header clicks: numbers start largest first, text A–Z, then reverse, then the table order',()=>{
 assert.deepEqual(nextSort(null,'value',true),{key:'value',dir:'desc'});
 assert.deepEqual(nextSort({key:'value',dir:'desc'},'value',true),{key:'value',dir:'asc'});
 assert.equal(nextSort({key:'value',dir:'asc'},'value',true),null);
 assert.deepEqual(nextSort({key:'value',dir:'asc'},'name',false),{key:'name',dir:'asc'});
 assert.deepEqual(nextSort({key:'name',dir:'asc'},'name',false),{key:'name',dir:'desc'});
});
