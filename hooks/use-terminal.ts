import { useSyncExternalStore } from "react";

// The Terminal look (black, amber, a Bloomberg-style face) for every page: a per-browser preference, like a remembered tab.
// The key predates the page-wide switch (it began on the Thesis page), so a saved choice carries over. app/layout.tsx applies
// the saved look before the first paint; switching applies it at once, in every open tab.
const KEY="thesis-theme",EVENT="portfolio-theme";
let memory:boolean|null=null;
const read=()=>{if(memory!==null)return memory;try{return localStorage.getItem(KEY)==="terminal";}catch{return false;}};
const apply=()=>document.documentElement.classList.toggle("page-terminal",read());
function subscribe(onChange:()=>void){
  const changed=()=>{apply();onChange();};
  window.addEventListener("storage",changed);window.addEventListener(EVENT,changed);
  return ()=>{window.removeEventListener("storage",changed);window.removeEventListener(EVENT,changed);};
}
export function useTerminal():[boolean,(on:boolean)=>void]{
  const on=useSyncExternalStore(subscribe,read,()=>false);
  const set=(next:boolean)=>{memory=next;try{localStorage.setItem(KEY,next?"terminal":"default");memory=null;}catch{/* private window: kept for this visit only */}window.dispatchEvent(new Event(EVENT));};
  return [on,set];
}
// Runs in <head> before the page draws, so a saved Terminal look never flashes white first.
export const TERMINAL_BOOT=`try{if(localStorage.getItem(${JSON.stringify(KEY)})==="terminal")document.documentElement.classList.add("page-terminal")}catch(e){}`;
