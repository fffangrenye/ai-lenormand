import {cloudLayout} from "./cloud-layout";
import {art} from "@/lib/bloom/flowers";
import {pages,type Report} from "@/lib/bloom/model";
import {times,titles,weekDays} from "@/lib/bloom/copy";
import {getLenormandCardImagePath,lenormandCards} from "@/lib/lenormand-cards";

const paper="#F8F4EA", ink="#29231F", wine="#6E2638", green="#54695E", muted="#695D51";
const width=1080, left=78, right=width-left, center=width/2;
const total=(items:{count:number}[])=>items.reduce((n,x)=>n+x.count,0);
const percent=(n:number,all:number)=>Number((100*n/all).toFixed(1))+"%";
const pad=(n:number)=>String(n).padStart(2,"0");

// The long export uses only this report's visible sections. No page controls,
// account identifiers, question text or URLs are passed into the layout.
export async function drawLong(r:Report,topics:boolean,card:HTMLCanvasElement,signal:AbortSignal,words=true){
  const sections=pages(r).filter(i=>(i!==4||topics)&&(i!==9||words));
  const sizes=[0,1290,672,870,Math.max(628,284+r.interests.length*68),1120,756,1060,card.height,1770];
  const height=sections.reduce((n,i)=>n+sizes[i],0);
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d",{alpha:false})!;
  ctx.imageSmoothingQuality="high";
  const maxHour=Math.max(...r.hours),slot=r.hours.indexOf(maxHour);
  const peak=Math.max(...r.week),theme=times[slot];
  const primary=r.top[0];
  const cache=new Map<string,Promise<HTMLImageElement>>();
  function load(path:string){
    if(!cache.has(path)){
      const img=new Image();
      img.src=path;
      cache.set(path,img.decode().then(()=>{signal.throwIfAborted();return img}));
    }
    return cache.get(path)!;
  }
  function text(value:string,x:number,y:number,size:number,color=ink,align:CanvasTextAlign="left",max=924,italic=false){
    ctx.fillStyle=color;
    ctx.font=(italic?"italic ":"")+size+'px "Times New Roman","Songti SC","STSong","SimSun","Noto Serif CJK SC",serif';
    ctx.textAlign=align;
    ctx.fillText(value,x,y,max);
  }
  function line(y:number,color=muted,x=left,end=right){
    ctx.save();ctx.fillStyle=color;ctx.globalAlpha=.35;ctx.fillRect(x,y,end-x,1.5);ctx.restore();
  }
  function header(i:number,color=ink,accent=wine){
    text(titles[i][0],left,107,61,color);
    text(titles[i][1],right,104,39,accent,"right",445,true);
  }
  function fit(img:HTMLImageElement,x:number,y:number,w:number,h:number,angle=0){
    const k=Math.min(w/img.naturalWidth,h/img.naturalHeight);
    const a=img.naturalWidth*k,b=img.naturalHeight*k;
    ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate(angle);ctx.drawImage(img,-a/2,-b/2,a,b);ctx.restore();
  }
  async function plant(id:string,x:number,y:number,w:number,h:number){
    const path=art(id);
    fit(await load(path),x,y,w,h);
    cache.delete(path);
  }
  async function fan(faces:boolean){
    const items=faces?r.top.map(c=>getLenormandCardImagePath(c.number)):Array(3).fill("/cards/quiet-card-back.svg") as string[];
    const images=await Promise.all(items.map(load));
    for(const i of [2,1,0]){
      if(!images[i])continue;
      const offset=images.length===2?(i===1?0.58:-0.58):[0,-1,1][i];
      const x=(faces?center:758)+(faces?257:127)*offset;
      const w=faces?(i===0?344:292):i===0?226:198;
      const y=(faces?205:180)+(i===0?0:faces?84:50);
      fit(images[i],x-w/2,y,w,w*1.54,offset*.145);
    }
  }
  async function section(i:number){
    const h=sizes[i];
    if(i===8){ctx.drawImage(card,0,0);return}
    ctx.fillStyle=i===5?theme.paper:paper;ctx.fillRect(0,0,width,h);
    if(i===1){
      text("F L O R A    L E N O R M A N D",center,90,30,muted,"center");
      text("2026",center,256,158,wine,"center");
      text(titles[1][0],center,376,76,ink,"center");
      text(titles[1][1],center,450,46,wine,"center",924,true);
      await plant("cover",130,463,820,794);
    }
    if(i===2){
      await plant("sprout",28,30,505,610);
      text(titles[2][0],562,160,60);
      text(titles[2][1],562,219,37,wine,"left",430,true);
      text("你在这一天注册了 Flora",562,325,35,muted);
      text(r.joined!.replaceAll("-","."),562,406,75,wine,"left",444);
      line(465,wine,562);
      text("相遇 "+r.daysTogether+" 天",562,550,55,ink,"left",436);
    }
    if(i===3){
      header(3,ink,green);
      await plant("growth",475,135,565,654);
      text(String(r.readings),left,316,164,green,"left",393);
      text("次深度解读",left+5,380,42);
      const items=[["完成追问",r.followUps+" 次"],["每日运势",r.daily+" 次"],["累计抽牌",r.total+" 张"],["活跃天数",r.active+" 天"]];
      items.forEach(([label,value],j)=>{
        line(432+82*j,green,left,477);
        text(label,left,489+82*j,35);text(value,477,491+82*j,43,ink,"right",224);
      });
      text("统计截至 "+r.cutoff+"    /    包含深度解读与每日运势",left,820,31,muted);
    }
    if(i===4){
      header(4);
      const all=total(r.interests),best=r.interests[0],cy=160+(h-160)/2-14;
      const arc=(portion:number,color:string)=>{
        ctx.beginPath();ctx.arc(264,cy,155,-Math.PI/2,Math.PI*(2*portion-.5));
        ctx.strokeStyle=color;ctx.lineWidth=22;ctx.stroke();
      };
      arc(1,"#E7DED3");arc(best.count/all,"#BB8387");
      text(percent(best.count,all),264,cy+2,70,wine,"center",248);
      text(best.name,264,cy+65,37,ink,"center",254);
      const y=cy-r.interests.length*34;
      r.interests.forEach((item,j)=>{
        const base=y+j*68;
        line(base,muted,491);text(item.name,491,base+47,34);
        text(item.count+" 次",825,base+47,34,ink,"right",146);
        text(percent(item.count,all),right,base+47,37,wine,"right",162);
      });
      line(y+r.interests.length*68,muted,491);
      text("已分类的主问题共 "+all+" 个",491,y+r.interests.length*68+55,31,muted);
    }
    if(i===5){
      header(5,theme.ink,theme.accent);
      await plant("T"+(slot+1),227,131,626,583);
      const slots=times.filter((_,j)=>r.hours[j]===maxHour);
      text("最常提问的时段"+(slots.length>1?" · 并列":""),center,747,33,theme.ink,"center");
      text(slots.length===1?theme.name+"   "+theme.range:slots.map(x=>x.name).join("、"),center,823,62,theme.accent,"center");
      line(874,theme.ink);
      const best=weekDays.split("").filter((_,j)=>r.week[j]===peak);
      text("提问最多的星期",left,945,35,theme.ink);
      text("星期"+best.join("、")+(best.length>1?"（并列）":""),left,1020,51,theme.ink,"left",386);
      r.week.forEach((n,j)=>{
        const x=519+74*j,b=78*n/peak;
        ctx.fillStyle=n===peak?theme.peak:theme.bar;ctx.fillRect(x-17,1017-b,34,Math.max(2,b));
        text(String(n),x,1003-b,29,theme.ink,"center",68);
        text(weekDays[j],x,1066,30,theme.ink,"center");
      });
    }
    if(i===9){
      const first=r.words[0];
      text(titles[9][0],left,112,72);
      text(titles[9][1],left,174,40,wine,"left",430,true);
      ctx.save();ctx.textBaseline="middle";
      for(const word of cloudLayout(r.words)){
        text(word.name,center+(word.x-170)*2.68,244+word.y*2.68,word.size*2.68,word.color,"center");
      }
      ctx.restore();
      await plant("bloom",110,686,860,930);
      line(1625);
      text("年度高频词",left,1712,46);
      const count=first.count+" 次";
      text(count,right,1712,49,muted,"right");
      text(first.name,right-ctx.measureText(count).width-26,1712,54,wine,"right",382);
      line(h-2);
    }
    if(i===6){
      header(6);
      const main=r.spreads[0],all=total(r.spreads);
      text((main.count===r.spreads[1]?.count?"并列最常使用":"最常使用")+"的牌阵",left,225,35,muted);
      text(main.name,left,319,71,ink,"left",423);
      text(main.count+" 次",left,436,91,wine,"left",261);
      text(percent(main.count,all),493,431,46,muted,"right",152);
      text("共使用过 "+r.spreads.length+" 种牌阵",left,517,35,muted);
      await fan(false);
      r.spreads.slice(1,3).forEach((item,j)=>{
        line(579+j*76);text(item.name,left,632+j*76,37);
        text(item.count+" 次",796,633+j*76,40,ink,"right");
        text(percent(item.count,all),right,633+j*76,38,muted,"right");
      });
    }
    if(i===7){
      header(7);
      await plant("bloom",251,106,705,666);
      await fan(true);
      const name=lenormandCards[primary.number-1];
      text(primary.tied>1?primary.tied+" 张牌并列第一 · 年度代表牌":"最常出现的牌",center,803,36,muted,"center");
      text(pad(primary.number)+"  "+name.nameZh+"   /   "+name.nameEn+"    "+primary.count+" 次",center,890,61,wine,"center");
      if(r.top.length>1){
        line(937);
        r.top.slice(1).forEach((item,j)=>{
          const label=pad(item.number)+" "+lenormandCards[item.number-1].nameZh+"    "+item.count+" 次"+(item.tied>1?"（并列）":"");
          text(label,j?right:left,1012,37,ink,j?"right":"left",441);
        });
      }
    }
    if([1,2,6].includes(i))line(h-2);
  }
  try{
    for(const i of sections){
      signal.throwIfAborted();
      await section(i);ctx.translate(0,sizes[i]);
    }
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("PNG")),"image/png"));
  }finally{
    cache.clear();canvas.width=canvas.height=0;
  }
}
