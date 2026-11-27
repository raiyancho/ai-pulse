"use client";
import { useEffect, useState } from "react";
import type { ChangesView } from "@/lib/changes";

// The What changed feed (POST /api/changes, which also records today's digest), asked again whenever the stored data changes:
// key is the data's read time and the capex watch's last scan, so a refresh or a scan updates the feed.
export function useChanges(key:string|null){
  const [data,setData]=useState<ChangesView|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    if(!key)return;let live=true;
    fetch("/api/changes",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-Pulse-Request":"1"},body:"{}"})
      .then(async r=>{const d=await r.json() as ChangesView&{error?:string};if(!r.ok)throw new Error(d.error||"Could not compare with yesterday.");if(live){setData(d);setError("");}})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not compare with yesterday.");});
    return ()=>{live=false;};
  },[key]);
  return {data,error};
}

// An address with a row after the page (#compute-capex/capex-MSFT): once that element is on the page (the page may still be
// loading its data), it is scrolled into view and marked for a moment. Pages that read the part after the slash themselves
// (#supply-chain/NVDA, #documentation/payrolls) have no element with that id, so nothing happens there.
export function revealRow(){
  let id="";try{id=decodeURIComponent(window.location.hash.split("/")[1]??"");}catch{/* not an id */}
  if(!id)return ()=>{};
  let tries=0;
  const timer=setInterval(()=>{
    const el=document.getElementById(id);
    if(el){clearInterval(timer);el.scrollIntoView({block:"center",behavior:"smooth"});el.classList.add("row-flash");setTimeout(()=>el.classList.remove("row-flash"),2400);}
    else if(++tries>=40)clearInterval(timer);
  },100);
  return ()=>clearInterval(timer);
}
export function useRowAnchor(){
  useEffect(()=>{
    let stop=revealRow();const on=()=>{stop();stop=revealRow();};
    window.addEventListener("hashchange",on);
    return ()=>{stop();window.removeEventListener("hashchange",on);};
  },[]);
}
