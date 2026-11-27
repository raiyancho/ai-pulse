const LOCAL=["127.0.0.1","localhost","[::1]"];
// Requests must come from this Mac, or from a host you allowed (extraHosts: PULSE_ALLOWED_HOSTS, such as your private
// Tailscale name). A browser Origin must be this server's own or an allowed host, never another site, and writes also need
// the app's own header. Behind an HTTPS proxy (tailscale serve) the page is https while this server sees http, so an
// allowed host is matched by name.
export function guard(request:Request,write=false,extraHosts:string[]=[]){
  const url=new URL(request.url),extra=new Set(extraHosts.map(h=>h.trim().toLowerCase()).filter(Boolean));
  if(!LOCAL.includes(url.hostname)&&!extra.has(url.hostname))throw new Error("LOCAL_ONLY");
  const origin=request.headers.get("origin"),site=request.headers.get("sec-fetch-site");
  const allowedOrigin=(o:string)=>{try{return o===url.origin||extra.has(new URL(o).hostname);}catch{return false;}};
  if(site==="cross-site"||(origin&&!allowedOrigin(origin)))throw new Error("LOCAL_ONLY");
  if(write&&request.headers.get("x-pulse-request")!=="1")throw new Error("LOCAL_ONLY");
}
export function json(data:unknown,status=200){return Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}
export async function readBody(request:Request){
  if(Number(request.headers.get("content-length"))>2_000_000)throw new Error("Request body is too large.");
  const reader=request.body?.getReader();if(!reader)throw new Error("Missing body.");
  const chunks:Uint8Array[]=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>2_000_000){await reader.cancel();throw new Error("Request body is too large.");}chunks.push(value);}
  const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));
}
