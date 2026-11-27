import { Fragment, useState, type ReactNode } from "react";

// A table whose headers sort its rows: click a header for largest first (A–Z for text), again to reverse, a third time to
// return to the table's own order. Columns with a `value` are sortable. Rows without a value stay last either way. Each
// row renders through `row`, which may return several <tr>s (a row and its expanded detail) that move together; `foot`
// rows stay at the bottom.
export type SortValue=string|number|null|undefined;
export type Column<T>={key:string;label:ReactNode;value?:(row:T)=>SortValue;num?:boolean;className?:string;title?:string};
export type Sort={key:string;dir:"asc"|"desc"};

export function compareValues(x:SortValue,y:SortValue,dir:"asc"|"desc"){
  const blank=(v:SortValue)=>v===null||v===undefined||(typeof v==="number"&&Number.isNaN(v));
  if(blank(x)||blank(y))return blank(x)===blank(y)?0:blank(x)?1:-1;
  const d=typeof x==="string"||typeof y==="string"?String(x).localeCompare(String(y),undefined,{numeric:true,sensitivity:"base"}):(x as number)-(y as number);
  return dir==="asc"?d:-d;
}
// The rows in display order (stable: ties keep the table's own order).
export function sortRows<T>(rows:T[],columns:Column<T>[],sort:Sort|null){
  const order=rows.map((row,index)=>({row,index})),get=sort?columns.find(c=>c.key===sort.key)?.value:undefined;
  if(sort&&get)order.sort((a,b)=>compareValues(get(a.row),get(b.row),sort.dir)||a.index-b.index);
  return order;
}
// Next state for a header click: first direction, the other direction, then the table's own order.
export function nextSort(current:Sort|null,key:string,numeric:boolean):Sort|null{
  const first=numeric?"desc":"asc";
  if(current?.key!==key)return {key,dir:first};
  return current.dir===first?{key,dir:first==="asc"?"desc":"asc"}:null;
}

export function SortTable<T>({rows,columns,row,rowKey,className="tbl",initial=null,foot}:{rows:T[];columns:Column<T>[];row:(r:T,index:number)=>ReactNode;
  rowKey?:(r:T,index:number)=>string;className?:string;initial?:Sort|null;foot?:ReactNode}){
  const [sort,setSort]=useState<Sort|null>(initial);
  return <table className={className}><thead><tr>{columns.map(c=>{
    const active=sort?.key===c.key,cls=[c.num?"number":"",c.className??""].filter(Boolean).join(" ")||undefined;
    if(!c.value)return <th key={c.key} className={cls} title={c.title}>{c.label}</th>;
    const name=typeof c.label==="string"?c.label:c.title??"this column";
    return <th key={c.key} className={cls} title={c.title} aria-sort={active?(sort!.dir==="asc"?"ascending":"descending"):"none"}>
      <button type="button" className={active?"sort active":"sort"} title={c.title?`${c.title} · click to sort`:`Sort by ${name}`} onClick={()=>setSort(nextSort(sort,c.key,!!c.num))}>{c.label}<span className="sort-arrow" aria-hidden="true">{active?(sort!.dir==="asc"?"▲":"▼"):"↕"}</span></button></th>;
  })}</tr></thead><tbody>
    {sortRows(rows,columns,sort).map(({row:r,index})=><Fragment key={rowKey?rowKey(r,index):index}>{row(r,index)}</Fragment>)}
    {foot}
  </tbody></table>;
}
