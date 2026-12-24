import {useEffect,useRef,useState} from "react";
import {lenormandCards} from "@/lib/lenormand-cards";
import {art,flowers} from "@/lib/bloom/flowers";
import type {Report} from "@/lib/bloom/model";
import {times} from "@/lib/bloom/copy";

async function drawCard(report:Report,details:boolean){
  const f=flowers.find(x=>x.id===report.flower)!;
  const img=new Image();
  img.src=art(f.id);
  await Promise.all([img.decode(),document.fonts.ready]);
  const canvas=document.createElement("canvas");
  canvas.width=1080;canvas.height=1440;
  const ctx=canvas.getContext("2d")!;
  ctx.fillStyle=f.paper;ctx.fillRect(0,0,1080,1440);
  ctx.textAlign="center";ctx.fillStyle=f.ink;
  const text=(s:string,y:number,size:number,italic=false)=>{
    ctx.font=(italic?"italic ":"")+size+'px "Times New Roman","Songti SC","SimSun",serif';
    ctx.fillText(s,540,y,950);
  };
  const rule=(y:number)=>{
    ctx.save();ctx.fillStyle=f.detail;ctx.fillRect(84,y,912,2);ctx.restore();
  };
  text("F L O R A    L E N O R M A N D",86,28);rule(122);
  ctx.fillStyle=f.accent;
  text("2026   /   我的年度之花",196,42);
  ctx.drawImage(img,281,212,518,691);
  text(f.zh,986,96);text(f.en,1046,46,true);
  ctx.fillStyle=f.ink;
  text(f.word+"   ·   "+f.meaning,1135,43);
  const n=report.top[0].number;
  text("年度代表牌    "+String(n).padStart(2,"0")+"  "+lenormandCards[n-1].nameZh,1214,34);
  if(details){
    const index=report.hours.indexOf(Math.max(...report.hours));
    const moment=report.hours[index]&&report.hours.filter(x=>x===report.hours[index]).length===1?"    /    常在"+times[index].name+"提问":"";
    text("深度解读 "+report.readings+" 次"+moment,1276,31);
  }
  rule(1310);text("floralenormand.site",1376,36,true);
  return canvas;
}

type Format="card"|"long";
export function Poster({report,initial,close,ready}:{report:Report;initial:Format;close:()=>void;ready:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [format,select]=useState<Format>(initial);
  const [details,toggle]=useState(false),[topics,include]=useState(true);
  const [words,includeWords]=useState(true);
  const [attempt,retry]=useState(0);
  const [url,set]=useState("");
  const long=format==="long";
  const name=long?"年报长图":"年度花卡";
  useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[]);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    let objectUrl="";
    async function render(){
      const canvas=await drawCard(report,!long&&details);
      try{
        signal.throwIfAborted();
        if(long){
          const {drawLong}=await import("./long-poster");
          const blob=await drawLong(report,topics,canvas,signal,words);
          signal.throwIfAborted();
          objectUrl=URL.createObjectURL(blob);
          set(objectUrl);
        }else{
          const data=canvas.toDataURL("image/png");
          if(!data.startsWith("data:image/png"))throw Error("PNG");
          set(data);
        }
        ready();
      }finally{canvas.width=canvas.height=0}
    }
    void render().catch(()=>{if(!signal.aborted)set("error")});
    return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)};
  },[report,long,details,topics,words,attempt,ready]);
  const change=(next:Format)=>{if(format!==next){set("");select(next)}};
  return <dialog ref={dialog} className="b-poster" onCancel={close} aria-label={name+"预览"}>
    <div className="b-poster-head">
      <button aria-pressed={!long} onClick={()=>change("card")}>年度花卡</button>
      <button aria-pressed={long} onClick={()=>change("long")}>年报长图</button>
      <button onClick={close} className="b-close">关闭</button>
    </div>
    {url==="error"?<div className="b-render" role="alert"><p>{name}生成失败，请检查网络。</p>
      <button className="b-action" onClick={()=>{set("");retry(n=>n+1)}}>重新生成</button></div>:
      url?<div className={long?"b-scroll":undefined} tabIndex={long?0:undefined} aria-label={long?"上下滑动查看完整长图":undefined}>
        <img alt={name+"预览"} src={url}/>
      </div>:<p className="b-render" role="status">正在绘制{name}…</p>}
    {long?<><p className="b-warn">上下滑动预览，分享前请确认图中的个人统计。</p>
      <div className="b-options">{report.interests.length>0&&<label><input type="checkbox" checked={topics} onChange={()=>{set("");include(!topics)}}/> 包含年度关注</label>}
      {!!report.words?.length&&<label><input type="checkbox" checked={words} onChange={()=>{set("");includeWords(!words)}}/> 包含提问词云</label>}</div></>:
      <label><input type="checkbox" checked={details} onChange={()=>{set("");toggle(!details)}}/> 附上解读次数和常用时段</label>}
    {url&&url!=="error"&&<a download={long?"Flora-2026-Report.png":"Flora-2026.png"} href={url} className="b-action">{long?"下载长图":"下载花卡"}</a>}
    <small>也可以长按图片保存</small>
  </dialog>;
}
