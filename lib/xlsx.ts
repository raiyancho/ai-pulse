// A small .xlsx reader for the Worker, with no dependency: an .xlsx file is a zip of XML parts. The zip's central directory
// lists each part; a part is stored or deflated, and DecompressionStream inflates it (in the Worker and in Node alike). Each
// sheet comes back as rows of cell texts by column (shared strings resolved, numbers as written); dates stay Excel serials
// (excelDate converts them). Only what reading a published table needs: no styles, formulas or merged cells.
const td=new TextDecoder();
const u16=(b:Uint8Array,o:number)=>b[o]|b[o+1]<<8;
const u32=(b:Uint8Array,o:number)=>(b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0;

async function inflate(data:Uint8Array):Promise<Uint8Array>{
  const stream=new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// Every part of the zip by name, inflated on demand.
export async function unzip(buf:ArrayBuffer):Promise<Record<string,()=>Promise<string>>>{
  const b=new Uint8Array(buf);
  let eocd=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(b,i)===0x06054b50){eocd=i;break;}
  if(eocd<0)throw new Error("Not a zip file (no central directory).");
  const count=u16(b,eocd+10),parts:Record<string,()=>Promise<string>>={};
  for(let i=0,p=u32(b,eocd+16);i<count;i++){
    if(u32(b,p)!==0x02014b50)throw new Error("The zip's central directory is damaged.");
    const method=u16(b,p+10),size=u32(b,p+20),nameLen=u16(b,p+28),extra=u16(b,p+30),comment=u16(b,p+32),local=u32(b,p+42);
    const name=td.decode(b.subarray(p+46,p+46+nameLen)),start=local+30+u16(b,local+26)+u16(b,local+28),data=b.subarray(start,start+size);
    parts[name]=async()=>td.decode(method===0?data:method===8?await inflate(data):(()=>{throw new Error(`Unsupported zip compression (${method}).`);})());
    p+=46+nameLen+extra+comment;
  }
  return parts;
}

const decode=(s:string)=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,e:string)=>e[0]==="#"?String.fromCodePoint(e[1]==="x"||e[1]==="X"?parseInt(e.slice(2),16):Number(e.slice(1))):({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"} as Record<string,string>)[e.toLowerCase()]);
const texts=(xml:string)=>decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>m[1]).join(""));
const column=(ref:string)=>{let n=0;for(const ch of ref.replace(/\d+$/,""))n=n*26+ch.charCodeAt(0)-64;return n-1;};

// The workbook's sheets by name, each read on demand as rows of cell texts (index = column; blank cells are "").
export async function readXlsx(buf:ArrayBuffer):Promise<{names:string[];sheet:(name:string)=>Promise<string[][]>}>{
  const parts=await unzip(buf),need=(n:string)=>{const p=parts[n];if(!p)throw new Error(`The workbook has no ${n}.`);return p();};
  const [wb,rels]=await Promise.all([need("xl/workbook.xml"),need("xl/_rels/workbook.xml.rels")]);
  const shared=parts["xl/sharedStrings.xml"]?[...(await parts["xl/sharedStrings.xml"]()).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>texts(m[1])):[];
  const targets=Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m=>[/Id="([^"]+)"/.exec(m[0])?.[1],/Target="([^"]+)"/.exec(m[0])?.[1]]));
  const sheets=[...wb.matchAll(/<sheet\b[^>]*>/g)].map(m=>({name:decode(/name="([^"]+)"/.exec(m[0])?.[1]??""),id:/r:id="([^"]+)"/.exec(m[0])?.[1]??""}));
  return {names:sheets.map(s=>s.name),sheet:async name=>{
    const s=sheets.find(x=>x.name===name);if(!s)throw new Error(`The workbook has no sheet "${name}".`);
    const target=targets[s.id]??"",path=target.startsWith("/")?target.slice(1):`xl/${target.replace(/^\.\//,"")}`;
    return [...(await need(path)).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(r=>{
      const row:string[]=[];
      for(const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
        const ref=/r="([A-Z]+\d+)"/.exec(c[1])?.[1],type=/t="(\w+)"/.exec(c[1])?.[1],body=c[2]??"",v=/<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if(!ref)continue;
        const i=column(ref);while(row.length<i)row.push("");
        row[i]=type==="s"&&v!=null?shared[Number(v)]??"":type==="inlineStr"?texts(body):decode(v??"");
      }
      return row;
    });
  }};
}
// An Excel date serial (days since 1899-12-30) as YYYY-MM-DD.
export const excelDate=(serial:string|number)=>{const n=Number(serial);return Number.isFinite(n)&&n>0?new Date(Date.UTC(1899,11,30)+Math.round(n)*864e5).toISOString().slice(0,10):null;};
