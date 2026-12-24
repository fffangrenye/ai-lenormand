import {campaign} from "../../lib/bloom/campaign";
import {sources,steps} from "../../lib/bloom/events";
import {guardApi} from "./traffic";
type Edge={BLOOM_ENTRY?:unknown;BLOOM_EVENTS?:unknown;BLOOM_TRAFFIC?:unknown;BLOOM_TOTAL?:unknown;FLORA_API:{fetch(request:Request):Promise<Response>}};
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export async function bloomEdge(request:Request,env:Edge){
  const url=new URL(request.url);
  const error=(status:number)=>Response.json({code:"BLOOM_PAUSED"},{status,headers:{"Cache-Control":"private, no-store","Retry-After":"60"}});
  const enabled=env.BLOOM_ENTRY==="1";
  if(url.pathname==="/api/bloom/config"&&request.method==="GET"){
    return Response.json({enabled,active:campaign(Date.now()).phase==="open",events:enabled&&env.BLOOM_EVENTS==="1"},{headers:{"Cache-Control":"public, max-age=45"}});
  }
  if(!enabled)return error(503);
  const rate=env.BLOOM_TRAFFIC as {limit(input:{key:string}):Promise<{success:boolean}>}|undefined;
  if(!rate)return error(503);
  const event=url.pathname==="/api/bloom/events";
  const ip=request.headers.get("cf-connecting-ip")||"unknown";
  if(!(await rate.limit({key:(event?"metrics:":"read:")+ip})).success)return error(429);
  if(event){
    if(env.BLOOM_EVENTS!=="1")return error(404);
    if(request.method!=="POST"||request.headers.get("dnt")==="1")return error(403);
    const rejected=await guardApi(request,{});
    if(rejected)return rejected;
    try{
      const {visitor,session,channel,first,events}=await request.json() as {
        visitor:string;session:string;channel:typeof sources[number];first:typeof sources[number];events:typeof steps[number][]
      };
      if(typeof visitor!=="string"||typeof session!=="string"||!uuid.test(visitor)||!uuid.test(session)||
         !sources.includes(channel)||!sources.includes(first)||!Array.isArray(events)||!events.length||
         events.length>steps.length||events.some(e=>!steps.includes(e)))return error(400);
      // Workers Logs only. Deduplicate by session + event when querying.
      console.info({event:"bloom_funnel",visitor,session,channel,first,steps:Array.from(new Set(events))});
      return Response.json({accepted:true},{status:202,headers:{"Cache-Control":"no-store"}});
    }catch{return error(400)}
  }
  if(url.pathname!=="/api/flora/bloom-2026"||request.method!=="GET"||(url.search&&url.search!=="?status=1"))return error(404);
  const total=env.BLOOM_TOTAL as typeof rate|undefined;
  if(!total||!(await total.limit({key:url.search?"status":"report"})).success)return error(429);
  try{
    const r=await env.FLORA_API.fetch(request);
    const headers=new Headers(r.headers);
    headers.set("Cache-Control","private, no-store");
    return new Response(r.body,{status:r.status,headers});
  }catch{return error(503)}
}
