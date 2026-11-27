// Indeed Hiring Lab's job postings tracker (github.com/hiring-lab/job_postings_tracker), US files. Each value is an index of
// seasonally adjusted postings, Feb 1 2020 = 100, as a 7-day trailing average; "total postings" rows count every open posting,
// "new postings" only those up 7 days or less. Pure parsing only.
const RAW="https://raw.githubusercontent.com/hiring-lab/job_postings_tracker/master/US";
export const INDEED_AGGREGATE_URL=`${RAW}/aggregate_job_postings_US.csv`;
export const INDEED_SECTOR_URL=`${RAW}/job_postings_by_sector_US.csv`;
export type Daily={dates:string[];values:number[]};

const columns=(header:string)=>header.trim().split(",").map(h=>h.trim());
function need(cols:string[],names:string[],file:string){
  const at=names.map(n=>cols.indexOf(n));
  if(at.some(i=>i<0))throw new Error(`Indeed's ${file} file no longer has the columns ${names.join(", ")}.`);
  return at;
}
// The national file: all postings, seasonally adjusted.
export function parseAggregate(text:string):Daily{
  const lines=text.trim().split(/\r?\n/),[date,value,variable]=need(columns(lines[0]??""),["date","indeed_job_postings_index_SA","variable"],"national");
  const out:Daily={dates:[],values:[]};
  for(const line of lines.slice(1)){
    const c=line.split(",");
    if(c[variable]?.trim()!=="total postings")continue;
    const v=Number(c[value]);if(c[date]&&Number.isFinite(v)&&c[value]!==""){out.dates.push(c[date].trim());out.values.push(v);}
  }
  return sortDaily(out);
}
// The sector file is large (about 12 MB, every sector since 2020), so it is read line by line and only the wanted sectors'
// total-postings rows are kept. Sector names have no commas.
export function sectorCollector(sectors:string[]){
  const wanted=new Set(sectors),found=new Map<string,Daily>();
  let at:number[]|null=null;
  return {
    line(line:string){
      if(!line.trim())return;
      if(!at){at=need(columns(line),["date","indeed_job_postings_index","variable","display_name"],"sector");return;}
      const c=line.split(","),[date,value,variable,name]=at,sector=c[name]?.trim();
      if(!sector||!wanted.has(sector)||c[variable]?.trim()!=="total postings")return;
      const v=Number(c[value]);if(!c[date]||c[value]===""||!Number.isFinite(v))return;
      let s=found.get(sector);if(!s){s={dates:[],values:[]};found.set(sector,s);}
      s.dates.push(c[date].trim());s.values.push(v);
    },
    result(){return Object.fromEntries([...found].map(([k,v])=>[k,sortDaily(v)])) as Record<string,Daily>;},
  };
}
function sortDaily(d:Daily):Daily{
  const order=d.dates.map((_,i)=>i).sort((a,b)=>d.dates[a]<d.dates[b]?-1:d.dates[a]>d.dates[b]?1:0);
  return {dates:order.map(i=>d.dates[i]),values:order.map(i=>d.values[i])};
}
// Lines of a streamed text body, without holding the whole file in memory.
export async function eachLine(body:ReadableStream<Uint8Array>,onLine:(line:string)=>void){
  const reader=body.getReader(),decoder=new TextDecoder();let rest="";
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    const parts=(rest+decoder.decode(value,{stream:true})).split(/\r?\n/);rest=parts.pop()??"";
    for(const p of parts)onLine(p);
  }
  rest+=decoder.decode();
  if(rest)onLine(rest);
}
