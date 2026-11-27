"use client";
import { useCallback, useEffect, useState } from "react";
import type { TrackerData } from "@/lib/tracker/types";

// The compute tracker in the browser: the stored data on load, then the Epoch AI refresh if it is due (the server decides;
// force: the Refresh button on the AI economy page).
async function request<T>(method:"GET"|"POST",body?:unknown):Promise<T>{
  const r=await fetch("/api/tracker",{method,cache:"no-store",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json() as T&{error?:string};if(!r.ok)throw new Error(data.error||"The request failed.");return data;
}

export function useTracker(){
  const [data,setData]=useState<TrackerData|null>(null),[refreshing,setRefreshing]=useState(false),[error,setError]=useState("");
  const refresh=useCallback(async(force:boolean)=>{
    setRefreshing(true);
    try{const d=await request<TrackerData&{ran:boolean}>("POST",{action:"epoch",force});setData(d);if(d.epoch.error&&force)setError(d.epoch.error);}
    catch(e){setError(e instanceof Error?e.message:"The refresh failed.");}
    finally{setRefreshing(false);}
  },[]);
  useEffect(()=>{
    let live=true;
    request<TrackerData>("GET").then(d=>{if(!live)return;setData(d);if(d.epoch.due&&!d.epoch.busy)void refresh(false);})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not read the stored data.");});
    return ()=>{live=false;};
  },[refresh]);
  return {data,refreshing,error,refresh};
}
