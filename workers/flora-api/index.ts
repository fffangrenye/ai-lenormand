import { BloomStore, route as bloomRoute, unavailable } from "./bloom";
import type { DatabaseSync } from "node:sqlite";
import { PaidLedger } from "../../lib/paid-local/ledger";
import { createCloudProvider } from "../../lib/paid-local/cloud-provider";
import { reserveReviewedReading, reserveReviewedFollowUp, startReviewedDraw } from "../../lib/paid-local/reviewed-reading";
import { getGuestReview, issueGuestReview } from "../../lib/paid-local/reviewed-draw";
import { readingReviewMigration } from "../../lib/paid-local/reading-review-migration";
import { grandMigration } from "../../lib/paid-local/grand-migration";
import { relationshipMigration } from "../../lib/paid-local/relationship-migration";
import { normalizeRelationshipContext } from "../../lib/paid-local/relationship-context";
import { LocalPaidError, isLocalPaidError } from "../../lib/paid-local/guard";
import { cardCatalog } from "../../lib/paid-local/card-catalog";
import { hideLockedReadingCards, hideSelectedCards, requireRevealConfirmation } from "../../lib/paid-local/reveal";
import type { PaidSpread } from "../../lib/paid-local/types";
import { schema } from "./schema";
import { costIndexes } from "./cost-indexes";
import { readingTrashMigration } from "../../lib/paid-local/reading-trash-migration";
import { recoverPassword } from "./password-recovery";
import { ensureTelemetrySchema, readDailyReport, recordSiteEvent, SITE_HOST, type SiteEvent } from "./telemetry";
import {verifyRestoreJob} from "./legacy-maintenance";
import { measuredSql } from "./sql-cost";
import { SnapshotBackup, type BackupSql } from "./backup";
import { verifyMaintenance } from "./maintenance";
import { guidedAction } from "../../lib/guided-reading/actions";

type Environment = {
  BLOOM_COMPUTE?:string;
  LEDGER: {idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}};
  SUPABASE_URL:string; SUPABASE_ANON_KEY:string; AI_KEY:string; AI_MODEL:string;
  CODE_SIGNING_KEY:string; ADMIN_EMAILS:string; SALES_ENABLED?:string; TELEMETRY_ENABLED?:string; READING_MANAGEMENT_MUTATIONS?:string; GUIDED_ENABLED?:string;
};
type Storage = {sql:{exec(query:string,...args:unknown[]):{toArray():Record<string,unknown>[]}};transactionSync<T>(work:()=>T):T};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
function failure(error:unknown) {
  if(isLocalPaidError(error))return json({code:error.code,message:error.message},error.status);
  // Do not log request bodies, account details, vouchers or provider responses.
  console.error("Flora service failure",error instanceof Error ? error.name : "UnknownError");
  return json({code:"SERVICE_ERROR",message:"暂时无法完成操作，请稍后刷新原记录重试。"},503);
}
export default {
  async fetch(request:Request,env:Environment) {
    try {
      const path=new URL(request.url).pathname;
      if(path===bloomRoute && (request.method!=="GET" || env.BLOOM_COMPUTE!=="1"))return unavailable();
      if(path==="/internal/maintenance"){
        await verifyMaintenance(request.clone(),env.CODE_SIGNING_KEY,env.ADMIN_EMAILS);
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(new Request("https://floralenormand.site/internal/maintenance",{method:"POST",headers:{"Content-Type":"application/json","x-flora-private-maintenance":"1","x-flora-maintenance-signature":request.headers.get("x-flora-maintenance-signature")||""},body:await request.text()}));
      }
      // Private service-binding maintenance only. The public front Worker never
      // routes this path; signed, short-lived jobs also protect the private API.
      if(path==="/internal/legacy-restore"){
        await verifyRestoreJob(request.clone(),env.CODE_SIGNING_KEY);
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(request);
      }
      if(new URL(request.url).pathname==="/api/auth/reset-password"){
        if(request.method!=="POST")return json({code:"METHOD_NOT_ALLOWED"},405);
        return recoverPassword(request,env);
      }
      if(path!=="/api/flora" && !path.startsWith("/api/flora/"))return json({code:"NOT_FOUND"},404);
      if (path === "/api/flora/guest-review" && request.method === "POST") {
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(request);
      }
      // Prices and public purchase links contain no account data. Also support
      // cached older clients so their menu does not repeat failed DO requests.
      if(request.method==="GET" && ["/api/flora/card-catalog","/api/flora/catalog"].includes(path))return json(cardCatalog(false,env.SALES_ENABLED==="1"));
      if(path==="/api/flora/analytics"){
        if (env.TELEMETRY_ENABLED !== "1") return new Response(null, {status:204});
        if(request.method!=="POST" || new URL(request.url).hostname!==SITE_HOST || request.headers.get("origin")!==`https://${SITE_HOST}`)return json({code:"FORBIDDEN"},403);
        const input=await request.json() as Partial<SiteEvent>;
        const allowed=new Set(["page_view","signup_clicked","signup_succeeded","signin_clicked","signin_succeeded","signin_failed","daily_draw","yes_no_submit","deep_start","deep_submit","save_cards","copy_prompt","share_clicked","follow_up_submit"]);
        if(!input || !allowed.has(String(input.name)) || !/^[a-f0-9-]{36}$/i.test(String(input.id||"")) || typeof input.visitorId!=="string" || input.visitorId.length>80)return json({code:"INVALID_EVENT"},400);
        let userId:string|null=null;
        const bearer=request.headers.get("authorization");
        if(bearer && /^Bearer [A-Za-z0-9._~-]{20,8192}$/.test(bearer)){
          const checked=await fetch(`${env.SUPABASE_URL}/auth/v1/user`,{headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:bearer},signal:AbortSignal.timeout(10000)});
          if(checked.ok){const user=await checked.json() as {id?:string};if(user.id && /^[a-f0-9-]{36}$/i.test(user.id))userId=user.id;}
        }
        const pathValue=typeof input.path==="string" && input.path.startsWith("/") ? input.path.split("?")[0].slice(0,120).replace(/\/deep\/project\/[a-f0-9-]{36}/ig,"/deep/project/:id") : "/";
        const event:SiteEvent={id:String(input.id),name:String(input.name),userId,visitorId:input.visitorId,sessionId:typeof input.sessionId==="string" ? input.sessionId.slice(0,80):null,path:pathValue,channel:typeof input.channel==="string" ? input.channel.slice(0,80):"unknown",host:SITE_HOST};
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(new Request(request.url,{method:"POST",headers:{"x-flora-telemetry":"1","content-type":"application/json"},body:JSON.stringify(event)}));
      }
      const authorization=request.headers.get("authorization")||"";
      if(path===bloomRoute&&!authorization&&new URL(request.url).search==="?status=1"){
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(new Request(request.url));
      }
      if(!/^Bearer [A-Za-z0-9._~-]{20,8192}$/.test(authorization))throw new LocalPaidError("UNAUTHORIZED","请先登录。",401);
      let response:Response;
      try { response=await fetch(`${env.SUPABASE_URL}/auth/v1/user`,{headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:authorization},signal:AbortSignal.timeout(10000)}); }
      catch { throw new LocalPaidError("AUTH_UNAVAILABLE","登录服务暂时无法连接，请稍后再试。",503); }
      if(response.status===429 || response.status>=500)throw new LocalPaidError("AUTH_UNAVAILABLE","登录服务暂时繁忙，请稍后重试。",503);
      if(!response.ok)throw new LocalPaidError("UNAUTHORIZED","登录状态已过期，请重新登录。",401);
      const user=await response.json() as {id?:string;email?:string;email_confirmed_at?:string;created_at?:string};
      if(!user.id || !/^[a-f0-9-]{36}$/i.test(user.id) || !user.email || !user.email_confirmed_at)throw new LocalPaidError("UNAUTHORIZED","请先完成邮箱验证并登录。",401);
      if(path===bloomRoute){
        const trusted=new Request(request.url,{headers:{"x-flora-user":user.id,"x-flora-registration":user.created_at||""}});
        return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(trusted);
      }
      const headers=new Headers(request.headers);
      headers.delete("x-flora-private-maintenance");headers.delete("x-flora-maintenance-signature");
      headers.set("x-flora-user",user.id);headers.set("x-flora-email",encodeURIComponent(user.email.toLowerCase()));
      // The ledger is only reachable through this authenticated service binding.
      return env.LEDGER.get(env.LEDGER.idFromName("flora-v3-ledger-v1")).fetch(new Request(request,{headers}));
    }catch(error){
      const response=failure(error);
      if(new URL(request.url).pathname===bloomRoute)response.headers.set("Cache-Control","private, no-store");
      return response;
    }
  }
};

export class FloraLedger {
  private bloom?:BloomStore;
  private store:PaidLedger;
  private backup: SnapshotBackup;
  private rates=new Map<string,{at:number;n:number}>();
  private reports = new Map<string, { at: number; value: ReturnType<typeof readDailyReport> }>();
  private historyRates = new Map<string, {at:number;n:number}>();
  constructor(private ctx:{storage:Storage},private env:Environment){
    const sql=ctx.storage.sql;
    if(!sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='local_schema_versions'").toArray().length)ctx.storage.transactionSync(()=>sql.exec(schema));
    if(!sql.exec("SELECT version FROM local_schema_versions WHERE version=10").toArray().length)ctx.storage.transactionSync(()=>sql.exec(costIndexes));
    if(!sql.exec("SELECT version FROM local_schema_versions WHERE version=11").toArray().length)ctx.storage.transactionSync(()=>sql.exec(readingTrashMigration));
    if(!sql.exec("SELECT version FROM local_schema_versions WHERE version=12").toArray().length)ctx.storage.transactionSync(()=>sql.exec(readingReviewMigration));
    if(!sql.exec("SELECT version FROM local_schema_versions WHERE version=15").toArray().length)ctx.storage.transactionSync(()=>sql.exec(relationshipMigration));
    if(!sql.exec("SELECT version FROM local_schema_versions WHERE version=16").toArray().length)ctx.storage.transactionSync(()=>sql.exec(grandMigration));
    ensureTelemetrySchema(sql);
    const execute=measuredSql(sql);
    const db={prepare:(query:string)=>({all:(...args:unknown[])=>execute(query,...args),get:(...args:unknown[])=>execute(query,...args)[0],run:(...args:unknown[])=>{execute(query,...args);return{};}}),exec:(query:string)=>execute(query),close:()=>{}};
    if(!env.CODE_SIGNING_KEY || env.CODE_SIGNING_KEY.length<48)throw new Error("Missing voucher configuration");
    this.store=new PaidLedger(db as unknown as DatabaseSync,work=>ctx.storage.transactionSync(work),Date.now,{key:()=>env.CODE_SIGNING_KEY,prefix:"FLORA"},true);
    this.backup=new SnapshotBackup(ctx.storage as unknown as {sql:BackupSql;transactionSync<T>(work:()=>T):T});
  }
  async fetch(request:Request){
    try{
      if (new URL(request.url).pathname === "/api/flora/guest-review" && request.method === "POST") {
        const raw = await request.text();
        if (raw.length > 8000) throw new LocalPaidError("TOO_LARGE", "请求内容过长。", 413);
        let input;
        try { input = JSON.parse(raw); } catch { throw new LocalPaidError("INVALID_JSON", "请求格式不正确。"); }
        if (!input || typeof input.question !== "string") throw new LocalPaidError("INVALID_QUESTION", "请填写要解读的问题。");
        const choices = Array.isArray(input.choices) ? input.choices.filter((x: unknown): x is string => typeof x === "string") : undefined;
        const provider = createCloudProvider({ key: this.env.AI_KEY, model: this.env.AI_MODEL });
        this.store.limitNewDrawReview("guest:" + (request.headers.get("cf-connecting-ip") || "unknown"));
        return json(await issueGuestReview({ question: input.question, spread: input.spread, choices, relationship: normalizeRelationshipContext(input.spread, input.relationship) }, this.env.CODE_SIGNING_KEY, provider.reviewPaidQuestion));
      }
      if(new URL(request.url).pathname==="/internal/maintenance" || request.headers.get("x-flora-private-maintenance")==="1"){
        const job=await verifyMaintenance(request,this.env.CODE_SIGNING_KEY,this.env.ADMIN_EMAILS);
        if(job.action==="inspect")return json(this.backup.inspect());
        if(job.action==="backup-begin")return json(this.backup.begin(job.backupId||""));
        if(job.action==="backup-page")return json(this.backup.page(job.backupId||"",job.table||"",Number(job.after)));
        if(job.action==="backup-end")return json(this.backup.end(job.backupId||""));
        if(job.action==="stock-generate")return json(this.store.redemptions.createBatch(job.actor,job.packageId||"",Number(job.quantity),job.requestKey||"",job.reason||""));
        if(job.action==="stock-export")return json(this.store.redemptions.exportBatch(job.actor,job.batchId||"",job.requestKey||"",job.reason||""));
      }
      if(new URL(request.url).pathname==="/api/flora/analytics" && request.headers.get("x-flora-telemetry")==="1"){
        if(this.env.TELEMETRY_ENABLED !== "1")return new Response(null,{status:204});
        recordSiteEvent(this.ctx.storage.sql,await request.json() as SiteEvent);
        return new Response(null,{status:204});
      }
      if(new URL(request.url).pathname==="/internal/legacy-restore"){
        const job=await verifyRestoreJob(request,this.env.CODE_SIGNING_KEY);
        return json(this.store.restoreLegacy(job.snapshot,job.jobId,job.mode==="inspect"));
      }
      if(new URL(request.url).pathname===bloomRoute){
        const owner=request.headers.get("x-flora-user");
        if(this.env.BLOOM_COMPUTE!=="1"||request.method!=="GET")return unavailable();
        this.bloom??=new BloomStore(this.ctx.storage);
        if(new URL(request.url).search==="?status=1")return this.bloom.status(owner||"");
        if(!owner)return unavailable();
        return this.bloom.open(owner,request.headers.get("x-flora-registration")||"");
      }
      const user=request.headers.get("x-flora-user")||"",email=decodeURIComponent(request.headers.get("x-flora-email")||"");
      if(!user || !email)throw new LocalPaidError("UNAUTHORIZED","请先登录。",401);
      const now=Date.now();
      this.rates.forEach((entry,id)=>{if(now-entry.at>=60000)this.rates.delete(id);});
      const rate=this.rates.get(user)||{at:now,n:0};rate.n++;this.rates.set(user,rate);
      if(rate.n>60)throw new LocalPaidError("RATE_LIMIT","操作太频繁，请稍后重试。",429);
      const url=new URL(request.url),parts=url.pathname.replace(/^\/api\/flora\/?/,"").split("/").filter(Boolean),action=parts.join("/"),store=this.store;
      if (request.method === "GET" && (!action || ["usage","ledger","profile","reading-trash"].includes(action) || /\/(readings|reading-page)$/.test(action))) {
        this.historyRates.forEach((entry,id)=>{if(now-entry.at>=60000)this.historyRates.delete(id);});
        const history=this.historyRates.get(user)||{at:now,n:0};history.n++;this.historyRates.set(user,history);
        if(history.n>12)throw new LocalPaidError("RATE_LIMIT","历史记录读取较频繁，请稍后再试。",429);
      }
      const admin=action.startsWith("admin/");
      if(admin && !this.env.ADMIN_EMAILS?.split(",").map(x=>x.trim().toLowerCase()).includes(email))throw new LocalPaidError("FORBIDDEN","此页面仅限管理员访问。",403);
      if(admin && action==="admin/report" && request.method==="GET"){
        const date=url.searchParams.get("date")||new Date(Date.now()-8*3600_000).toISOString().slice(0,10);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new LocalPaidError("INVALID_DATE","日期格式不正确。",400);
        const cached = this.reports.get(date);
        if (cached && now-cached.at < 300_000) return json(cached.value);
        const value = readDailyReport(this.ctx.storage.sql,date);
        if(this.reports.size>=7)this.reports.delete(this.reports.keys().next().value!);
        this.reports.set(date,{at:now,value});
        return json(value);
      }
      store.ensureUser(user,email);
      if(request.method==="GET"){
        if(this.env.GUIDED_ENABLED==="1" && parts[0]==="guided" && parts.length<=2){
          const guided=store.guidedPreview(createCloudProvider({key:this.env.AI_KEY,model:this.env.AI_MODEL}).requestGuidedJson);
          return json(parts.length===2?guided.open(user,parts[1]):guided.history(user));
        }
        if(!action)return json(store.profileOverview(user));
        if(action==="summary")return json(store.summary(user));
        if(action==="profile")return json(store.profileSection(user,url.searchParams.get("section")||"usage",url.searchParams.get("days")||"all"));
        if(action==="ledger")return json(store.ledgerPage(user,url.searchParams.get("cursor")||"",url.searchParams.get("days")||"all"));
        if(action==="usage")return json(store.usagePage(user,url.searchParams.get("cursor")||"",url.searchParams.get("days")||"all"));
        if(action==="reading-trash")return json(store.readingTrash(user,url.searchParams.get("cursor")||""));
        if(action==="daily-status")return json(store.dailyStatus(user));
        if(action==="card-catalog")return json(cardCatalog(false,this.env.SALES_ENABLED==="1"));
        if(action==="redemptions")return json(store.redemptions.history(user));
        if(action==="orders")return json([]);
        if(action==="daily")return json(store.dailyCalendar(user,url.searchParams.get("month")||undefined));
        if(action==="admin/codes")return json(store.redemptions.adminOverview());
        if(parts[0]==="projects"){
          if(parts.length===1)return json(store.projects(user));
          if(parts.length===2)return json(store.project(user,parts[1]));
          if(parts[2]==="readings")return json(store.projectReadingPage(user,parts[1]).items.map(hideLockedReadingCards));
          if(parts[2]==="reading-page"){
            const page=store.projectReadingPage(user,parts[1],url.searchParams.get("cursor")||"");
            return json({...page,items:page.items.map(hideLockedReadingCards)});
          }
          if(parts[2]==="draw-session")return json(hideSelectedCards(store.pendingDrawSession(user,parts[1])));
        }
        if(parts[0]==="readings" && parts.length===2)return json(hideLockedReadingCards(store.reading(user,parts[1])));
        if(parts[0]==="draw-sessions" && parts.length===2)return json(hideSelectedCards(store.drawSession(user,parts[1])));
      }else if(request.method==="POST"){
        if(Number(request.headers.get("content-length")||0)>8000)throw new LocalPaidError("TOO_LARGE","请求过长。",413);
        const raw=await request.text();if(raw.length>8000)throw new LocalPaidError("TOO_LARGE","请求过长。",413);
        let input:Record<string,unknown>;try{input=JSON.parse(raw);}catch{throw new LocalPaidError("INVALID_JSON","请求格式不正确。");}
        if(!input || typeof input!=="object" || Array.isArray(input))throw new LocalPaidError("INVALID_JSON","请求格式不正确。");
        const field=(key:string)=>typeof input[key]==="string" ? input[key] as string : "";
        if(this.env.GUIDED_ENABLED==="1" && ["guided/start","guided/draw","guided/advance","guided/mode"].includes(action)){
          const provider=createCloudProvider({key:this.env.AI_KEY,model:this.env.AI_MODEL});
          return json(await guidedAction(store.guidedPreview(provider.requestGuidedJson),user,action,input,provider.reviewPaidQuestion,()=>store.limitNewDrawReview("guided:"+user),(key,task)=>store.shareReadingReview(key,task)));
        }
        if(admin){
          if(action==="admin/codes/generate")return json(store.redemptions.createBatch(email,field("packageId"),Number(input.quantity),field("requestKey"),field("reason")));
          if(action==="admin/codes/export")return json(store.redemptions.exportBatch(email,field("batchId"),field("requestKey"),field("reason")));
          if(action==="admin/codes/disable")return json(store.redemptions.disable(email,field("codeId"),field("requestKey"),field("reason")));
          if(action==="admin/codes/refund")return json(store.redemptions.recordRefund(email,field("codeId"),field("requestKey"),field("reason")));
        }
        if(action==="redeem"){
          if(field("expectedUserId")!==user)throw new LocalPaidError("ACCOUNT_CHANGED","登录账号已变更，请刷新确认。",409);
          return json(store.redemptions.redeem(user,field("code"),field("readingId")||undefined));
        }
        if(action==="login-gift")return json(store.claimLoginGift(user,field("expectedUserId")));
        if(action==="daily-check-in")return json(store.checkIn(user));
        if(action==="projects")return json(store.saveProject(user,{title:field("title"),background:field("background"),memorySummary:field("memorySummary")}));
        if(action==="project-default")return json(store.ensureDefaultProject(user));
        if(action==="project-update")return json(store.saveProject(user,Object.fromEntries(["title","background","memorySummary"].filter(key=>typeof input[key]==="string").map(key=>[key,input[key]])),field("projectId")));
        if(action==="project-touch"){store.touchProject(user,field("projectId"));return json({ok:true});}
        if(action==="project-remove"){store.archiveProject(user,field("projectId"));return json({ok:true});}
        if(this.env.READING_MANAGEMENT_MUTATIONS==="1"){
          if(action==="reading-trash")return json(store.trashReading(user,field("readingId"),field("projectId")));
          if(action==="reading-restore")return json(store.restoreReading(user,field("readingId"),field("targetProjectId")||undefined));
          if(action==="reading-move")return json(store.moveReading(user,field("readingId"),field("projectId"),field("targetProjectId")));
        }
        const choices=Array.isArray(input.choices) ? input.choices.filter((x):x is string=>typeof x==="string") : undefined;
        const drawInput={projectId:field("projectId"),question:field("question"),spread:field("spread") as PaidSpread,requestKey:field("requestKey"),choices,relationship:normalizeRelationshipContext(field("spread"),input.relationship)};
        const provider=createCloudProvider({key:this.env.AI_KEY,model:this.env.AI_MODEL});
        if(action==="claim-guest-draw"){
          if(field("expectedUserId")!==user)throw new LocalPaidError("ACCOUNT_CHANGED","登录账号已变更，请重新登录后继续。",409);
          const approval=field("approval");
          const reviewedContext=approval ? getGuestReview(drawInput,approval,this.env.CODE_SIGNING_KEY) : undefined;
          return json(hideLockedReadingCards(store.claimGuestDraw(user,{...drawInput,slots:input.slots},reviewedContext)));
        }
        if(action==="draw-session")return json(hideSelectedCards(await startReviewedDraw(store,user,drawInput,provider.reviewPaidQuestion)));
        if(action==="draw")return json(hideLockedReadingCards(store.draw(user,drawInput)));
        if(action==="draw-pick")return json(hideSelectedCards(store.pickDrawCard(user,field("sessionId"),field("token"),Number(input.expectedCount))));
        if(action==="draw-picks")return json(hideSelectedCards(store.pickDrawCards(user,field("sessionId"),input.tokens,Number(input.expectedCount))));
        if(action==="draw-abandon"){store.abandonDrawSession(user,field("sessionId"));return json({ok:true});}
        if(action==="unlock"){
          requireRevealConfirmation(input.confirmReveal);
          const id=field("readingId");
          const {reserved,project}=await reserveReviewedReading(store,user,id,provider.reviewPaidQuestion);
          if(!reserved.runId)return json(hideLockedReadingCards(reserved.reading),reserved.reading.state==="generating"?202:200);
          try{return json(store.completeReading(user,id,reserved.runId,await provider.generatePaidMain(reserved.reading,false,project)));}
          catch(error){store.releaseReading(user,id,reserved.runId);throw error;}
        }
        if(action==="follow-up"){
          const id=field("readingId"),question=field("question");
          const {reserved,project}=await reserveReviewedFollowUp(store,user,id,question,field("requestKey"),provider.reviewPaidQuestion);
          if(!reserved.attempt)return json(reserved.reading);
          try{return json(store.completeFollowUp(user,id,reserved.id,reserved.attempt,await provider.generatePaidFollowUp(reserved.reading,question.trim(),false,project)));}
          catch(error){store.releaseFollowUp(user,id,reserved.id,reserved.attempt);throw error;}
        }
      }
      throw new LocalPaidError("NOT_FOUND","接口不存在。",404);
    }catch(error){return failure(error);}
  }
}
