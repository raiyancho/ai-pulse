import { companyCapex } from "./capex";
import type { PriceList } from "./etfs";
import { monthName } from "./format";
import { windowReturn, type Window } from "./markets";
import { lastPoint, type Series } from "./series";
import { SUPPLIERS, TAIWAN, revenueSeriesId } from "./sources";
import { taiwanRows } from "./supply";

// The AI supply chain map: who makes what, from chipmaking tools to the hyperscalers, in baskets ordered upstream to downstream.
// Each company has what it does and how it connects to AI, its stock's daily closes (Yahoo symbol: the home listing, or the
// US one where that is the main market) and, where AI Pulse already stores it, its revenue (SEC for US filers, MOPS for Taiwan).
// Add a company by adding a row; its prices are fetched on the next page load.
export type ChainCompany={symbol:string;name:string;country:string;what:string;ai:string;sec?:string;twse?:string};
// Stages, upstream to downstream: what fabs buy, the chips, what the chips go into, and who runs (and pays for) the capacity.
export const STAGES=[{id:"tools",title:"Tools & materials"},{id:"chips",title:"Chips"},{id:"systems",title:"Systems"},{id:"capacity",title:"Capacity & buyers"}] as const;
export type StageId=typeof STAGES[number]["id"];
// color: the basket's swatch beside each of its rows (paired dark and light hues for neighbouring baskets).
export type Segment={id:string;color:string;stage:StageId;title:string;blurb:string;companies:ChainCompany[]};
export const SEGMENTS:Segment[]=[
  {id:"ip",color:"#79706e",stage:"tools",title:"Design software & IP",blurb:"The software every chip is designed and verified with, and the licensed building blocks inside it",companies:[
    {symbol:"ARM",name:"Arm",country:"UK",what:"Licenses CPU designs and the Arm instruction set",ai:"Its cores power data-center CPUs such as Nvidia Grace, AWS Graviton and Google Axion"},
    {symbol:"SNPS",name:"Synopsys",country:"US",what:"Chip design software (EDA) and IP blocks; owns Ansys since 2025",ai:"AI chips are designed and verified with its or Cadence's tools"},
    {symbol:"CDNS",name:"Cadence Design Systems",country:"US",what:"Chip design software (EDA), IP and hardware emulators",ai:"Design tools, and emulators that run AI chips before they are made"},
    {symbol:"301269.SZ",name:"Empyrean Technology",country:"China",what:"Chip design software (EDA)",ai:"China's largest EDA maker, used by domestic chip designers"},
    {symbol:"AIP",name:"Arteris",country:"US",what:"Network-on-chip interconnect IP and SoC integration software",ai:"The on-chip networks that link the blocks inside AI and other complex chips"},
    {symbol:"6533.TW",name:"Andes Technology",country:"Taiwan",what:"RISC-V processor core IP",ai:"RISC-V cores licensed into AI accelerators and other chips"},
  ]},
  {id:"equipment",color:"#4e79a7",stage:"tools",title:"Wafer fab equipment",blurb:"The tools that pattern, deposit, etch, clean, implant and measure wafers; orders lead chip output by a year or more",companies:[
    {symbol:"ASML",name:"ASML",country:"Netherlands",what:"Lithography machines, including the only EUV tools",ai:"Every leading-edge chip, and the newest DRAM, needs its EUV machines"},
    {symbol:"AMAT",name:"Applied Materials",country:"US",what:"Deposition, etch, implant and inspection tools; the broadest range",ai:"Capacity for leading-edge logic, DRAM and advanced packaging",sec:"AMAT"},
    {symbol:"LRCX",name:"Lam Research",country:"US",what:"Etch and deposition tools",ai:"Key to memory (including HBM) and 3D chip structures",sec:"LRCX"},
    {symbol:"KLAC",name:"KLA",country:"US",what:"Inspection and metrology (process control)",ai:"Yield control for leading-edge and advanced-packaging lines",sec:"KLAC"},
    {symbol:"8035.T",name:"Tokyo Electron",country:"Japan",what:"Coater/developers, etch, deposition and cleaning tools",ai:"Japan's largest chipmaking-equipment maker"},
    {symbol:"ASM.AS",name:"ASM International",country:"Netherlands",what:"Atomic layer deposition and epitaxy tools",ai:"Needed for the gate-all-around transistors of 2nm-class chips"},
    {symbol:"7735.T",name:"Screen Holdings",country:"Japan",what:"Wafer-cleaning tools, plus coater/developers",ai:"The leading maker of wafer-cleaning tools, used between most process steps"},
    {symbol:"6525.T",name:"Kokusai Electric",country:"Japan",what:"Batch deposition (furnace and ALD) tools",ai:"Deposition tools used mostly by DRAM and NAND makers"},
    {symbol:"6920.T",name:"Lasertec",country:"Japan",what:"Photomask and EUV mask-blank inspection tools",ai:"Inspects the EUV masks that leading-edge chips are printed from"},
    {symbol:"NVMI",name:"Nova",country:"Israel",what:"Metrology (measurement) tools for chip production",ai:"Measures films and structures at leading-edge logic and memory fabs"},
    {symbol:"002371.SZ",name:"Naura Technology",country:"China",what:"Etch, deposition, cleaning and furnace tools; China's largest chipmaking-equipment maker",ai:"Equips China's fabs, including those making domestic AI chips"},
    {symbol:"688012.SS",name:"AMEC",country:"China",what:"Etch and MOCVD deposition tools",ai:"Etch tools for Chinese and other fabs"},
    {symbol:"VECO",name:"Veeco",country:"US",what:"Laser annealing, ion-beam and MOCVD deposition tools",ai:"Laser annealing for leading-edge logic, and wet tools for advanced packaging"},
    {symbol:"AIXA.DE",name:"Aixtron",country:"Germany",what:"MOCVD deposition tools for compound semiconductors",ai:"Tools for the lasers in optical transceivers, and for GaN and SiC power chips"},
    {symbol:"ACMR",name:"ACM Research",country:"US",what:"Wafer cleaning, plating and other wet-process tools, mostly sold in China",ai:"Wet-process tools for Chinese fabs"},
    {symbol:"ACLS",name:"Axcelis",country:"US",what:"Ion implanters",ai:"Implanters for power, memory and mature chips; little leading-edge exposure"},
    {symbol:"6361.T",name:"Ebara",country:"Japan",what:"CMP polishers and dry vacuum pumps for fabs, plus industrial pumps",ai:"Polishing tools and vacuum pumps used throughout fabs"},
    {symbol:"6728.T",name:"ULVAC",country:"Japan",what:"Vacuum deposition equipment for chips and displays",ai:"Sputtering and other deposition tools for memory and logic"},
  ]},
  {id:"backend",color:"#a0cbe8",stage:"tools",title:"Test & packaging tools",blurb:"Testers, probe cards, and the bonding, dicing, molding and inspection tools of advanced packaging",companies:[
    {symbol:"6857.T",name:"Advantest",country:"Japan",what:"Automated test equipment for chips",ai:"The leading tester for AI GPUs and HBM"},
    {symbol:"TER",name:"Teradyne",country:"US",what:"Chip testers, and industrial robots",ai:"Tests compute chips and memory"},
    {symbol:"COHU",name:"Cohu",country:"US",what:"Test handlers, contactors and inspection",ai:"Test handlers for AI and HBM chips"},
    {symbol:"2360.TW",name:"Chroma ATE",country:"Taiwan",what:"Test and measurement equipment",ai:"System-level test for AI chips, and power-supply test for AI servers"},
    {symbol:"AEHR",name:"Aehr Test Systems",country:"US",what:"Wafer-level and package burn-in systems",ai:"Burn-in of AI processors, and of silicon carbide power chips"},
    {symbol:"KEYS",name:"Keysight",country:"US",what:"Electronic test and measurement instruments and software",ai:"Test gear for AI data-center links, and chip design simulation"},
    {symbol:"FORM",name:"FormFactor",country:"US",what:"Probe cards and test probes",ai:"Probe cards that test HBM and GPU dies on the wafer"},
    {symbol:"TPRO.MI",name:"Technoprobe",country:"Italy",what:"Probe cards",ai:"Probe cards that test logic and AI chips on the wafer"},
    {symbol:"6871.T",name:"Micronics Japan",country:"Japan",what:"Probe cards",ai:"Probe cards for DRAM and HBM"},
    {symbol:"7729.T",name:"Tokyo Seimitsu",country:"Japan",what:"Wafer probers, dicing and grinding tools, and metrology",ai:"Probers and dicing tools for HBM and advanced packaging"},
    {symbol:"ONTO",name:"Onto Innovation",country:"US",what:"Inspection, metrology and lithography tools, much of it for packaging",ai:"Inspection and lithography for advanced packaging"},
    {symbol:"CAMT",name:"Camtek",country:"Israel",what:"Inspection and metrology tools for advanced packaging",ai:"Inspects HBM stacks and chiplet packages"},
    {symbol:"6146.T",name:"Disco",country:"Japan",what:"Dicing, grinding and polishing tools",ai:"Thins and cuts wafers, including HBM stacks and advanced packages"},
    {symbol:"BESI.AS",name:"BE Semiconductor",country:"Netherlands",what:"Die-attach and hybrid-bonding tools",ai:"Hybrid bonding for future HBM and chip stacking"},
    {symbol:"042700.KS",name:"Hanmi Semiconductor",country:"Korea",what:"Thermo-compression bonders",ai:"Stacks HBM dies"},
    {symbol:"0522.HK",name:"ASMPT",country:"Singapore",what:"Chip assembly and packaging equipment, and surface-mount machines",ai:"Thermo-compression bonders for HBM and advanced packaging"},
    {symbol:"KLIC",name:"Kulicke & Soffa",country:"US",what:"Wire bonders and advanced-packaging bonders",ai:"Thermo-compression and other bonders for advanced packaging"},
    {symbol:"SMHN.DE",name:"SÜSS MicroTec",country:"Germany",what:"Bonding, coating and imprint tools for advanced packaging",ai:"Temporary and hybrid bonders for HBM and chiplet packaging"},
    {symbol:"6315.T",name:"TOWA",country:"Japan",what:"Molding equipment for chip packaging",ai:"Compression molding for HBM stacks and large AI packages"},
  ]},
  {id:"components",color:"#bab0ac",stage:"tools",title:"Equipment parts & subsystems",blurb:"Vacuum, gas, power and handling subsystems that equipment makers build into their tools",companies:[
    {symbol:"MKSI",name:"MKS Instruments",country:"US",what:"Vacuum, gas delivery, power and laser subsystems, plus plating chemistry",ai:"Parts inside nearly every chipmaking tool, and chemistry for package substrates"},
    {symbol:"ICHR",name:"Ichor",country:"US",what:"Gas and fluid delivery subsystems",ai:"Subsystems inside etch and deposition tools"},
    {symbol:"UCTT",name:"Ultra Clean Holdings",country:"US",what:"Gas delivery subsystems, parts cleaning and analytics",ai:"Subsystems and services for chipmaking-tool makers"},
    {symbol:"VACN.SW",name:"VAT Group",country:"Switzerland",what:"Vacuum valves",ai:"Valves on nearly every vacuum chamber in a fab"},
    {symbol:"IFCN.SW",name:"INFICON",country:"Switzerland",what:"Vacuum gauges, leak detectors and gas analysis",ai:"Sensors that monitor chipmaking processes"},
    {symbol:"6383.T",name:"Daifuku",country:"Japan",what:"Material-handling systems, including fab automation",ai:"Systems that move wafers around fabs"},
    {symbol:"6323.T",name:"RORZE",country:"Japan",what:"Wafer-handling robots and equipment front ends",ai:"Robots that load wafers into chipmaking tools"},
  ]},
  {id:"wafers",color:"#b07aa1",stage:"tools",title:"Wafers",blurb:"The silicon and compound-semiconductor wafers every chip starts from",companies:[
    {symbol:"4063.T",name:"Shin-Etsu Chemical",country:"Japan",what:"Silicon wafers, photoresists and other chip materials (and PVC)",ai:"The largest silicon-wafer maker"},
    {symbol:"3436.T",name:"SUMCO",country:"Japan",what:"Silicon wafers",ai:"Leading-edge wafers for logic and memory"},
    {symbol:"6488.TWO",name:"GlobalWafers",country:"Taiwan",what:"Silicon wafers (listed on Taipei's TPEx)",ai:"Among the largest silicon-wafer makers"},
    {symbol:"WAF.DE",name:"Siltronic",country:"Germany",what:"Silicon wafers",ai:"Wafers for logic and memory fabs"},
    {symbol:"SOI.PA",name:"Soitec",country:"France",what:"Engineered wafers such as silicon-on-insulator (SOI)",ai:"Photonics-SOI wafers used in optical transceivers"},
    {symbol:"AXTI",name:"AXT",country:"US",what:"Indium phosphide, gallium arsenide and germanium substrates",ai:"Indium phosphide wafers for the lasers in optical transceivers"},
    {symbol:"IQE.L",name:"IQE",country:"UK",what:"Compound-semiconductor epitaxial wafers",ai:"Epiwafers for lasers and photonics in data-center optics"},
    {symbol:"688234.SS",name:"SICC",country:"China",what:"Silicon carbide substrates",ai:"Silicon carbide for power chips"},
  ]},
  {id:"litho",color:"#d4a6c8",stage:"tools",title:"Photoresists & masks",blurb:"The light-sensitive resists, photomasks and mask blanks used to print chip patterns",companies:[
    {symbol:"4186.T",name:"Tokyo Ohka Kogyo",country:"Japan",what:"Photoresists and process chemicals",ai:"Resists for EUV and other advanced lithography"},
    {symbol:"005290.KQ",name:"Dongjin Semichem",country:"Korea",what:"Photoresists and process chemicals",ai:"Resists and chemicals for Samsung and SK Hynix"},
    {symbol:"7741.T",name:"HOYA",country:"Japan",what:"Mask blanks and glass disk substrates, plus eyeglass lenses and medical optics",ai:"The main supplier of EUV mask blanks"},
    {symbol:"429A.T",name:"Tekscend Photomask",country:"Japan",what:"Photomasks (spun off from Toppan, listed in 2025)",ai:"Photomasks for leading-edge and mature chips"},
    {symbol:"PLAB",name:"Photronics",country:"US",what:"Photomasks for chips and displays",ai:"Masks for mature and mid-range chips; leading-edge masks are mostly made in-house by the chipmakers"},
  ]},
  {id:"materials",color:"#9d7660",stage:"tools",title:"Process chemicals & metals",blurb:"High-purity chemicals, slurries, filters and metal targets consumed in every fab",companies:[
    {symbol:"ENTG",name:"Entegris",country:"US",what:"Filters, purifiers, specialty chemicals and wafer carriers",ai:"Consumables used throughout advanced fabs"},
    {symbol:"Q",name:"Qnity Electronics",country:"US",what:"Chipmaking materials spun off from DuPont in 2025: CMP pads and slurries, photoresists, plating chemicals and packaging materials",ai:"Consumables for leading-edge wafers and advanced packaging"},
    {symbol:"4109.T",name:"Stella Chemifa",country:"Japan",what:"High-purity hydrofluoric acid and fluorine chemicals",ai:"Etching and cleaning chemicals for fabs"},
    {symbol:"5384.T",name:"Fujimi",country:"Japan",what:"Polishing compounds and CMP slurries",ai:"Slurries that flatten wafers between process steps"},
    {symbol:"5016.T",name:"JX Advanced Metals",country:"Japan",what:"Sputtering targets, rolled copper foil and other advanced metals",ai:"Metal targets that deposit the wiring on chips"},
  ]},
  {id:"substrates",color:"#d7b5a6",stage:"tools",title:"Package substrates & materials",blurb:"ABF film, IC substrates, circuit boards and molding materials that carry big AI chips and HBM",companies:[
    {symbol:"2802.T",name:"Ajinomoto",country:"Japan",what:"Food and amino acids, and ABF build-up film",ai:"Its ABF film insulates nearly every high-end chip package substrate"},
    {symbol:"4062.T",name:"Ibiden",country:"Japan",what:"IC package substrates",ai:"Substrates for high-end CPUs and AI accelerators"},
    {symbol:"3037.TW",name:"Unimicron",country:"Taiwan",what:"ABF package substrates and circuit boards",ai:"Substrates for AI chips"},
    {symbol:"ATS.VI",name:"AT&S",country:"Austria",what:"IC substrates and high-end circuit boards",ai:"Substrates for AI accelerators and server CPUs"},
    {symbol:"8046.TW",name:"Nan Ya PCB",country:"Taiwan",what:"ABF and BT package substrates",ai:"Substrates for AI chips and networking chips"},
    {symbol:"3189.TW",name:"Kinsus",country:"Taiwan",what:"IC package substrates",ai:"Substrates for GPUs and networking chips"},
    {symbol:"009150.KS",name:"Samsung Electro-Mechanics",country:"Korea",what:"Multilayer ceramic capacitors, FC-BGA substrates and camera modules",ai:"Substrates for server chips, and capacitors for AI servers"},
    {symbol:"353200.KS",name:"Daeduck Electronics",country:"Korea",what:"Package substrates and circuit boards",ai:"FC-BGA substrates for server and AI chips"},
    {symbol:"222800.KQ",name:"Simmtech",country:"Korea",what:"Package substrates and circuit boards for memory",ai:"Substrates and module boards for DRAM, including server memory"},
    {symbol:"4958.TW",name:"Zhen Ding Technology",country:"Taiwan",what:"Printed circuit boards, mostly for phones, plus IC substrates",ai:"Growing in AI server boards and substrates"},
    {symbol:"002916.SZ",name:"Shennan Circuits",country:"China",what:"Printed circuit boards, substrates and assembly",ai:"Boards for AI servers and networking gear"},
    {symbol:"TTMI",name:"TTM Technologies",country:"US",what:"Printed circuit boards and RF components",ai:"Boards for data-center servers and networking"},
    {symbol:"4004.T",name:"Resonac",country:"Japan",what:"Chemicals and semiconductor materials",ai:"Packaging materials such as die-attach films and underfill"},
    {symbol:"4203.T",name:"Sumitomo Bakelite",country:"Japan",what:"Plastics, including epoxy molding compounds for chips",ai:"Molding compounds that encapsulate chip packages"},
    {symbol:"5706.T",name:"Mitsui Kinzoku",country:"Japan",what:"Copper foil, metals and other materials",ai:"Ultra-thin copper foil for package substrates and AI server boards"},
  ]},
  {id:"design",color:"#59a14f",stage:"chips",title:"Chip design",blurb:"The GPUs, accelerators, CPUs and custom chips that do the computing",companies:[
    {symbol:"NVDA",name:"Nvidia",country:"US",what:"GPUs and complete AI systems, NVLink and InfiniBand/Ethernet networking, CUDA software",ai:"The main AI accelerator vendor; data center is most of its revenue",sec:"NVDA"},
    {symbol:"AMD",name:"AMD",country:"US",what:"Instinct AI GPUs, EPYC server CPUs, plus PC, gaming and embedded chips",ai:"The second GPU supplier; EPYC CPUs host many AI servers",sec:"AMD"},
    {symbol:"AVGO",name:"Broadcom",country:"US",what:"Custom AI chips for hyperscalers (Google's TPUs among them), Ethernet switch chips, plus VMware software",ai:"The leading custom-accelerator designer; its switch chips run AI Ethernet networks",sec:"AVGO"},
    {symbol:"MRVL",name:"Marvell",country:"US",what:"Custom chips for cloud providers and the signal processors inside optical links",ai:"Custom AI silicon and the electro-optics that connect GPU clusters"},
    {symbol:"QCOM",name:"Qualcomm",country:"US",what:"Phone, PC, car and IoT chips, and modem licensing",ai:"Entering data-center AI with its AI200 and AI250 inference accelerators"},
    {symbol:"2454.TW",name:"MediaTek",country:"Taiwan",what:"Phone, TV and connectivity chips",ai:"Building custom AI chips (ASICs) for cloud providers"},
    {symbol:"688256.SS",name:"Cambricon",country:"China",what:"AI accelerator chips",ai:"One of China's main domestic AI chip makers"},
    {symbol:"688041.SS",name:"Hygon",country:"China",what:"x86 server CPUs and GPU-like accelerators (DCUs)",ai:"Domestic data-center CPUs and AI accelerators for China"},
    {symbol:"LSCC",name:"Lattice Semiconductor",country:"US",what:"Small, low-power FPGAs",ai:"Control and security FPGAs on AI server boards"},
    {symbol:"AMBA",name:"Ambarella",country:"US",what:"Edge AI vision processors for cameras and cars",ai:"AI inference at the edge, not in data centers"},
  ]},
  {id:"asic",color:"#8cd17d",stage:"chips",title:"Custom chip (ASIC) design services",blurb:"Design houses that take a customer's chip from specification to a finished design made at a foundry",companies:[
    {symbol:"3661.TW",name:"Alchip",country:"Taiwan",what:"Designs custom chips (ASICs) for clients and has them made at TSMC",ai:"Custom AI accelerators for hyperscalers",twse:"3661"},
    {symbol:"3443.TW",name:"GUC",country:"Taiwan",what:"TSMC-affiliated custom chip (ASIC) design services",ai:"Custom AI chips and HBM and chiplet interfaces",twse:"3443"},
    {symbol:"6526.T",name:"Socionext",country:"Japan",what:"Custom chip (SoC) design",ai:"Custom AI and data-center chips for clients"},
    {symbol:"688521.SS",name:"VeriSilicon",country:"China",what:"Custom chip design services and chip IP (GPU, NPU and video)",ai:"Custom AI chips and NPU IP for Chinese and global clients"},
    {symbol:"3035.TW",name:"Faraday Technology",country:"Taiwan",what:"Custom chip (ASIC) design services and IP; a UMC affiliate",ai:"Custom chips for clients, including data-center designs"},
  ]},
  {id:"connectivity",color:"#499894",stage:"chips",title:"Connectivity chips",blurb:"Retimers, SerDes, optical DSPs and drivers that move data between chips, boards and racks",companies:[
    {symbol:"ALAB",name:"Astera Labs",country:"US",what:"PCIe, CXL and Ethernet retimers, switches and fabric chips",ai:"Connects GPUs, CPUs and memory inside AI servers"},
    {symbol:"CRDO",name:"Credo",country:"US",what:"Active electrical cables and high-speed connectivity chips",ai:"Copper links inside and between AI racks"},
    {symbol:"MXL",name:"MaxLinear",country:"US",what:"Broadband, Wi-Fi and optical interconnect chips",ai:"PAM4 DSPs for 400G and 800G optical modules"},
    {symbol:"SMTC",name:"Semtech",country:"US",what:"Analog, optical and IoT chips",ai:"Drivers, receivers and copper-cable chips for data-center links"},
    {symbol:"MTSI",name:"MACOM",country:"US",what:"Analog, RF and optical semiconductors",ai:"Lasers, drivers and amplifiers for data-center optical links"},
  ]},
  {id:"foundry",color:"#86bcb6",stage:"chips",title:"Foundry",blurb:"Making the chips: leading-edge wafers and advanced packaging",companies:[
    {symbol:"TSM",name:"TSMC",country:"Taiwan",what:"The world's largest contract chipmaker (US-listed shares)",ai:"Makes nearly every leading-edge AI accelerator and runs CoWoS packaging",twse:"2330"},
    {symbol:"INTC",name:"Intel",country:"US",what:"x86 CPUs, and Intel Foundry for outside customers",ai:"Xeon CPUs host many AI servers; its foundry and packaging court AI customers",sec:"INTC"},
    {symbol:"GFS",name:"GlobalFoundries",country:"US",what:"Contract chipmaker on mature (not leading-edge) processes",ai:"Silicon photonics and RF; little direct accelerator exposure"},
    {symbol:"0981.HK",name:"SMIC",country:"China",what:"China's largest contract chipmaker",ai:"Makes China's most advanced domestic chips, reportedly including Huawei's Ascend AI chips"},
    {symbol:"2303.TW",name:"UMC",country:"Taiwan",what:"Contract chipmaker on mature processes",ai:"Mature-node chips that go into servers and networking gear"},
    {symbol:"1347.HK",name:"Hua Hong Semiconductor",country:"China",what:"Contract chipmaker on mature and specialty processes",ai:"Mostly power and specialty chips; indirect AI exposure"},
    {symbol:"TSEM",name:"Tower Semiconductor",country:"Israel",what:"Contract chipmaker for analog, RF and silicon photonics",ai:"Silicon-photonics and SiGe chips inside optical transceivers"},
    {symbol:"6770.TW",name:"Powerchip (PSMC)",country:"Taiwan",what:"Contract chipmaker for memory and logic",ai:"Mature-node logic and memory; developing interposers and wafer stacking for AI chips"},
  ]},
  {id:"memory",color:"#b6992d",stage:"chips",title:"Memory & storage",blurb:"HBM stacked beside each GPU, server DRAM, flash and disks, and the controller and interface chips around them",companies:[
    {symbol:"000660.KS",name:"SK Hynix",country:"Korea",what:"DRAM, HBM and NAND flash",ai:"The leading HBM supplier; HBM is stacked beside each AI accelerator"},
    {symbol:"005930.KS",name:"Samsung Electronics",country:"Korea",what:"DRAM, HBM and NAND, plus a foundry, phones and displays",ai:"A major DRAM and HBM supplier"},
    {symbol:"MU",name:"Micron",country:"US",what:"DRAM including HBM, NAND flash and SSDs",ai:"The US HBM supplier; data-center DRAM and SSDs",sec:"MU"},
    {symbol:"SNDK",name:"Sandisk",country:"US",what:"NAND flash and SSDs (spun off from Western Digital in 2025)",ai:"Enterprise SSDs for training data and inference"},
    {symbol:"285A.T",name:"Kioxia",country:"Japan",what:"NAND flash and SSDs",ai:"Flash for data-center SSDs"},
    {symbol:"2408.TW",name:"Nanya Technology",country:"Taiwan",what:"Standard DRAM",ai:"DRAM prices rise as HBM takes capacity from the largest makers"},
    {symbol:"2344.TW",name:"Winbond",country:"Taiwan",what:"Specialty DRAM, and NOR and NAND flash",ai:"Specialty memory for servers and edge AI devices"},
    {symbol:"2337.TW",name:"Macronix",country:"Taiwan",what:"NOR and NAND flash, and read-only memory",ai:"NOR flash holding the start-up code in servers and other hardware"},
    {symbol:"8299.TWO",name:"Phison",country:"Taiwan",what:"NAND flash controllers and SSDs (listed on Taipei's TPEx)",ai:"Controllers and enterprise SSDs for AI servers"},
    {symbol:"SIMO",name:"Silicon Motion",country:"Taiwan",what:"NAND flash controllers for SSDs and phones (US-listed shares)",ai:"Controllers for enterprise and data-center SSDs"},
    {symbol:"RMBS",name:"Rambus",country:"US",what:"Memory interface chips (DDR5 buffers) and chip IP",ai:"Interface chips on DDR5 server memory modules"},
    {symbol:"688008.SS",name:"Montage Technology",country:"China",what:"Memory interface chips (DDR5 buffers) and PCIe retimers",ai:"Interface chips on server memory modules"},
    {symbol:"WDC",name:"Western Digital",country:"US",what:"Hard-disk drives",ai:"High-capacity drives for cloud and AI data"},
    {symbol:"STX",name:"Seagate",country:"US",what:"Hard-disk drives",ai:"Mass-capacity drives for data centers"},
  ]},
  {id:"analog",color:"#f1ce63",stage:"chips",title:"Power, analog & timing chips",blurb:"Power-delivery, analog, timing and microcontroller chips; data centers are a small but growing share for most",companies:[
    {symbol:"MPWR",name:"Monolithic Power Systems",country:"US",what:"Power-management chips and modules",ai:"Power delivery for GPUs and AI accelerators"},
    {symbol:"IFX.DE",name:"Infineon",country:"Germany",what:"Power semiconductors, microcontrollers and sensors",ai:"Power supplies for AI servers, and 800V data-center power with Nvidia"},
    {symbol:"NVTS",name:"Navitas",country:"US",what:"Gallium nitride and silicon carbide power chips",ai:"Power chips for Nvidia's 800V data-center power"},
    {symbol:"POWI",name:"Power Integrations",country:"US",what:"High-voltage power conversion chips, including GaN",ai:"GaN chips for Nvidia's 800V data-center power"},
    {symbol:"VICR",name:"Vicor",country:"US",what:"Power modules",ai:"Power-delivery modules for AI processors"},
    {symbol:"AOSL",name:"Alpha & Omega Semiconductor",country:"US",what:"Power MOSFETs and power ICs",ai:"Power stages that feed GPUs on AI boards"},
    {symbol:"6963.T",name:"ROHM",country:"Japan",what:"Power semiconductors (including silicon carbide), analog chips and passive parts",ai:"Silicon carbide and GaN power devices; a partner on Nvidia's 800V power"},
    {symbol:"ON",name:"onsemi",country:"US",what:"Silicon carbide and silicon power chips, and image sensors, mostly for cars and industry",ai:"Power chips for AI data centers, including 800V power with Nvidia"},
    {symbol:"SITM",name:"SiTime",country:"US",what:"MEMS timing chips (oscillators and clocks)",ai:"Precision timing for AI servers, switches and optical modules"},
    {symbol:"TXN",name:"Texas Instruments",country:"US",what:"Analog and embedded processing chips",ai:"Power and analog chips in servers; mostly industrial and auto"},
    {symbol:"ADI",name:"Analog Devices",country:"US",what:"Analog, mixed-signal and power chips",ai:"Power and signal chips in data-center and test gear; mostly industrial"},
    {symbol:"STMPA.PA",name:"STMicroelectronics",country:"Switzerland",what:"Microcontrollers, power, analog and sensor chips (Paris listing)",ai:"Power chips for data centers, and silicon photonics for optical links"},
    {symbol:"NXPI",name:"NXP Semiconductors",country:"Netherlands",what:"Car, industrial and IoT chips",ai:"Little data-center exposure; edge AI processors"},
    {symbol:"MCHP",name:"Microchip Technology",country:"US",what:"Microcontrollers, analog chips and FPGAs",ai:"PCIe switches and storage controllers in AI servers; mostly industrial"},
    {symbol:"6723.T",name:"Renesas Electronics",country:"Japan",what:"Microcontrollers and analog/power chips, mostly for cars and industry",ai:"Power and timing chips in servers, and DDR5 memory interface chips"},
  ]},
  {id:"packaging",color:"#d37295",stage:"chips",title:"Packaging & test (OSATs)",blurb:"Outsourced assembly, packaging and testing of finished chips",companies:[
    {symbol:"ASX",name:"ASE Technology",country:"Taiwan",what:"The largest outsourced chip packaging and test company (US-listed shares)",ai:"Advanced packaging and testing for AI chips",twse:"3711"},
    {symbol:"AMKR",name:"Amkor",country:"US",what:"Outsourced chip packaging and test",ai:"Advanced packaging, including a plant in Arizona"},
    {symbol:"600584.SS",name:"JCET Group",country:"China",what:"Outsourced chip packaging and test; mainland China's largest",ai:"Advanced packaging for Chinese and global chip designers"},
    {symbol:"002156.SZ",name:"Tongfu Microelectronics",country:"China",what:"Outsourced chip packaging and test",ai:"AMD's main packaging and test partner"},
    {symbol:"002185.SZ",name:"Tianshui Huatian",country:"China",what:"Outsourced chip packaging and test",ai:"Packaging for Chinese chip designers"},
    {symbol:"6239.TW",name:"Powertech Technology",country:"Taiwan",what:"Memory packaging and test",ai:"Packaging for DRAM and flash, and advanced packaging for logic"},
    {symbol:"067310.KQ",name:"Hana Micron",country:"Korea",what:"Memory packaging, test and modules",ai:"Packaging and test for memory makers"},
    {symbol:"2449.TW",name:"KYEC",country:"Taiwan",what:"Chip testing services",ai:"Tests AI GPUs and accelerators"},
  ]},
  {id:"networking",color:"#f28e2b",stage:"systems",title:"Networking & optics",blurb:"Switches, optics, cables and interconnect that tie GPUs together",companies:[
    {symbol:"ANET",name:"Arista Networks",country:"US",what:"Data-center Ethernet switches and software",ai:"Back-end and front-end networks for AI clusters"},
    {symbol:"CSCO",name:"Cisco",country:"US",what:"Networking equipment and software",ai:"Ethernet switches and optics for AI clusters, and its Silicon One chips"},
    {symbol:"COHR",name:"Coherent",country:"US",what:"Optical transceivers, lasers and materials",ai:"High-speed optics linking GPU clusters"},
    {symbol:"LITE",name:"Lumentum",country:"US",what:"Lasers and optical components",ai:"Lasers inside data-center transceivers, and optical circuit switches"},
    {symbol:"300308.SZ",name:"Innolight",country:"China",what:"Optical transceivers",ai:"A leading supplier of 800G and 1.6T optical modules for AI clusters"},
    {symbol:"300502.SZ",name:"Eoptolink",country:"China",what:"Optical transceivers",ai:"High-speed optical modules for AI data centers"},
    {symbol:"AAOI",name:"Applied Optoelectronics",country:"US",what:"Optical transceivers and lasers",ai:"800G optical modules for hyperscalers"},
    {symbol:"002281.SZ",name:"Accelink",country:"China",what:"Optical components and modules",ai:"Optical modules for data centers and telecom"},
    {symbol:"FN",name:"Fabrinet",country:"US",what:"Contract manufacturer of optical components",ai:"Builds optical transceivers for AI networks"},
    {symbol:"CIEN",name:"Ciena",country:"US",what:"Optical networking systems",ai:"Links between data centers, and optics inside them"},
    {symbol:"NOKIA.HE",name:"Nokia",country:"Finland",what:"Mobile and IP/optical networks (including Infinera since 2025)",ai:"Optical and IP networking for data centers; Nvidia took a stake in 2025"},
    {symbol:"GLW",name:"Corning",country:"US",what:"Optical fiber and cable, and specialty glass",ai:"Fiber inside and between data centers"},
    {symbol:"APH",name:"Amphenol",country:"US",what:"Connectors, cables and sensors",ai:"High-speed interconnect inside AI racks"},
    {symbol:"2345.TW",name:"Accton",country:"Taiwan",what:"Network switches built to customer designs",ai:"Switches for hyperscalers' AI networks",twse:"2345"},
  ]},
  {id:"servers",color:"#ffbe7d",stage:"systems",title:"Servers & racks",blurb:"The manufacturers that build GPUs into servers and full racks",companies:[
    {symbol:"2317.TW",name:"Hon Hai (Foxconn)",country:"Taiwan",what:"The largest electronics contract manufacturer",ai:"Assembles AI servers and full GPU racks",twse:"2317"},
    {symbol:"2382.TW",name:"Quanta",country:"Taiwan",what:"Server and notebook contract manufacturer",ai:"AI servers and racks for hyperscalers",twse:"2382"},
    {symbol:"6669.TW",name:"Wiwynn",country:"Taiwan",what:"Cloud server and rack manufacturer (Wistron affiliate)",ai:"Hyperscalers' AI and general-purpose servers",twse:"6669"},
    {symbol:"3231.TW",name:"Wistron",country:"Taiwan",what:"Electronics contract manufacturer",ai:"GPU baseboards and AI servers",twse:"3231"},
    {symbol:"SMCI",name:"Super Micro Computer",country:"US",what:"Servers and storage systems",ai:"AI servers and liquid-cooled GPU racks"},
    {symbol:"CLS",name:"Celestica",country:"Canada",what:"Electronics manufacturing services, and its own data-center switches",ai:"Builds Ethernet switches and AI racks for hyperscalers"},
    {symbol:"DELL",name:"Dell Technologies",country:"US",what:"Servers, storage and PCs",ai:"AI servers for enterprises and GPU clouds"},
    {symbol:"HPE",name:"Hewlett Packard Enterprise",country:"US",what:"Servers, storage and networking (including Juniper)",ai:"AI systems and data-center networking"},
  ]},
  {id:"power",color:"#e15759",stage:"systems",title:"Power & cooling",blurb:"Electrical and thermal equipment, and power generation, for data centers",companies:[
    {symbol:"VRT",name:"Vertiv",country:"US",what:"Power and thermal management for data centers",ai:"Power distribution, UPS and liquid cooling for AI racks"},
    {symbol:"ETN",name:"Eaton",country:"US",what:"Electrical equipment",ai:"Switchgear, UPS and power distribution for data centers"},
    {symbol:"SU.PA",name:"Schneider Electric",country:"France",what:"Electrical distribution and automation",ai:"Power and cooling for data centers"},
    {symbol:"GEV",name:"GE Vernova",country:"US",what:"Gas turbines, grid and wind equipment",ai:"Turbines and grid equipment for power-hungry data centers"},
    {symbol:"2308.TW",name:"Delta Electronics",country:"Taiwan",what:"Power supplies and thermal management",ai:"Power shelves and cooling for AI servers",twse:"2308"},
  ]},
  {id:"datacenters",color:"#ff9d9a",stage:"capacity",title:"Data centers & GPU clouds",blurb:"Who builds and rents out capacity, beyond the hyperscalers",companies:[
    {symbol:"CRWV",name:"CoreWeave",country:"US",what:"GPU cloud",ai:"Rents Nvidia GPU capacity to AI labs and hyperscalers"},
    {symbol:"NBIS",name:"Nebius",country:"Netherlands",what:"GPU cloud",ai:"AI infrastructure cloud in Europe and the US"},
    {symbol:"EQIX",name:"Equinix",country:"US",what:"Colocation and interconnection data centers",ai:"Hosts AI workloads close to networks"},
    {symbol:"DLR",name:"Digital Realty",country:"US",what:"Data-center real estate (REIT)",ai:"Data halls leased to hyperscalers"},
  ]},
  {id:"miners",color:"#fabfd2",stage:"capacity",title:"AI hosting (ex-bitcoin miners)",blurb:"Bitcoin miners turning their power sites and grid connections into AI data centers",companies:[
    {symbol:"IREN",name:"IREN",country:"Australia",what:"Data centers and a GPU cloud on its own power sites; also mines bitcoin",ai:"Rents Nvidia GPU capacity, including under a multi-year contract with Microsoft"},
    {symbol:"CORZ",name:"Core Scientific",country:"US",what:"Data centers converted from bitcoin mining sites; still mines some bitcoin",ai:"Hosts CoreWeave's GPUs under long-term leases"},
    {symbol:"CIFR",name:"Cipher Digital",country:"US",what:"Data-center developer, formerly Cipher Mining; mines bitcoin",ai:"Leases AI data-center capacity to AWS and to Fluidstack, backed by Google"},
    {symbol:"WULF",name:"TeraWulf",country:"US",what:"Bitcoin miner and data-center developer in New York and Texas",ai:"Leases AI data-center capacity to Fluidstack, backed by Google"},
    {symbol:"GLXY",name:"Galaxy Digital",country:"US",what:"Crypto trading and asset management, and data centers",ai:"Its Helios campus in Texas is leased to CoreWeave"},
    {symbol:"HUT",name:"Hut 8",country:"US",what:"Power and data-center developer; majority owner of the miner American Bitcoin",ai:"Building AI data-center campuses on its power sites"},
    {symbol:"RIOT",name:"Riot Platforms",country:"US",what:"Bitcoin miner with large Texas power sites",ai:"Developing its Texas sites for AI and high-performance computing"},
    {symbol:"CLSK",name:"CleanSpark",country:"US",what:"Bitcoin miner with sites across the US",ai:"Developing its power sites for AI data centers"},
    {symbol:"BTDR",name:"Bitdeer",country:"Singapore",what:"Bitcoin miner and maker of mining chips and rigs",ai:"Converting some of its sites to AI data centers, and runs an AI cloud"},
    {symbol:"HIVE",name:"HIVE Digital",country:"Canada",what:"Bitcoin miner with hydro-powered sites",ai:"Runs a GPU cloud, BUZZ HPC, alongside mining"},
    {symbol:"BTBT",name:"Bit Digital",country:"US",what:"Ether treasury and staking",ai:"Majority owner of WhiteFiber, an AI cloud and data-center company"},
  ]},
  {id:"buyers",color:"#17becf",stage:"capacity",title:"Hyperscalers (the buyers)",blurb:"The largest buyers of all of the above; their capex and guidance are on Compute & capex",companies:[
    {symbol:"MSFT",name:"Microsoft",country:"US",what:"Azure cloud, software, and OpenAI's main partner",ai:"Buys GPUs and builds data centers; capex on Compute & capex"},
    {symbol:"GOOGL",name:"Alphabet",country:"US",what:"Google Cloud, search, YouTube, and its own TPUs",ai:"Buys GPUs, designs TPUs with Broadcom; capex on Compute & capex"},
    {symbol:"AMZN",name:"Amazon",country:"US",what:"AWS cloud and retail, and its own Trainium chips",ai:"Buys GPUs, designs Trainium; capex on Compute & capex"},
    {symbol:"META",name:"Meta",country:"US",what:"Facebook, Instagram, WhatsApp, and its own MTIA chips",ai:"Buys GPUs for its own models; capex on Compute & capex"},
    {symbol:"ORCL",name:"Oracle",country:"US",what:"Oracle Cloud Infrastructure and enterprise software",ai:"Builds GPU capacity for OpenAI and others; capex on Compute & capex"},
  ]},
];
export const CHAIN_SYMBOLS=[...new Set(SEGMENTS.flatMap(s=>s.companies.map(c=>c.symbol)))];
export const chainSeriesId=(symbol:string)=>`chain:${symbol}`;
export const CHAIN_PRICES:PriceList={source:"chain",symbols:CHAIN_SYMBOLS,id:chainSeriesId};
export const chainCompany=(symbol:string)=>SEGMENTS.flatMap(s=>s.companies).find(c=>c.symbol===symbol);
export const CHAIN_WINDOWS=["1D","1M","YTD","1Y"] as const satisfies readonly Window[];
export type ChainWindow=typeof CHAIN_WINDOWS[number];

// What the map shows per company and per basket (computed on the server from stored series; the pages get only these rows).
// revenue: the latest reported period's growth on a year earlier, where AI Pulse stores the company's revenue.
// marketCap: in US dollars, as of capAt (the latest price fetch); capLocal: the same in the cap's own currency.
export type ChainRow=ChainCompany&{close:number|null;currency:string|null;date:string|null;returns:Record<ChainWindow,number|null>;
  revenue:{label:string;yoy:number|null;source:"SEC"|"MOPS"}|null;marketCap:number|null;capLocal:{value:number;currency:string}|null;capAt:string|null};
// marketCap: the basket's companies' combined market cap in US dollars (those with one).
export type ChainSegment=Omit<Segment,"companies">&{companies:ChainRow[];basket:Record<ChainWindow,number|null>;priced:number;marketCap:number|null};
export type ChainView={asOf:string|null;segments:ChainSegment[]};
// A company's MOPS code: its twse field, or the code in a Taipei listing's symbol (2330.TW, 8299.TWO).
export const twseCode=(c:ChainCompany)=>c.twse??/^(\d{4})\.TWO?$/.exec(c.symbol)?.[1];
const mean=(xs:(number|null)[])=>{const v=xs.filter((x):x is number=>x!=null);return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;};

// The map from stored series. Each basket's companies are listed largest market cap first (those without one last, in the
// catalog's order). A basket's return is the equal-weighted average of its members' returns in their own currencies, over the
// members with prices for the window.
export function chainView(series:Record<string,Series>):ChainView{
  const sec=new Map(companyCapex(series,SUPPLIERS,revenueSeriesId).map(r=>[r.ticker,r])),twse=new Map(taiwanRows(series,TAIWAN).map(r=>[r.code,r]));
  let asOf:string|null=null;
  const segments=SEGMENTS.map(seg=>{
    const companies=seg.companies.map((c):ChainRow=>{
      const s=series[chainSeriesId(c.symbol)],last=lastPoint(s);
      if(last&&(!asOf||last.date>asOf))asOf=last.date;
      const fromSec=c.sec?sec.get(c.sec):undefined,code=twseCode(c),fromTw=code?twse.get(code):undefined;
      const revenue=fromTw?{label:monthName(fromTw.month),yoy:fromTw.yoy,source:"MOPS" as const}
        :fromSec?{label:fromSec.fiscal,yoy:fromSec.yoy,source:"SEC" as const}:null;
      const m=s?.meta??{},usd=typeof m.marketCapUsd==="number"?m.marketCapUsd:null;
      return {...c,close:last?.value??null,currency:(m.currency as string|undefined)??null,date:last?.date??null,
        returns:Object.fromEntries(CHAIN_WINDOWS.map(w=>[w,windowReturn(s,w)])) as Record<ChainWindow,number|null>,revenue,
        marketCap:usd,capLocal:usd!=null&&typeof m.marketCap==="number"&&typeof m.capCurrency==="string"?{value:m.marketCap,currency:m.capCurrency}:null,capAt:usd!=null?(m.capAt as string|undefined)??null:null};
    }).map((c,i)=>({c,i})).sort((a,b)=>(b.c.marketCap??-1)-(a.c.marketCap??-1)||a.i-b.i).map(x=>x.c);
    const caps=companies.flatMap(c=>c.marketCap!=null?[c.marketCap]:[]);
    return {id:seg.id,color:seg.color,stage:seg.stage,title:seg.title,blurb:seg.blurb,companies,priced:companies.filter(c=>c.close!=null).length,
      marketCap:caps.length?caps.reduce((a,b)=>a+b,0):null,basket:Object.fromEntries(CHAIN_WINDOWS.map(w=>[w,mean(companies.map(c=>c.returns[w]))])) as Record<ChainWindow,number|null>};
  });
  return {asOf,segments};
}
