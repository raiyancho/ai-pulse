import { CircleHelp } from "lucide-react";

// Building blocks shared by the dashboard pages (app/page.tsx can only export its default component).
// doc: a link to the number's entry on the Documentation tab, shown as a ? beside the label.
export function Metric({label,value,note,valueTone="",doc}:{label:string;value:string;note:string;valueTone?:string;doc?:string}){return <div className="metric"><div className="metric-label">{label}{doc&&<a className="doc-link" href={doc} title={`What "${label}" means`} aria-label={`What ${label} means`}><CircleHelp size={11}/></a>}</div><div className={`metric-value ${valueTone}`}>{value}</div><div className="metric-note">{note}</div></div>;}
export function Note({children}:{children:React.ReactNode}){return <div className="note"><CircleHelp size={13}/><span>{children}</span></div>;}
export function Box({title,note,action,className="",children}:{title:string;note?:string;action?:React.ReactNode;className?:string;children:React.ReactNode}){return <section className={`box ${className}`}><div className="box-title"><h2>{title}</h2>{note&&<span className="box-note">{note}</span>}{action&&<div className="box-action">{action}</div>}</div>{children}</section>;}
