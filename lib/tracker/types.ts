import { z } from "zod";
import type { CapexQuarter } from "../capex";

// The compute tracker's datasets, as the AI Compute Tracker dashboard kept them (one array of rows each), moved here on
// October 30, 2026. Tracker datasets are written by the daily research run (scripts/tracker.ts); the four econ_ datasets are
// built by this app from Epoch AI's CSVs (lib/tracker/epoch.ts). GW and MW are critical IT power throughout.
const lab=z.enum(["Anthropic","OpenAI"]);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"a YYYY-MM-DD date");
const num=z.number().finite();
const text=z.string();
const link=z.string().nullable();

export const siteSchema=z.object({
  site:text,lab,tier:z.enum(["Confident/likely","Speculative","Shared","Not online"]),epoch_tag:text,operator:text,country:text,
  stage:text,current_it_mw:num,planned_it_mw:num.nullable(),counted_share:num.min(0).max(1),counted_mw:num,note:text,source:text,url:link,as_of:day,
  allocation:z.enum(["Whole site","Shared, split not disclosed (counted in full)","Shared, split not disclosed (not counted)","Attribution speculative, split not disclosed (counted in full)","Partial (disclosed)"]),
  allocation_basis:text,lab_mw:num.nullable(),
}).passthrough();
export const estimateSchema=z.object({
  id:text,lab,metric:z.enum(["Operational","Target","Contracted"]),date:day,gw_low:num.nullable(),gw_high:num.nullable(),period:text,source:text,
  source_type:z.enum(["Company disclosure","Media report","Analyst estimate"]),url:link,published:text,verified:z.enum(["Checked","From earlier chat"]),note:text,
}).passthrough();
export const dealSchema=z.object({
  id:text,lab,announced:text,partner:text,gw:num.nullable(),chips:text,online_timing:text,
  status:z.enum(["Operational","Ramping","Contracted","Under construction","Reported","In talks"]),in_pipeline_total:z.enum(["Yes","No"]),
  overlap_note:text,source:text,url:link,
}).passthrough();
// judged_growth: a few words naming what the judgment step is assumed to be ("the Google TPU tranche due in 2026"), shown
// under the bridge; when absent, the page reads it from the basis.
export const houseSchema=z.object({lab,as_of:day,low_gw:num,mid_gw:num,high_gw:num,basis:text,judged_growth:text.optional()}).passthrough();
export const changeSchema=z.object({id:text,date:day,lab:z.enum(["Anthropic","OpenAI","Both"]),item:text,change:text,source:text,url:link}).passthrough();
export const siteStepSchema=z.object({
  id:text,lab,site:text,kind:z.enum(["Site","Deal"]),tier:text,date:day,mw_added:num,mw_after:num,basis:text,source:text,url:link,
}).passthrough();

export const econCompanySchema=z.object({id:text,company:text,metric:text,definition:text,date:day,value:num,unit:text,confidence:text,source_type:text,url:text}).passthrough();
export const econChipSchema=z.object({id:text,quarter_end:day,quarter:text,designer:text,chip:text,incomplete:z.boolean(),units:num.nullable(),h100e:num.nullable(),tdp_w:num.nullable()}).passthrough();
export const econDcSchema=z.object({id:text,site:text,owner:text,users:text,country:text,date:day,it_mw:num,status:z.enum(["Observed","Projected"]),url:text}).passthrough();
export const econDcSiteSchema=z.object({rank:num,site:text,owner:text,users:text,country:text,current_mw:num,url:text}).passthrough();

// The US compute page (lib/tracker/national.ts). us_disclosures: what the hyperscalers say about their own capacity (GW added,
// totals, plans), dated and sourced. us_studies: published national estimates (LBNL, EPRI, BloombergNEF, IEA, Grid
// Strategies and others), actual and projected, each in its own unit; coverage marks the AI-only ones (all data centers
// when missing); central is the study's own central case inside low–high (a reference case), when it names one. us_grid: large-load interconnection queues, requests rather than running load.
// us_params: the assumptions the computed methods use, each with its range, rationale and source.
export const usDisclosureSchema=z.object({id:text,company:text,metric:z.enum(["Added","Total","Target","Plan"]),period:text,date:day,gw:num.nullable(),
  basis:z.enum(["IT power","Facility power","Unstated"]),scope:z.enum(["Global","US"]),status:z.enum(["Company statement","Press report"]),source:text,url:link,note:text}).passthrough();
export const usStudySchema=z.object({id:text,publisher:text,title:text,published:text,year:num,kind:z.enum(["Actual","Projection"]),metric:z.enum(["Electricity use","Power demand","Load growth"]),
  unit:z.enum(["TWh","GW"]),low:num,high:num.nullable(),scope:text,source:text,url:link,note:text,coverage:z.enum(["All data centers","AI only"]).optional(),central:num.nullable().optional()}).passthrough();
export const usGridSchema=z.object({id:text,region:text,metric:text,as_of:text,gw:num,source:text,url:link,note:text}).passthrough();
// cloud_calls: what the big clouds say only on earnings calls and in releases, not in XBRL (Azure's growth before Microsoft
// tagged Azure alone, token counts, cloud backlog statements), one row per figure, for the Pulse page's cloud section.
export const CLOUD_CALL_METRICS=["Azure growth","Azure growth (cc)","Tokens processed","Cloud backlog","Commercial RPO","RPO","AWS growth","OCI growth","OCI growth (cc)","Gemini MAU","Other"] as const;
export const cloudCallSchema=z.object({id:text,company:z.enum(["Microsoft","Alphabet","Amazon","Oracle"]),metric:z.enum(CLOUD_CALL_METRICS),period:text,date:day,value:num,
  unit:z.enum(["%","USD","tokens per month","tokens per quarter","users"]),source:text,url:link,note:text}).passthrough();
export const usParamSchema=z.object({id:text,label:text,value:num,low:num,high:num,unit:text,rationale:text,source:text,url:link}).passthrough();
// Epoch AI's whole site list (current IT power by site and country) and the dated IT power of its US sites, observed up to
// today and projected after.
export const econDcAllSchema=z.object({site:text,owner:text,users:text,country:text,current_mw:num}).passthrough();
export const econDcUsStepSchema=z.object({id:text,site:text,date:day,it_mw:num,status:z.enum(["Observed","Projected"])}).passthrough();

export const SCHEMAS={
  sites:siteSchema,estimates:estimateSchema,deals:dealSchema,house:houseSchema,changes:changeSchema,site_steps:siteStepSchema,
  econ_companies:econCompanySchema,econ_chips:econChipSchema,econ_dc:econDcSchema,econ_dc_sites:econDcSiteSchema,
  us_disclosures:usDisclosureSchema,us_studies:usStudySchema,us_grid:usGridSchema,us_params:usParamSchema,cloud_calls:cloudCallSchema,econ_dc_all:econDcAllSchema,econ_dc_us_steps:econDcUsStepSchema,
};
export type DatasetId=keyof typeof SCHEMAS;
// Written by the daily research run. (The dashboard's run-rate revenue dataset, arr, is not here: revenue lives in Frontier
// labs, which already held each of its figures, and revenue per GW reads it from there.)
export const TRACKER_IDS=["sites","estimates","deals","house","changes","site_steps","us_disclosures","us_studies","us_grid","us_params","cloud_calls"] as const satisfies readonly DatasetId[];
// Built here from Epoch AI's CSVs.
export const ECON_IDS=["econ_companies","econ_chips","econ_dc","econ_dc_sites","econ_dc_all","econ_dc_us_steps"] as const satisfies readonly DatasetId[];
export const DATASET_IDS=[...TRACKER_IDS,...ECON_IDS] as const;
export const DATASET_TITLES:Record<DatasetId,string>={
  sites:"Sites by lab (Epoch AI)",estimates:"Reported GW estimates",deals:"Compute deals and pipeline",house:"House capacity estimate",
  changes:"Tracker changelog",site_steps:"Site capacity steps",econ_companies:"AI company fundamentals",
  econ_chips:"AI chip shipments",econ_dc:"Data center build timelines",econ_dc_sites:"Largest AI data centers",
  us_disclosures:"Hyperscaler capacity disclosures",us_studies:"National studies",us_grid:"Grid interconnection queues",us_params:"US compute assumptions",cloud_calls:"Cloud earnings-call figures",
  econ_dc_all:"Epoch AI sites, all countries",econ_dc_us_steps:"Epoch AI US site timelines",
};

export type Site=z.infer<typeof siteSchema>;
export type Estimate=z.infer<typeof estimateSchema>;
export type Deal=z.infer<typeof dealSchema>;
export type House=z.infer<typeof houseSchema>;
export type Change=z.infer<typeof changeSchema>;
export type SiteStep=z.infer<typeof siteStepSchema>;
export type EconCompany=z.infer<typeof econCompanySchema>;
export type EconChip=z.infer<typeof econChipSchema>;
export type EconDc=z.infer<typeof econDcSchema>;
export type EconDcSite=z.infer<typeof econDcSiteSchema>;
export type UsDisclosure=z.infer<typeof usDisclosureSchema>;
export type UsStudy=z.infer<typeof usStudySchema>;
export type UsGrid=z.infer<typeof usGridSchema>;
export type CloudCall=z.infer<typeof cloudCallSchema>;
export type UsParam=z.infer<typeof usParamSchema>;
export type EconDcAll=z.infer<typeof econDcAllSchema>;
export type EconDcUsStep=z.infer<typeof econDcUsStepSchema>;
export type Datasets={sites:Site[];estimates:Estimate[];deals:Deal[];house:House[];changes:Change[];site_steps:SiteStep[];
  econ_companies:EconCompany[];econ_chips:EconChip[];econ_dc:EconDc[];econ_dc_sites:EconDcSite[];
  us_disclosures:UsDisclosure[];us_studies:UsStudy[];us_grid:UsGrid[];us_params:UsParam[];cloud_calls:CloudCall[];econ_dc_all:EconDcAll[];econ_dc_us_steps:EconDcUsStep[]};
export type Lab=z.infer<typeof lab>;
export const LABS:Lab[]=["Anthropic","OpenAI"];

// When each dataset last changed or was checked, and by whom ("Daily tracker run", "Daily tracker run (checked, no change)",
// "Epoch AI refresh", "Import from the AI Compute Tracker").
export const stampSchema=z.object({at:z.string(),by:z.string()});
export type Stamp=z.infer<typeof stampSchema>;
// The house estimate as the tracker set it each day (from the changelog before the move, from each run after).
export const historySchema=z.object({date:day,lab,low_gw:num,mid_gw:num,high_gw:num});
export type HistoryRow=z.infer<typeof historySchema>;

// Parses each dataset's rows; the first bad row's problem per dataset, with its position.
export function parseDatasets(input:Partial<Record<string,unknown>>):{data:Partial<Datasets>;problems:string[]}{
  const data:Partial<Datasets>={},problems:string[]=[];
  for(const id of DATASET_IDS){
    if(input[id]===undefined)continue;
    const p=z.array(SCHEMAS[id] as z.ZodTypeAny).safeParse(input[id]);
    if(p.success)(data as Record<string,unknown>)[id]=p.data;
    else{const i=p.error.issues[0];problems.push(`${id}${i.path.length?`[${i.path.join(".")}]`:""}: ${i.message}`);}
  }
  for(const k of Object.keys(input))if(!(DATASET_IDS as readonly string[]).includes(k)&&k!=="arr")problems.push(`${k}: not a tracker dataset`);
  return {data,problems};
}

// The Epoch AI refresh's status, and what GET /api/tracker returns to the page.
export const epochStatusSchema=z.object({fetchedAt:z.string().nullable(),attemptedAt:z.string().nullable(),error:z.string().nullable(),warnings:z.array(z.string()).default([])});
export type EpochStatus=z.infer<typeof epochStatusSchema>;
// Each lab's run-rate revenue on each basis, from Frontier labs (lib/labs/triangulate.ts runRateOnBasis): the latest
// confirmed figure, or the latest of any confidence when none is confirmed, and a newer unconfirmed one if there is.
export type RevenueFigure={value_b:number;as_of:string;confidence:"confirmed"|"likely"|"single";source:string;url:string|null;note:string;
  newer:{value_b:number;as_of:string;confidence:"confirmed"|"likely"|"single"}|null};
export type LabRevenue={lab:Lab;gross:RevenueFigure|null;net:RevenueFigure|null};
// capex: the hyperscalers' capex by calendar quarter (lib/capex.ts), for the US compute page's spend method.
export type TrackerData={now:string;datasets:Datasets;updated:Partial<Record<DatasetId,Stamp>>;history:HistoryRow[];revenue:LabRevenue[];capex:CapexQuarter[];
  epoch:EpochStatus&{due:boolean;next:string;busy:boolean};seed:{exported:string;loadedAt:string|null}};

// What each dataset is, where it comes from and how often it changes: the Sources section on the Compute tracker and AI
// economy tabs (descriptions as the claude.ai tracker gave them). Every row also links its own source in the tables.
export type DatasetSource={description:string;from:{name:string;url:string}[];cadence:string};
const EPOCH_DC={name:"Epoch AI Frontier Data Centers",url:"https://epoch.ai/data/data-centers"};
const PRESS=[{name:"Anthropic news",url:"https://www.anthropic.com/news"},{name:"OpenAI news",url:"https://openai.com/news/"},{name:"Data Center Dynamics",url:"https://www.datacenterdynamics.com/en/news/"}];
const RUN="Daily research run (6:50 AM ET)";
export const DATASET_SOURCES:Record<DatasetId,DatasetSource>={
  sites:{description:"Large AI data centers Epoch AI attributes to Anthropic or OpenAI: current IT power, confidence tier, the lab's share and the MW counted toward its identified capacity.",from:[EPOCH_DC],cadence:`${RUN}, against Epoch's site data`},
  estimates:{description:"Dated running-capacity estimates, lab targets and contracted totals from companies, press and analysts, each with its source.",from:[...PRESS,{name:"Epoch AI",url:"https://epoch.ai/latest"}],cadence:RUN},
  deals:{description:"Signed or reported compute deals per lab with GW, timing, status and whether each counts toward the de-duplicated pipeline.",from:PRESS,cadence:RUN},
  house:{description:"Judgment estimate of GW running today per lab (low, mid, high) with the basis for each. Not a disclosed figure: built from the latest dated estimate and the capacity seen coming online since.",from:[{name:"the tracker's own judgment",url:"#compute-tracker"}],cadence:`${RUN}, reviewed every run`},
  changes:{description:"Every change the daily run makes, and each AI economy refresh, with date and source.",from:[{name:"the daily run and the Epoch AI refresh",url:"#compute-tracker"}],cadence:"Each run and refresh"},
  site_steps:{description:"Each dated step in which IT power rose at a site counted for Anthropic or OpenAI, from Epoch AI's timelines. Each site's steps add up to its counted MW.",from:[{name:"Epoch AI data center timelines",url:"https://epoch.ai/data/data-centers"}],cadence:`${RUN}, when Epoch shows a counted site's IT power change`},
  econ_companies:{description:"Epoch AI's company records: revenue (run rate, ARR, interpolated), post-money valuation, funding raised, staff, compute spend and active users, one row per dated record with its definition and confidence.",from:[{name:"Epoch AI Companies",url:"https://epoch.ai/data/ai-companies"}],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  econ_chips:{description:"Epoch AI's chip sales timelines: units and median H100-equivalents shipped per quarter by designer and chip, with Epoch's incomplete flag.",from:[{name:"Epoch AI Chip Sales",url:"https://epoch.ai/data/ai-chip-sales"}],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  econ_dc:{description:"Dated IT power for ten major sites (Colossus 2, New Carlisle, Fairwater Atlanta and Wisconsin, Abilene, Prometheus, DayOne Nusajaya and Kempas, Google Pryor North and Columbus), observed up to today and projected after.",from:[EPOCH_DC],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  econ_dc_sites:{description:"Epoch AI's 25 largest sites by current power, with owner, listed users and country.",from:[EPOCH_DC],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  econ_dc_all:{description:"Every site Epoch AI tracks, with its current IT power, owner, users and country: the US floor and the US share of tracked capacity.",from:[EPOCH_DC],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  econ_dc_us_steps:{description:"Dated IT power at every US site Epoch tracks, observed up to today and projected after: the floor over time and Epoch's own projections.",from:[EPOCH_DC],cadence:"Checked daily after 7:00 ET (Epoch updates irregularly)"},
  us_disclosures:{description:"What the hyperscalers say about their own capacity: GW added in a period, totals, targets and plans, dated, with whether it is IT or facility power and global or US.",from:[{name:"earnings calls and company posts",url:"https://www.datacenterdynamics.com/en/news/"}],cadence:RUN},
  us_studies:{description:"Published national estimates of US data-center electricity use and power demand, actual and projected to 2030 and beyond, each in its own unit and scope (all data centers unless marked AI only), every edition kept.",from:[{name:"LBNL / DOE",url:"https://www.energy.gov/documents/united-states-data-center-energy-usage-report-2025-update"},{name:"EPRI",url:"https://restservice.epri.com/publicattachment/97025"},{name:"IEA",url:"https://www.iea.org/files/3179f7f8-01f6-4dd6-bffa-c9f7b73f1dc9/KeyQuestionsonEnergyandAI.pdf"},{name:"BloombergNEF",url:"https://about.bnef.com/insights/data-centers/six-things-to-know-about-bnefs-new-us-data-center-capacity-outlook/"},{name:"McKinsey",url:"https://www.publicpower.org/periodical/article/new-mckinsey-report-tackles-risk-overbuilding-question-ai-data-centers"},{name:"Wood Mackenzie",url:"https://www.woodmac.com/press-releases/data-center-demand-drives-us-electrical-equipment-market-to-$65b-reshaping-industry-dynamics/"},{name:"Bain",url:"https://www.bain.com/about/media-center/press-releases/20252/next-phase-of-data-center-growth-to-be-more-disciplined-but-risks-of-power-constraints-and-construction-delays-remain-bain--co-research/"},{name:"DOE resource adequacy",url:"https://www.energy.gov/sites/default/files/2025-07/DOE%20Final%20EO%20Report%20%28FINAL%20JULY%207%29.pdf"},{name:"Grid Strategies",url:"https://gridstrategiesllc.com/project/load-growth-forecast/"},{name:"EPRI and Epoch AI",url:"https://epoch.ai/blog/power-demands-of-frontier-ai-training"},{name:"Anthropic",url:"https://anthropic.com/news/build-ai-in-america"}],cadence:`${RUN}, when a new edition is published`},
  us_grid:{description:"Large-load interconnection queues (ISOs and utilities): GW requested to connect, mostly speculative. A pipeline signal, never running capacity.",from:[{name:"ISO and utility filings",url:"https://www.datacenterdynamics.com/en/news/dominion-files-large-load-connection-queue-plan-with-state-regulators/"}],cadence:RUN},
  cloud_calls:{description:"What Microsoft, Alphabet, Amazon and Oracle state only on earnings calls and in releases: Azure's growth before Microsoft tagged Azure alone, tokens processed, cloud backlog and the like. The revenue and backlog in their filings come from the SEC directly.",from:[{name:"Microsoft investor relations",url:"https://www.microsoft.com/en-us/investor"},{name:"Alphabet investor relations",url:"https://abc.xyz/investor/"},{name:"Amazon investor relations",url:"https://ir.aboutamazon.com/"},{name:"Oracle investor relations",url:"https://investor.oracle.com/"}],cadence:`${RUN}, after each earnings release`},
  us_params:{description:"The assumptions the computed methods use (server overhead on chip power, US share of shipments, energizing lag, cost per GW, the US AI share of hyperscaler capex), each with a range, its rationale and source.",from:[{name:"Nvidia 10-K and others, per row",url:"https://www.sec.gov/Archives/edgar/data/1045810/000104581026000021/nvda-20260125.htm"}],cadence:`${RUN}, only with a stated source`},
};
