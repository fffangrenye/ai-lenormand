const {chromium}=require("playwright");
const assert=require("node:assert/strict"),sharp=require("sharp"),fs=require("node:fs");
const {fixture}=require("./preview-bloom.cjs");
const {pages,topics}=require("../lib/bloom/model.ts");
(async()=>{
 const browser=await chromium.launch({channel:process.env.BLOOM_BROWSER||"msedge",headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce",hasTouch:true});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  let report,calls=0;
  await page.route("**/api/flora/bloom-2026",route=>{calls++;return route.fulfill({json:report})});
  const click=text=>page.getByText(text,{exact:true}).click();
  const open=async data=>{
    report=data;
    await page.goto("http://127.0.0.1:3260/bloom-2026");
    await page.waitForSelector(".b-consent");await click("开启年度报告");
    for(const id of pages(report).slice(1)){
      if(id!==2)await page.keyboard.press("ArrowDown");
      await page.locator(".page"+id).waitFor();
    }
    await click("保存年报长图");
    await page.locator("dialog .b-scroll img").waitFor();
  };
  async function height(){
    const img=page.locator("dialog img");await img.waitFor();
    return img.evaluate(async el=>{await el.decode();return el.naturalHeight});
  }
  await open(fixture(3,6));
  const full=await height();
  assert(full===9606);
  await page.locator(".b-scroll").evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.screenshot({path:".local-paid/long-end.png"});
  const downloadEvent=page.waitForEvent("download");
  await click("下载长图");const file=await downloadEvent;
  assert.equal(file.suggestedFilename(),"Flora-2026-Report.png");
  await file.saveAs("docs/bloom-long.png");
  const art=sharp("docs/bloom-long.png");
  assert.equal((await art.metadata()).width,1080);
  await art.clone().resize(406).toFile(".local-paid/long-check.jpg");
  const cloud=page.getByLabel("包含提问词云");
  assert.equal(await cloud.isChecked(),true);
  await cloud.uncheck();assert.equal(await height(),full-1770);
  await cloud.check();assert.equal(await height(),full);
  await page.getByLabel("包含年度关注").uncheck();const limited=await height();
  assert.equal(full-limited,628);
  await click("年度花卡");assert.equal(await height(),1440);
  const card=Buffer.from((await page.locator("dialog img").getAttribute("src")).split(",")[1],"base64");
  const ending=await art.extract({left:0,top:full-1440,width:1080,height:1440}).removeAlpha().raw().toBuffer();
  assert(ending.equals(await sharp(card).removeAlpha().raw().toBuffer()),"The last section must match the original card");
  await click("关闭");assert.equal(calls,1);
  await page.setViewportSize({width:320,height:568});
  const daily=fixture(6,5);daily.week.fill(0);daily.hours.fill(0);daily.readings=0;daily.followUps=0;daily.daily=1;daily.active=1;daily.total=1;
  daily.top=[{number:8,count:1,tied:1}];daily.interests=[];daily.words=[];daily.spreads=[];
  await open(daily);assert.equal(await height(),5332);assert.equal(await page.getByLabel("包含年度关注").count(),0);
  assert(await page.getByText("下载长图").isVisible());await click("关闭");
  const big=fixture(10,2);big.interests=topics.map(name=>({name,count:10}));big.hours.fill(5);big.week.fill(5);big.readings=12345;
  big.spreads.push({name:"九宫格",count:2});big.top=big.top.slice(0,2);
  await open(big);assert((await height())<=9900);await click("关闭");
  assert.equal(calls,3);assert.deepEqual(errors,[]);
  console.log({full,limited,identicalCard:true,calls,errors});
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
