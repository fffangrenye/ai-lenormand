// Serve only the built public report, local assets, and a synthetic fixture.
// No real site cookie, token, API, database or external origin is used.
require("./typescript-register.cjs");
const fs=require("node:fs"),http=require("node:http"),path=require("node:path");
const {summarize}=require("../lib/bloom/model.ts"),{flowers}=require("../lib/bloom/flowers.ts");
const {bloomEdge}=require("../workers/flora-site/bloom.ts");
const {questionWords}=require("../lib/bloom/words.ts");
const samples=[
 ["这段感情未来会走向哪里？",12],["面对感情我该怎么选择？",8],
 ["这段感情里，我们的关系会有什么进展？",7],["感情里我还会遇到让我心动的人吗？",5],
 ["感情上需要多一点耐心吗？",4],["感情中该怎么建立信任？",2],["他喜欢我吗？",4],
 ["我的工作方向清晰吗？",6],["最近的工作顺利吗？",5],["这次面试能通过吗？",5],
 ["现在适合跳槽吗？",4],["明年有希望升职吗？",2],
 ["我下个月的财运怎么样？",4],["副业收入会增加吗？",3],["年底能拿到奖金吗？",1]
].flatMap(([q,n])=>Array(n).fill(q));
function fixture(n=1,slot=6){
 const card=flowers[n-1].cards[0],history={entries:[],daily:[],follows:[]};
 for(let i=0;i<72;i++){
   const date=new Date(Date.UTC(2026,8,1+i,0)).toISOString().slice(0,10);
   const asked=date+"T"+String(i%3?slot*4-1:(i*5)%24).padStart(2,"0")+":22:00+08:00";
   const cards=[card, ...Array.from({length:i<48?2:4},(_,j)=>1+(i+j)%36).map(c=>c===card?1+(i+6)%36:c)];
   history.entries.push({id:String(i),asked,completed:asked,spread:i<48?"three_card":"five_card_linear",cards,
     words:questionWords(samples[i]),topic:i<42?"感情关系":i<64?"事业工作":"财运"});
   if(i%3===0)history.follows.push({id:String(i),at:asked});
   if(i%4===0)history.daily.push({date,card:i%8===0?30:25,at:asked});
 }
 return summarize(history,"2026-08-19T09:11:00Z");
}
function serve(port){
 return http.createServer(async(req,res)=>{
   const url=new URL(req.url,"http://127.0.0.1:"+port),p=url.pathname;
   res.setHeader("Cache-Control","no-store");
   const json=value=>{res.setHeader("content-type","application/json");res.end(JSON.stringify(value))};
   if(p==="/api/bloom/config")return json({enabled:true,events:true});
   if(p==="/api/bloom/events"){
     const data=[];for await(const chunk of req)data.push(chunk);
     const response=await bloomEdge(new Request(url,{method:"POST",headers:{"content-type":"application/json",origin:req.headers.origin},body:Buffer.concat(data)}),
       {BLOOM_ENTRY:"1",BLOOM_EVENTS:"1",BLOOM_TRAFFIC:{limit:async()=>({success:true})}});
     res.statusCode=response.status;return json(await response.json());
   }
   if(p==="/api/flora/bloom-2026"){
     const args=new URL(req.headers.referer||url).searchParams;
     if(url.search==="?status=1"){
       const day=Math.floor((Date.now()+28800000)/86400000);
       const mode=args.get("preview");
       return json({day,resetAt:(day+1)*86400000-28800000,phase:mode==="ended"?"ended":"open",remaining:mode==="full"||mode==="ready"?0:328,generated:mode==="ready"&&!!req.headers.authorization});
     }
     const num=(key,max)=>Math.max(1,Math.min(max,parseInt(args.get(key))||1));
     const data=fixture(num("flower",12),args.has("time")?num("time",6):6);
     if(args.has("skip"))data.interests=[];
     return json(data);
   }
   if(["/bloom-2026","/"].includes(p)){
     const file=".next/server/app/"+(p==="/"?"index":"bloom-2026")+".html";
     const setup=`<script>localStorage.setItem("ai-lenormand:cookie-consent","accepted");localStorage.setItem("ai-lenormand:auth-session",JSON.stringify({userId:"demo",email:"demo@example.invalid",accessToken:"fixture-only"}))</script>`;
     res.setHeader("Content-Type","text/html; charset=utf-8");
     return res.end(fs.readFileSync(file,"utf8").replace("<head>","<head>"+setup));
   }
   const file=p.startsWith("/_next/static/")?".next/"+p.slice(7):/^\/(bloom|cards)\/[a-zA-Z0-9._/-]+$/.test(p)?"public"+p:"";
   if(!file||file.includes("..")||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end()}
   res.setHeader("Content-Type",({".js":"text/javascript",".css":"text/css",".webp":"image/webp",".svg":"image/svg+xml",".png":"image/png"})[path.extname(file)]||"application/octet-stream");
   fs.createReadStream(file).pipe(res);
 }).listen(port,"127.0.0.1",()=>console.log("Synthetic preview http://127.0.0.1:"+port+"/bloom-2026"));
}
module.exports={fixture,serve};
if(require.main===module)serve(Number(process.argv[2])||3260);
