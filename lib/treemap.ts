import type { EmploymentRow } from "./employment";
import { BREAKDOWN } from "./sources";

// A treemap layout and the payroll tree it draws. Pure functions only.
export type Rect={x:number;y:number;w:number;h:number};
export type Placed<T>={item:T;value:number;rect:Rect};

// Squarified treemap (Bruls, Huizing and van Wijk): items largest first, laid in rows along the rectangle's shorter side,
// each row grown while that keeps its tiles closer to square. Every item gets an area proportional to its value; zero and
// negative values get none.
export function squarify<T>(items:{item:T;value:number}[],rect:Rect):Placed<T>[]{
  const list=items.filter(x=>x.value>0).sort((a,b)=>b.value-a.value),total=list.reduce((s,x)=>s+x.value,0),out:Placed<T>[]=[];
  if(!list.length||rect.w<=0||rect.h<=0)return out;
  const scale=rect.w*rect.h/total;
  let r={...rect},i=0;
  // The worst aspect ratio in a row of areas laid along a side of this length.
  const worst=(areas:number[],side:number)=>{const s=areas.reduce((a,b)=>a+b,0),max=Math.max(...areas),min=Math.min(...areas);return Math.max(side*side*max/(s*s),s*s/(side*side*min));};
  while(i<list.length){
    const side=Math.min(r.w,r.h),row=[list[i].value*scale];let j=i+1;
    while(j<list.length){const next=[...row,list[j].value*scale];if(worst(next,side)>worst(row,side))break;row.push(next.at(-1)!);j++;}
    const sum=row.reduce((a,b)=>a+b,0);
    if(r.w>=r.h){
      // A column on the left, full height.
      const w=sum/r.h;let y=r.y;
      row.forEach((a,k)=>{const h=a/w;out.push({item:list[i+k].item,value:list[i+k].value,rect:{x:r.x,y,w,h}});y+=h;});
      r={x:r.x+w,y:r.y,w:r.w-w,h:r.h};
    }else{
      // A row along the top, full width.
      const h=sum/r.w;let x=r.x;
      row.forEach((a,k)=>{const w=a/h;out.push({item:list[i+k].item,value:list[i+k].value,rect:{x,y:r.y,w,h}});x+=w;});
      r={x:r.x,y:r.y+h,w:r.w,h:r.h-h};
    }
    i=j;
  }
  return out;
}

// The payroll tree: each supersector (they add up to total nonfarm) with the sub-sectors it is made of, those with data. A
// supersector whose parts are all missing has none, and is drawn as one tile.
export type JobsNode={row:EmploymentRow;parts:EmploymentRow[]};
export function jobsTree(rows:EmploymentRow[]):JobsNode[]{
  const byId=new Map(rows.map(r=>[r.id,r]));
  return rows.filter(r=>r.group==="supersector").map(row=>({row,parts:(BREAKDOWN[row.id]??[]).flatMap(id=>{const p=byId.get(id);return p?[p]:[];})}));
}
