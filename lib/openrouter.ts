import { z } from "zod";
import { addDays, type Series } from "./series";

// OpenRouter: the API router many developers and coding agents send model calls through. Its rankings page
// (openrouter.ai/rankings) reads three JSON endpoints that answer without an account: the weekly tokens of each week's top
// models over the past year, every model's tokens over the trailing week, and the top apps. They are not a documented API,
// so the parsers check the shapes, and a refresh that finds them changed keeps the stored copy. Tokens are prompt plus
// completion. OpenRouter is one window on demand (developers, agents, open models), not the whole market.
export const OPENROUTER={chart:"https://openrouter.ai/api/frontend/v1/rankings/model-rankings-chart",models:"https://openrouter.ai/api/frontend/v1/rankings/models?view=week",
  apps:"https://openrouter.ai/api/frontend/v1/rankings/apps",page:"https://openrouter.ai/rankings"};
export const OR_TOTAL="openrouter:tokens";
export const orLabSeriesId=(lab:string)=>`openrouter:lab:${lab}`;

export type Region="US"|"China"|"Europe"|"Other";
// Labs by the model slug's prefix (openai/gpt-…), with where each is based. A prefix not listed keeps its own name.
const LAB_LIST:Record<string,[string,Region]>={anthropic:["Anthropic","US"],openai:["OpenAI","US"],google:["Google","US"],"x-ai":["xAI","US"],meta:["Meta","US"],
  "meta-llama":["Meta","US"],nvidia:["NVIDIA","US"],microsoft:["Microsoft","US"],amazon:["Amazon","US"],perplexity:["Perplexity","US"],"arcee-ai":["Arcee","US"],
  thinkingmachines:["Thinking Machines","US"],liquid:["Liquid AI","US"],inception:["Inception","US"],poolside:["Poolside","US"],deepseek:["DeepSeek","China"],
  "z-ai":["Z.ai","China"],qwen:["Alibaba (Qwen)","China"],alibaba:["Alibaba (Qwen)","China"],minimax:["MiniMax","China"],moonshotai:["Moonshot","China"],
  tencent:["Tencent","China"],stepfun:["StepFun","China"],xiaomi:["Xiaomi","China"],bytedance:["ByteDance","China"],"bytedance-seed":["ByteDance","China"],
  baai:["BAAI","China"],mistralai:["Mistral","Europe"],"black-forest-labs":["Black Forest Labs","Europe"],cohere:["Cohere","Other"],upstage:["Upstage","Other"],
  openrouter:["OpenRouter (routers)","Other"],stealth:["Stealth (unnamed)","Other"]};
export const OTHERS="others";
export function labOf(slug:string):LabInfo{
  if(slug==="Others")return {id:OTHERS,name:"Outside the week's top 9",region:"Other"};
  const prefix=slug.split("/")[0].toLowerCase(),known=LAB_LIST[prefix],name=known?.[0]??prefix;
  return {id:name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),name,region:known?.[1]??"Other"};
}

const chartSchema=z.object({data:z.object({data:z.array(z.object({x:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),ys:z.record(z.string(),z.number())})).min(1)})});
const modelSchema=z.object({date:z.string(),model_permaslug:z.string(),total_prompt_tokens:z.number(),total_completion_tokens:z.number(),count:z.number(),change:z.number().nullable().optional()}).passthrough();
const modelsSchema=z.object({data:z.array(modelSchema).min(1)});
const appSchema=z.object({total_tokens:z.union([z.string(),z.number()]),total_requests:z.number(),rank:z.number(),
  app:z.object({title:z.string().nullable(),main_url:z.string().nullable().optional(),origin_url:z.string().nullable().optional(),categories:z.array(z.string()).nullable().optional()}).passthrough()}).passthrough();
const appsSchema=z.object({data:z.object({day:z.array(appSchema),week:z.array(appSchema),month:z.array(appSchema)})});
const shape=(what:string,e:z.ZodError)=>new Error(`OpenRouter's ${what} changed shape (${e.issues[0]?.path.join(".")||"top level"}: ${e.issues[0]?.message}).`);

// The weekly chart: each week (its Monday) with its total and its tokens by lab (the week's top 9 models by their labs, the
// rest as "others"), and the labs' names.
export type Week={date:string;total:number;byLab:Record<string,number>};
export type LabInfo={id:string;name:string;region:Region};
export function parseChart(json:unknown):{weeks:Week[];labs:Record<string,LabInfo>}{
  const p=chartSchema.safeParse(json);if(!p.success)throw shape("weekly chart",p.error);
  const labs:Record<string,LabInfo>={};
  const weeks=p.data.data.data.map(w=>{
    const byLab:Record<string,number>={};
    for(const [slug,v] of Object.entries(w.ys)){const l=labOf(slug);labs[l.id]=l;byLab[l.id]=(byLab[l.id]??0)+v;}
    return {date:w.x,total:Object.values(w.ys).reduce((a,v)=>a+v,0),byLab};
  }).sort((a,b)=>a.date.localeCompare(b.date));
  return {weeks,labs};
}

// The trailing week, every model: the total, the labs and regions, and the top models.
export type ModelRow={slug:string;lab:string;tokens:number;requests:number;change:number|null};
export type Snapshot={day:string;total:number;models:number;labs:{id:string;name:string;region:Region;tokens:number}[];top:ModelRow[]};
export function parseModels(json:unknown,top=15):Snapshot{
  const p=modelsSchema.safeParse(json);if(!p.success)throw shape("model list",p.error);
  const day=p.data.data.reduce((m,r)=>r.date>m?r.date:m,"").slice(0,10),rows=p.data.data.filter(r=>r.date.slice(0,10)===day);
  const labs=new Map<string,{id:string;name:string;region:Region;tokens:number}>(),models:ModelRow[]=[];
  for(const r of rows){
    const tokens=r.total_prompt_tokens+r.total_completion_tokens,l=labOf(r.model_permaslug);
    const x=labs.get(l.id)??{...l,tokens:0};x.tokens+=tokens;labs.set(l.id,x);
    models.push({slug:r.model_permaslug,lab:l.name,tokens,requests:r.count,change:r.change??null});
  }
  return {day,total:models.reduce((a,m)=>a+m.tokens,0),models:models.length,labs:[...labs.values()].sort((a,b)=>b.tokens-a.tokens),
    top:models.sort((a,b)=>b.tokens-a.tokens).slice(0,top)};
}

// Ranked by tokens here: OpenRouter's own rank field skips apps it hides from the list.
export type AppRow={rank:number;title:string;url:string|null;tokens:number;requests:number;categories:string[]};
export function parseApps(json:unknown):Record<"day"|"week"|"month",AppRow[]>{
  const p=appsSchema.safeParse(json);if(!p.success)throw shape("app list",p.error);
  const rows=(list:z.infer<typeof appSchema>[])=>list.map(a=>({rank:a.rank,title:a.app.title??"Untitled",url:a.app.main_url??a.app.origin_url??null,tokens:Number(a.total_tokens),
    requests:a.total_requests,categories:a.app.categories??[]})).filter(a=>Number.isFinite(a.tokens)).sort((a,b)=>b.tokens-a.tokens).map((a,i)=>({...a,rank:i+1}));
  return {day:rows(p.data.data.day),week:rows(p.data.data.week),month:rows(p.data.data.month)};
}

// Weeks laid over the stored history. A week's tokens only grow as it fills in, so where both have a week the larger value
// wins: the week in progress takes each day's newer, larger total; a week stored complete keeps its value when a later
// window cuts it short. The window's first week is left out unless already stored, since the window starts mid-week.
export function mergeWeeks(stored:Series|undefined,fresh:{date:string;value:number}[]):{dates:string[];values:number[]}{
  const by=new Map<string,number>();
  stored?.dates.forEach((d,i)=>by.set(d,stored.values[i]));
  fresh.forEach((w,i)=>{if(i===0&&!by.has(w.date))return;by.set(w.date,Math.max(by.get(w.date)??0,w.value));});
  const dates=[...by.keys()].sort();
  return {dates,values:dates.map(d=>by.get(d)!)};
}
// A week (its Monday) is complete once the day after its Sunday has been reached.
export const weekComplete=(monday:string,today:string)=>addDays(monday,7)<=today;
