import {WordCloud} from "./WordCloud";
import {useEffect,useState,type CSSProperties} from "react";
import {art,flowers} from "@/lib/bloom/flowers";
import {titles,times,weekDays,messages,motion} from "@/lib/bloom/copy";
import {type Report} from "@/lib/bloom/model";
import {lenormandCards,getLenormandCardImagePath} from "@/lib/lenormand-cards";

const sum=(list:{count:number}[])=>list.reduce((n,x)=>n+x.count,0);
const percent=(n:number,total:number)=>Number((n/total*100).toFixed(1))+"%";
export const pad=(n:number)=>String(n).padStart(2,"0");
function Count({value,play}:{value:number;play:boolean}){
  const [number,set]=useState(value);
  useEffect(()=>{
    if(!play||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const start=performance.now();
    let frame=0;
    function animate(now:number){
      const t=Math.min(1,Math.max(0,(now-start)/motion.count));
      set(Math.round(value*(1-(1-t)**3)));
      if(t<1)frame=requestAnimationFrame(animate);
    }
    frame=requestAnimationFrame(animate);
    return ()=>cancelAnimationFrame(frame);
  },[value,play]);
  return <b aria-label={String(value)}>{number}</b>;
}
export function Illustration({id,alt,src}:{id?:string;alt:string;src?:string}){
  const [error,set]=useState(false);
  return error?<small role="status">{alt} · {messages.missing}</small>:
    <img draggable={false} src={src||art(id!)} alt={alt} onError={()=>set(true)}/>;
}
export function Sheet({id,r,play}:{id:number;r:Report;play:boolean}){
  const [title,sub]=titles[id],top=r.top[0];
  const f=flowers.find(x=>x.id===r.flower);
  const date=r.joined?.split("-").map(Number);
  const count=(value:number)=><Count value={value} play={play}/>;
  const highest=r.interests[0],preferred=r.spreads[0];
  const main=top&&lenormandCards[top.number-1];
  const best=Math.max(...r.hours),period=r.hours.indexOf(best),peak=Math.max(...r.week);
  const slots=times.filter((_,i)=>r.hours[i]===best);
  const weekdays=weekDays.split("").filter((_,i)=>r.week[i]===peak);
  return <>
    {id!==8&&<div className="b-title"><h1>{title}</h1><i>{sub}</i></div>}
    {id===2&&date&&<>
      <div className="b-date"><p>{date[0]} 年</p><div><b>{date[1]}</b> 月 <b>{date[2]}</b> 日</div>你在这一天注册了 Flora</div>
      <div className="b-art"><Illustration id="sprout" alt="萌芽"/></div>
      <div className="b-row"><span>截至 {r.cutoff}，相遇</span><span>{count(r.daysTogether)} 天</span></div>
    </>}
    {id===3&&<>
      <div className={"b-growth"+(r.readings>999?" long-number":"")}><Illustration id="growth" alt="生长"/><div className="b-number">{count(r.readings)} 次<p>深度解读</p></div></div>
      {[["完成追问",r.followUps,"次"],["每日运势",r.daily,"次"],["累计抽牌",r.total,"张"],["活跃天数",r.active,"天"]].map(([label,value,unit])=>
        <div className="b-row" key={label}><span>{label}</span><span>{count(+value)} {unit}</span></div>)}
      <small className="b-note">截至 {r.cutoff} · 包含深度解读与每日运势</small>
    </>}
    {id===4&&<>
      <div className="b-donut" style={{"--share":percent(highest.count,sum(r.interests))} as CSSProperties}><b>{percent(highest.count,sum(r.interests))}</b>{highest.name}</div>
      <p className="b-interest">{r.interests[1]?.count===highest.count?"并列最多":"最常提问"} · {highest.name}</p>
      <small>按已分类的 {sum(r.interests)} 个主问题统计</small>
      <div className="b-list">{r.interests.map((item,i)=><div key={item.name} className="b-row" style={{animationDelay:i*70+"ms"}}><span>{item.name}</span><span>{item.count} 次　{percent(item.count,sum(r.interests))}</span></div>)}</div>
    </>}
    {id===5&&<>
      <div className="b-art"><Illustration id={"T"+(period+1)} alt={times[period].name}/></div>
      <small>最常提问的时段{slots.length>1?" · 并列":""}</small>
      <h2 className={slots.length>1?"b-ties":""}>{slots.map(x=>x.name).join("、")}</h2>
      {slots.length===1&&<p className="b-clock">{times[period].range}</p>}
      <div className="b-row"><span>提问最多的星期</span><span>星期{weekdays.join("、")}{weekdays.length>1?"（并列）":""}</span></div>
      <div className="b-week">{r.week.map((n,i)=><div key={i} className={n===peak?"peak":""}><span>{n}</span><div style={{height:Math.max(1,40*n/peak)}}/>{weekDays[i]}</div>)}</div>
    </>}
    {id===9&&<>
      <WordCloud words={r.words}/>
      <div className="b-art"><Illustration id="bloom" alt="盛放的花束"/></div>
    </>}
    {id===6&&<>
      <div className="b-choice"><small>{r.spreads[1]?.count===preferred.count?"并列最常使用":"最常使用"}的牌阵</small><h2>{preferred.name}</h2><small>共使用过 {r.spreads.length} 种牌阵</small></div>
      <div className="b-fan">{[0,1,2].map(i=><Illustration key={i} src="/cards/quiet-card-back.svg" alt="牌背"/>)}</div>
      <div className="b-number">{count(preferred.count)} 次　<small>{percent(preferred.count,sum(r.spreads))}</small></div>
      {r.spreads.slice(1,3).map(x=><div className="b-row" key={x.name}><span>{x.name}</span><span>{x.count} 次　{percent(x.count,sum(r.spreads))}</span></div>)}
    </>}
    {id===7&&<>
      <div className="b-fan"><aside><Illustration id="bloom" alt="盛放"/></aside>{r.top.map((x,i)=><div key={x.number} className={"b-face n"+i}><Illustration src={getLenormandCardImagePath(x.number)} alt={lenormandCards[x.number-1].nameZh}/></div>)}</div>
      <small>{top.tied>1?top.tied+" 张牌并列第一 · 年度代表牌":"最常出现的牌"}</small>
      <h2>{pad(top.number)} · {main.nameZh}</h2><i>{main.nameEn}</i>
      <div className="b-number">{count(top.count)} 次</div>
      <div className="b-row">{r.top.slice(1).map(x=><span key={x.number}>{pad(x.number)} {lenormandCards[x.number-1].nameZh}　{x.count} 次{x.tied>1?" 并列":""}</span>)}</div>
    </>}
    {id===8&&f&&<>
      <div className="b-title"><b>2026</b><h1>我的年度之花</h1><i>{sub}</i></div>
      <div className="b-art"><Illustration id={f.id} alt={f.zh}/></div>
      <h2>{f.zh}</h2><i>{f.en}</i>
      <div className="b-meaning">{f.word}　·　{f.meaning}</div>
      <p>年度代表牌　{pad(main.number)} {main.nameZh}</p>
      <small>Flora Lenormand　 /　 floralenormand.site</small>
    </>}
  </>;
}
