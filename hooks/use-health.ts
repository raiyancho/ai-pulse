"use client";
import { useEffect, useState } from "react";
import type { HealthView } from "@/lib/health";

// The Health page's data (GET /api/health): once a minute while the page is open (active), every five minutes otherwise, so the
// side menu can show how many checks need attention from any page.
export function useHealth(active:boolean){
  const [data,setData]=useState<HealthView|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    const load=()=>fetch("/api/health",{cache:"no-store"}).then(async r=>{const d=await r.json() as HealthView&{error?:string};if(!r.ok)throw new Error(d.error||"The health check failed.");if(live){setData(d);setError("");}})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:"The health check failed.");});
    void load();const id=setInterval(load,active?60_000:300_000);
    return ()=>{live=false;clearInterval(id);};
  },[active]);
  return {data,error};
}
