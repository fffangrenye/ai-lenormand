import {OPEN} from "./campaign";
import {flowerFor} from "./flowers";
import {deepSpreads} from "../deep-spreads";

export const START = "2025-12-31T16:00:00.000Z";
export const END = new Date(OPEN).toISOString();
export const VERSION = "2026-v3:"+END;
export const topics = ["感情关系","事业工作","财运","学业","人际关系","自我成长","日常生活","其他"];
const dayMs = 86400000;
const local = (ms:number) => new Date(ms+8*3600000);
const day = (ms:number) => local(ms).toISOString().slice(0,10);
const inRange = (ms:number) => ms>=Date.parse(START) && ms<Date.parse(END);
export const period = (hour:number) => Math.floor(((hour+22)%24)/4);
type Entry = {id:string; asked:string; completed:string; cards:number[]; spread:string; topic?:string; words?:string[]};
type Daily = {date:string; card:number; at:string};
export type History = {entries:Entry[]; daily:Daily[]; follows:{id:string;at:string}[]};
const rank = (values:Map<string,number>) => Array.from(values,([name,count])=>({name,count}))
  .sort((a,b)=>b.count-a.count || (a.name<b.name?-1:1));
export function summarize(history:History,registered:string){
  const cutoff=day(Date.parse(END)-1), signup=Date.parse(registered);
  const joined=Number.isFinite(signup)?day(signup):null;
  const late=!!joined && joined>cutoff;
  const days=new Set<string>(), seen=new Set<string>();
  const keywords=new Map<string,number>();
  const spreads=new Map<string,number>(), interests=new Map<string,number>();
  const week:number[]=Array(7).fill(0), hours:number[]=Array(6).fill(0);
  const cards=new Map<number,{count:number; dates:Set<string>; last:number}>();
  let readings=0,daily=0,followUps=0,total=0;
  function reveal(number:number,at:number){
    if(!Number.isInteger(number)||number<1||number>36)return;
    const info=cards.get(number)??{count:0,dates:new Set<string>(),last:at};
    info.count++;info.last=Math.max(info.last,at);info.dates.add(day(at));
    cards.set(number,info);total++;
  }
  for(const item of history.entries){
    const done=Date.parse(item.completed),asked=Date.parse(item.asked);
    if(late||seen.has(item.id)||!inRange(done))continue;
    seen.add(item.id);readings++;days.add(day(done));
    // Revealed at completion, not when the hidden deck was selected.
    const spread=deepSpreads.find(x=>x.id===item.spread);
    if(spread)spreads.set(spread.name,(spreads.get(spread.name)||0)+1);
    if(item.cards.length===spread?.positions.length && new Set(item.cards).size===item.cards.length &&
      item.cards.every(c=>Number.isInteger(c)&&c>=1&&c<=36))item.cards.forEach(c=>reveal(c,done));
    if(inRange(asked)){
      week[(local(asked).getUTCDay()+6)%7]++;hours[period(local(asked).getUTCHours())]++;
      for(const term of item.words??[])keywords.set(term,(keywords.get(term)||0)+1);
      if(item.topic&&topics.includes(item.topic))interests.set(item.topic,(interests.get(item.topic)||0)+1);
    }
  }
  for(const f of history.follows){
    const at=Date.parse(f.at);
    if(!late&&inRange(at)&&!seen.has("f:"+f.id)){followUps++;days.add(day(at));seen.add("f:"+f.id)}
  }
  for(const d of history.daily){
    const at=Date.parse(d.at);
    if(late||!inRange(at)||day(at)!==d.date||seen.has("d:"+d.date))continue;
    seen.add("d:"+d.date);daily++;days.add(d.date);reveal(d.card,at);
  }
  const sorted=Array.from(cards,([number,value])=>({number,...value})).sort((a,b)=>
    b.count-a.count||b.dates.size-a.dates.size||b.last-a.last||a.number-b.number);
  const top=sorted.slice(0,3).map(({number,count})=>({number,count,tied:sorted.filter(c=>c.count===count).length}));
  return {cutoff,joined,late,daysTogether:joined&&!late?(Date.parse(cutoff)-Date.parse(joined))/dayMs:0,
    active:days.size,readings,daily,followUps,total,week,hours,spreads:rank(spreads),interests:rank(interests),words:rank(keywords).sort((a,b)=>b.count-a.count||b.name.length-a.name.length).slice(0,21),
    top,flower:flowerFor(top[0]?.number)?.id??null};
}
export type Report=ReturnType<typeof summarize>;
// IDs stay stable for existing events. The visible page number follows this sequence.
export function pages(r:Report){
  return [1,r.joined&&!r.late?2:0,3,r.interests.length?4:0,r.week.some(Boolean)?5:0,
    r.words?.length?9:0,r.spreads.length?6:0,r.top.length?7:0,r.flower?8:0].filter(Boolean);
}
