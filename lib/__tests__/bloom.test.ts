import { grandMigration } from "../paid-local/grand-migration";
import {questionWords} from "../bloom/words";
import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,existsSync} from "node:fs";
import {flowers,flowerFor} from "../bloom/flowers";
import {getLenormandCardImagePath} from "../lenormand-cards";
import {START,END,period,pages,summarize,type History} from "../bloom/model";
import {schema} from "../../workers/flora-api/schema";
import {readingTrashMigration} from "../paid-local/reading-trash-migration";
import {costIndexes} from "../../workers/flora-api/cost-indexes";
import {BloomStore,collect,completionSql,readingSql,projectSql,followSql,dailySql,route} from "../../workers/flora-api/bloom";
import {bloomEdge} from "../../workers/flora-site/bloom";
import api from "../../workers/flora-api/index";

const empty=():History=>({daily:[],entries:[],follows:[]});
const at="2026-12-12T16:30:00.000Z";
const read=(id:string,asked=at,completed=at,cards=[32,17,29])=>({id,asked,completed,cards,spread:"three_card"});
test("36 real card images, 12 unique palettes and 22 illustrations",()=>{
  const ids=flowers.flatMap(f=>f.cards);
  assert.deepEqual(ids.sort((a,b)=>a-b),Array.from({length:36},(_,i)=>i+1));
  assert.equal(new Set(flowers.map(f=>f.ink)).size,12);
  for(const f of flowers){
    assert.equal(f.cards.length,3);assert(existsSync("public/bloom/"+f.id+".v1.webp"));
    for(const n of f.cards){assert.equal(flowerFor(n),f);assert(existsSync("public"+getLenormandCardImagePath(n)))}
  }
  assert.equal(flowerFor(32)?.zh,"月见草");
  assert.equal(readFileSync("docs/bloom-assets.md","utf8").match(/\.v1\.webp/g)?.length,22);
});
test("Beijing midnight, hours and half-open year",()=>{
  assert.deepEqual([0,1,2,5,6,10,14,18,21,22,23].map(period),[5,5,0,0,1,2,3,4,4,5,5]);
  const h=empty();h.entries=[read("a"),read("a"),read("b",START,START),read("c",at,END),read("d","2025-12-30",START)];
  h.follows=[{id:"a",at},{id:"a",at},{id:"b",at:END}];
  const r=summarize(h,"2025-12-31");
  assert.equal(r.week[6],1);assert.equal(r.hours[5],2);assert.equal(r.active,2);
  assert.equal(r.followUps,1);assert.equal(r.readings,3);assert.equal(r.total,9);
  assert.equal(r.daysTogether,357);assert.deepEqual(pages(r),[1,2,3,5,6,7,8]);
});
test("ties use days then last timestamp then number, never sum flower totals",()=>{
  const h=empty();h.entries=[read("a",at,at,[24,25,32]),read("b",at,at,[24,25,32])];
  h.daily=[{date:"2026-12-13",card:24,at},{date:"2026-12-14",card:32,at:"2026-12-14T04:00:00Z"}];
  let r=summarize(h,"");assert.equal(r.flower,"F09");assert.equal(r.top[0].tied,2);
  h.daily[0]={date:"2026-12-15",card:24,at:"2026-12-15T04:00:00Z"};
  r=summarize(h,"");assert.equal(r.flower,"F01");
  h.daily=[];assert.equal(summarize(h,"").top[0].number,24);
});
test("empty, unclassified, daily only, late registration and invalid card sets",()=>{
  const h=empty();assert.equal(summarize(h,"").flower,null);
  h.entries=[{...read("bad",at,at,[1,1,55]),topic:"unknown"}];
  assert.deepEqual(pages(summarize(h,"")),[1,3,5,6]);
  h.entries=[];h.daily=[{date:"2026-12-13",at,card:9}];
  assert.deepEqual(pages(summarize(h,"")),[1,3,7,8]);assert.equal(summarize(h,"").top.length,1);
  assert.equal(summarize(h,END).active,0);
});
test("indexed reads, restored history status and privacy",async()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(schema+costIndexes+readingTrashMigration+grandMigration);
  const q=(sql:string,...args:unknown[])=>db.prepare(sql).all(...args as string[]);
  for(const sql of [readingSql,projectSql(1),projectSql(90),followSql(1),followSql(90),completionSql,dailySql]){
    const plan=q("EXPLAIN QUERY PLAN "+sql,...Array(sql.split("?").length-1).fill("x")).map(r=>String(r.detail)).join(" ");
    assert(!/\bSCAN\b|local_project_owner/.test(plan),plan);
  }
  for(const user of ["aa","bb"])q("INSERT INTO local_users VALUES(?,?,'legacy',?)",user,user,at);
  for(const [id,status,user] of [["1","failed","aa"],["2","completed","aa"],["3","completed","bb"]]){
    q("INSERT INTO paid_readings(id,user_id,request_key,question,spread,cards_json,state,result_json,created_at) VALUES(?,?,?,'private','three_card',?,'completed',?,?)",
      id,user,"legacy:supabase:"+id,JSON.stringify([1,2,3].map(number=>({number}))),JSON.stringify({legacy:{sourceRecord:{status,completed_at:at}}}),at);
  }
  assert.equal(collect(q,"aa")?.entries.length,1);
  const store=new BloomStore({transactionSync:work=>work(),sql:{exec:(sql,...args)=>({toArray:()=>{if(sql.includes("CREATE TRIGGER")){db.exec(sql);return []}return q(sql,...args)}})}});
  assert.equal(store.open("aa","",Date.parse(START)).status,403);
  const get=()=>store.open("aa","2025-01-01",Date.parse(END)).json() as Promise<{readings:number}>;
  assert.equal((await get()).readings,1);
  q("UPDATE paid_readings SET deleted_at=? WHERE id='2'",at);assert.equal((await get()).readings,0);
  q("UPDATE paid_readings SET deleted_at=NULL WHERE id='2'");assert.equal((await get()).readings,1);
  assert(!JSON.stringify(q("SELECT data FROM bloom_snapshots")).includes("private"));db.close();
});
test("batched projects and follows preserve visibility, cross-year dates and size guards",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(schema+costIndexes+readingTrashMigration+grandMigration);
  const q=(sql:string,...args:unknown[])=>db.prepare(sql).all(...args as string[]);
  for(const owner of ["a","b"])q("INSERT INTO local_users VALUES(?,?,'new',?)",owner,owner,at);
  q("INSERT INTO credit_batches(id,user_id,source,event_key,quantity,created_at) VALUES('c','a','test','seed',5000,?)",at);
  for(let i=0;i<100;i++){
    const id=String(i);
    q("INSERT INTO paid_readings(id,user_id,request_key,question,spread,cards_json,state,result_json,created_at) VALUES(?,'a',?,'secret','three_card','[]','completed','{}',?)",
      id,id,i===0?"2025-01-01":at);
    q("INSERT INTO local_projects(id,user_id,title,created_at,updated_at,last_opened_at,archived_at) VALUES(?,?,'demo',?,?,?,?)",
      id,i===92?"b":"a",at,at,at,i===2?at:null);
    if(i!==3)q("INSERT INTO local_reading_projects VALUES(?,?)",id,id);
    q("INSERT INTO paid_follow_ups VALUES(?,?,?,'secret','completed','secret',0,'',?)",id,id,id,i===4?END:at);
    q("INSERT INTO reading_runs VALUES(?,?,'c','completed',0,?)",id,id,at);
    q("INSERT INTO credit_ledger VALUES(?,'a','c',?,'consume',0,0,0,'',?)",id,"consume:"+id,i===0?"2025-01-01":at);
  }
  q("UPDATE paid_readings SET deleted_at=? WHERE id='95'",at);
  const h=collect(q,"a")!;
  assert.equal(h.entries.length,96);
  assert.equal(h.follows.length,96);
  assert(h.follows.some(f=>f.id==="0")&&!h.entries.some(e=>e.id==="0"));
  assert(h.entries.some(e=>e.id==="3")&&!h.follows.some(f=>f.id==="4"));
  for(const id of ["2","92","95"])assert(!h.entries.some(e=>e.id===id)&&!h.follows.some(f=>f.id===id));
  assert.deepEqual(collect(q,"b"),empty());
  db.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2904)
    INSERT INTO paid_follow_ups SELECT 'f'||i,'3','f'||i,'q','completed','a',0,'','${at}' FROM n`);
  assert.equal(collect(q,"a")?.follows.length,3000);
  q("INSERT INTO paid_follow_ups VALUES('extra','3','extra','q','completed','a',0,'',?)",at);
  assert.equal(collect(q,"a"),null);
  q("DELETE FROM paid_follow_ups WHERE id='extra'");
  db.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<4901)
    INSERT INTO credit_ledger SELECT 'r'||i,'a','c','reserve:'||i,'reserve',0,0,0,'','${at}' FROM n`);
  assert.equal(collect(q,"a")?.entries.length,96);
  q("INSERT INTO credit_ledger VALUES('extra','a','c','reserve:extra','reserve',0,0,0,'',?)",at);
  assert.equal(collect(q,"a"),null);
  db.close();
});
test("entry, compute, limits and verified account, no client override",async()=>{
  let calls=0;
  const limiter={limit:async()=>({success:true})};
  const url="https://floralenormand.site"+route;
  const request=new Request(url,{headers:{"x-flora-user":"fake","x-flora-registration":"madeup",Authorization:"Bearer "+"a".repeat(25)}});
  const site={BLOOM_ENTRY:"0",BLOOM_TRAFFIC:limiter,BLOOM_TOTAL:limiter,FLORA_API:{fetch:async()=>{calls++;throw Error("down")}}};
  assert.equal((await bloomEdge(request,site)).status,503);
  site.BLOOM_ENTRY="1";
  assert.equal((await bloomEdge(new Request(url+"?user=fake"),site)).status,404);
  assert.equal((await bloomEdge(request,{...site,BLOOM_TOTAL:{limit:async()=>({success:false})}})).status,429);
  assert.equal(calls,0);assert.equal((await bloomEdge(request,site)).status,503);assert.equal(calls,1);
  const owner=crypto.randomUUID(),realFetch=globalThis.fetch;
  let trusted="";
  const env={BLOOM_COMPUTE:"0",LEDGER:{idFromName:()=>"",get:()=>({fetch:async(r:Request)=>{
    trusted=r.headers.get("x-flora-user")||"";assert.equal(r.headers.get("x-flora-registration"),at);return Response.json({});
  }})}} as unknown as Parameters<typeof api.fetch>[1];
  try{
    globalThis.fetch=async()=>Response.json({id:owner,email:"test@example.invalid",email_confirmed_at:at,created_at:at});
    assert.equal((await api.fetch(request,env)).status,503);assert(!trusted);
    env.BLOOM_COMPUTE="1";assert.equal((await api.fetch(new Request(url),env)).status,401);
    assert.equal((await api.fetch(request,env)).status,200);assert.equal(trusted,owner);
  }finally{globalThis.fetch=realFetch}
});

test("question cloud counts each phrase once per eligible prompt and never returns free text",()=>{
  const words=questionWords("小某 13300001234 會主動聯絡我嗎？主动联系？工作，工作？");
  assert.deepEqual(words,["主動聯絡","主动联系","工作"]);
  assert.deepEqual(questionWords("我该怎么选择？"),["怎么选择"]);
  assert.deepEqual(questionWords("他不喜欢我吗？"),["不喜欢我"]);
  assert.deepEqual(questionWords("某甲 123456 foo@example.test"),[]);
  const h=empty();
  h.entries=[{...read("a"),words},{...read("a"),words},
    {...read("b"),words:["工作"]},{...read("c",at,END),words:["财运"]},
    {...read("d","2025-01-01",at),words:["考试"]}];
  const report=summarize(h,"2026-02-01");
  assert.equal(report.words.length,3);assert.deepEqual(report.words[0],{name:"工作",count:2});
  assert(report.words.every(w=>words.includes(w.name)));
  assert.deepEqual(pages(report),[1,2,3,5,9,6,7,8]);
  assert.deepEqual(summarize(h,END).words,[]);
});
test("400 distinct successful reports, persisted claims, midnight and campaign boundaries", async()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(schema+costIndexes+readingTrashMigration+grandMigration);
  let historyReads=0;
  const storage={
    transactionSync<T>(fn:()=>T){db.exec("BEGIN");try{const r=fn();db.exec("COMMIT");return r}catch(e){db.exec("ROLLBACK");throw e}},
    sql:{exec:(sql:string,...args:unknown[])=>({toArray:()=>{
      if(sql.includes("CREATE TRIGGER")){db.exec(sql);return []}
      if(sql===readingSql)historyReads++;
      return db.prepare(sql).all(...args as string[]);
    }})}
  };
  let store=new BloomStore(storage);
  const start=Date.parse(END),close=Date.parse("2027-01-11T00:00:00+08:00");
  const status=(user="",now=start)=>store.status(user,now).json() as Promise<{phase:string;remaining:number;generated:boolean}>;
  const open=(user:string,now=start)=>store.open(user,"2026-01-01",now);
  assert.equal((await status("",start-1)).phase,"early");
  assert.equal((await status()).remaining,400);
  assert.equal(open("empty").status,200);
  assert.equal((await status("empty")).generated,false);
  assert.equal((await status()).remaining,400);
  const insert=db.prepare("INSERT INTO local_users VALUES(?,?,'new',?)");
  const checkin=db.prepare("INSERT INTO daily_check_ins VALUES(?,'2026-12-13',24,'{}','{}',?)");
  for(let i=0;i<403;i++){
    const user="u"+i;
    insert.run(user,"example",at);checkin.run(user,at);
    if(i<399)assert.equal(open(user,start+(i+1)*2000).status,200);
  }
  store=new BloomStore(storage);
  assert.equal((await status("u0")).generated,true);
  assert.equal((await status()).remaining,1);
  const last=start+830000;
  db.exec("CREATE TRIGGER failBloom BEFORE INSERT ON bloom_snapshots BEGIN SELECT RAISE(ABORT,'test rollback'); END;");
  assert.throws(()=>open("u399",last),/test rollback/);
  db.exec("DROP TRIGGER failBloom");
  assert.equal((await status("u399")).generated,false);
  assert.equal((await status()).remaining,1);
  assert.equal(open("u399",last).status,200);
  const before=historyReads;
  assert.equal((await status()).remaining,0);
  assert.equal(open("u400",last).status,409);
  assert.equal(open("u0",last).status,200);
  assert.equal(historyReads,before);
  db.exec("DELETE FROM bloom_snapshots WHERE owner='u0'");
  assert.equal(open("u0",last+1000).status,200);
  assert.equal((await status()).remaining,0);
  const midnight=start+86400000;
  assert.equal(open("u400",midnight-1).status,409);
  assert.equal((await status("",midnight)).remaining,400);
  assert.equal(open("u400",midnight).status,200);
  assert.equal(open("u0",midnight).status,200);
  assert.equal((await status("",midnight)).remaining,399);
  assert.equal(open("u401",close-1).status,200);
  assert.equal(open("u402",close).status,403);
  assert.equal((await status("",close)).phase,"ended");
  db.close();
});
