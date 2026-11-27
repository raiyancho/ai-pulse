import { RETRY_MS, lastRelease } from "./schedule";
import { ETFS, SOURCES, yahooSeriesId } from "./sources";
import type { Series, SourceStatus } from "./series";

// The Markets tab's ETFs in three layers, each with what it tells you: (A) market leadership and breadth, (B) the eleven S&P
// 500 sectors (GICS), (C) industries and themes. note and detail are the user's own descriptions; for the sectors, note is
// the sector and detail its typical important exposures, for the themes the exposure and when it is especially useful.
export type MarketEtf={symbol:string;name:string;note:string;detail?:string};
export type LayerId="A"|"B"|"C";
export type Layer={id:LayerId;title:string;short:string;column:string;etfs:MarketEtf[]};
export const LAYERS:Layer[]=[
  {id:"A",title:"Market leadership and breadth",short:"Leadership",column:"What it tells you",etfs:[
    {symbol:"SPY",name:"SPDR S&P 500 ETF Trust",note:"Overall market return"},
    {symbol:"QQQ",name:"Invesco QQQ Trust",note:"Nasdaq megacap and growth-stock leadership"},
    {symbol:"RSP",name:"Invesco S&P 500 Equal Weight ETF",note:"How the average S&P 500 constituent is performing (equal weight; SPY vs RSP shows when a rally is concentrated in the biggest names)"},
    {symbol:"IWM",name:"iShares Russell 2000 ETF",note:"Small-cap participation and domestic risk appetite"},
    {symbol:"IVW",name:"iShares S&P 500 Growth ETF",note:"S&P 500 growth vs value leadership (growth)"},
    {symbol:"IVE",name:"iShares S&P 500 Value ETF",note:"S&P 500 growth vs value leadership (value)"},
    {symbol:"MTUM",name:"iShares MSCI USA Momentum Factor ETF",note:"Whether momentum stocks are outperforming"},
  ]},
  {id:"B",title:"S&P 500 sectors",short:"Sectors",column:"Sector · typical important exposures",etfs:[
    {symbol:"XLK",name:"Technology Select Sector SPDR Fund",note:"Technology",detail:"NVDA, MSFT, semis, software"},
    {symbol:"XLC",name:"Communication Services Select Sector SPDR Fund",note:"Communication services",detail:"GOOGL, META, telecom, media"},
    {symbol:"XLY",name:"Consumer Discretionary Select Sector SPDR Fund",note:"Consumer discretionary",detail:"AMZN, TSLA, retail"},
    {symbol:"XLF",name:"Financial Select Sector SPDR Fund",note:"Financials",detail:"Banks, insurers, capital markets"},
    {symbol:"XLI",name:"Industrial Select Sector SPDR Fund",note:"Industrials",detail:"Aerospace, machinery, electrical infrastructure"},
    {symbol:"XLV",name:"Health Care Select Sector SPDR Fund",note:"Health care",detail:"Pharma, medtech, providers"},
    {symbol:"XLE",name:"Energy Select Sector SPDR Fund",note:"Energy",detail:"Oil, gas, energy services"},
    {symbol:"XLU",name:"Utilities Select Sector SPDR Fund",note:"Utilities",detail:"Power generation and regulated utilities"},
    {symbol:"XLP",name:"Consumer Staples Select Sector SPDR Fund",note:"Consumer staples",detail:"Food, household products, defensive retail"},
    {symbol:"XLB",name:"Materials Select Sector SPDR Fund",note:"Materials",detail:"Chemicals, metals, packaging"},
    {symbol:"XLRE",name:"Real Estate Select Sector SPDR Fund",note:"Real estate",detail:"REITs, data centers, property"},
  ]},
  {id:"C",title:"Industry and thematic",short:"Industry & thematic",column:"Exposure · when it is especially useful",etfs:[
    {symbol:"FAI",name:"First Trust Bloomberg Artificial Intelligence ETF",note:"Broad AI ecosystem",detail:"AI sentiment and cross-industry re-rating"},
    {symbol:"SMH",name:"VanEck Semiconductor ETF",note:"Semiconductor leaders",detail:"Compute demand and chip sentiment"},
    {symbol:"XSD",name:"SPDR S&P Semiconductor ETF",note:"Equal-weighted semiconductors",detail:"Semiconductor breadth"},
    {symbol:"IGV",name:"iShares Expanded Tech-Software Sector ETF",note:"Major software businesses",detail:"Software spending, AI disruption, SaaS valuations"},
    {symbol:"XSW",name:"SPDR S&P Software & Services ETF",note:"Equal-weighted software and services",detail:"Breadth across software"},
    {symbol:"GRID",name:"First Trust NASDAQ Clean Edge Smart Grid Infrastructure Index Fund",note:"Electrical grid infrastructure",detail:"Power infrastructure and electrification"},
    {symbol:"DTCR",name:"Global X Data Center & Digital Infrastructure ETF",note:"Data center and digital infrastructure",detail:"Data center REITs and related infrastructure"},
    {symbol:"KRE",name:"SPDR S&P Regional Banking ETF",note:"Regional banks",detail:"Credit and banking stress"},
    {symbol:"XBI",name:"SPDR S&P Biotech ETF",note:"Biotech",detail:"Drug-development risk appetite"},
    {symbol:"XHB",name:"SPDR S&P Homebuilders ETF",note:"Homebuilding",detail:"Housing and rate sensitivity"},
    {symbol:"XRT",name:"SPDR S&P Retail ETF",note:"Retail",detail:"Consumer spending and retail earnings"},
  ]},
];
// Every symbol the Yahoo source fetches: the AI chart's four (lib/sources.ts) and the three layers, once each.
export const MARKET_SYMBOLS=[...new Set([...ETFS.map(e=>e.symbol),...LAYERS.flatMap(l=>l.etfs.map(e=>e.symbol))])];
export const fundName=(symbol:string)=>LAYERS.flatMap(l=>l.etfs).find(e=>e.symbol===symbol)?.name??ETFS.find(e=>e.symbol===symbol)?.name??symbol;

// Key spreads: a (the fund that leads when the line rises) against b.
export type Spread={a:string;b:string;note:string};
export const SPREADS:Spread[]=[
  {a:"RSP",b:"SPY",note:"Breadth vs concentration: falling when the biggest names carry the index"},
  {a:"IVW",b:"IVE",note:"Growth vs value"},
  {a:"IWM",b:"SPY",note:"Small caps vs the market"},
  {a:"MTUM",b:"SPY",note:"Momentum vs the market"},
  {a:"QQQ",b:"SPY",note:"Nasdaq megacap growth vs the market"},
  {a:"XSD",b:"SMH",note:"Semis breadth: equal weight vs the leaders"},
  {a:"XSW",b:"IGV",note:"Software breadth: equal weight vs the majors"},
];
export const spreadKey=(s:Spread)=>`${s.a}/${s.b}`;

// A list of symbols whose daily closes one Yahoo source keeps: the Markets ETFs here, the supply-chain stocks in lib/chain.ts.
export type PriceList={source:"yahoo"|"chain";symbols:string[];id:(symbol:string)=>string};
export const ETF_PRICES:PriceList={source:"yahoo",symbols:MARKET_SYMBOLS,id:yahooSeriesId};
// The symbols a refresh fetches: those never stored or stored before the latest close (every one, when forced).
export function symbolsToFetch(stored:Record<string,Series>,now:Date,force=false,list=ETF_PRICES){
  const release=lastRelease(SOURCES[list.source].schedule,now).getTime();
  return list.symbols.filter(s=>{const x=stored[list.id(s)];return force||!x||Date.parse(x.fetchedAt)<release;});
}
// Symbols on the list with no stored prices yet (added since the last refresh).
export const unfetchedSymbols=(series:Record<string,Series>,list=ETF_PRICES)=>list.symbols.filter(s=>!series[list.id(s)]);
// A Yahoo source is also due when a symbol has no stored prices, so a newly added ETF or stock is fetched once on the next
// page load rather than after the next close; one Yahoo does not have is asked for again at most hourly.
export function backfillDue(status:Pick<SourceStatus,"attemptedAt">|null|undefined,series:Record<string,Series>,now:Date,list=ETF_PRICES){
  if(!unfetchedSymbols(series,list).length)return false;
  return !status?.attemptedAt||now.getTime()-Date.parse(status.attemptedAt)>=RETRY_MS;
}
