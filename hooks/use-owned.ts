import { useEffect, useState } from "react";
import type { Owned } from "@/lib/owned";

// The names you hold in Portfolio Lab among those on this page, with their portfolio weights (app/api/owned). Null while it
// loads, and whenever Portfolio Lab is down or holds nothing: the page then shows no marks, never an error.
export function useOwned(stamp=""){
  const [owned,setOwned]=useState<Owned|null>(null);
  useEffect(()=>{
    let live=true;
    fetch("/api/owned",{cache:"no-store",headers:{"X-Pulse-Request":"1"}}).then(r=>r.ok?r.json() as Promise<Owned&{available?:boolean}>:null)
      .then(d=>{if(live)setOwned(d?.available?{asOf:d.asOf,names:d.names,baskets:d.baskets}:null);},()=>{if(live)setOwned(null);});
    return ()=>{live=false;};
  },[stamp]);
  return owned;
}
