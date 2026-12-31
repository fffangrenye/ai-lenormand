import {questionWords} from "../../lib/bloom/words";
import {campaign,DAILY_LIMIT} from "../../lib/bloom/campaign";
import {START,END,VERSION,summarize,type History,type Report} from "../../lib/bloom/model";

type Row=Record<string,unknown>;
type Store={transactionSync<T>(work:()=>T):T;sql:{exec(query:string,...args:unknown[]):{toArray():Row[];rowsRead?:number;rowsWritten?:number}}};
type Query=(query:string,...args:unknown[])=>Row[];
export const route="/api/flora/bloom-2026";
export const unavailable=(status=503,code="BLOOM_PAUSED")=>Response.json({code},{status,headers:{
  "Cache-Control":"private, no-store","Retry-After":"60"
}});
export const init=`
CREATE TABLE IF NOT EXISTS bloom_claims(owner TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS bloom_usage(day INTEGER PRIMARY KEY,used INTEGER NOT NULL CHECK(used BETWEEN 0 AND ${DAILY_LIMIT}));
CREATE TRIGGER IF NOT EXISTS bloom_claim_delete AFTER DELETE ON local_users
BEGIN DELETE FROM bloom_claims WHERE owner=OLD.id; END;
CREATE TABLE IF NOT EXISTS bloom_snapshots(
 owner TEXT PRIMARY KEY, version TEXT NOT NULL, data TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS bloom_visibility AFTER UPDATE OF deleted_at,user_id ON paid_readings
BEGIN DELETE FROM bloom_snapshots WHERE owner IN (OLD.user_id, NEW.user_id); END;
CREATE TRIGGER IF NOT EXISTS bloom_delete AFTER DELETE ON paid_readings
BEGIN DELETE FROM bloom_snapshots WHERE owner=OLD.user_id; END;
CREATE TRIGGER IF NOT EXISTS bloom_restore AFTER INSERT ON paid_readings
WHEN NEW.request_key LIKE 'legacy:supabase:%'
BEGIN DELETE FROM bloom_snapshots WHERE owner=NEW.user_id; END;
CREATE TRIGGER IF NOT EXISTS bloom_account AFTER DELETE ON local_users
BEGIN DELETE FROM bloom_snapshots WHERE owner=OLD.id; END;
CREATE TRIGGER IF NOT EXISTS bloom_archive AFTER UPDATE OF archived_at ON local_projects
BEGIN DELETE FROM bloom_snapshots WHERE owner=OLD.user_id; END;
CREATE TRIGGER IF NOT EXISTS bloom_move AFTER UPDATE OF project_id ON local_reading_projects
BEGIN DELETE FROM bloom_snapshots WHERE owner=(SELECT user_id FROM paid_readings WHERE id=OLD.reading_id); END;
CREATE TRIGGER IF NOT EXISTS bloom_daily AFTER DELETE ON daily_check_ins
BEGIN DELETE FROM bloom_snapshots WHERE owner=OLD.user_id; END;
`;

// Keep non-consume rows in the bounded index walk so LIMIT also protects
// accounts with many reservations. Only consume rows need a run lookup.
export const completionSql=`SELECT CASE WHEN l.kind='consume' THEN (SELECT r.reading_id
 FROM reading_runs r WHERE r.id=substr(l.event_key,9) AND r.state='completed') END AS id,l.created_at AS done
 FROM credit_ledger l INDEXED BY ledger_owner_created
 WHERE l.user_id=? AND l.created_at>=? AND l.created_at<? LIMIT 5001`;
const eligible="p.deleted_at IS NULL AND p.state='completed'";
export const readingSql=`SELECT p.id,p.created_at AS asked,coalesce(p.spread_variant,p.spread) AS spread,link.project_id,
 CASE WHEN ${eligible} THEN p.cards_json END AS cards_json,
 CASE WHEN ${eligible} THEN p.question END AS question,
 CASE WHEN ${eligible} AND p.request_key LIKE 'legacy:supabase:%' THEN json_extract(p.result_json,'$.legacy.sourceRecord.status') END AS legacy,
 CASE WHEN ${eligible} AND p.request_key LIKE 'legacy:supabase:%' THEN json_extract(p.result_json,'$.legacy.sourceRecord.completed_at') END AS old_at
 FROM paid_readings p INDEXED BY paid_reading_owner
 LEFT JOIN local_reading_projects link ON ${eligible} AND link.reading_id=p.id
 WHERE p.user_id=? AND p.created_at<? LIMIT 1501`;
const params=(size:number)=>Array(size).fill("?").join(",");
// Keep ownership in the projection so SQLite seeks by project ID instead
// of walking the entire owner index again for every batch.
export const projectSql=(size:number)=>`SELECT id,user_id=? AS owned FROM local_projects
 WHERE id IN (${params(size)}) AND archived_at IS NULL`;
export const followSql=(size:number)=>`SELECT id,created_at AS at FROM paid_follow_ups
 WHERE reading_id IN (${params(size)}) AND state='completed' AND created_at>=? AND created_at<? LIMIT ?`;
export const dailySql=`SELECT date_key AS date,card_number AS card,created_at AS at FROM daily_check_ins
 WHERE user_id=? AND date_key>=? AND date_key<?`;

export function collect(q:Query,user:string):History|null{
  // Count all rows (including locked/deleted ones) in the same pass as the
  // report data. Never return a partial report when a limit is exceeded.
  const readings=q(readingSql,user,END);
  if(readings.length>1500)return null;
  const ledger=q(completionSql,user,START,END);
  if(ledger.length>5000)return null;
  const completed=new Map<string,string>();
  for(const row of ledger)if(row.id!=null)completed.set(String(row.id),String(row.done));

  // Check each linked project once. Bind only IDs obtained from the owner's
  // index above, staying below the SQLite binding limit even for long histories.
  const batch=90;
  const projects=Array.from(new Set(readings.flatMap(r=>r.project_id==null?[]:[String(r.project_id)])));
  const visible=new Set<string>();
  for(let i=0;i<projects.length;i+=batch){
    const ids=projects.slice(i,i+batch);
    for(const r of q(projectSql(ids.length),user,...ids))if(r.owned)visible.add(String(r.id));
  }
  const entries:History["entries"]=[],followIds:string[]=[];
  for(const row of readings){
    if(row.cards_json==null || (row.project_id!=null&&!visible.has(String(row.project_id))))continue;
    const id=String(row.id);
    // A follow-up can fall in this year even when its parent was completed earlier.
    followIds.push(id);
    const done=row.legacy==="completed"?String(row.old_at||row.asked):completed.get(id);
    if(!done)continue;
    const cards=JSON.parse(String(row.cards_json));
    entries.push({id,asked:String(row.asked),completed:done,spread:String(row.spread),
      words:questionWords(String(row.question)),
      cards:Array.isArray(cards)?cards.map(c=>c?.number):[]});
  }
  const follows:History["follows"]=[];
  for(let i=0;i<followIds.length;i+=batch){
    const ids=followIds.slice(i,i+batch);
    for(const r of q(followSql(ids.length),...ids,START,END,3001-follows.length)){
      follows.push({id:String(r.id),at:String(r.at)});
    }
    if(follows.length>3000)return null;
  }
  const daily=q(dailySql,user,"2026-01-01",new Date(Date.parse(END)+28800000).toISOString().slice(0,10));
  return {entries,follows,daily:daily as History["daily"]};
}

export class BloomStore {
  private ready=false;
  private window=0;
  private count=0;
  private burstAt=0;
  private burst=0;
  private heavy=new Set<string>();
  constructor(private storage:Store){}
  private ensure(q:Query){
    if(!this.ready){q(init);this.ready=true}
  }
  private availability(q:Query,user:string,now:number){
    const info=campaign(now);
    const generated=!!user&&!!q("SELECT 1 FROM bloom_claims WHERE owner=?",user).length;
    const used=Number(q("SELECT used FROM bloom_usage WHERE day=?",info.day)[0]?.used??0);
    return {...info,generated,remaining:info.phase==="open"?Math.max(0,DAILY_LIMIT-used):0};
  }
  status(user:string,now=Date.now()){
    const q:Query=(sql,...params)=>this.storage.sql.exec(sql,...params).toArray();
    this.ensure(q);
    return Response.json(this.availability(q,user,now),{headers:{"Cache-Control":"private, no-store"}});
  }
  // DO executes this whole path synchronously. No await between miss and insert.
  open(user:string,registered:string,now=Date.now()){
    if(campaign(now).phase!=="open")return unavailable(403,"BLOOM_CLOSED");
    const started=Date.now();
    let reads=0,writes=0,queries=0,measured=true,kind="error";
    const q:Query=(sql,...args)=>{
      const c=this.storage.sql.exec(sql,...args),rows=c.toArray();
      queries++;
      if(c.rowsRead===undefined||c.rowsWritten===undefined)measured=false;
      reads+=c.rowsRead??0;writes+=c.rowsWritten??0;
      return rows;
    };
    try{
      this.ensure(q);
      const version=VERSION+":"+registered;
      const row=q("SELECT data FROM bloom_snapshots WHERE owner=? AND version=?",user,version)[0];
      let report:Report;
      if(row){report=JSON.parse(String(row.data));kind="hit"}
      else {
        const state=this.availability(q,user,now);
        if(!state.generated&&state.remaining===0){
          kind="full";
          return Response.json({...state,code:"BLOOM_FULL"},{status:409,headers:{"Cache-Control":"private, no-store"}});
        }
        if(now-this.window>=60000){this.window=now;this.count=0;this.heavy.clear()}
        if(now-this.burstAt>=1000){this.burstAt=now;this.burst=0}
        if(this.heavy.has(user)||this.count>=60||this.burst>=4){kind="limited";return unavailable(429,"BLOOM_BUSY")}
        this.count++;this.burst++;
        const input=collect(q,user);
        if(!input){this.heavy.add(user);kind="oversize";return unavailable(503,"BLOOM_BIG")}
        report=summarize(input,registered);
        // A claim survives history invalidation. Commit it with the snapshot.
        this.storage.transactionSync(()=>{
          if(report.active&&!state.generated){
            q("INSERT INTO bloom_claims(owner) VALUES(?)",user);
            q("INSERT INTO bloom_usage(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1",state.day);
          }
          q("INSERT OR REPLACE INTO bloom_snapshots(owner,version,data) VALUES(?,?,?)",user,version,JSON.stringify(report));
        });
        kind="cold";
      }
      return Response.json(report,{headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    }finally{
      console.info("bloom_cost",JSON.stringify({kind,queries,reads:measured?reads:null,writes:measured?writes:null,ms:Date.now()-started}));
    }
  }
}
