"use client";
import { useCallback, useEffect, useState } from "react";
import type { EconView } from "@/lib/econ/feed";

// The Macro tab's economic releases in the browser: the stored feed first, then the server reads whatever is due (POST). While
// the tab is open and visible it asks again every five minutes, so a release scheduled while it is open shows up; the server
// only downloads when a release is due (lib/econ/feed.ts).
type Read=EconView&{ran?:string[];failed?:string[]};
async function request(method:"GET"|"POST",force=false):Promise<Read>{
  const r=await fetch("/api/econ",{method,cache:"no-store",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},...(method==="POST"?{body:JSON.stringify({force})}:{})});
  const data=await r.json() as Read&{error?:string};if(!r.ok)throw new Error(data.error||"Could not read the economic calendars.");return data;
}
export function useEcon(){
  const [data,setData]=useState<Read|null>(null),[checking,setChecking]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    const check=()=>request("POST").then(d=>{if(live){setData(d);setError("");}}).catch(e=>{if(live)setError(e instanceof Error?e.message:String(e));});
    request("GET").then(d=>{if(live)setData(d);}).catch(()=>{}).finally(()=>{if(live)void check();});
    const id=window.setInterval(()=>{if(document.visibilityState==="visible")void check();},5*60_000);
    return ()=>{live=false;window.clearInterval(id);};
  },[]);
  const checkNow=useCallback(async()=>{
    setChecking(true);setError("");
    try{setData(await request("POST",true));}catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setChecking(false);}
  },[]);
  return {data,error,checking,checkNow};
}
