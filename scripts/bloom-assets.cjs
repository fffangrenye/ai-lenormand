// Re-encode user-supplied originals only. Run from the project root.
const fs=require("node:fs"), path=require("node:path"),sharp=require("sharp");
const source=process.argv[2] || "../2026年度报告设计";
const output="public/bloom";
const roles=["cover",...Array.from({length:12},(_,i)=>"F"+String(i+1).padStart(2,"0"))];
async function build(){
 fs.mkdirSync(output,{recursive:true});
 const files=fs.readdirSync(source,{recursive:true}).filter(f=>/\.(png|jpeg)$/i.test(f));
 const rows=[],seen=new Set();
 for (const f of files.sort((a,b)=>a.localeCompare(b,"zh",{numeric:true}))){
   const stem=path.basename(f,path.extname(f)), n=parseInt(stem),group=path.dirname(f);
   const id=group==="页面UI"?"UI"+stem:group==="时间段"?"T"+n:group==="生长阶段"?({"探索 · 发现":"growth","相遇 · 相伴":"sprout","绽放":"bloom"})[stem]:roles[n];
   if(!id||seen.has(id))throw Error(f);
   seen.add(id);
   const img=sharp(path.join(source,f)),meta=await img.metadata(),dst=output+"/"+id+".v1.webp";
   const ref=id.startsWith("UI");
   const result=ref?null:await img.clone().resize(id.startsWith("F")?1050:850).webp({quality:88,alphaQuality:91}).toFile(dst);
   const {dominant:{r,g,b}}=await img.clone().resize(80).flatten({background:"#f8f4eb"}).stats();
   rows.push([f.replaceAll("\\","/"),id,meta.width+"×"+meta.height,meta.hasAlpha?"有":"无","#"+Buffer.from([r,g,b]).toString("hex"),ref?"仅参考":dst,Math.round((result?.size||0)/1024)]);
 }
 if(seen.size!==30)throw Error("Verify inventory before publishing");
 fs.writeFileSync("docs/bloom-assets.md",["# 2026 插画索引","","背景合成在米白纸面上测主色。花卉强调色见 lib/bloom/flowers.ts。六时段配色见 lib/bloom/copy.ts。配色依据补充的四张色板，页面 UI 参考图不发布。牌面沿用 public/cards/lenormand 和 quiet-card-back.svg。","","| 原始相对路径 | 用途 | 像素 | 透明通道 | 主色 | 输出 | KiB |","|---|---|---|---|---|---|---:|",...rows.map(r=>"| "+r.join(" | ")+" |"),""].join("\n"));
}
build().catch(e=>{console.error(e);process.exitCode=1});
