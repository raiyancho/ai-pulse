// The Power page's shared vocabulary: fuel groups (how EIA technologies and each ISO's fuel codes are counted), US states,
// and small number helpers. Pure.
export const FUELS=["solar","storage","wind","hybrid","gas","nuclear","coal","hydro","other","unknown"] as const;
export type Fuel=typeof FUELS[number];
export const FUEL_NAMES:Record<Fuel,string>={solar:"Solar",storage:"Storage",wind:"Wind",hybrid:"Hybrid",gas:"Gas",nuclear:"Nuclear",coal:"Coal",hydro:"Hydro",other:"Other",unknown:"Not disclosed"};
export const FUEL_COLORS:Record<Fuel,string>={solar:"#eda100",storage:"#6250d6",wind:"#1baf7a",hybrid:"#b8860b",gas:"#e34948",nuclear:"#2a78d6",coal:"#5d5d5d",hydro:"#20b2aa",other:"#a0522d",unknown:"#b0b0b0"};

// EIA's technology names (Form 860), else its energy-source code.
const EIA_TECH:[RegExp,Fuel][]=[[/^solar/i,"solar"],[/batter|flywheel|storage/i,"storage"],[/wind/i,"wind"],[/natural gas|other gases/i,"gas"],
  [/^nuclear/i,"nuclear"],[/coal|petroleum coke/i,"coal"],[/hydroelectric/i,"hydro"]];
const EIA_CODE:Record<string,Fuel>={SUN:"solar",MWH:"storage",WND:"wind",NG:"gas",OG:"gas",NUC:"nuclear",BIT:"coal",SUB:"coal",LIG:"coal",RC:"coal",ANT:"coal",WC:"coal",PC:"coal",WAT:"hydro"};
export function eiaFuel(technology:string,code=""):Fuel{
  if(/pumped storage/i.test(technology))return "storage";
  for(const [re,f] of EIA_TECH)if(re.test(technology))return f;
  return EIA_CODE[code.trim().toUpperCase()]??(technology.trim()||code.trim()?"other":"unknown");
}
// The gas technologies, for the turbine question: combined cycle, simple-cycle turbines, engines.
export type GasKind="cc"|"ct"|"engine"|"other";
export const GAS_NAMES:Record<GasKind,string>={cc:"Combined cycle",ct:"Combustion turbines",engine:"Reciprocating engines",other:"Other gas"};
export const gasKind=(technology:string):GasKind=>/combined cycle/i.test(technology)?"cc":/combustion turbine/i.test(technology)?"ct":/internal combustion/i.test(technology)?"engine":"other";

// A fuel or technology as an ISO's queue file writes it (MISO, SPP, CAISO, NYISO, ERCOT): words or the ISO's codes. Several
// fuels in one project ("Solar/Storage", or CAISO's Fuel-1…3) make it a hybrid.
const ISO_TEXT:[RegExp,Fuel][]=[[/^hybrid$/i,"hybrid"],[/solar|photovoltaic|^pv$|^s$|^sol$/i,"solar"],[/batter|storage|^es$|^ba$|flywheel/i,"storage"],
  [/wind|^w$|^osw$|^win$|^wt$/i,"wind"],[/nuclear|^nuc$|^nu$|smr/i,"nuclear"],[/coal|^c$/i,"coal"],[/hydro|^h$|^wat$|^ps$/i,"hydro"],
  [/gas|^ng$|^ct|^cc$|combined cycle|combustion|turbine|reciprocating|rice|engine|^gt$|^ic$|^st$|thermal|diesel|oil|^d$|^ff$|^fo$|fuel cell|^gas$/i,"gas"]];
const one=(x:string):Fuel=>{for(const [re,f] of ISO_TEXT)if(re.test(x))return f;return "other";};
export function isoFuel(...texts:string[]):Fuel{
  const parts=texts.flatMap(x=>x.split(/[/\\+&,]|\band\b/i)).map(x=>x.trim()).filter(Boolean);
  if(!parts.length)return "unknown";
  const set=new Set(parts.map(one));
  return set.size>1?"hybrid":[...set][0];
}

export const STATES:Record<string,string>={AL:"Alabama",AK:"Alaska",AZ:"Arizona",AR:"Arkansas",CA:"California",CO:"Colorado",CT:"Connecticut",DE:"Delaware",DC:"District of Columbia",
  FL:"Florida",GA:"Georgia",HI:"Hawaii",ID:"Idaho",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",
  MI:"Michigan",MN:"Minnesota",MS:"Mississippi",MO:"Missouri",MT:"Montana",NE:"Nebraska",NV:"Nevada",NH:"New Hampshire",NJ:"New Jersey",NM:"New Mexico",NY:"New York",
  NC:"North Carolina",ND:"North Dakota",OH:"Ohio",OK:"Oklahoma",OR:"Oregon",PA:"Pennsylvania",RI:"Rhode Island",SC:"South Carolina",SD:"South Dakota",TN:"Tennessee",
  TX:"Texas",UT:"Utah",VT:"Vermont",VA:"Virginia",WA:"Washington",WV:"West Virginia",WI:"Wisconsin",WY:"Wyoming",PR:"Puerto Rico"};
// A state as its two-letter code ("" when it isn't one).
export const stateCode=(s:string)=>{const t=s.trim().toUpperCase();return STATES[t]?t:Object.entries(STATES).find(([,n])=>n.toUpperCase()===t)?.[0]??"";};

export const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
export const num=(s:string|number|undefined|null)=>{if(s==null)return null;const v=typeof s==="number"?s:Number(String(s).replace(/[,$\s]/g,""));return Number.isFinite(v)&&String(s).trim()!==""?v:null;};
export function median(xs:number[]):number|null{if(!xs.length)return null;const s=[...xs].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
// Whole months from one YYYY-MM(-DD) to another.
export const monthIndex=(d:string)=>Number(d.slice(0,4))*12+Number(d.slice(5,7))-1;
export const monthsBetween=(a:string,b:string)=>monthIndex(b)-monthIndex(a);
