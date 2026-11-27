// The Documentation tab's text: what every number on Pulse and Employment means, how this app calculates it, how to read it
// and what to watch out for, plus what each BLS industry contains. Definitions follow the agencies' own pages (BLS CES, JOLTS
// and CPS concepts and Handbook of Methods; Indeed Hiring Lab's job postings tracker), checked October 2026; and, from the stored
// heat map, every Macro row (macroDocs). Pure data.
import { colourNote, type MacroData } from "./macro";

// labels: headings for an entry whose rows are not a calculation (an explanation rather than a number).
export type DocField="what"|"how"|"read"|"caveat"|"source";
export type DocEntry={title:string;where:string;what:string;how?:string;read?:string;caveat?:string;source?:string;labels?:Partial<Record<DocField,string>>};

const ENTRY_LIST={
  // ---- The surveys and ideas behind the numbers.
  "payroll-survey":{title:"Payroll employment (the establishment survey, CES)",where:"Pulse and Employment",
    what:"The monthly count of jobs on employers' payrolls: BLS's Current Employment Statistics survey asks about 119,000 businesses and government agencies, covering about 622,000 worksites, how many people they paid in the pay period that includes the 12th of the month. It is the \"nonfarm payrolls\" number in the Employment Situation report, usually released the first Friday of the next month at 8:30 ET.",
    how:"Every payroll figure in this app is the seasonally adjusted level in thousands of jobs, from the BLS Public Data API (the same series FRED republishes as PAYEMS, USINFO and so on).",
    read:"It counts jobs, not people: someone with two jobs is counted twice, and full- and part-time jobs count the same. It covers private businesses and civilian government. It leaves out farm workers, the self-employed (sole proprietors and the unincorporated self-employed), unpaid family workers and volunteers, private household (domestic) workers and the military.",
    caveat:"Each month is revised in each of the next two releases as late reports arrive, and once a year (with January's data, published in February) the whole series is benchmarked to near-complete counts from unemployment-insurance tax records (the QCEW); BLS publishes a preliminary estimate of that revision each August. By BLS's current estimate a monthly change needs to be about 122,000 jobs to be statistically significant, so one month's surprise of 30,000 either way is within the noise.",
    source:"BLS, Current Employment Statistics (bls.gov/ces)."},
  "household-survey":{title:"Unemployment (the household survey, CPS)",where:"Pulse and Employment",labels:{how:"Definitions"},
    what:"The unemployment rate comes from a different survey: the Current Population Survey, run by the Census Bureau for BLS, samples about 74,000 housing units a month (about 54,000 interviews, roughly 105,000 people aged 16 and over) and asks what each person did in the reference week.",
    how:"Employed: did any work for pay (even one hour), worked in their own business, or was temporarily absent from a job. Unemployed: had no job, was available to work, and actively looked for one in the past four weeks (or was on temporary layoff expecting recall). Only looking at postings does not count as a search. The labor force is the employed plus the unemployed; the unemployment rate is unemployed ÷ labor force.",
    read:"People who want a job but have stopped looking (discouraged workers) are outside the labor force, not unemployed, so the rate can fall because people give up as well as because they find work. It counts people, not jobs, and includes the self-employed, so it can tell a different story from payrolls in any one month.",
    caveat:"The sample is much smaller than the payroll survey's, so rates for narrow groups (such as 20–24-year-olds) move around a lot from month to month; read the trend over several months. October 2025 has no rate: the survey was not run during the government shutdown.",
    source:"BLS, Current Population Survey concepts and definitions (bls.gov/cps/definitions.htm)."},
  "reading-payrolls":{title:"Is more payroll growth good or bad?",where:"Pulse and Employment",
    labels:{what:"In short",how:"Against the breakeven",read:"What drives it",caveat:"Markets and AI"},
    what:"More jobs is good for workers and the economy: more people earning, more spending. Payroll growth is the most closely watched monthly sign of how the economy is doing, and runs of job losses have come with every recession. But the size that counts as \"good\" depends on context.",
    how:"Compare it with the breakeven: the job growth needed to absorb new entrants to the labor force and keep the unemployment rate steady. That pace depends on population growth, immigration and how many people choose to work, so it moves over time (it falls when immigration slows). Gains above breakeven tighten the labor market; gains below it loosen it. That is why payrolls are read with the unemployment rate: modest gains with a steady rate can be healthy, while the same gains with a rising rate are not.",
    read:"Look at what drives the total. The Contribution column on Employment shows which sectors account for the growth: gains spread across many sectors are sturdier than gains from one or two that move on their own logic (health care and government, for instance, depend less on the business cycle). Also look at the trend (three- and twelve-month changes) rather than one month, and at revisions, which can turn a strong month into a weak one.",
    caveat:"For markets, good news for workers is not always good news for stocks and bonds. Strong payrolls can mean the Federal Reserve keeps rates higher for longer (bond yields up, often stocks down when inflation is the worry); weak payrolls raise the odds of rate cuts (yields down), but very weak ones raise recession fears. For AI: falling jobs in the AI-exposed industries while the total grows fits the idea of AI substituting for some work, but other forces hit the same industries: higher interest rates since 2022, a correction after pandemic over-hiring in tech, and a 2022 tax change that made companies spread the cost of software development, largely developers' pay, over five years for tax purposes (reversed for U.S. work in 2025). One series cannot separate these.",
    source:"Interpretation; BLS publishes the data, not this reading of it."},
  "seasonal":{title:"Seasonally adjusted",where:"Everywhere",
    what:"Every jobs and postings figure here is seasonally adjusted: the normal swings of the calendar (holiday retail hiring, summer jobs, school years) are taken out, so one month can be compared with the month before.",
    caveat:"Adjustment is an estimate and is revised. Unusual years (2020's pandemic, a shutdown) can distort the seasonal factors for a while."},
  "percent-pp":{title:"Percent and percentage points",where:"Everywhere",
    what:"A percent change is relative (jobs up from 100 to 103 is +3%). A percentage-point (pp) change is the difference between two rates already in percent: unemployment from 7.6% to 8.0% is +0.4 pp, which is a 5% rise in the rate itself. Contributions, rate changes and ETF returns against the S&P 500 are in percentage points."},
  "index":{title:"Indexes (Feb 2020 = 100, first month = 100)",where:"Pulse and Employment",
    what:"An index sets a starting point to 100 so different series can share one chart. 120 means 20% above the start; 80 means 20% below. Indeed's postings are indexed to February 1, 2020 (just before the pandemic); the payroll chart on Employment indexes each line to the first month shown.",
    read:"An index shows change from its base, not size: a small industry and a large one can sit on the same line."},
  "chatgpt":{title:"Since ChatGPT (November 2022)",where:"Pulse and Employment",
    what:"Columns and notes marked \"since ChatGPT\" compare the latest month with November 2022, the month ChatGPT launched (November 30, 2022), as a convenient start for the generative-AI era.",
    caveat:"It is a date, not a cause: the Federal Reserve was raising rates fast and tech companies were starting layoffs at the same time."},

  // ---- Pulse: the twelve headline numbers.
  "payrolls":{title:"Payrolls, last month",where:"Pulse headline",
    what:"How many payroll jobs the economy added (or lost) in the latest month: total nonfarm employment, seasonally adjusted (BLS series CES0000000001, FRED's PAYEMS).",
    how:"The latest month's level minus the month before's, in jobs (+29k = 29,000 jobs added). The note gives the month and total nonfarm's change on the same month a year earlier, in percent.",
    read:"Positive is jobs added. See \"Is more payroll growth good or bad?\" above for how big is big: compare it with the breakeven pace and with the unemployment rate, and look at the trend, not one month.",
    caveat:"The latest two months are preliminary and are revised in the next two releases, sometimes by tens of thousands of jobs."},
  "core-tech":{title:"Core tech jobs, 12-mo",where:"Pulse headline",
    what:"Payroll jobs in the four industries that build, host and publish software and search, summed: computer systems design and related services; computing infrastructure, data processing and web hosting; software publishers; web search portals and other information services (their definitions are under Industries below).",
    how:"The four seasonally adjusted series added month by month, counting only months that all four have reported. The headline is the latest month against the same month a year earlier, in percent; the note gives the total (e.g. 3.65M) and its change since November 2022.",
    read:"A falling figure while total payrolls grow means tech-specific weakness. That is consistent with AI doing some of the work these industries hire for, but also with higher interest rates, the correction after pandemic over-hiring and the 2022–2025 tax treatment of software development (see \"Is more payroll growth good or bad?\").",
    caveat:"Software publishers are published a month behind the headline industries, so this figure is often a month older than \"Payrolls, last month\"."},
  "software-postings":{title:"Software postings vs all",where:"Pulse headline",
    what:"How demand for software developers has moved relative to the job market as a whole since February 2020, from job postings on Indeed.",
    how:"Indeed's software development postings index divided by its all-postings index (both February 1, 2020 = 100, seasonally adjusted, seven-day average). The note shows the software index itself and the same ratio a year earlier.",
    read:"1.00× means software postings have moved exactly like all postings since 2020. 0.78× means they are 22% lower, relative to all postings, than in February 2020. Rising toward 1 means software hiring demand is recovering faster than the market; falling means it is lagging.",
    caveat:"Postings measure demand advertised on one site, not hires: one posting can fill several roles or none, and companies repost. Indeed groups occupations from normalized job titles."},
  "young-unemployment":{title:"Unemployment, ages 20–24",where:"Pulse headline and Employment",
    what:"The unemployment rate of people aged 20 to 24 (household survey, seasonally adjusted, BLS series LNS14000036): the first rung of the career ladder, including many new graduates.",
    how:"The latest month's rate; the note gives the change from the same month a year earlier in percentage points.",
    read:"Higher is worse. A rise for young workers while the overall rate holds steady points at weaker entry-level hiring, one of the places AI's effect on jobs might show first. It runs well above the overall rate in normal times, so compare it with its own history, not with the headline rate.",
    caveat:"A small sample: expect month-to-month noise of several tenths of a point; trust moves that last several months."},
  "capex-4q":{title:"Hyperscaler capex, 4Q",where:"Pulse headline",
    what:"Capital spending by Microsoft, Alphabet, Amazon, Meta and Oracle over the latest four calendar quarters that all five have reported: the money going into data centers, servers, chips and land.",
    how:"Cash paid for property and equipment from each company's cash-flow statement (SEC filings, XBRL). Filings report this year to date, so each quarter is derived (six months minus three, and so on), and each fiscal quarter is placed in the calendar quarter holding most of it (Oracle's June–August is Q3).",
    read:"The size of the AI build-out. Growth feeds demand for chips, networking, power and construction; a slowdown would be one of the first signs of the build-out cooling.",
    caveat:"Equipment taken on finance leases (large at Microsoft and Oracle) and capacity rented from others are not included, so true spending is higher. It also includes non-AI spending, such as Amazon's warehouses."},
  "capex-growth":{title:"Capex growth, 4Q on 4Q",where:"Pulse headline",
    what:"How fast that capital spending is growing: the latest four quarters against the four before.",
    how:"Trailing four-quarter total ÷ the previous four quarters' total − 1. The note adds the latest complete quarter's total and its change on the same quarter a year earlier (like for like), and how many companies have reported the quarter in progress.",
    read:"Positive and rising is an accelerating build-out; positive and falling is still growing, but more slowly."},
  "openings":{title:"Job openings (JOLTS)",where:"Pulse headline and Employment",
    what:"Unfilled jobs that employers are actively trying to fill, on the last business day of the month (Job Openings and Labor Turnover Survey, about 21,000 establishments, seasonally adjusted).",
    how:"A position counts only if it exists with work available, could start within 30 days, and the employer is recruiting from outside the workplace. Internal-only openings, jobs starting more than 30 days out, and roles filled through temp agencies or contractors are left out. The note gives the change from a year earlier.",
    read:"A measure of labor demand. More openings is a stronger job market; falling openings with few layoffs is a \"low-hire, low-fire\" market, hard for people looking to get in (young workers, career changers).",
    caveat:"Published four to five weeks after the month ends, so a month behind payrolls; the latest month is revised once."},
  "spy":{title:"S&P 500 (SPY), YTD",where:"Pulse headline",
    what:"The total return of the SPDR S&P 500 ETF this year: the broad U.S. stock market, the yardstick for the AI funds.",
    how:"Latest adjusted close ÷ the last close of the prior year − 1. Adjusted closes include dividends. The note gives the one-year return.",
    caveat:"Yahoo Finance closes (unofficial)."},
  "ai-etfs":{title:"FAI, SMH and IGV, YTD",where:"Pulse headlines",
    what:"Three ways the market prices AI. FAI (First Trust Bloomberg Artificial Intelligence ETF): AI chips, infrastructure and software, listed in November 2024. SMH (VanEck Semiconductor ETF): chip makers. IGV (iShares Expanded Tech-Software Sector ETF): software companies.",
    how:"Each fund's return this year, as for the S&P 500. The note gives the gap to the S&P 500 in percentage points and the one-year return.",
    read:"A positive gap means the fund beat the market. Chips well ahead of software is the market betting that AI spending flows first to hardware, and that AI may compete with some software."},
  "guided-capex":{title:"Guided capex, this FY",where:"Pulse headline and the Capex guidance table",
    what:"What the five hyperscalers say they will spend this fiscal year, added up, from what they told investors (as reported in news headlines and call transcripts).",
    how:"Each company's best-supported figure for its current fiscal year, ranges added end to end. A figure is Confirmed when three or more outlets report it, or two with the company quoted; Likely with two outlets; Single with one outlet quoting the company. Microsoft's year runs July to June and Oracle's June to May, so the total is not exactly calendar 2026. A company with no figure yet is listed as missing, not estimated.",
    read:"Guidance is the forward-looking version of the capex headline: a raise is the strongest signal that the build-out is still accelerating; a cut would be news."},
  "guidance-table":{title:"Capex guidance table",where:"Pulse",
    what:"One row per company: This year (current fiscal-year guidance), Change (raised, lowered or reaffirmed against the previous guidance), Support (how many outlets agree, see Guided capex), Ahead (guidance for later quarters or years, and direction-only remarks such as \"increase expected\"), and Earnings (when it last reported, or when it is expected to). Details opens the full outlook on Compute & capex."},
  "growth-box":{title:"Payroll growth by industry",where:"Pulse",
    what:"The AI-exposed industries (or the supersectors) ranked by 12-month payroll growth: 12-mo % with a bar, the latest month's change in jobs (1-mo), and the change since November 2022 (Since ChatGPT, shaded green for growth and red for decline). The same numbers, with more columns, are on Employment."},
  "postings-chart":{title:"Software postings vs all postings (chart)",where:"Pulse",
    what:"Indeed's software development postings index against all postings, February 1, 2020 = 100, weekly points. The gap between the lines is the \"Software postings vs all\" ratio."},
  "sources-table":{title:"Data sources",where:"Pulse",
    what:"Each source's release cadence, its latest data, when it was last fetched and the next check. Current: fetched since the latest release. Due: a release has passed since the last fetch (fetched on the next page load). Failed: the last attempt failed and the stored data is shown. Needs setup: a setting is missing (the SEC needs a contact in .dev.vars)."},

  // ---- Employment.
  "employment-table":{title:"Payroll employment by industry (table)",where:"Employment",
    what:"Every tracked industry's payroll jobs and how they have changed. AI-exposed shows the twelve finer industries; Supersectors the eleven that add up to total nonfarm; Sub-sectors shows each supersector followed by the parts it is made of (leisure and hospitality into arts and recreation, accommodation, and restaurants and bars; government into federal, state and local, with education apart), plus All education, private and public; All shows everything. Within names the supersector a row belongs to.",
    how:"Jobs: the latest month's level. 1-mo and 12-mo: the change in jobs on the month before and on the same month a year earlier. 12-mo %: the latter in percent. Share of total: the industry's jobs ÷ total nonfarm. Contribution: the industry's 12-month change ÷ total nonfarm a year earlier, in percentage points; the supersectors' contributions add up to total nonfarm's 12-month growth, so this column shows where the growth came from. Since ChatGPT: the change since November 2022.",
    read:"12-mo % says how fast an industry is growing; Contribution says how much it matters to the total (a fast-growing small industry contributes little). A row can be shrinking in AI-exposed industries while its supersector grows.",
    caveat:"Finer industries are noisier and some are published a month later. Click a row to chart it; headers sort."},
  "employment-chart":{title:"Payrolls over time (chart)",where:"Employment",
    what:"The chosen industries over time. Index: each line's level ÷ its level in the first month shown × 100, so all lines start at 100 and you compare growth, not size. 12-mo %: each month's change on a year earlier. Ranges: since November 2022, five or ten years, or since 2005."},
  "postings-table":{title:"Job postings by occupation",where:"Employment",
    what:"Indeed's postings for eleven white-collar occupation groups, against all postings.",
    how:"Index: postings, February 1, 2020 = 100 (seasonally adjusted, seven-day average). vs all: the occupation's index ÷ the all-postings index (below 1 means it has fallen further since 2020 than postings overall). 3-mo and 12-mo: the change in the occupation's index over 91 and 365 days.",
    read:"Postings lead hiring: they show demand before payrolls do. Occupations exposed to AI falling relative to all postings is one of the earliest signals to watch; so is a recovery.",
    caveat:"Indeed only, and postings are not hires. Indeed assigns occupations from normalized job titles and revises its seasonal adjustment (most recently with a new method in November 2024), which can change past values."},
  // ---- Macro: how to read the heat map (each row has its own entry, built from the stored heat map by macroDocs).
  "macro-cells":{title:"What a cell shows",where:"Macro",
    what:"Each column is a U.S. trading day (Daily) or the last trading day of a week (Weekly). Each cell is the row's latest observation dated on or before that day that had been published by then, so a column never uses data released later.",
    read:"N/A means no observation for that date (never filled with zero). A dagger (†) means the latest observation is older than the row's freshness limit, so the value is stale. A corner mark means the day's figure is not published yet and the previous one is shown. Hover a cell for its true observation date, source and method.",
    caveat:"Rows update on their own schedules: market prices daily, many FRED and EIA series weekly, nowcasts daily. A row can lag the column dates by its release delay."},
  "macro-colours":{title:"What the colours mean",where:"Macro",
    what:"Each row is coloured by its own direction. Green and red rows have a view: green is favourable for risk assets (stocks and credit), red unfavourable; for some rows higher is good (S&P 500 breadth), for others lower is good (VIX, credit spreads, oil). Blue and orange rows have no good or bad: blue is low, orange high (the dollar, gold, GPU rental prices).",
    how:"Strength comes from where the value sits against anchors: most rows against their own last five years (10th percentile, median, 90th percentile), some against the dates shown when history is short, and a few against fixed thresholds (correlations at −0.6, 0 and 0.6; prediction markets at 10%, 50% and 90%). Each row's entry below gives its anchors.",
    read:"A deep colour means unusual for that row, not necessarily large in absolute terms: a 10-year yield at its 90th percentile of five years is deep red even if the level looks ordinary historically."},
  "macro-classes":{title:"Exact, proxy and unavailable rows",where:"Macro",
    what:"EXACT_OR_CLOSE rows measure the named thing directly or with a near-identical public series. PROXY rows (marked P) are economically similar but not identical, for example forward P/E built bottom-up from Yahoo consensus rather than from a licensed data set. UNAVAILABLE rows (U, hidden unless you ask for them) have no free, compliant source and are left empty rather than filled with estimates."},
  "macro-updates":{title:"When it updates",where:"Macro",
    what:"The pipeline in ai-pulse-dashboard/macro runs every weekday at 18:45 local time (a LaunchAgent; on wake if the Mac was asleep), downloads what is new from about 15 sources, rebuilds both grids and imports them into AI Pulse. The tab shows when the data was generated and imported; Reload re-reads it, and npm run macro:refresh runs it now."},
  "openings-box":{title:"Openings and young workers",where:"Employment",
    what:"JOLTS job openings since 2015 (all industries, and professional and business services, where much white-collar hiring sits) and the unemployment rate of 20–24-year-olds. See Job openings and Unemployment, ages 20–24 above for definitions and reading."},
} satisfies Record<string,DocEntry>;
export type DocId=keyof typeof ENTRY_LIST;
export const ENTRIES:Record<DocId,DocEntry>=ENTRY_LIST;

export type SectionId="basics"|"pulse"|"employment"|"macro";
export type DocSection={id:SectionId;title:string;intro:string;entries:DocId[]};
export const SECTIONS:DocSection[]=[
  {id:"basics",title:"The data behind the numbers",intro:"Where the jobs numbers come from, what they count, and how to read them.",
    entries:["payroll-survey","household-survey","reading-payrolls","seasonal","percent-pp","index","chatgpt"]},
  {id:"pulse",title:"Pulse",intro:"The twelve headline numbers and the boxes under them.",
    entries:["payrolls","core-tech","software-postings","young-unemployment","capex-4q","capex-growth","openings","spy","ai-etfs","guided-capex","guidance-table","growth-box","postings-chart","sources-table"]},
  {id:"employment",title:"Employment",intro:"The payroll decomposition, postings by occupation, openings and young workers.",
    entries:["employment-table","employment-chart","postings-table","openings-box"]},
  {id:"macro",title:"Macro heat map",intro:"How to read the heat map; every row's definition and why it matters follow, by section.",
    entries:["macro-cells","macro-colours","macro-classes","macro-updates"]},
];

// What each BLS industry contains: the NAICS codes behind it and examples, by BLS series ID (lib/sources.ts INDUSTRIES).
export type IndustryDoc={naics:string;contains:string;note?:string};
export const INDUSTRY_DOCS:Record<string,IndustryDoc>={
  CES0000000001:{naics:"All except farms",contains:"Every payroll job in private businesses and civilian government.",note:"Excludes farm workers, the self-employed, unpaid family workers, private household workers and the military."},
  CES0500000001:{naics:"All except farms and government",contains:"Total nonfarm minus government: every private-sector payroll job."},
  CES1000000001:{naics:"21, 1133",contains:"Oil and gas extraction, coal and metal mining, quarrying, support activities such as drilling services, and logging."},
  CES2000000001:{naics:"23",contains:"Building construction (homes, offices, factories, data centers), heavy and civil engineering (roads, utility and power lines) and specialty trades (electricians, plumbers, roofers)."},
  CES3000000001:{naics:"31–33",contains:"Durable goods (machinery, computers and electronics including semiconductors, vehicles, aircraft) and nondurable goods (food, chemicals, plastics, paper)."},
  CES4000000001:{naics:"42, 44–45, 48–49, 22",contains:"Wholesale trade, retail trade, transportation and warehousing (trucking, airlines, couriers, warehouses) and utilities (electric power, natural gas, water)."},
  CES5000000001:{naics:"51",contains:"Publishing (newspapers, books, software publishers), film and sound recording, broadcasting, streaming and content providers, telecommunications, computing infrastructure and data processing (hosting, cloud), and web search portals and other information services.",note:"Where much of tech sits, though computer systems design and IT services are in professional and business services."},
  CES5500000001:{naics:"52, 53",contains:"Finance and insurance (banks and other lenders, securities and investments, insurance carriers and agencies) and real estate, rental and leasing."},
  CES6000000001:{naics:"54, 55, 56",contains:"Professional, scientific and technical services (lawyers, accountants, engineers, architects, consultants, computer systems design, research, advertising), management of companies (corporate head offices) and administrative and support services (temporary help and other staffing, call centers, office administration, cleaning and security, waste management).",note:"The home of most white-collar services and of temp agencies."},
  CES6500000001:{naics:"61, 62",contains:"Private educational services (private schools, colleges and universities, training) and health care and social assistance (doctors' and dentists' offices, outpatient care, home health, hospitals, nursing and residential care, child care and other social assistance).",note:"Private only: public schools, state universities and public hospitals are counted in government, because BLS classifies every publicly owned establishment there (see State and Local government education). Health care has been one of the steadiest sources of job growth, driven by an ageing population more than by the business cycle."},
  CES7000000001:{naics:"71, 72",contains:"Arts, entertainment and recreation (performing arts, sports, museums, gyms, amusement parks, casinos) and accommodation and food services (hotels, restaurants, bars).",note:"Swings hard with consumer spending; the sector hit hardest in 2020."},
  CES8000000001:{naics:"81",contains:"Repair and maintenance (auto repair), personal and laundry services (hair salons, dry cleaners, funeral homes) and religious, civic, professional and similar organizations (churches, unions, associations).",note:"Excludes private households and public administration."},
  CES9000000001:{naics:"Federal, state and local government",contains:"Civilian employees of federal, state and local governments, including public schools, state universities, public hospitals and the Postal Service.",note:"Excludes the military. Local government education (public schools) is its largest part."},
  CES6054150001:{naics:"5415",contains:"Custom programming, computer systems design and integration, IT management and other computer services.",note:"IT consultancies and services firms: the work most directly exposed to AI coding tools."},
  CES5051800001:{naics:"518",contains:"Computing infrastructure providers, data processing, web hosting and related services: cloud and hosting providers and data-processing firms.",note:"Includes data-center operators: AI's build-out adds work here even as automation removes some."},
  CES5051320001:{naics:"513210",contains:"Software publishers: companies that make and sell software, including software sold as a subscription (SaaS).",note:"Published a month behind the headline industries."},
  CES5051900001:{naics:"519",contains:"Web search portals, libraries, archives and other information services.",note:"Small; it includes the search engines."},
  CES6054000001:{naics:"54",contains:"Professional, scientific and technical services as a whole: legal, accounting, architecture and engineering, design, computer systems design, consulting, research and development, advertising and other professional services."},
  CES6054160001:{naics:"5416",contains:"Management, scientific and technical consulting: management, HR, marketing, environmental and other consultants."},
  CES6054120001:{naics:"5412",contains:"Accounting, tax preparation, bookkeeping and payroll services.",note:"Seasonal around tax time (the data are adjusted for it)."},
  CES6054110001:{naics:"5411",contains:"Law firms and other legal services: lawyers, paralegals, notaries, title services."},
  CES6056140001:{naics:"5614",contains:"Business support services: document preparation, telephone call centers (including customer support), collection agencies, credit bureaus and other back-office services.",note:"Call-center work is a frequently cited candidate for AI substitution."},
  CES6056132001:{naics:"56132",contains:"Temporary help services: staffing agencies that place workers with other businesses.",note:"Temps are counted here, not in the industry where they work. Employers often cut temps before permanent staff, so temp help is watched as an early sign of a slowdown."},
  CES5552400001:{naics:"524",contains:"Insurance carriers and related activities: insurers, agencies and brokers, claims adjusting and other insurance services."},
  CES5552200001:{naics:"522",contains:"Credit intermediation: banks, credit unions, lenders, mortgage and loan brokers, and payment processing."},
  // Sub-sectors: the parts of each supersector.
  CES1011330001:{naics:"1133",contains:"Logging: cutting timber and moving it to the mill (logging camps and contractors)."},
  CES1021100001:{naics:"211",contains:"Oil and gas extraction: operating oil and gas fields to produce crude oil and natural gas.",note:"Drilling contractors and oilfield services are in Mining support."},
  CES1021200001:{naics:"212",contains:"Coal mining, metal ore mining (gold, copper, iron) and nonmetallic minerals and quarrying (stone, sand, gravel)."},
  CES1021300001:{naics:"213",contains:"Support activities for mining: contract drilling and oil, gas and mining services done for others.",note:"Swings with drilling activity and oil prices."},
  CES2023600001:{naics:"236",contains:"Construction of buildings: homes and apartments, and nonresidential buildings such as offices, factories, warehouses and data centers (general contractors and builders)."},
  CES2023700001:{naics:"237",contains:"Heavy and civil engineering: roads and bridges, power and communication lines, water and sewer systems, pipelines, and land subdivision."},
  CES2023800001:{naics:"238",contains:"Specialty trade contractors: electricians, plumbers and HVAC, roofers, framers, concrete, drywall, painting and site preparation.",note:"Most of construction's jobs; electricians and HVAC contractors do much of the work inside data centers."},
  CES3100000001:{naics:"321, 327, 331–339",contains:"Durable goods: wood products, glass and cement, metals and metal products, machinery, computers and electronic products (including semiconductors), electrical equipment, vehicles and aircraft, furniture and medical devices."},
  CES3200000001:{naics:"311–316, 322–326",contains:"Nondurable goods: food, beverages and tobacco, textiles and apparel, paper, printing, petroleum and coal products, chemicals (including pharmaceuticals) and plastics and rubber."},
  CES4142000001:{naics:"42",contains:"Wholesale trade: distributors selling goods to businesses rather than to consumers, and wholesale agents and brokers."},
  CES4200000001:{naics:"44–45",contains:"Retail trade: stores and online sellers selling to consumers: cars and parts, groceries, general merchandise and warehouse clubs, gas stations, health stores and pharmacies, clothing, furniture and electronics."},
  CES4300000001:{naics:"48–49",contains:"Transportation and warehousing: trucking, air, rail, water and pipeline transport, transit and ground passenger transport, couriers and parcel delivery, and warehousing and storage."},
  CES4422000001:{naics:"22",contains:"Utilities: electric power generation, transmission and distribution, natural gas distribution, and water, sewage and steam.",note:"Where data centers' power demand shows up."},
  CES5051200001:{naics:"512",contains:"Motion picture and sound recording: film and video production, distribution and post-production, cinemas, and music recording and publishing."},
  CES5051300001:{naics:"513",contains:"Publishing industries: newspaper, magazine, book and directory publishers, and software publishers.",note:"Includes Software publishers, also shown on its own among the AI-exposed industries."},
  CES5051600001:{naics:"516",contains:"Broadcasting and content providers: radio and television broadcasting, cable and other subscription programming, and media streaming services, social networks and other content providers."},
  CES5051700001:{naics:"517",contains:"Telecommunications: wired and wireless carriers, satellite, cable and internet service providers, and telecom resellers."},
  CES5552000001:{naics:"52",contains:"Finance and insurance: banks and other lenders, securities and investments (brokers, asset managers, exchanges), insurance carriers and agencies, and funds and trusts.",note:"Includes Credit intermediation and Insurance, shown among the AI-exposed industries."},
  CES5553000001:{naics:"53",contains:"Real estate and rental and leasing: real estate agents, brokers, property managers and landlords, and rental and leasing of cars, equipment and consumer goods."},
  CES6055000001:{naics:"55",contains:"Management of companies and enterprises: corporate, subsidiary and regional head offices, and holding companies."},
  CES6056000001:{naics:"56",contains:"Administrative and support and waste management: staffing and temporary help, business support (call centers, collections, credit bureaus), office administration, travel agencies, security, cleaning and landscaping, and waste collection and remediation.",note:"Includes Temporary help and Business support, shown among the AI-exposed industries."},
  CES6561000001:{naics:"61",contains:"Private educational services: private elementary and secondary schools, private colleges and universities, junior colleges, and business, technical, trade, language and other schools and training.",note:"Private only. Public schools and universities are in State and Local government education; All education adds them together."},
  CES6562000101:{naics:"621–623",contains:"Health care: doctors', dentists' and other practitioners' offices, outpatient centers, labs and home health care; hospitals; and nursing and residential care facilities.",note:"Private only: public hospitals are counted in government."},
  CES6562400001:{naics:"624",contains:"Social assistance: individual and family services (including in-home care for the elderly and people with disabilities), food banks, shelters and emergency relief, vocational rehabilitation, and child day care."},
  CES7071000001:{naics:"71",contains:"Arts, entertainment and recreation: performing arts and spectator sports, museums and historical sites, amusement parks and arcades, casinos, golf courses, fitness centers and other recreation."},
  CES7072100001:{naics:"721",contains:"Accommodation: hotels and motels, casino hotels, RV parks and camps, and rooming and boarding houses."},
  CES7072200001:{naics:"722",contains:"Food services and drinking places: full-service and limited-service restaurants, cafeterias, caterers, food trucks and bars.",note:"About three quarters of leisure and hospitality's jobs."},
  CES8081100001:{naics:"811",contains:"Repair and maintenance: auto repair, electronic and precision equipment repair, machinery repair, and household goods repair."},
  CES8081200001:{naics:"812",contains:"Personal and laundry services: hair, nail and skin care, funeral homes and cemeteries, dry cleaning and laundry, parking lots, and pet care and other personal services."},
  CES8081300001:{naics:"813",contains:"Religious, grantmaking, civic, professional and similar organizations: churches and other religious organizations, foundations, advocacy and civic groups, and business, professional and labor associations."},
  CES9091000001:{naics:"Federal government",contains:"Civilian federal employees, including the U.S. Postal Service.",note:"Excludes the military."},
  CES9092161101:{naics:"State government",contains:"State government education: mostly state colleges and universities, with other state-run education.",note:"Part of All education."},
  CES9092200001:{naics:"State government",contains:"Everything else state governments employ: administration, state hospitals, corrections, highways and other agencies."},
  CES9093161101:{naics:"Local government",contains:"Local government education: public school districts (teachers and staff of public elementary and secondary schools) and local community colleges.",note:"The largest single part of government. Part of All education."},
  CES9093200001:{naics:"Local government",contains:"Everything else counties, cities and towns employ: police and fire, public hospitals, transit, locally run utilities and administration."},
  // Combined in this app.
  EDU_ALL:{naics:"61 plus state and local government education",contains:"Every payroll job in education, private and public: Private educational services + State government education + Local government education, added month by month in this app.",note:"Federal education jobs are not included. Each part is seasonally adjusted by BLS before it is added."},
};
// Why these finer industries are called AI-exposed.
export const AI_EXPOSED_NOTE="The AI-exposed industries are a judgement call: the finer BLS industries where AI tools most directly do or support the work (writing and checking code, hosting it, search, consulting, accounting, legal, customer support, temporary office work, and insurance and lending back offices). They overlap: professional, scientific and technical services contains consulting, accounting, legal services and computer systems design.";

// A link to an entry, a section or the industries table (typed, so a link can only name something that exists).
export const docHref=(id:DocId|SectionId|"industries"|`macro-${string}`)=>`#documentation/${id}`;
// Every Macro row as an entry, by section: its definition (the pipeline's method), why it matters (config `why:`), what its
// colours mean with its anchors, what it measures and where it comes from. Filtered like the rest.
export const CLASSES:Record<string,string>={EXACT_OR_CLOSE:"measures the named thing directly or with a near-identical public series",PROXY:"a proxy: economically similar, not identical, to the named measure",UNAVAILABLE:"no free, compliant source; left empty"};
export const MACRO_LABELS:Partial<Record<DocField,string>>={what:"Definition",how:"Why it matters",read:"Colours",caveat:"Measured as",source:"Source"};
export type MacroDocSection={section:string;id:`macro-${string}`;entries:{id:`macro-${string}`;entry:DocEntry}[]};
export const macroSectionId=(section:string)=>`macro-${section.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}` as const;
export function macroDocs(data:MacroData,query=""):MacroDocSection[]{
  const q=query.trim().toLowerCase(),rows=new Map(data.daily.rows.map(r=>[r.id,r]));
  return data.sections.map(section=>({section,id:macroSectionId(section),entries:data.indicators.filter(i=>i.section===section).map(i=>{
    const row=rows.get(i.id),label=i.label+(row?.note?`  [${row.note}]`:"");
    const entry:DocEntry={title:label,where:i.classification==="PROXY"?"Proxy":i.unavailable?"Unavailable":section,labels:MACRO_LABELS,
      what:i.define||i.method,how:i.why||undefined,read:i.unavailable?undefined:colourNote(i.direction,row?.rule??null,i.unit,data.colorMode),
      caveat:`${i.define?`${i.method} `:""}${i.unit}, ${i.frequency}; ${i.classification}: ${CLASSES[i.classification]??i.classification}.`,
      source:[i.provider,i.sourceSeries&&`(${i.sourceSeries})`].filter(Boolean).join(" ")||undefined};
    return {id:`macro-${i.id}` as const,entry};
  }).filter(e=>!q||Object.values(e.entry).some(v=>typeof v==="string"&&v.toLowerCase().includes(q)))})).filter(s=>s.entries.length);
}
// The entries matching a filter (title or any text), by section.
export function filterDocs(query:string){
  const q=query.trim().toLowerCase();
  return SECTIONS.map(s=>({...s,entries:s.entries.filter(id=>!q||Object.values(ENTRIES[id]).some(v=>typeof v==="string"&&v.toLowerCase().includes(q)))}));
}
