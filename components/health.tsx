import "./health.css";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Box, Metric } from "@/components/dashboard";
import { ChartKey, axis, tip, type LineSpec } from "@/components/charts";
import { num, stamp } from "@/lib/format";
import { LIMITS, ago, bytes, duration, type HealthView, type Level, type SourceGroup } from "@/lib/health";

// Health: both apps' servers, data sources, scheduled jobs, storage and backups, worst first. The server assesses everything
// (lib/health.ts); this page only lays it out. Refreshed once a minute while open (hooks/use-health.ts).
const CLS:Record<Level,string>={ok:"ok",warn:"pending",bad:"failed",idle:"muted"};
const Pill=({level,text}:{level:Level;text:string})=><span className={`status ${CLS[level]}`}>{text}</span>;
const State=({level,text,note}:{level:Level;text:string;note:string|null})=><td className="health-state"><Pill level={level} text={text}/>{note&&<div className="small-text muted">{note}</div>}</td>;
const clock=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"});
const LINES:LineSpec[]=[{key:"pulse",name:"AI Pulse",color:"var(--chart-line)"},{key:"lab",name:"Portfolio Lab",color:"var(--chart-alt)"}];

export function HealthPage({data,error}:{data:HealthView|null;error:string}){
  if(!data)return error?<div className="alert" role="alert"><span>{error}</span></div>:<div className="loading">Checking both apps…</div>;
  const now=Date.parse(data.now),bad=data.problems.filter(p=>p.level==="bad").length,warn=data.problems.length-bad;
  const up=data.servers.filter(s=>s.status!=="Down").length,loop=Math.max(0,...data.servers.map(s=>s.loopback??0)),peak=Math.max(0,...data.servers.map(s=>s.peak??0));
  const oldest=data.backups.length&&data.backups.every(b=>b.latestAt)?data.backups.map(b=>b.latestAt!).sort()[0]:null;
  return <>
    {error&&<div className="alert" role="alert"><span>{error} Showing the last check.</span></div>}
    <div className="metrics four">
      <Metric label="Overall" value={!data.problems.length?"All clear":bad?`${bad} problem${bad>1?"s":""}`:`${warn} warning${warn>1?"s":""}`} valueTone={bad?"neg":warn?"":"pos"} note={`${bad&&warn?`and ${warn} warning${warn>1?"s":""}; `:""}checked ${clock(data.now)}`}/>
      <Metric label="Servers up" value={`${up} of ${data.servers.length}`} note={data.servers.map(s=>`${s.name} ${duration(s.uptime)}`).join(" · ")}/>
      <Metric label="Loopback connections" value={data.report.at?num(loop):"—"} valueTone={loop>=LIMITS.loopback.warn?"neg":""} note={`24 h peak ${num(peak)}; warns at ${num(LIMITS.loopback.warn)}`}/>
      <Metric label="Oldest latest backup" value={oldest?ago(oldest,now):"—"} note={data.policy?`Keeps ${data.policy.daily} daily and ${data.policy.weekly} weekly`:"No report from the launcher"}/>
    </div>
    {data.problems.length>0&&<Box title="Needs attention" note="Worst first">
      <ul className="box-body health-problems">{data.problems.map((p,i)=><li key={i}><Pill level={p.level} text={p.level==="bad"?"Problem":"Warning"}/> <strong>{p.section} · {p.name}.</strong> {p.text}</li>)}</ul>
    </Box>}
    <Box title="Servers" note={data.report.at?`From the launcher's report at ${clock(data.report.at)}`:"No launcher report"}>
      <div className="table-wrap"><table className="tbl"><thead><tr><th>App</th><th>Port</th><th>Uptime</th><th>Started by</th><th className="number">Loopback now</th><th className="number">24 h peak</th><th className="number">Answered in</th><th>Status</th></tr></thead><tbody>
        {data.servers.map(s=><tr key={s.id}><td>{s.name}</td><td>{s.port}</td><td>{duration(s.uptime)}</td><td>{s.startedBy??"—"}</td><td className="number">{s.loopback==null?"—":num(s.loopback)}</td>
          <td className="number" title={s.peakAt?`at ${stamp(s.peakAt)}`:undefined}>{s.peak==null?"—":num(s.peak)}</td><td className="number">{s.responseMs==null?"—":`${s.responseMs} ms`}</td><State level={s.level} text={s.status} note={s.note}/></tr>)}
        {data.network&&<tr><td>This Mac</td><td>—</td><td>—</td><td>—</td><td className="number" colSpan={3}>{num(data.network.ephemeral.used)} of {num(data.network.ephemeral.size)} ports · {num(data.network.closeWait)} CLOSE_WAIT · {num(data.network.timeWait)} TIME_WAIT</td>
          <State level={data.network.level} text={data.network.level==="ok"?"OK":data.network.level==="warn"?"High":"Critical"} note={data.network.note}/></tr>}
      </tbody></table></div>
      {data.history.length>1&&<div className="box-body"><ChartKey lines={LINES}/><HistoryChart data={data}/></div>}
      <p className="box-foot">Loopback: connections between two 127.0.0.1 addresses held by each app&apos;s worker runtime (workerd), counted every 15 seconds; the chart shows each minute&apos;s peak. A warning from {num(LIMITS.loopback.warn)}, a problem from {num(LIMITS.loopback.bad)}: the Mac has {num(data.network?.ephemeral.size??16384)} ephemeral ports, and on November 1 a flood of 17,000 broke every local fetch. CLOSE_WAIT warns from {LIMITS.closeWait.warn}, ports in use from {Math.round(LIMITS.ephemeral.warn*100)}%.</p>
    </Box>
    <Box title="Data sources" note="Last success, last error and age">
      <div className="box-body">{data.sources.map(g=><SourceTable key={g.id} group={g} now={now}/>)}</div>
    </Box>
    <Box title="Scheduled jobs" note="LaunchAgents on this Mac">
      {data.jobs.length?<div className="table-wrap"><table className="tbl health-table"><thead><tr><th>Job</th><th>Last run</th><th>Last success</th><th>Status</th></tr></thead><tbody>
        {data.jobs.map(j=><tr key={j.id}><td>{j.name}<div className="small-text muted">{j.cadence} · {j.label}</div></td><td>{j.lastRunAt?`${stamp(j.lastRunAt)} (${ago(j.lastRunAt,now)})`:"—"}</td><td>{j.lastOkAt?stamp(j.lastOkAt):"—"}</td><State level={j.level} text={j.status} note={j.note}/></tr>)}
      </tbody></table></div>:<p className="box-body muted">{data.report.note}</p>}
    </Box>
    <Box title="Storage" note="Each local database (D1), and the disk they're on">
      <div className="table-wrap"><table className="tbl health-table"><thead><tr><th>Database</th><th className="number">Size</th><th className="number">Rows</th><th>Largest row</th><th>Most space</th><th>Status</th></tr></thead><tbody>
        {data.storage.map(s=><tr key={s.id}><td>{s.name}</td><td className="number">{bytes(s.bytes)}</td><td className="number">{num(s.rows)}</td><td>{s.largest?`${s.largest.key} (${bytes(s.largest.bytes)})`:"—"}</td>
          <td className="muted">{s.families.map(f=>`${f.family} ${bytes(f.bytes)}`).join(" · ")}</td><State level={s.level} text={s.level==="ok"?"OK":s.level==="warn"?"Row near limit":"Row at limit"} note={s.note}/></tr>)}
        {data.disk&&<tr><td>Disk</td><td className="number">{bytes(data.disk.free)} free</td><td className="number">—</td><td>of {bytes(data.disk.total)}</td><td className="muted">{Math.round((1-data.disk.free/data.disk.total)*100)}% used</td>
          <State level={data.disk.level} text={data.disk.level==="ok"?"OK":data.disk.level==="warn"?"Low":"Nearly full"} note={data.disk.note}/></tr>}
      </tbody></table></div>
      <p className="box-foot">D1 refuses a row over 2 MB, so a row warns from {bytes(LIMITS.row.warn)}. Disk space warns below {bytes(LIMITS.disk.warn)} free.</p>
    </Box>
    <Box title="Backups" note={data.policy?`Nightly from 2:30 AM; the newest ${data.policy.daily} days and ${data.policy.weekly} weeks are kept`:"Nightly"}>
      {data.backups.length?<div className="table-wrap"><table className="tbl"><thead><tr><th>App</th><th>Latest</th><th>Age</th><th className="number">Kept</th><th className="number">Latest size</th><th className="number">All</th><th>Folder</th><th>Status</th></tr></thead><tbody>
        {data.backups.map(b=><tr key={b.id}><td>{b.name}</td><td className="day">{b.latest??"—"}</td><td>{ago(b.latestAt,now)}</td><td className="number">{b.count}</td><td className="number">{bytes(b.latestBytes)}</td><td className="number">{bytes(b.bytes)}</td>
          <td className="name" title={b.dir}>{b.dir.split("/").slice(-2).join("/")}</td><State level={b.level} text={b.status} note={b.note}/></tr>)}
      </tbody></table></div>:<p className="box-body muted">{data.report.note}</p>}
      <p className="box-foot">The AI Pulse launcher takes them. Each is every row of the app&apos;s database (database.json.gz), plus Portfolio Lab&apos;s workspace in its Export backup format (workspace.json). They hold your holdings: the folders are git-ignored. Back up now: npm run backup. Restore: stop the app, then npm run backup -- restore lab 2026-11-01 (or pulse).</p>
    </Box>
  </>;
}

function SourceTable({group,now}:{group:SourceGroup;now:number}){
  return <><h3>{group.name}</h3>
    {group.error?<div className="alert" role="alert"><span>{group.error}</span></div>
    :<div className="table-wrap"><table className="tbl health-table"><thead><tr><th>Source</th><th>Last success</th><th>Latest data</th><th>Last error</th><th>Status</th></tr></thead><tbody>
      {group.rows.map(r=><tr key={r.id}><td>{r.name}<div className="small-text muted">{r.cadence}</div></td><td>{r.okAt?`${stamp(r.okAt)} (${ago(r.okAt,now)})`:"never"}</td><td className="day">{r.latest??"—"}</td>
        <td className="health-error" title={r.error??undefined}>{r.errorAt?<>{stamp(r.errorAt)}<div className="small-text muted">{r.error}</div></>:"—"}</td><State level={r.level} text={r.status} note={r.level==="ok"||r.level==="idle"?r.note:null}/></tr>)}
    </tbody></table></div>}</>;
}

function HistoryChart({data}:{data:HealthView}){
  return <div style={{height:200}} className="chart-frame"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.history} margin={{top:6,right:8,left:0,bottom:0}}>
    <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
    <XAxis dataKey="at" minTickGap={60} tickFormatter={v=>clock(String(v))} {...axis}/>
    <YAxis width={48} domain={[0,(max:number)=>Math.max(max,LIMITS.loopback.warn*1.1)]} tickFormatter={v=>num(Number(v))} {...axis}/>
    <Tooltip formatter={(v,name)=>[num(Number(v)),LINES.find(l=>l.key===name)?.name??String(name)]} labelFormatter={v=>stamp(String(v))} {...tip}/>
    <ReferenceLine y={LIMITS.loopback.warn} stroke="var(--warn)" strokeDasharray="4 3" label={{value:"warning",position:"insideTopRight",fontSize:10,fill:"var(--warn)"}}/>
    {LINES.map(l=><Line key={l.key} dataKey={l.key} name={l.key} stroke={l.color} strokeWidth={1.6} dot={false} isAnimationActive={false}/>)}
  </LineChart></ResponsiveContainer></div>;
}
