import { lastRelease, newYorkTime, type Schedule } from "./schedule";

// Earnings dates for the capex watch, New York time. Release and call times are each company's usual; the dates were checked
// against the Item 2.02 8-Ks on EDGAR (filed at the release) or the company's call announcement. An unconfirmed date is shown
// but opens no polling window: add the date here when the company announces it.
export type EarningsEvent={ticker:string;date:string;release:string;call:string;quarter:string;confirmed:boolean;source:string};
export const EARNINGS:EarningsEvent[]=[
  // Earlier reports this year, for backfill (the 8-K dates on EDGAR; each fiscal year's guidance starts on one of these).
  {ticker:"MSFT",date:"2026-01-28",release:"16:00",call:"17:30",quarter:"FY26 Q2",confirmed:true,source:"8-K filed Jan 28, 4:04 PM ET"},
  {ticker:"META",date:"2026-01-28",release:"16:00",call:"17:00",quarter:"Q4 2025",confirmed:true,source:"8-K filed Jan 28, 4:04 PM ET"},
  {ticker:"GOOGL",date:"2026-02-04",release:"16:00",call:"16:30",quarter:"Q4 2025",confirmed:true,source:"8-K filed Feb 4, 4:01 PM ET"},
  {ticker:"AMZN",date:"2026-02-05",release:"16:00",call:"17:00",quarter:"Q4 2025",confirmed:true,source:"8-K filed Feb 5, 4:25 PM ET"},
  {ticker:"ORCL",date:"2026-03-10",release:"16:00",call:"17:00",quarter:"FY26 Q3",confirmed:true,source:"8-K filed Mar 10, 4:12 PM ET"},
  {ticker:"GOOGL",date:"2026-04-29",release:"16:00",call:"16:30",quarter:"Q1 2026",confirmed:true,source:"8-K filed Apr 29, 4:01 PM ET"},
  {ticker:"MSFT",date:"2026-04-29",release:"16:00",call:"17:30",quarter:"FY26 Q3",confirmed:true,source:"8-K filed Apr 29, 4:03 PM ET"},
  {ticker:"META",date:"2026-04-29",release:"16:00",call:"17:00",quarter:"Q1 2026",confirmed:true,source:"8-K filed Apr 29, 4:05 PM ET"},
  {ticker:"AMZN",date:"2026-04-29",release:"16:00",call:"17:00",quarter:"Q1 2026",confirmed:true,source:"8-K filed Apr 29, 4:18 PM ET"},
  {ticker:"ORCL",date:"2026-06-10",release:"16:00",call:"17:00",quarter:"FY26 Q4",confirmed:true,source:"8-K filed Jun 10, 4:13 PM ET"},
  {ticker:"GOOGL",date:"2026-07-22",release:"16:00",call:"16:30",quarter:"Q2 2026",confirmed:true,source:"8-K filed Jul 22, 4:01 PM ET"},
  {ticker:"MSFT",date:"2026-07-29",release:"16:00",call:"17:30",quarter:"FY26 Q4",confirmed:true,source:"8-K filed Jul 29, 4:04 PM ET"},
  {ticker:"META",date:"2026-07-29",release:"16:00",call:"17:00",quarter:"Q2 2026",confirmed:true,source:"8-K filed Jul 29, 4:03 PM ET"},
  {ticker:"AMZN",date:"2026-07-30",release:"16:00",call:"17:00",quarter:"Q2 2026",confirmed:true,source:"8-K filed Jul 30, 4:06 PM ET"},
  {ticker:"ORCL",date:"2026-09-10",release:"16:00",call:"17:00",quarter:"FY27 Q1",confirmed:true,source:"8-K filed Sep 10, 4:16 PM ET"},
  {ticker:"META",date:"2026-10-21",release:"16:00",call:"17:00",quarter:"Q3 2026",confirmed:true,source:"8-K filed Oct 21, 4:03 PM ET"},
  {ticker:"GOOGL",date:"2026-10-28",release:"16:00",call:"16:30",quarter:"Q3 2026",confirmed:true,source:"8-K filed Oct 28, 4:01 PM ET"},
  {ticker:"MSFT",date:"2026-10-28",release:"16:00",call:"17:30",quarter:"FY27 Q1",confirmed:true,source:"8-K filed Oct 28, 4:04 PM ET"},
  {ticker:"AMZN",date:"2026-10-29",release:"16:00",call:"17:00",quarter:"Q3 2026",confirmed:true,source:"Call announced for Oct 29, 5:00 PM ET"},
  {ticker:"ORCL",date:"2026-12-09",release:"16:00",call:"17:00",quarter:"FY27 Q2",confirmed:false,source:"Not yet announced; last December report was Dec 10, 2025"},
];
// Guidance comes on the call, often in Q&A, and headlines carry it within about 40 minutes: a window runs from the release
// to 2½ hours after the call starts, and is polled every 5 minutes.
export const WINDOW_AFTER_CALL_MS=150*60_000,POLL_MS=5*60_000;
// Outside windows, one light scan each weekday evening catches guidance given at conferences.
export const DAILY_SCAN:Schedule={time:"17:00",days:[1,2,3,4,5]};

const at=(date:string,time:string)=>{const [h,m]=time.split(":").map(Number);return newYorkTime(Number(date.slice(0,4)),Number(date.slice(5,7)),Number(date.slice(8,10)),h,m);};
export function windowOf(e:EarningsEvent){return {start:at(e.date,e.release),end:new Date(at(e.date,e.call).getTime()+WINDOW_AFTER_CALL_MS)};}
// Confirmed events whose window is open now.
export function openWindows(now:Date,events=EARNINGS){return events.filter(e=>{if(!e.confirmed)return false;const w=windowOf(e);return w.start<=now&&now<w.end;});}
// A company's latest event whose window has started, and its next one still to come (confirmed or not).
export function lastEvent(ticker:string,now:Date,events=EARNINGS){return events.filter(e=>e.ticker===ticker&&windowOf(e).start<=now).sort((a,b)=>b.date.localeCompare(a.date))[0]??null;}
export function nextEvent(ticker:string,now:Date,events=EARNINGS){return events.filter(e=>e.ticker===ticker&&windowOf(e).end>now).sort((a,b)=>a.date.localeCompare(b.date))[0]??null;}

// When the watch last asked Google News about each company, and when the daily scan last ran.
export type ScanState={lastScan:Record<string,string>;lastDaily:string|null;backfilled?:Record<string,string>};

// Once a report's window has closed (or for a report from before the watch started), its call is searched again over a few
// days around it: flashes that dropped out of the live feed, and guidance given before the watch was running, still count.
// Every report back to the start of each company's current fiscal year is covered (Oracle gave its FY27 figure in June,
// Alphabet and Amazon their 2026 figures in February), at most a few per scan, newest first.
export const BACKFILL_DAYS=300,BACKFILLS_PER_SCAN=4;
export type Backfill={key:string;ticker:string;after:string;before:string};
const shift=(day:string,days:number)=>new Date(Date.parse(day+"T12:00:00Z")+days*86400_000).toISOString().slice(0,10);
export function dueBackfills(state:ScanState,now:Date,tickers:string[],events=EARNINGS,limit=BACKFILLS_PER_SCAN):Backfill[]{
  return events.filter(e=>{
    const w=windowOf(e);
    return e.confirmed&&tickers.includes(e.ticker)&&!state.backfilled?.[`${e.ticker}@${e.date}`]&&w.end<=now&&now.getTime()-w.start.getTime()<=BACKFILL_DAYS*86400_000;
  }).sort((a,b)=>b.date.localeCompare(a.date)||tickers.indexOf(a.ticker)-tickers.indexOf(b.ticker)).slice(0,limit)
    .map(e=>({key:`${e.ticker}@${e.date}`,ticker:e.ticker,after:shift(e.date,-1),before:shift(e.date,3)}));
}
// The companies to scan now: those in an open window not asked in the last 5 minutes, and every company once a weekday
// evening (daily).
export function dueScan(state:ScanState,now:Date,tickers:string[],events=EARNINGS):{tickers:string[];daily:boolean}{
  const windowed=openWindows(now,events).map(e=>e.ticker).filter(t=>{const last=state.lastScan[t];return !last||now.getTime()-Date.parse(last)>=POLL_MS-5_000;});
  const daily=!state.lastDaily||Date.parse(state.lastDaily)<lastRelease(DAILY_SCAN,now).getTime();
  return {tickers:daily?[...tickers]:[...new Set(windowed)],daily};
}
