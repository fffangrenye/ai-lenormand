"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import Link from "./SiteLink";
import { grandPrice } from "@/lib/reading-price";

const hideKey = "flora:grand-tableau:hide-week";

function beijingWeek() {
  const date = new Date(Date.now() + 8 * 3600_000);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function Sprig({ right = false }: { right?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 104 186" className={`absolute w-[24%] ${right ? "-right-2 top-6 rotate-180" : "-left-2 bottom-1"}`} fill="none">
    <g stroke="#93866b" strokeWidth=".8" opacity=".85">
      <path d="M-5 182Q43 138 28 82T38 6M13 161Q37 130 82 125M30 105Q16 84 2 80M29 91Q36 78 45 72"/>
      <path d="M28 118Q30 94 5 87Q6 102 28 118M27 77Q24 49 49 40Q45 60 27 77M31 24Q27 12 11 5Q7 20 31 34M45 136Q41 109 62 98Q65 118 45 136M51 133Q70 134 84 151Q60 146 51 133" fill="#9b9e7a" opacity=".55"/>
      <path d="M28 118L9 91M27 77L45 47M45 136L60 104M51 133L77 147" opacity=".85"/>
    </g>
    {[[22,55,1],[42,75,.54],[33,138,.75],[78,125,.44],[37,10,.33]].map(([x,y,k])=>
      <g key={x} transform={`translate(${x} ${y}) scale(${k}) rotate(${x})`}>
        {[0,72,144,216,288].map(a=><path key={a} transform={`rotate(${a})`} d="M0 0C-12 -8 -11 -22 -2 -18C6 -23 13 -10 0 0Z" fill="#f3c5b8" fillOpacity=".79" stroke="#c08b80" strokeWidth=".55"/>)}
        <circle r="4" fill="#caa081"/><circle r="2" fill="#9b765c"/>
      </g>)}
  </svg>;
}

export function GrandAnnouncement() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState(false);

  useEffect(() => {
    try { if (localStorage.getItem(hideKey) === beijingWeek()) return; }
    catch { /* Allow dismissal even without browser storage. */ }
    setOpen(true);
  }, []);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [open]);

  function close() {
    if (skip) {
      try { localStorage.setItem(hideKey, beijingWeek()); } catch { /* This visit only. */ }
    }
    setOpen(false);
  }

  if (!open) return null;
  return <dialog ref={dialog} aria-labelledby="grand-title" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close(); }}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[min(90vw,408px)] overflow-y-auto overscroll-contain rounded-[26px] border border-[#fffdf7] bg-[#fffdf8] p-0 font-serif text-[#4b3732] shadow-[0_24px_80px_#39201f35] backdrop:bg-[#382c29]/35 backdrop:backdrop-blur-[4px]">
    <div className="relative text-center">
      <button type="button" aria-label="关闭大桌牌介绍" onClick={close} className="absolute right-2 top-2 z-10 grid size-11 place-items-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-[#a87561]/40 text-[#745a51] hover:bg-white/60"><X size={19} strokeWidth={1.5} /></button>
      <div className="relative isolate flex justify-center overflow-hidden pb-3 pt-7" style={{background:"radial-gradient(ellipse at 53% 45%, #f0d6c5aa, transparent 68%),linear-gradient(#faf3e9,#fffdf8)"}}>
        <Sprig /><Sprig right />
        <img alt="三十六张雷诺曼牌铺成大桌牌，底部四张居中" src="/cards/home/grand-tableau.webp" width="856" height="782" className="relative w-[min(62%,31dvh)] -rotate-3 rounded-sm drop-shadow-[0_3px_4px_rgba(100,67,52,.26)]" />
      </div>
      <div className="px-6 pb-3 pt-1">
        <div className="text-[10px] tracking-[.22em] text-[#a17663]">✦　GRAND TABLEAU　✦</div>
        <h2 id="grand-title" className="mt-2 text-[30px] leading-tight tracking-[.12em]">大桌牌</h2>
        <p className="mt-2 text-sm leading-6 text-[#776057]">展开 36 张牌，看见一件事的全貌。</p>
        <nav aria-label="大桌牌入口" className="my-4 flex items-center justify-center gap-2 text-[13px] text-[#66514b]">首页 <ArrowRight size={13} /> 深度解读 <ArrowRight size={13} /> 大桌牌</nav>
        <p className="mb-4 text-[15px] text-[#843c47]">测试期限定 <strong className="text-[21px] font-medium">{grandPrice.trial}</strong> 花瓣<span className="ml-3 text-[13px] text-[#826e65]">正式 {grandPrice.regular} 花瓣</span></p>
        <Link href="/deep" onClick={close} className="flex min-h-12 items-center justify-center rounded-full bg-[#702f3e] text-[15px] tracking-[.08em] text-[#fffaf2] hover:bg-[#622433]">试试大桌牌</Link>
        <label className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-[#77645d]"><input type="checkbox" checked={skip} onChange={e=>setSkip(e.target.checked)} className="size-3.5 accent-[#702f3e]" />本周不再提醒</label>
      </div>
    </div>
  </dialog>;
}
