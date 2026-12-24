const {chromium}=require("playwright"),assert=require("node:assert/strict"),sharp=require("sharp");
const {fixture}=require("./preview-bloom.cjs");
const {flowers}=require("../lib/bloom/flowers.ts"),{times}=require("../lib/bloom/copy.ts");
const rgb=hex=>"rgb("+Buffer.from(hex.slice(1),"hex").join(", ")+")";
const dir=".local-paid/",base="http://127.0.0.1:3260/bloom-2026";
async function run(){
 const browser=await chromium.launch({channel:process.env.BLOOM_BROWSER||"msedge",headless:true});
 try{
 const page=await browser.newPage({reducedMotion:"reduce",hasTouch:true});
 const errors=[],overflow=[];
 let summaries=0,accepted=0;
 page.on("pageerror",e=>errors.push(e.message));page.on("response",r=>{
   if(r.url().endsWith("/api/flora/bloom-2026"))summaries++;
   if(r.url().endsWith("/api/bloom/events")&&r.status()===202)accepted++;
 });
 page.setDefaultTimeout(6000);
 const next=()=>page.getByLabel("下一页").click();
 async function ready(i){
   await page.locator(".page"+i).waitFor();
   await page.evaluate(()=>Promise.all(Array.from(document.images).map(img=>img.decode().catch(()=>{}))));
 }
 for(const [width,height] of [[390,844],[320,568],[460,960]]){
   const before=summaries;
   await page.setViewportSize({width,height});await page.goto(base);
   await page.waitForSelector(".b-consent");
   if(width===390)await page.locator(".b-consent input").check();
   assert.equal(summaries,before);
   for(const i of [1,2,3,4,5,9,6,7,8]){
     if(i===2)await page.locator(".b-begin").click();else if(i>2)await next();
     await ready(i);
     if(i===9){
       assert.equal(await page.locator(".b-cloud button").count(),12);
       await page.locator(".b-cloud button").nth(1).click();
       assert.equal(await page.locator(".b-word-count b").innerText(),String(fixture().words[1].count));
       await page.locator(".b-cloud button").first().click();
     }
     const over=await page.evaluate(()=>{const e=document.querySelector("main");return [e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]});
     if(Math.max(...over)>2)overflow.push([width,i,over]);
     await page.screenshot({path:dir+width+"-"+i+".png"});
   }
   await page.getByText("保存年度花卡").click();
   const img=page.locator("dialog img");await img.waitFor();
   const data=Buffer.from((await img.getAttribute("src")).split(",")[1],"base64");
   const m=await sharp(data).metadata();assert.deepEqual([m.width,m.height],[1080,1440]);
   if(width===390)await sharp(data).resize(405).toFile(dir+"poster.jpg");
   if(width===390){
     const download=page.waitForEvent("download");
     await page.getByText("下载花卡").click();assert.equal((await download).suggestedFilename(),"Flora-2026.png");
   }
   await page.getByText("关闭",{exact:true}).click();
   if(width===390){
     await page.evaluate(()=>Object.defineProperty(navigator,"share",{value:async()=>{throw new DOMException("cancel","AbortError")},configurable:true}));
     await page.getByText("分享报告").click();await page.getByText("已取消分享").waitFor();
   }
   await page.goBack();await ready(7);await next();await ready(8);
   await page.getByText("重新浏览").click();await page.locator(".b-begin").click();await ready(2);
   assert.equal(summaries,before+1);
 }
 await page.setViewportSize({width:390,height:844});
 for(let n=1;n<=12;n++){
   await page.goto(base+"?flower="+n+"&time="+(1+(n-1)%6)+"&skip=1");
   await page.waitForSelector(".b-consent");await page.locator(".b-begin").click();await ready(2);
   for(const i of [3,5,9,6,7,8]){await next();await ready(i);
     if(i===5){
       const t=(n-1)%6;
       assert((await page.locator(".b-art img").getAttribute("src")).endsWith("T"+(t+1)+".v1.webp"));
       assert.equal(await page.locator("main").evaluate(el=>getComputedStyle(el).backgroundColor),rgb(times[t].paper));
       assert.equal(await page.locator(".peak>div").first().evaluate(el=>getComputedStyle(el).backgroundColor),rgb(times[t].peak));
       if(n<=6)await page.screenshot({path:dir+"time-"+n+".png"});
     }
   }
   assert((await page.locator(".b-art img").getAttribute("src")).endsWith(fixture(n).flower+".v1.webp"));
   assert((await page.locator("header").innerText()).includes("08 / 08"));
   const f=flowers[n-1];
   assert.equal(await page.locator("main").evaluate(el=>getComputedStyle(el).backgroundColor),rgb(f.paper));
   assert.equal(await page.locator(".page8 h2").evaluate(el=>getComputedStyle(el).color),rgb(f.accent));
   await page.screenshot({path:dir+"flower-"+n+".png"});
   await page.getByText("保存年度花卡").click();
   const card=Buffer.from((await page.locator("dialog img").getAttribute("src")).split(",")[1],"base64");
   const pixel=await sharp(card).extract({left:0,top:0,width:1,height:1}).removeAlpha().raw().toBuffer();
   assert.equal(pixel.toString("hex"),f.paper.slice(1).toLowerCase());
   await page.getByText("关闭",{exact:true}).click();
 }
 await page.evaluate(()=>{localStorage.removeItem("ai-lenormand:auth-session");dispatchEvent(new StorageEvent("storage"))});
 await ready(1);await page.locator(".b-begin").click();await page.getByText("登录后继续").waitFor();
 console.log(JSON.stringify({errors,overflow,summaries,accepted}));assert(!errors.length&&!overflow.length&&accepted>0);
 }catch(e){console.error(e);process.exitCode=1}finally{await browser.close()}
}
run();
