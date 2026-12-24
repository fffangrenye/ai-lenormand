// Test-only Worker, no route to any external service. All data is synthetic.
const assert=require("node:assert/strict"),fs=require("node:fs");
const {Miniflare,convertV4MiniflareOptions}=require("miniflare");
const code=require("esbuild").buildSync({stdin:{resolveDir:process.cwd(),contents:`
import {BloomStore} from "./workers/flora-api/bloom";
import {schema} from "./workers/flora-api/schema";
import {costIndexes} from "./workers/flora-api/cost-indexes";
import {readingTrashMigration} from "./lib/paid-local/reading-trash-migration";
import {END} from "./lib/bloom/model";
let now=Date.parse(END)+100;
export class Test {
 constructor(ctx){
  this.sql=ctx.storage.sql;
  if(!this.sql.exec("SELECT name FROM sqlite_master WHERE name='local_users'").toArray().length){
    this.sql.exec(schema);this.sql.exec(costIndexes);this.sql.exec(readingTrashMigration);
  }
  this.bloom=new BloomStore(ctx.storage);
 }
 async fetch(req){
  const [_,mode,user,input]=new URL(req.url).pathname.split("/");
  const run=(sql,...args)=>this.sql.exec(sql,...args).toArray();
  if(mode==="seed"){
    const n=Number(input),at="2026-09-22T11:00:00.000Z";
    run("INSERT INTO local_users VALUES(?,?,'new',?)",user,"demo",at);
    run("INSERT INTO credit_batches(id,user_id,source,event_key,quantity,created_at) VALUES(?,?,'test',?,5000,?)",user,user,user,at);
    run("INSERT INTO local_projects(id,user_id,title,created_at,updated_at,last_opened_at) VALUES(?,?,'demo',?,?,?)",user,user,at,at,at);
    for(let i=0;i<n;i++){
      const id=user+"-"+i;
      run("INSERT INTO paid_readings(id,user_id,request_key,question,spread,cards_json,state,result_json,created_at) VALUES(?,?,?,'secret 最近一直在断联，他会主动联系我吗？有机会复合吗？','three_card',?,'completed',json_object('text','secret 事业'),?)",id,user,id,JSON.stringify([{number:1},{number:2},{number:24}]),at);
      run("INSERT INTO local_reading_projects VALUES(?,?)",id,user);
      run("INSERT INTO reading_runs VALUES(?,?,?,'completed',0,?)",id,id,user,at);
      for(const kind of ["reserve","consume"])run("INSERT INTO credit_ledger VALUES(?,?,?,?,?,0,0,0,'',?)",kind+id,user,user,kind+":"+id,kind,at);
      if(i%2===0)run("INSERT INTO paid_follow_ups VALUES(?,?,?,'question','completed','answer',0,'',?)",id,id,id,at);
    }
    for(let i=0;i<Math.min(n,24);i++){
      const date="2026-10-"+String(i+1).padStart(2,"0");
      run("INSERT INTO daily_check_ins VALUES(?,?,24,'{}','{}',?)",user,date,date+"T06:00:00Z");
    }
    return Response.json(true);
  }
  if(mode==="trash"){run("UPDATE paid_readings SET deleted_at='2026-12-30' WHERE user_id=?",user);return Response.json(true)}
  if(mode==="normal")return Response.json(run("SELECT sum(quantity-reserved-consumed) AS balance FROM credit_batches WHERE user_id=? AND revoked=0",user));
  let cost;
  const save=console.info;
  console.info=(_,data)=>cost=JSON.parse(data);
  try{
    if(mode!=="burst")now+=1100;
    const r=this.bloom.open(user,"2026-01-01",now);
    const data=await r.json();
    return Response.json({cost,data,status:r.status});
  }finally{console.info=save}
 }
}
export default {fetch(request,env){return env.LEDGER.get(env.LEDGER.idFromName("test")).fetch(request)}}
`},bundle:true,write:false,format:"esm",platform:"browser"}).outputFiles[0].text;
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"bloom-test",modules:true,compatibilityDate:"2026-09-04",script:code,durableObjects:{LEDGER:{className:"Test",useSQLite:true}}}]}));
async function call(route){
 const start=performance.now(),r=await mf.dispatchFetch("https://local.test/"+route);
 if(r.status!==200)throw Error((await r.text()).slice(0,600));
 const result=await r.json();return {...result,ms:performance.now()-start};
}
function stats(a){
 const t=a.map(x=>x.ms).sort((a,b)=>a-b);
 return {n:t.length,p50:+t[Math.ceil(t.length*.50)-1].toFixed(2),p95:+t[Math.ceil(t.length*.95)-1].toFixed(2),errors:a.filter(x=>x.status&&x.status!==200).length};
}
async function main(){
 await call("seed/same/20");
 const same=await Promise.all(Array.from({length:6},()=>call("report/same")));
 assert.equal(same.filter(x=>x.cost.kind==="cold").length,1);
 assert.equal(same[0].data.total,80);assert.equal(same[0].data.followUps,10);
 assert.deepEqual(same[0].data.words.map(w=>w.name).sort(),["主动联系","断联","复合"].sort());
 assert(same[0].data.words.every(w=>w.count===20));
 assert.equal(same[0].data.flower,"F01");assert(!JSON.stringify(same[0].data).includes("secret"));
 await call("trash/same");
 const deleted=await call("report/same");assert.equal(deleted.data.readings,0);assert.equal(deleted.data.total,20);
 const result={same:same.map(x=>x.cost.kind),cold:same.find(x=>x.cost.kind==="cold").cost,hit:same.find(x=>x.cost.kind==="hit").cost};
 for(const n of [1,20,200,1000,1501]){
   await call("seed/u"+n+"/"+n);
   const a=await call("report/u"+n);
   if(n<=1500){assert.equal(a.data.readings,n);assert.equal(a.data.followUps,Math.ceil(n/2))}
   else assert.equal(a.data.code,"BLOOM_BIG");
   result[n]=a.cost;
 }
 // Guard the measured benefit with headroom for small cursor count variations.
 for(const n of [20,200,1000]){
   assert(result[n].reads>0 && result[n].reads<=7.5*n+30, "unexpected first-read cost: "+n);
   assert.equal(result[n].writes,5);
 }
 assert.equal(result.hit.reads,1);assert.equal(result.hit.writes,0);
 assert.equal(result[1501].writes,0);
 for(let i=0;i<40;i++)await call("seed/load"+i+"/20");
 const many=fn=>Promise.all(Array.from({length:40},(_,i)=>fn(i)));
 const normal=()=>call("normal/same");
 await normal();result.baseline=stats(await many(normal));
 const mixed=await many(i=>Promise.all([normal(),call("report/load"+i)]));
 assert(mixed.every(([a,b])=>a[0].balance===5000&&b.status===200));
 result.mixed=stats(mixed.map(x=>x[0]));result.first=stats(mixed.map(x=>x[1]));
 result.repeat=stats(await many(i=>call("report/load"+i)));
 for(let i=0;i<40;i++)await call("seed/burst"+i+"/20");
 const guard=await many(i=>Promise.all([normal(),call("burst/burst"+i)]));
 result.guarded=stats(guard.map(x=>x[0]));
 result.rejected=guard.filter(([,x])=>x.status===429).length;
 assert(result.rejected>=36);
 assert(guard.every(([a])=>a[0].balance===5000));
 // Advance one logical minute, then freeze arrival time for a 5,000-user spike.
 for(let i=0;i<55;i++)await call("report/same");
 for(let i=0;i<4;i++)await call("seed/spike"+i+"/20");
 const spike={total:0,allowed:0,limited:0,errors:0,reads:0,writes:0};
 for(let offset=0;offset<5000;offset+=100){
   const batch=await Promise.all(Array.from({length:100},(_,i)=>call("burst/spike"+(i+offset))));
   for(const a of batch){
     spike.total++;spike.reads+=a.cost.reads;spike.writes+=a.cost.writes;
     if(a.status===429)spike.limited++;else if(a.status===200)spike.allowed++;else spike.errors++;
   }
 }
 result.spike=spike;assert.equal(spike.allowed,4);assert.equal(spike.limited,4996);
 console.log(JSON.stringify(result,null,2));fs.writeFileSync(".local-paid/bloom-cost.json",JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>mf.dispose());
