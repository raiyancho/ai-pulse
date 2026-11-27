"use client";
import { useCallback, useEffect, useState } from "react";
import type { LabsData } from "@/lib/labs/service";

// Frontier labs data in the browser. The app asks the server to scan headlines on load and every ten minutes while a tab is
// visible; the server scans only when 2.5 hours have passed (lib/labs/scan.ts), and a scan's result reaches an open
// Frontier labs page through a window event.
const EVENT="ai-pulse:labs";
type Scanned=LabsData&{ran:boolean;added:string[];error:string|null};
async function request<T>(method:"GET"|"POST",force=false):Promise<T>{
  const r=await fetch("/api/labs",{method,cache:"no-store",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},...(method==="POST"?{body:JSON.stringify({force})}:{})});
  const data=await r.json() as T&{error?:string};if(!r.ok)throw new Error(data.error||"The request failed.");return data;
}
const announce=(d:Scanned)=>{if(d.ran)window.dispatchEvent(new CustomEvent<Scanned>(EVENT,{detail:d}));};

export function useLabsScan(){
  useEffect(()=>{
    const tick=()=>{if(document.visibilityState==="visible")request<Scanned>("POST").then(announce).catch(()=>{});};
    tick();const id=window.setInterval(tick,10*60_000);
    return ()=>window.clearInterval(id);
  },[]);
}

export function useLabs(){
  const [data,setData]=useState<LabsData|null>(null),[scanning,setScanning]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    request<LabsData>("GET").then(d=>{if(live)setData(d);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the stored data.");});
    const on=(e:Event)=>setData((e as CustomEvent<Scanned>).detail);
    window.addEventListener(EVENT,on);
    return ()=>{live=false;window.removeEventListener(EVENT,on);};
  },[]);
  const scanNow=useCallback(async()=>{
    setScanning(true);setError("");
    try{const d=await request<Scanned>("POST",true);setData(d);if(d.error)setError(`The scan failed: ${d.error}`);}
    catch(e){setError(e instanceof Error?e.message:"The scan failed.");}
    finally{setScanning(false);}
  },[]);
  return {data,scanning,error,scanNow,dismiss:()=>setError("")};
}
