import type { Schedule } from "./schedule";
import type { SourceId } from "./series";

// What AI Pulse tracks and when each source publishes. Shared by the refresh routine (server) and the pages.
const WEEKDAYS=[1,2,3,4,5];
export type SourceInfo={name:string;short:string;schedule:Schedule;cadence:string;url:string};
export const SOURCES:Record<SourceId,SourceInfo>={
  // BLS posts the Employment Situation at 8:30 ET (usually the first Friday) and updates its API at the same moment; JOLTS
  // (10:00 ET) and the rest land on other weekdays, so BLS is checked once each weekday after 9:00.
  bls:{name:"BLS · payrolls, JOLTS, CPS, prices",short:"BLS",schedule:{time:"09:00",days:WEEKDAYS},cadence:"Monthly (payrolls: first Friday, 8:30 ET)",url:"https://www.bls.gov/developers/"},
  // Hiring Lab pushes the week's data to GitHub once a week, most often on a Tuesday between 10:00 and 15:30 ET.
  indeed:{name:"Indeed Hiring Lab job postings",short:"Indeed",schedule:{time:"16:00",days:WEEKDAYS},cadence:"Weekly (daily data, 7-day average)",url:"https://github.com/hiring-lab/job_postings_tracker"},
  // 10-Qs and 10-Ks reach EDGAR's XBRL API within minutes of filing; the hyperscalers file after the close on or soon after
  // their earnings day.
  sec:{name:"SEC EDGAR XBRL company facts",short:"SEC",schedule:{time:"18:00",days:WEEKDAYS},cadence:"Quarterly (10-Q/10-K, after earnings)",url:"https://www.sec.gov/search-filings/edgar-application-programming-interfaces"},
  yahoo:{name:"Yahoo Finance · AI and market ETFs",short:"ETFs",schedule:{time:"16:30",days:WEEKDAYS},cadence:"Daily (after the 4:00 ET close)",url:"https://finance.yahoo.com/"},
  // Taiwan's listed companies file the month's revenue by the 10th of the next, during the Taipei day (overnight in New York),
  // so MOPS is checked each weekday morning; once every tracked company has filed the month, no request is made until the
  // next month is due.
  twse:{name:"MOPS · Taiwan monthly revenue",short:"MOPS",schedule:{time:"07:00",days:WEEKDAYS},cadence:"Monthly (filed by the 10th of the next month)",url:"https://mopsov.twse.com.tw/"},
  // SIA releases WSTS's world chip sales for a month about five weeks after it ends, early in the month, at 8:00 or 17:00 ET;
  // once that month is stored, no request is made until the next release is due.
  sia:{name:"SIA · global semiconductor sales",short:"SIA",schedule:{time:"17:30",days:WEEKDAYS},cadence:"Monthly (early in the month, for the month two before)",url:"https://www.semiconductors.org/news-events/latest-news/"},
  // The supply-chain map's stocks (lib/chain.ts), on exchanges from Tokyo to New York: after the US close every one has closed.
  chain:{name:"Yahoo Finance · supply-chain stocks",short:"Stocks",schedule:{time:"16:30",days:WEEKDAYS},cadence:"Daily (after the 4:00 ET close)",url:"https://finance.yahoo.com/"},
  // The big clouds' revenue and backlog from the same filings as capex, read from each filing's XBRL instance (lib/cloud.ts).
  cloud:{name:"SEC EDGAR · cloud revenue and backlog",short:"Cloud",schedule:{time:"18:15",days:WEEKDAYS},cadence:"Quarterly (10-Q/10-K, after earnings)",url:"https://www.sec.gov/search-filings/edgar-application-programming-interfaces"},
  // Cloudflare Radar updates continuously; a day's read covers the last 52 weeks (needs CLOUDFLARE_API_TOKEN).
  radar:{name:"Cloudflare Radar · AI crawlers and services",short:"Radar",schedule:{time:"09:00",days:[0,1,2,3,4,5,6]},cadence:"Daily (weekly points)",url:"https://radar.cloudflare.com/ai-insights"},
  // OpenRouter's rankings count tokens continuously; the week in progress fills in day by day, so it is read once a day.
  // The Census Bureau posts BTOS every other Thursday; the workbooks are fetched with their content tags, so the weekdays
  // in between cost a 304 each.
  census:{name:"Census Bureau · business AI use (BTOS)",short:"Census",schedule:{time:"11:00",days:WEEKDAYS},cadence:"Every two weeks (Thursdays)",url:"https://www.census.gov/hfp/btos/data"},
  // Ramp updates its AI Index once a month; the page has no content tag, so it is read once each weekday.
  ramp:{name:"Ramp AI Index · business AI spend",short:"Ramp",schedule:{time:"10:00",days:WEEKDAYS},cadence:"Monthly",url:"https://ramp.com/data/ai-index"},
  // Epoch AI's hardware, model, chip-sales, data-center and ECI files change whenever Epoch edits a record; their content tags
  // make an unchanged day a handful of 304s (lib/scaling.ts). OpenRouter's prices ride along; the Trends page is read weekly.
  scaling:{name:"Epoch AI · scaling trends, with OpenRouter prices",short:"Scaling",schedule:{time:"07:30",days:WEEKDAYS},cadence:"As Epoch updates its databases (checked each weekday)",url:"https://epoch.ai/trends"},
  // EIA posts Form 860M late in the month for the month two before (September's on October 23, 2026); the check asks for the
  // next month's workbook and otherwise sends the stored one's content tag, so most days cost two small requests (lib/power/eia.ts).
  eia:{name:"EIA Form 860M · planned and retired generators",short:"EIA",schedule:{time:"10:00",days:WEEKDAYS},cadence:"Monthly (late in the month, for the month two before)",url:"https://www.eia.gov/electricity/data/eia860m/"},
  // The ISOs' generation interconnection queues (lib/power/queues.ts): MISO's and SPP's files change daily, CAISO's and
  // NYISO's every few weeks, ERCOT's GIS report early each month.
  queues:{name:"ISO interconnection queues · ERCOT, MISO, SPP, CAISO, NYISO",short:"Queues",schedule:{time:"12:00",days:WEEKDAYS},cadence:"Daily to monthly, by ISO (checked each weekday)",url:"https://www.misoenergy.org/planning/resource-utilization/GI_Queue/gi-interactive-queue/"},
  openrouter:{name:"OpenRouter · token volumes",short:"OpenRouter",schedule:{time:"08:00",days:[0,1,2,3,4,5,6]},cadence:"Daily (weekly totals; the current week fills in)",url:"https://openrouter.ai/rankings"},
  // Apple's App Store chart changes through the day; Tranco publishes the day's list at 17:00 ET (lib/charts.ts). Read every day
  // after that, so the App Store ranks are one a day and Tranco's newest list is in.
  charts:{name:"App Store chart and Tranco web ranking",short:"Rankings",schedule:{time:"18:30",days:[0,1,2,3,4,5,6]},cadence:"Daily (Apple's chart as read; Tranco's list at 17:00 ET)",url:"https://tranco-list.eu/"},
};

// Payroll employment (BLS Current Employment Statistics, seasonally adjusted, thousands of jobs) by BLS series ID; fred: the
// same series' name on FRED, where it differs. The
// supersectors add up to total nonfarm. The AI-exposed industries are the finer ones where AI tools most directly do or
// support the work (software, hosting, search, consulting, accounting, legal, call centres, temps, insurance and lending back offices);
// parent names the supersector each sits in. The sub-sectors are the parts each supersector is made of (BREAKDOWN), so they
// add up to it; government is split by level and into education and the rest.
export type IndustryGroup="total"|"supersector"|"ai"|"sub"|"combined";
// within: what the Within column says for a row with no parent (a combined line).
export type Industry={id:string;fred?:string;title:string;short:string;group:IndustryGroup;parent?:string;within?:string};
export const INDUSTRIES:Industry[]=[
  {id:"CES0000000001",fred:"PAYEMS",title:"Total nonfarm",short:"Total nonfarm",group:"total"},
  {id:"CES0500000001",fred:"USPRIV",title:"Total private",short:"Total private",group:"total"},
  {id:"CES1000000001",fred:"USMINE",title:"Mining and logging",short:"Mining",group:"supersector"},
  {id:"CES2000000001",fred:"USCONS",title:"Construction",short:"Construction",group:"supersector"},
  {id:"CES3000000001",fred:"MANEMP",title:"Manufacturing",short:"Manufacturing",group:"supersector"},
  {id:"CES4000000001",fred:"USTPU",title:"Trade, transportation, and utilities",short:"Trade & transport",group:"supersector"},
  {id:"CES5000000001",fred:"USINFO",title:"Information",short:"Information",group:"supersector"},
  {id:"CES5500000001",fred:"USFIRE",title:"Financial activities",short:"Financial",group:"supersector"},
  {id:"CES6000000001",fred:"USPBS",title:"Professional and business services",short:"Prof. & business",group:"supersector"},
  {id:"CES6500000001",fred:"USEHS",title:"Education and health services",short:"Education & health",group:"supersector"},
  {id:"CES7000000001",fred:"USLAH",title:"Leisure and hospitality",short:"Leisure & hospitality",group:"supersector"},
  {id:"CES8000000001",fred:"USSERV",title:"Other services",short:"Other services",group:"supersector"},
  {id:"CES9000000001",fred:"USGOVT",title:"Government",short:"Government",group:"supersector"},
  {id:"CES6054150001",title:"Computer systems design and related services",short:"Computer systems design",group:"ai",parent:"CES6000000001"},
  {id:"CES5051800001",title:"Computing infrastructure, data processing, web hosting",short:"Data processing & hosting",group:"ai",parent:"CES5000000001"},
  {id:"CES5051320001",title:"Software publishers",short:"Software publishers",group:"ai",parent:"CES5000000001"},
  {id:"CES5051900001",title:"Web search portals and other information services",short:"Web search & info services",group:"ai",parent:"CES5000000001"},
  {id:"CES6054000001",title:"Professional, scientific, and technical services",short:"Prof., scientific & technical",group:"ai",parent:"CES6000000001"},
  {id:"CES6054160001",title:"Management, scientific, and technical consulting",short:"Consulting",group:"ai",parent:"CES6000000001"},
  {id:"CES6054120001",title:"Accounting, tax preparation, bookkeeping, payroll",short:"Accounting & payroll",group:"ai",parent:"CES6000000001"},
  {id:"CES6054110001",title:"Legal services",short:"Legal services",group:"ai",parent:"CES6000000001"},
  {id:"CES6056140001",title:"Business support services (incl. call centers)",short:"Business support",group:"ai",parent:"CES6000000001"},
  {id:"CES6056132001",fred:"TEMPHELPS",title:"Temporary help services",short:"Temporary help",group:"ai",parent:"CES6000000001"},
  {id:"CES5552400001",title:"Insurance carriers and related activities",short:"Insurance",group:"ai",parent:"CES5500000001"},
  {id:"CES5552200001",title:"Credit intermediation and related activities",short:"Credit intermediation",group:"ai",parent:"CES5500000001"},
  {id:"CES1011330001",title:"Logging",short:"Logging",group:"sub",parent:"CES1000000001"},
  {id:"CES1021100001",title:"Oil and gas extraction",short:"Oil & gas extraction",group:"sub",parent:"CES1000000001"},
  {id:"CES1021200001",title:"Mining, except oil and gas",short:"Mining, ex. oil & gas",group:"sub",parent:"CES1000000001"},
  {id:"CES1021300001",title:"Support activities for mining",short:"Mining support",group:"sub",parent:"CES1000000001"},
  {id:"CES2023600001",title:"Construction of buildings",short:"Building construction",group:"sub",parent:"CES2000000001"},
  {id:"CES2023700001",title:"Heavy and civil engineering construction",short:"Heavy & civil engineering",group:"sub",parent:"CES2000000001"},
  {id:"CES2023800001",title:"Specialty trade contractors",short:"Specialty trades",group:"sub",parent:"CES2000000001"},
  {id:"CES3100000001",fred:"DMANEMP",title:"Durable goods manufacturing",short:"Durable goods",group:"sub",parent:"CES3000000001"},
  {id:"CES3200000001",fred:"NDMANEMP",title:"Nondurable goods manufacturing",short:"Nondurable goods",group:"sub",parent:"CES3000000001"},
  {id:"CES4142000001",fred:"USWTRADE",title:"Wholesale trade",short:"Wholesale trade",group:"sub",parent:"CES4000000001"},
  {id:"CES4200000001",fred:"USTRADE",title:"Retail trade",short:"Retail trade",group:"sub",parent:"CES4000000001"},
  {id:"CES4300000001",title:"Transportation and warehousing",short:"Transportation & warehousing",group:"sub",parent:"CES4000000001"},
  {id:"CES4422000001",title:"Utilities",short:"Utilities",group:"sub",parent:"CES4000000001"},
  {id:"CES5051200001",title:"Motion picture and sound recording industries",short:"Film & sound recording",group:"sub",parent:"CES5000000001"},
  {id:"CES5051300001",title:"Publishing industries (incl. software publishers)",short:"Publishing",group:"sub",parent:"CES5000000001"},
  {id:"CES5051600001",title:"Broadcasting and content providers",short:"Broadcasting & content",group:"sub",parent:"CES5000000001"},
  {id:"CES5051700001",title:"Telecommunications",short:"Telecommunications",group:"sub",parent:"CES5000000001"},
  {id:"CES5552000001",title:"Finance and insurance",short:"Finance & insurance",group:"sub",parent:"CES5500000001"},
  {id:"CES5553000001",title:"Real estate and rental and leasing",short:"Real estate & leasing",group:"sub",parent:"CES5500000001"},
  {id:"CES6055000001",title:"Management of companies and enterprises",short:"Management of companies",group:"sub",parent:"CES6000000001"},
  {id:"CES6056000001",title:"Administrative and support and waste management",short:"Admin., support & waste",group:"sub",parent:"CES6000000001"},
  {id:"CES6561000001",title:"Private educational services",short:"Private education",group:"sub",parent:"CES6500000001"},
  {id:"CES6562000101",title:"Health care",short:"Health care",group:"sub",parent:"CES6500000001"},
  {id:"CES6562400001",title:"Social assistance",short:"Social assistance",group:"sub",parent:"CES6500000001"},
  {id:"CES7071000001",title:"Arts, entertainment, and recreation",short:"Arts & recreation",group:"sub",parent:"CES7000000001"},
  {id:"CES7072100001",title:"Accommodation",short:"Accommodation",group:"sub",parent:"CES7000000001"},
  {id:"CES7072200001",title:"Food services and drinking places",short:"Restaurants & bars",group:"sub",parent:"CES7000000001"},
  {id:"CES8081100001",title:"Repair and maintenance",short:"Repair & maintenance",group:"sub",parent:"CES8000000001"},
  {id:"CES8081200001",title:"Personal and laundry services",short:"Personal & laundry",group:"sub",parent:"CES8000000001"},
  {id:"CES8081300001",title:"Religious, grantmaking, civic, professional, and similar organizations",short:"Membership organizations",group:"sub",parent:"CES8000000001"},
  {id:"CES9091000001",title:"Federal government",short:"Federal",group:"sub",parent:"CES9000000001"},
  {id:"CES9092161101",title:"State government education",short:"State gov. education",group:"sub",parent:"CES9000000001"},
  {id:"CES9092200001",title:"State government, excluding education",short:"State gov., ex. education",group:"sub",parent:"CES9000000001"},
  {id:"CES9093161101",title:"Local government education",short:"Local gov. education",group:"sub",parent:"CES9000000001"},
  {id:"CES9093200001",title:"Local government, excluding education",short:"Local gov., ex. education",group:"sub",parent:"CES9000000001"},
];
// The parts each supersector is made of, in display order (they add up to it). Some are also AI-exposed rows.
export const BREAKDOWN:Record<string,string[]>={
  CES1000000001:["CES1011330001","CES1021100001","CES1021200001","CES1021300001"],
  CES2000000001:["CES2023600001","CES2023700001","CES2023800001"],
  CES3000000001:["CES3100000001","CES3200000001"],
  CES4000000001:["CES4142000001","CES4200000001","CES4300000001","CES4422000001"],
  CES5000000001:["CES5051200001","CES5051300001","CES5051600001","CES5051700001","CES5051800001","CES5051900001"],
  CES5500000001:["CES5552000001","CES5553000001"],
  CES6000000001:["CES6054000001","CES6055000001","CES6056000001"],
  CES6500000001:["CES6561000001","CES6562000101","CES6562400001"],
  CES7000000001:["CES7071000001","CES7072100001","CES7072200001"],
  CES8000000001:["CES8081100001","CES8081200001","CES8081300001"],
  CES9000000001:["CES9091000001","CES9092161101","CES9092200001","CES9093161101","CES9093200001"],
};
// Lines added up in this app from other series (never fetched): every education job, private and public, since BLS counts
// public schools and universities in government.
export type Combined=Industry&{parts:string[]};
export const COMBINED:Combined[]=[
  {id:"EDU_ALL",title:"Education, private and public",short:"All education",group:"combined",within:"Private + public",parts:["CES6561000001","CES9092161101","CES9093161101"]},
];
// The four industries that make up "core tech" in the headline: building, hosting and publishing software and search.
export const CORE_TECH=["CES6054150001","CES5051800001","CES5051320001","CES5051900001"];
// Other BLS series: JOLTS job openings (seasonally adjusted, thousands; FRED JTSJOL and JTS540099JOL) and the unemployment
// rate of 20–24-year-olds (CPS, seasonally adjusted), the first rung of the career ladder.
export const BLS_OTHER=[
  {id:"JTS000000000000000JOL",title:"Job openings: total nonfarm",unit:"Thousands"},
  {id:"JTS540099000000000JOL",title:"Job openings: professional and business services",unit:"Thousands"},
  {id:"LNS14000036",title:"Unemployment rate: ages 20–24",unit:"Percent"},
];
// Prices where AI's build-out shows up (lib/prices.ts, the Pulse page's AI price pressure box): consumer prices (CPI-U, US city
// average) and producer prices (PPI), not seasonally adjusted, as BLS publishes them for 12-month changes. Titles are BLS's own;
// short: the table's label; why: what ties it to AI. Twelve, so all BLS series still fit in three requests of 25.
export type PriceSeries={id:string;group:"consumer"|"producer";title:string;short:string;why:string;benchmark?:boolean};
export const BLS_PRICES:PriceSeries[]=[
  {id:"CUUR0000SA0",group:"consumer",title:"All items in U.S. city average, all urban consumers",short:"All items (headline CPI)",why:"The yardstick",benchmark:true},
  {id:"CUUR0000SA0L1E",group:"consumer",title:"All items less food and energy in U.S. city average, all urban consumers",short:"Core CPI",why:"The yardstick without food and energy",benchmark:true},
  {id:"CUUR0000SEEE02",group:"consumer",title:"Computer software and accessories in U.S. city average, all urban consumers",short:"Computer software and accessories",why:"Includes memory cards, drives and other accessories: where data centers' demand for memory reaches shoppers"},
  {id:"CUUR0000SEEE01",group:"consumer",title:"Computers, peripherals, and smart home assistants in U.S. city average, all urban consumers",short:"Computers and peripherals",why:"Laptops and desktops are built on the same memory chips"},
  {id:"CUUR0000SEEE04",group:"consumer",title:"Telephone hardware, calculators, and other consumer information items in U.S. city average, all urban consumers",short:"Phones and other information items",why:"Smartphones are in it; they use the same memory"},
  {id:"CUUR0000SERA01",group:"consumer",title:"Televisions in U.S. city average, all urban consumers",short:"Televisions",why:"Another memory-using device"},
  {id:"CUUR0000SEHF01",group:"consumer",title:"Electricity in U.S. city average, all urban consumers",short:"Electricity",why:"Data centers' load on the grid (see the Power page)"},
  {id:"PCU334112334112",group:"producer",title:"Computer storage device mfg",short:"Computer storage devices",why:"Solid-state and hard drives, which AI servers buy in bulk"},
  {id:"WPU1178",group:"producer",title:"Machinery and equipment: electronic components and accessories",short:"Electronic components",why:"Chips and parts at the factory gate"},
  {id:"PCU334413334413",group:"producer",title:"Semiconductor and related device mfg",short:"Semiconductors",why:"US-made chips and devices"},
  {id:"WPU1174",group:"producer",title:"Machinery and equipment: transformers and power regulators",short:"Transformers and power regulators",why:"Grid equipment that data centers and utilities compete for"},
  {id:"WPU102501",group:"producer",title:"Metals and metal products: aluminum mill shapes",short:"Aluminum mill shapes",why:"Used in power lines and data-center buildings; Middle East smelter outages also lifted it"},
];
export const OPENINGS="JTS000000000000000JOL",OPENINGS_PBS="JTS540099000000000JOL",YOUNG_UNEMPLOYMENT="LNS14000036",TOTAL_NONFARM="CES0000000001";
// History kept: from January 2005.
export const BLS_START_YEAR=2005;
export const blsSeriesId=(id:string)=>`bls:${id}`;

// Indeed job postings (index, Feb 1 2020 = 100, seasonally adjusted, 7-day average). All postings come from the national file;
// the occupational sectors from the sector file, Software Development first.
export const INDEED_TOTAL="indeed:total";
export const INDEED_SECTORS=["Software Development","Scientific Research & Development","Media & Communications","Marketing","Customer Service","Accounting","Banking & Finance","Insurance","Legal","Human Resources","Administrative Assistance"];
export const indeedSeriesId=(sector:string)=>`indeed:${sector.toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}`;
export const INDEED_SOFTWARE=indeedSeriesId("Software Development");

// Hyperscaler capital spending: cash paid for property and equipment each quarter, from 10-Q and 10-K filings. fyEnd: the
// month the fiscal year ends, for "FY26 Q1" labels.
export type Company={ticker:string;name:string;cik:string;fyEnd:number;color:string};
export const COMPANIES:Company[]=[
  {ticker:"MSFT",name:"Microsoft",cik:"0000789019",fyEnd:6,color:"#2a78d6"},
  {ticker:"GOOGL",name:"Alphabet",cik:"0001652044",fyEnd:12,color:"#1baf7a"},
  {ticker:"AMZN",name:"Amazon",cik:"0001018724",fyEnd:12,color:"#eb6834"},
  {ticker:"META",name:"Meta",cik:"0001326801",fyEnd:12,color:"#6250d6"},
  {ticker:"ORCL",name:"Oracle",cik:"0001341439",fyEnd:5,color:"#e34948"},
];
// The capex line is tagged PaymentsToAcquirePropertyPlantAndEquipment by most filers; Amazon's "purchases of property and
// equipment" has used PaymentsToAcquireProductiveAssets. Each company uses whichever has the latest quarter.
export const CAPEX_CONCEPTS=["PaymentsToAcquirePropertyPlantAndEquipment","PaymentsToAcquireProductiveAssets"];
export const secSeriesId=(ticker:string)=>`sec:${ticker}`;

// Where the capex goes: chip and equipment makers' quarterly revenue, from the same 10-Q and 10-K filings. Fiscal years end in
// odd months (Nvidia's in late January, Broadcom's and Applied Materials' around the end of October, Micron's around the start
// of September, Lam's and KLA's in June), so each fiscal quarter is counted in the calendar quarter holding most of it, as with
// capex. Revenue is the company's total: data-center sales are most of Nvidia's, about half of AMD's, and Broadcom's includes
// VMware software.
export type SupplierGroup="Accelerators"|"Memory"|"CPUs & foundry"|"Equipment";
export type Supplier=Company&{group:SupplierGroup;note:string};
export const SUPPLIERS:Supplier[]=[
  {ticker:"NVDA",name:"Nvidia",cik:"0001045810",fyEnd:1,color:"#2e9e5b",group:"Accelerators",note:"GPUs and AI systems, mostly data center"},
  {ticker:"AMD",name:"AMD",cik:"0000002488",fyEnd:12,color:"#e34948",group:"Accelerators",note:"Instinct GPUs and EPYC CPUs, plus PC, gaming and embedded"},
  {ticker:"AVGO",name:"Broadcom",cik:"0001730168",fyEnd:10,color:"#6250d6",group:"Accelerators",note:"Custom AI chips (Google's TPU and others) and networking, plus VMware"},
  {ticker:"MU",name:"Micron",cik:"0000723125",fyEnd:8,color:"#2a78d6",group:"Memory",note:"DRAM including HBM, and NAND"},
  {ticker:"INTC",name:"Intel",cik:"0000050863",fyEnd:12,color:"#1f4fa8",group:"CPUs & foundry",note:"Server and PC CPUs, and its foundry"},
  {ticker:"AMAT",name:"Applied Materials",cik:"0000006951",fyEnd:10,color:"#eda100",group:"Equipment",note:"Wafer fab equipment"},
  {ticker:"LRCX",name:"Lam Research",cik:"0000707549",fyEnd:6,color:"#eb6834",group:"Equipment",note:"Etch and deposition equipment"},
  {ticker:"KLAC",name:"KLA",cik:"0000319201",fyEnd:6,color:"#e87ba4",group:"Equipment",note:"Inspection and metrology equipment"},
];
export const ACCELERATORS=["NVDA","AMD","AVGO"];
// Revenue moved to RevenueFromContractWithCustomerExcludingAssessedTax with ASC 606 (2018); Nvidia still files Revenues. Both
// are read and merged, the tag with the latest quarter winning where they overlap.
export const REVENUE_CONCEPTS=["RevenueFromContractWithCustomerExcludingAssessedTax","Revenues"];
export const revenueSeriesId=(ticker:string)=>`sec:rev:${ticker}`;

// Taiwan's AI hardware chain: listed companies' monthly revenue (NT$), filed by the 10th of the next month on MOPS. Server
// makers' sales show racks shipping months before they appear in a US 10-Q. Every Taiwan company on the supply-chain map that
// files there, downstream to upstream: the same few pages a month list them all.
// foreign: registered abroad ("-KY"), so filed on MOPS's foreign-company page. otc: listed on Taipei's TPEx rather than the TWSE.
export type TaiwanCompany={code:string;name:string;role:string;color:string;foreign?:boolean;otc?:boolean};
export const TAIWAN:TaiwanCompany[]=[
  {code:"2330",name:"TSMC",role:"Foundry: leading-edge chips and CoWoS packaging",color:"#e34948"},
  {code:"2317",name:"Hon Hai (Foxconn)",role:"AI servers and racks",color:"#2a78d6"},
  {code:"2382",name:"Quanta",role:"AI servers",color:"#eb6834"},
  {code:"6669",name:"Wiwynn",role:"Hyperscaler servers",color:"#1baf7a"},
  {code:"3231",name:"Wistron",role:"AI server boards",color:"#6250d6"},
  {code:"2345",name:"Accton",role:"Data center switches",color:"#20b2aa"},
  {code:"2308",name:"Delta Electronics",role:"Power and cooling",color:"#a0522d"},
  {code:"2454",name:"MediaTek",role:"Custom AI chips, phone and connectivity chips",color:"#c2185b"},
  {code:"3661",name:"Alchip",role:"Custom AI chip design",color:"#e87ba4",foreign:true},
  {code:"3443",name:"GUC",role:"Custom chip design (TSMC affiliate)",color:"#008300"},
  {code:"3035",name:"Faraday",role:"Custom chip design (UMC affiliate)",color:"#7b8b00"},
  {code:"6533",name:"Andes",role:"RISC-V processor cores",color:"#5f9ea0"},
  {code:"2303",name:"UMC",role:"Foundry: mature processes",color:"#8e44ad"},
  {code:"6770",name:"PSMC",role:"Foundry: memory and mature logic",color:"#b8860b"},
  {code:"2408",name:"Nanya Technology",role:"DRAM",color:"#1f4e79"},
  {code:"2344",name:"Winbond",role:"Specialty DRAM and flash",color:"#d35400"},
  {code:"2337",name:"Macronix",role:"NOR and NAND flash",color:"#16a085"},
  {code:"8299",name:"Phison",role:"Flash controllers and enterprise SSDs",color:"#9b59b6",otc:true},
  {code:"3711",name:"ASE",role:"Chip packaging and test",color:"#eda100"},
  {code:"6239",name:"Powertech",role:"Memory packaging and test",color:"#795548"},
  {code:"2449",name:"KYEC",role:"Chip testing",color:"#607d8b"},
  {code:"2360",name:"Chroma ATE",role:"Test equipment",color:"#c0392b"},
  {code:"3037",name:"Unimicron",role:"ABF package substrates",color:"#ff8c69"},
  {code:"8046",name:"Nan Ya PCB",role:"ABF and BT substrates",color:"#4682b4"},
  {code:"3189",name:"Kinsus",role:"IC package substrates",color:"#9acd32"},
  {code:"4958",name:"Zhen Ding",role:"Circuit boards and substrates",color:"#db7093",foreign:true},
  {code:"6488",name:"GlobalWafers",role:"Silicon wafers",color:"#2c3e50",otc:true},
];
export const SERVER_MAKERS=["2317","2382","6669","3231"];
export const twseSeriesId=(code:string)=>`twse:${code}`;

// AI equity baskets against the market: daily closes (adjusted for splits and dividends).
export type Etf={symbol:string;name:string;color:string};
export const ETFS:Etf[]=[
  {symbol:"FAI",name:"First Trust Bloomberg Artificial Intelligence ETF",color:"var(--chart-level)"},
  {symbol:"SMH",name:"VanEck Semiconductor ETF",color:"var(--chart-alt)"},
  {symbol:"IGV",name:"iShares Expanded Tech-Software Sector ETF",color:"#2e9e5b"},
  {symbol:"SPY",name:"SPDR S&P 500 ETF Trust",color:"var(--muted)"},
];
export const BENCHMARK="SPY";
export const yahooSeriesId=(symbol:string)=>`yahoo:${symbol}`;
