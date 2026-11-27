import { monthsBack, valueOn, type Series } from "./series";

// Taiwan's monthly revenue over time, for the Supply page's chart: per company, each month's revenue, its growth on the same
// month a year earlier, or the latest three months' on the same three a year earlier (shipments are lumpy month to month).
// SIA's world chip sales, already a three-month average, sit beside the growth lines. Pure functions only.
export const TAIWAN_MODES=["3-mo Y/Y","Y/Y","Revenue"] as const;
export type TaiwanMode=typeof TAIWAN_MODES[number];

// n months to a month against the same n a year earlier (null when any of them is missing).
export function rollingYoy(s:Series,month:string,n:number){
  let now=0,before=0;
  for(let i=0;i<n;i++){const a=valueOn(s,monthsBack(month,i)),b=valueOn(s,monthsBack(month,i+12));if(a==null||b==null)return null;now+=a;before+=b;}
  return before?now/before-1:null;
}

// Chart rows ({date, [series id]: value}) from a month on: growth in percent, or revenue in NT$ billions (MOPS files thousands).
// world: SIA's series, its growth on a year earlier in either growth mode, left out of Revenue (US dollars).
export function taiwanChart(list:Series[],from:string,mode:TaiwanMode,world?:Series):Record<string,number|string>[]{
  const byDate=new Map<string,Record<string,number|string>>();
  const put=(s:Series,d:string,v:number|null)=>{if(v==null)return;const row=byDate.get(d)??{date:d};row[s.id]=v;byDate.set(d,row);};
  for(const s of list)for(const [i,d] of s.dates.entries()){
    if(d<from)continue;
    if(mode==="Revenue")put(s,d,s.values[i]/1e6);
    else{const g=rollingYoy(s,d,mode==="Y/Y"?1:3);put(s,d,g==null?null:g*100);}
  }
  if(world&&mode!=="Revenue")for(const d of world.dates)if(d>=from){const g=rollingYoy(world,d,1);put(world,d,g==null?null:g*100);}
  return [...byDate.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
