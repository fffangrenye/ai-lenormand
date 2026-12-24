"use client";
import {useEffect,useState} from "react";
import {track} from "@/lib/bloom/events";
export function BloomEntry(){
  const [enabled,set]=useState(false);
  useEffect(()=>{
    let current=true;
    void fetch("/api/bloom/config",{credentials:"omit"}).then(r=>r.json() as Promise<{enabled:boolean;active?:boolean;events:boolean}>).then(v=>{
      if(!current||!v.enabled||v.active===false)return;
      set(true);if(v.events)track("exposure","home");
    }).catch(()=>{});
    return ()=>{current=false};
  },[]);
  return enabled?<a className="block border-b border-ink/10 py-3 text-center font-serif text-[16px] text-[#6e2638]" href="/bloom-2026?utm_source=home">2026，属于你的年度花朵报告　→</a>:null;
}
