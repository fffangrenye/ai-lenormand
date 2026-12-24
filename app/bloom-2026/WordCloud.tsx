import {useState} from "react";
import {type Report} from "@/lib/bloom/model";
import {cloudLayout} from "./cloud-layout";

export function WordCloud({words}:{words:Report["words"]}){
  const [selected,select]=useState(0);
  const current=words[selected];
  return <>
    <div className="b-cloud" role="group" aria-label="深度解读主问题关键词，点选查看次数">
      {cloudLayout(words).map(({name,count,x,y,size,color},i)=>
        <button key={name} aria-pressed={selected===i} aria-label={name+"，"+count+" 个问题"}
          style={{left:x/3.4+"%",top:y/1.7+"%",fontSize:size/3.4+"cqw",color,animationDelay:80+i*70+"ms"}}
          onClick={()=>select(i)}>{name}</button>
      )}
    </div>
    <div className="b-row b-word-count" role="status">
      <span>{selected===0?"年度高频词":"提问次数"}</span>
      <span><strong>{current.name}</strong><b>{current.count}</b> 次</span>
    </div>
  </>;
}
