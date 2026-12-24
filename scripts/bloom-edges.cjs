const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
const {fixture}=require("./preview-bloom.cjs");
(async()=>{
 const b=await chromium.launch({channel:process.env.BLOOM_BROWSER||"msedge",headless:true});
 try{
   const page=await b.newPage({viewport:{width:390,height:844},hasTouch:true});
   const url="http://127.0.0.1:3260/bloom-2026?utm_source=threads";
   let calls=0,mode="slow";
   await page.route("**/api/flora/bloom-2026",async route=>{
     calls++;
     if(mode==="limited")return route.fulfill({status:429,headers:{"Retry-After":"1"},json:{code:"BLOOM_BUSY"}});
     if(mode==="auth")return route.fulfill({status:401,json:{}});
     if(mode==="slow")await new Promise(r=>setTimeout(r,380));
     const data=fixture(6,4);data.readings=12345;
     if(mode==="empty")data.active=0;
     return route.fulfill({json:data});
   });
   const ready=i=>page.waitForSelector(".page"+i,{timeout:5500});
   const open=async()=>{await page.goto(url);await page.waitForSelector(".b-consent");await page.locator(".b-begin").click()};
   await open();await page.keyboard.press("ArrowDown");await page.keyboard.press("ArrowDown");await ready(2);assert.equal(calls,1);
   await page.evaluate(()=>{const dispatch=(type,y)=>{
     const touch=new Touch({identifier:1,target:document.querySelector("main"),clientX:150,clientY:y});
     touch.target.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:[touch],changedTouches:[touch]}));
   };dispatch("touchstart",620);dispatch("touchend",110)});
   await ready(3);await page.waitForFunction(()=>document.querySelector(".b-growth b")?.textContent==="12345");
   await page.route("**/bloom/T4.v1.webp",route=>route.abort());
   for(const i of [4,5,9,6,7,8]){await page.keyboard.press("ArrowDown");await ready(i);if(i===5)await page.getByText(/插画暂时没有加载成功/).waitFor()}
   await page.getByText("保存年度花卡").click();
   const data=await page.locator("dialog img").getAttribute("src");
   fs.writeFileSync("docs/bloom-poster.png",Buffer.from(data.split(",")[1],"base64"));
   await page.getByText("关闭",{exact:true}).click();
   assert.equal(calls,1);await page.reload();await ready(1);assert.equal(calls,1);
   mode="limited";await open();await page.getByText("稍后重试",{exact:true}).waitFor();
   assert(await page.locator(".b-begin").isDisabled());mode="empty";await page.locator(".b-begin").click();
   await page.getByText(/统计期内还没有/).waitFor();
   mode="auth";await open();const href=await page.getByText("登录后继续").getAttribute("href");
   assert(decodeURIComponent(href).includes("/bloom-2026?resume=1&utm_source=threads"));
   mode="ok";await page.goto(new URL(href,url).searchParams.get("returnTo").replace(/^\//,"http://127.0.0.1:3260/"));await ready(2);
   console.log("Slow response, rapid navigation, swipe, five digits, missing image, poster, reload, retry, empty, 401 and resume passed");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
