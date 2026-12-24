"use client";
import {useEffect,useRef,useState,useCallback,type CSSProperties} from "react";
import {getSession,getValidSession} from "@/lib/project-store";
import {DAILY_LIMIT,CLOSE,type Availability} from "@/lib/bloom/campaign";
import {pages,type Report} from "@/lib/bloom/model";
import {art,flowers} from "@/lib/bloom/flowers";
import {motion,times,shareUrl,messages} from "@/lib/bloom/copy";
import {track,consent,source,type Step} from "@/lib/bloom/events";
import {Sheet,Illustration,pad} from "./Sheets";
import {Poster} from "./Poster";
import "./bloom.css";

export default function Bloom(){
  const [report,setReport]=useState<Report|null>(null),[index,setIndex]=useState(0);
  const [status,message]=useState(""),[poster,show]=useState<"card"|"long"|null>(null),[login,signIn]=useState(false);
  const [events,allow]=useState(false),[opted,opt]=useState(false),[copied,notice]=useState("");
  const [reverse,backwards]=useState(false),[waiting,cooldown]=useState(false);
  const [quota,setQuota]=useState<Availability|null>(null);
  const [enabled,enable]=useState(false);
  const loaded=useRef(false);
  const full=quota?.phase==="open"&&!quota.generated&&quota.remaining===0;
  const closed=quota?.phase==="ended"||quota?.phase==="early";
  const refresh=useCallback(async()=>{
    const user=getSession()?.userId;
    try{
      const session=user?await getValidSession():null;
      const response=await fetch("/api/flora/bloom-2026?status=1",{cache:"no-store",
        headers:session?{Authorization:"Bearer "+session.accessToken}:{},signal:AbortSignal.timeout(8000)});
      if(user!==getSession()?.userId||loaded.current||busy.current)return;
      if(response.status===401){signIn(true);return}
      if(!response.ok)throw Error();
      const state=await response.json() as Availability;
      if(user!==getSession()?.userId||loaded.current||busy.current)return;
      owner.current=user||"";
      setQuota(state);
    }catch{if(!loaded.current&&!busy.current)message(messages.failed)}
  },[]);
  useEffect(()=>{
    if(!enabled||index||!quota||quota.phase==="ended"||loaded.current)return;
    const timer=setTimeout(()=>void refresh(),Math.max(1500,quota.resetAt-Date.now()+250));
    return ()=>clearTimeout(timer);
  },[enabled,index,quota,refresh]);
  const owner=useRef(""),busy=useRef(false),finger=useRef(0),retry=useRef(0);
  const current=useRef(0),eventsOn=useRef(false),channel=useRef<ReturnType<typeof source>>("unknown");
  const book=useRef<HTMLElement>(null);
  const sequence=report?pages(report):[1],id=sequence[index]||1,last=!!report&&index===sequence.length-1;
  const emit=useCallback((step:Step)=>{if(eventsOn.current)track(step,channel.current)},[]);
  const ready=useCallback(()=>emit("poster"),[emit]);
  const jump=useCallback((i:number,push=true)=>{
    if(i===current.current)return;
    backwards(i<current.current);current.current=i;setIndex(i);notice("");show(null);
    if(push)history.pushState({...history.state,bloom:i},"",location.href);
    if(book.current)book.current.scrollTop=0;
  },[]);
  const start=useCallback(async()=>{
    if(!enabled||busy.current||retry.current>Date.now())return;
    if(full||closed){void refresh();return}
    if(loaded.current&&owner.current===getSession()?.userId){jump(1);return}
    busy.current=true;message(messages.loading);signIn(false);emit("open");
    try{
      if(!getSession()){signIn(true);message("");return}
      const session=await getValidSession();
      if(!session.userId){signIn(true);message("");return}
      owner.current=session.userId;
      const response=await fetch("/api/flora/bloom-2026",{cache:"no-store",headers:{Authorization:"Bearer "+session.accessToken},signal:AbortSignal.timeout(15000)});
      if(response.status===401){signIn(true);message("");return}
      const r=await response.json() as Report & {code?:string};
      if(owner.current!==session.userId||getSession()?.userId!==session.userId){location.reload();return}
      if(!response.ok){
        if(r.code==="BLOOM_FULL"){setQuota(r as unknown as Availability);message("");return}
        if(r.code==="BLOOM_CLOSED"){message("");void refresh();return}
        message(r.code==="BLOOM_BIG"?messages.busy:r.code==="BLOOM_PAUSED"?messages.paused:messages.failed);
        const ms=Math.min(120,Number(response.headers.get("Retry-After"))||5)*1000;
        retry.current=Date.now()+ms;cooldown(true);setTimeout(()=>cooldown(false),ms);return;
      }
      if(r.late||!r.active){message(r.late?messages.late:messages.empty);return}
      setQuota(prev=>prev?{...prev,generated:true}:null);
      loaded.current=true;emit("ready");setReport(r);message("");jump(1);
    }catch{
      message(messages.failed);retry.current=Date.now()+3000;cooldown(true);setTimeout(()=>cooldown(false),3000);
    }finally{busy.current=false}
  },[emit,jump,enabled,full,closed,refresh]);
  const resumeOnce=useRef(false);
  useEffect(()=>{
    if(enabled&&resumeOnce.current){resumeOnce.current=false;void start()}
  },[enabled,start]);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    channel.current=source(params.get("utm_source"));
    let alive=true;
    void fetch("/api/bloom/config",{credentials:"omit"}).then(r=>r.json() as Promise<{enabled:boolean;events:boolean}>).then(config=>{
      if(!alive)return;
      if(!config.enabled){message(messages.paused);return}
      eventsOn.current=!!config.events;allow(!!config.events);opt(consent());
      emit("visit");emit("p1");if(channel.current==="share")emit("referred");
      if(params.get("resume")==="1"&&getSession()){
        params.delete("resume");history.replaceState(history.state,"",location.pathname+"?"+params);
        emit("login");resumeOnce.current=true;
      }else void refresh();
      enable(true);
    }).catch(()=>message(messages.paused));
    return ()=>{alive=false};
  },[emit,refresh]);
  useEffect(()=>{
    const check=(event:Event)=>{
      const modified=event instanceof StorageEvent&&event.key==="flora-paid-site:revision:v1";
      if(owner.current&&(modified||getSession()?.userId!==owner.current)){
      loaded.current=false;
      owner.current="";setReport(null);show(null);jump(0,false);setQuota(null);message("");signIn(false);void refresh();
    }};
    const pop=(e:PopStateEvent)=>jump(report&&pages(report)[e.state?.bloom]?e.state.bloom:0,false);
    window.addEventListener("storage",check);window.addEventListener("pageshow",check);
    document.addEventListener("visibilitychange",check);window.addEventListener("popstate",pop);
    return ()=>{window.removeEventListener("storage",check);window.removeEventListener("pageshow",check);
      document.removeEventListener("visibilitychange",check);window.removeEventListener("popstate",pop)};
  },[jump,report,refresh]);
  const turn=useCallback((delta:number)=>{
    if(poster)return;
    if(!index&&delta>0){void start();return}
    if(index+delta>=0&&index+delta<sequence.length)jump(index+delta);
  },[index,sequence.length,poster,jump,start]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(poster)return;
      if(["ArrowDown","ArrowRight"].includes(e.key))turn(1);
      if(["ArrowUp","ArrowLeft"].includes(e.key))turn(-1);
    };
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
  },[turn,poster]);
  const period=report?report.hours.indexOf(Math.max(...report.hours)):0;
  const flower=flowers.find(f=>f.id===report?.flower);
  const next=sequence[index+1];
  useEffect(()=>{
    if(!report)return;
    emit(("p"+id) as Step);if(last)emit("finish");
    const asset=next===2?"sprout":next===3?"growth":next===5?"T"+(period+1):(next===7||next===9)?"bloom":next===8?flower?.id:null;
    if(asset){const image=new Image();image.src=art(asset)}
  },[report,emit,id,last,next,period,flower]);
  async function share(){
    emit("share");
    try{
      if(navigator.share){await navigator.share({title:"2026，属于你的年度花朵报告",url:shareUrl});emit("returned");notice("已返回 Flora");return}
      await navigator.clipboard.writeText(shareUrl);notice("活动链接已复制，对方只能查看自己的年报。");
    }catch(e){notice(e instanceof Error&&e.name==="AbortError"?"已取消分享":shareUrl)}
  }
  const moment=id===5?times[period]:undefined;
  const palette=id===8?flower:moment;
  const style={"--paper":palette?.paper,"--ink":palette?.ink,"--accent":palette?.accent,
    "--bar":moment?.bar,"--peak":moment?.peak,"--detail":id===8?flower?.detail:undefined,
    "--turn":motion.turn+"ms","--flower":motion.flower+"ms"} as CSSProperties;
  const resume="/bloom-2026?resume=1&utm_source="+channel.current;
  return <main ref={book} className={"b-book page"+id+(reverse?" reverse":"")} style={style}
    onTouchStart={e=>{finger.current=e.touches[0].clientY}}
    onTouchEnd={e=>{
      const d=finger.current-e.changedTouches[0].clientY,b=book.current!;
      if(Math.abs(d)>58&&b.scrollHeight<=b.clientHeight+2)turn(d>0?1:-1);
    }}>
    <section key={id} className="b-page" aria-live="polite">
      {id===1?<><a href="/" aria-label="返回 Flora" className="b-brand">FLORA LENORMAND</a>
        <div className="b-cover"><b>2026</b><h1>属于你的年度花朵报告</h1><i>My Year in Bloom</i></div>
        <div className="b-art"><Illustration id="cover" alt="年度花束"/></div>
        <div className="b-quota" aria-live="polite">
          {closed?<p>{quota?.phase==="early"?"活动尚未开始":"本次年度报告活动已结束"}</p>:
           (quota?.generated||report)?<p>你的年度之花已经绽放。</p>:
           full?<><p>今天的花已经全部送出了。</p><p>{quota.resetAt===Date.parse(CLOSE)?"今天是活动的最后一天。":"每天 00:00，将再次开放 400 份年度报告。"}</p></>:
           <><p>每日限量开放 {DAILY_LIMIT} 份</p>{quota&&<p>今日剩余 <b>{quota.remaining}</b> 份</p>}</>}
        </div>
        {status&&<p className="b-status" role="status">{status}</p>}
        {closed?<a href="/" className="b-begin">返回 Flora</a>:
          full?<><button disabled className="b-begin">{quota.resetAt===Date.parse(CLOSE)?"今日已满":"明日再来"}</button>
            {!owner.current&&<a className="b-return" href={"/login?returnTo="+encodeURIComponent(resume)}>已生成？登录查看</a>}</>:
          login?<a className="b-begin" href={"/login?returnTo="+encodeURIComponent(resume)}>登录后继续</a>:
          status===messages.empty||status===messages.late?<a href="/" className="b-begin">返回 Flora</a>:
          <button className="b-begin" disabled={!enabled||waiting||status===messages.loading||(!quota&&!status&&!report)} onClick={()=>void start()}>{waiting?"稍后重试":status===messages.loading?"整理中":status?"重新开启":(report||quota?.generated)?"查看我的年度报告":"开启年度报告"}</button>}
        <small className="b-dates">2026.12.24 — 2027.01.10</small>
        {events&&<label className="b-consent"><input type="checkbox" checked={opted} onChange={e=>{
          try{localStorage.setItem("flora:bloom:optin",e.target.checked?"yes":"no");opt(consent());emit("visit");if(channel.current==="share")emit("referred")}catch{}
        }}/> 允许匿名统计年报访问与分享操作</label>}
      </>:report&&<>
        <header><a href="/" aria-label="退出年报">Flora</a><span>{pad(index+1)} / {pad(sequence.length)}</span></header>
        <Sheet id={id} r={report} play={!reverse}/>
        {last&&<footer>
          {report.flower?<><div className="b-save">
            <button className="b-action" onClick={()=>show("card")}>保存年度花卡</button>
            <button className="b-action" onClick={()=>show("long")}>保存年报长图</button>
          </div>
          <button onClick={share}>分享报告</button></>:<p>{messages.noCards}</p>}
          <button onClick={()=>jump(0)}>重新浏览</button><a href="/">返回 Flora</a>
          {copied&&<small role="status">{copied}</small>}
        </footer>}
        <nav><button aria-label="上一页" onClick={()=>turn(-1)}>↑</button>
          {!last&&<button aria-label="下一页" onClick={()=>turn(1)}>↓</button>}</nav>
      </>}
    </section>
    {poster&&report&&<Poster report={report} initial={poster} close={()=>show(null)} ready={ready}/>}
  </main>;
}
