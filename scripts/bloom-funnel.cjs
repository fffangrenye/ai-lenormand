// Read normalized bloom_funnel log objects from NDJSON stdin. No IDs in output.
require("./typescript-register.cjs");
const {steps,sources}=require("../lib/bloom/events.ts");
const {bloomEdge}=require("../workers/flora-site/bloom.ts");
const assert=require("node:assert/strict");
const counts=new Map();
function add(row){
 if(row?.event!=="bloom_funnel"||!Array.isArray(row.steps)||!sources.includes(row.first)||!sources.includes(row.channel))return;
 if(typeof row.visitor!=="string"||typeof row.session!=="string")return;
 for(const step of row.steps){
   if(!steps.includes(step))continue;
   const key=[row.first,row.channel,step].join("/");
   if(!counts.has(key))counts.set(key,{visitors:new Set(),sessions:new Set()});
   const item=counts.get(key);item.visitors.add(row.visitor);item.sessions.add(row.session);
 }
}
function report(){
 return Object.fromEntries(Array.from(counts,([key,value])=>[key,{visitors:value.visitors.size,sessions:value.sessions.size}]));
}
async function test(){
 const url="https://floralenormand.site/api/bloom/events";
 const req=input=>new Request(url,{method:"POST",headers:{"Content-Type":"application/json",Origin:new URL(url).origin},body:JSON.stringify(input)});
 const input={first:"threads",channel:"share",visitor:crypto.randomUUID(),session:crypto.randomUUID(),events:["visit","ready","ready","p7"],ignored:"must not reach logs"};
 const env={BLOOM_ENTRY:"1",BLOOM_EVENTS:"1",BLOOM_TRAFFIC:{limit:async()=>({success:true})},FLORA_API:{fetch(){throw Error("ledger cannot be used")}}};
 const log=console.info;
 try{
   console.info=row=>{assert(!JSON.stringify(row).includes("must not"));add(row)};
   for(let i=0;i<2;i++)assert.equal((await bloomEdge(req(input),env)).status,202);
   assert.equal((await bloomEdge(req({...input,events:["question"]}),env)).status,400);
   assert.equal((await bloomEdge(req(input),{...env,BLOOM_EVENTS:"0"})).status,404);
   assert.deepEqual(report()["threads/share/ready"],{visitors:1,sessions:1});
 }finally{console.info=log}
}
(async()=>{
 if(process.argv.includes("--test"))await test();
 else for await(const line of require("node:readline").createInterface({input:process.stdin})){
   if(line.trim())add(JSON.parse(line));
 }
 console.log(JSON.stringify(report(),null,2));
})().catch(e=>{console.error(e.name);process.exitCode=1});
