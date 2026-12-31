"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getDeepSpread } from "@/lib/deep-spreads";
import { getLenormandCardImagePath } from "@/lib/lenormand-cards";
import { QuietCardBack } from "@/components/QuietCardBack";
import type { DisplayCard } from "./SpreadLayout";

type Props = { cards: DisplayCard[]; pendingCount: number; miniature: boolean; compact: boolean };
const src = (card: DisplayCard) => getLenormandCardImagePath(card.number || card.cardNumber || 1, card.slug || card.cardSlug);

export function GrandTableauLayout({ cards, pendingCount, miniature, compact }: Props) {
  const { positions } = getDeepSpread("grand_tableau");
  const [focus, setFocus] = useState(0);
  const current = cards[focus];
  const complete = cards.length === 36 && !miniature && !compact;
  return <div className={compact ? "mx-auto max-w-[340px]" : "mx-auto max-w-[740px]"}>
    <div aria-label="大桌牌牌位布局" className={`grid grid-cols-8 ${miniature ? "gap-[2px]" : "gap-[3px] sm:gap-1.5"}`}>
      {positions.map(({ row, col, label }, i) => {
        const place = { gridColumn: col + 1, gridRow: row + 1 };
        if (miniature) return <span key={i} style={place} className="aspect-[2/3] rounded-[1px] bg-current opacity-50" />;
        const card = cards[i];
        const picked = i < cards.length + pendingCount;
        const title = `第${i+1}位，${label}，${card?.nameZh || (picked ? "已选" : "待抽取")}`;
        const shape = "relative aspect-[2/3] min-w-0 overflow-hidden rounded-[4px] sm:rounded-md";
        if (card) return <button key={i} type="button" style={place} aria-label={title} aria-pressed={complete && i === focus} disabled={!complete} onClick={() => setFocus(i)}
          className={`${shape} bg-[#fffdf8] transition-shadow ${complete && i === focus ? "ring-2 ring-[#82374b] ring-offset-1" : "shadow-sm hover:ring-1 hover:ring-clay"}`}>
          <img src={src(card)} alt={card.nameZh} className="h-full w-full object-fill" />
        </button>;
        return <span key={i} style={place} aria-label={title} className={`${shape} grid place-items-center ${picked ? "animate-[cardDraw_0.35s_ease-out]" : "border border-dashed border-[#6E2638]/25 bg-[#FFFDF8]/50 text-[11px] text-[#6E2638]/50"}`}>
          {picked ? <QuietCardBack /> : i + 1}
        </span>;
      })}
    </div>
    {complete && current && <div className="mx-auto mt-5 flex max-w-[400px] items-center justify-between gap-1 border-t border-ink/10 pt-5">
      <button type="button" aria-label="上一张牌" className="grid size-10 shrink-0 place-items-center rounded-full text-clay hover:bg-clay/5" onClick={() => setFocus((focus + 35) % 36)}><ChevronLeft size={18} /></button>
      <div className="flex items-center gap-3 sm:gap-5" aria-live="polite">
        <img src={src(current)} alt={current.nameZh} className="w-[74px] rounded-lg shadow-sm sm:w-24" />
        <div>
          <p className="text-[10px] tracking-widest text-clay">NO. {String(focus+1).padStart(2,"0")} / 36</p>
          <p className="mt-1 font-serif text-xl text-ink">{current.nameZh}</p>
          <p className="mt-1 text-sm text-ink/70">落在{positions[focus].label}</p>
          <p className="mt-2 text-[11px] text-ink/50">点选牌面查看</p>
        </div>
      </div>
      <button type="button" aria-label="下一张牌" className="grid size-10 shrink-0 place-items-center rounded-full text-clay hover:bg-clay/5" onClick={() => setFocus((focus+1) % 36)}><ChevronRight size={18} /></button>
    </div>}
  </div>;
}
