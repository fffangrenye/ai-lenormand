"use client";

import Link from "@/components/SiteLink";
import { FloraHeader } from "@/components/FloraHeader";
import { QuietCardBack } from "@/components/QuietCardBack";
import { BloomEntry } from "@/components/BloomEntry";
import { TodayCheckIn } from "@/components/TodayCheckIn";
import { HomeEntryArt } from "@/components/HomeEntryArt";
import { GrandAnnouncement } from "@/components/GrandAnnouncement";
import { guidedHomeDescription } from "@/lib/guided-reading/details";
import { useState } from "react";
import { motion } from "framer-motion";

type HomeCard = {
  titleEn: string;
  titleZh: string;
  href: string;
  description: string;
  number: string;
  kind: "daily" | "choice" | "deep" | "guided";
  color: string;
  idleX: number;
  idleY: number;
  idleRotate: number;
};

// Both the opening card backs and the revealed entries use the same physical size.
const homeCardSizeClass = "h-[234px] w-[156px] sm:h-[252px] sm:w-[168px]";

const cards: HomeCard[] = [
  {
    titleEn: "Daily Fortune",
    titleZh: "每日运势",
    href: "/daily",
    description: "为今天留一个思考的角度", number: "02", kind: "daily", color: "#65736A",
    idleX: -36,
    idleY: 12,
    idleRotate: -8
  },
  {
    titleEn: "Yes or No",
    titleZh: "是与否",
    href: "/yes-no",
    description: "对你的选择，快速思考一下", number: "03", kind: "choice", color: "#A16F63",
    idleX: 0,
    idleY: -8,
    idleRotate: 0
  },
  {
    titleEn: "Deep Reading",
    titleZh: "深度解读",
    href: "/deep",
    description: "一起梳理复杂的故事", number: "01", kind: "deep", color: "#617179",
    idleX: 36,
    idleY: 12,
    idleRotate: 8
  }
];

const guidedPreview = process.env.NEXT_PUBLIC_FLORA_GUIDED_PREVIEW === "1" || process.env.NEXT_PUBLIC_PAID_ONLINE_MODE === "1";
const orderedCards = [cards[2], cards[0], cards[1]];
const featureCards: HomeCard[] = guidedPreview ? [...orderedCards, {
  titleEn: "Onion Reading",
  titleZh: "洋葱模式",
  href: "/guided",
  description: guidedHomeDescription,
  number: "04",
  kind: "guided",
  color: "#715A80",
  idleX: 0,
  idleY: 0,
  idleRotate: 0,
}] : orderedCards;

function PaperTexture() {
  return (
    <>
      <div className="pointer-events-none absolute inset-0 opacity-[0.18] [background-image:linear-gradient(rgba(33,31,27,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(33,31,27,0.05)_1px,transparent_1px)] [background-size:18px_18px]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_8%,rgba(255,255,255,0.72),transparent_36%)]" />
    </>
  );
}

function CardBack() {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[4px] border border-[#D8D3C5] bg-[#FFFDF8] p-2 shadow-paper">
      <PaperTexture />
      <div className="relative h-full w-full overflow-hidden rounded-[2px] border border-ink/14">
        <div className="absolute inset-4 border border-clay/20" />
        <div className="absolute inset-8 border border-ink/8" />
        <div className="absolute left-1/2 top-1/2 h-[46%] w-[64%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-sage/24" />
        <div className="absolute left-1/2 top-1/2 h-[28%] w-[40%] -translate-x-1/2 -translate-y-1/2 rotate-45 border border-clay/28" />
        <div className="absolute left-1/2 top-1/2 h-px w-[54%] -translate-x-1/2 bg-ink/12" />
        <div className="absolute left-1/2 top-1/2 h-[46%] w-px -translate-y-1/2 bg-ink/12" />
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-serif text-[13px] italic tracking-[0.16em] text-ink/48">
          Lenormand
        </p>
      </div>
    </div>
  );
}

function CardFront({ card, active }: { card: HomeCard; active: boolean }) {
  return (
    <Link prefetch={false}
      href={card.href}
      tabIndex={active ? 0 : -1}
      aria-hidden={!active}
      aria-label={card.titleZh}
      className={`group relative flex h-full w-full flex-col items-center overflow-hidden rounded-[4px] border bg-[#FFFDF8] px-3 shadow-[0_5px_18px_rgba(33,31,27,0.035)] outline-none transition duration-300 hover:shadow-[0_8px_24px_rgba(33,31,27,0.06)] focus-visible:ring-2 focus-visible:ring-sage/50 ${card.kind === "guided" ? "border-[#715A80]/25 hover:border-[#715A80]/50" : "border-ink/10 hover:border-ink/25"}`}
      style={{ color: card.color }}
    >
      <span className="absolute left-4 top-3 font-serif text-[9px] tracking-[0.16em] opacity-45">{card.number}</span>
      {card.kind === "deep" && (
        <span className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center">
          <span aria-hidden="true" className="absolute inset-0 rounded-[70%_45%_68%_50%] bg-[#f4e2da] ring-1 ring-inset ring-[#a6605e]/20 [transform:rotate(-16deg)]" />
          <span className="relative text-[11px] font-semibold leading-none text-[#883f44]">新</span>
        </span>
      )}
      <div className="mt-5 h-[88px] w-[88px] sm:h-[102px] sm:w-[102px] shrink-0"><HomeEntryArt kind={card.kind} /></div>
      <div className="w-full text-center"><h2 className="mt-2 font-serif text-xl leading-7 tracking-[0.12em]">{card.titleZh}</h2><p className="mt-1.5 font-serif text-[10px] leading-4 tracking-[0.04em] opacity-75">{card.titleEn}</p><div className="mx-auto my-3 h-px w-6 bg-current opacity-20" /><p className="text-[11px] leading-[1.7] tracking-[0.01em] opacity-75">{card.description}</p></div>
    </Link>
  );
}

export default function HomePage() {
  const [drawn, setDrawn] = useState(false);

  return (
    <main className={`min-h-dvh bg-paper text-ink ${drawn ? "overflow-hidden" : "overflow-hidden"}`}>
      {(process.env.NEXT_PUBLIC_PAID_ONLINE_MODE === "1" || process.env.NEXT_PUBLIC_GRAND_TABLEAU_PREVIEW === "1") && <GrandAnnouncement />}
      <section className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-5 pb-5 sm:px-8">
        <FloraHeader><TodayCheckIn /></FloraHeader>
        <BloomEntry />

        <div className="relative flex flex-1 flex-col items-center justify-center">
          <div className={`relative h-[min(690px,calc(100dvh-100px))] min-h-[460px] w-full max-w-[390px] sm:max-w-[820px] overflow-x-hidden ${drawn ? "overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "overflow-y-hidden"}`}>
            <button
              type="button"
              onClick={() => setDrawn(true)}
              disabled={drawn}
              aria-label="开启今日雷诺曼之旅"
              className="absolute inset-x-0 top-[112px] z-30 mx-auto h-[260px] w-[270px] touch-manipulation focus:outline-none disabled:pointer-events-none"
            >
              <span className="sr-only">点击卡牌，开启今日雷诺曼之旅</span>
            </button>

            <motion.div
              className="absolute left-1/2 top-[118px] h-[274px] w-[274px]"
              animate={{ y: drawn ? -34 : [0, -9, 0], scale: drawn ? 0.82 : 1, opacity: drawn ? 0 : 1 }}
              transition={drawn ? { duration: 0.62, ease: [0.22, 1, 0.36, 1] } : { duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
              style={{ marginLeft: -137 }}
            >
              {cards.map((card, index) => (
                <motion.div
                  key={card.titleEn}
                  className={`absolute left-1/2 top-1/2 -ml-[78px] -mt-[117px] sm:-ml-[84px] sm:-mt-[126px] ${homeCardSizeClass} [perspective:1000px]`}
                  animate={{
                    x: card.idleX,
                    y: card.idleY,
                    rotate: card.idleRotate,
                    scale: 1
                  }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                  style={{ transformOrigin: "50% 88%" }}
                >
                  <CardBack />
                </motion.div>
              ))}
            </motion.div>

            <motion.p
              initial={false}
              animate={drawn ? { opacity: 0, y: -6 } : { opacity: 1, y: [0, 3, 0] }}
              transition={drawn ? { duration: 0.32 } : { duration: 3, repeat: Infinity, ease: "easeInOut" }}
              className="absolute inset-x-0 top-[428px] text-center text-[13px] leading-5 text-ink/48"
            >
              点击卡牌，开启今日雷诺曼之旅
            </motion.p>

            <div className={`absolute inset-x-0 top-5 mx-auto w-full gap-3 pb-10 sm:top-[42px] sm:gap-6 ${guidedPreview ? "grid grid-cols-[repeat(2,156px)] justify-center max-[389px]:grid-cols-[156px] sm:grid-cols-[repeat(3,168px)]" : "flex max-w-[300px] flex-col items-center sm:max-w-none sm:flex-row sm:justify-center"}`}>
              {featureCards.map((card, index) => (
                <motion.div
                  key={card.titleEn}
                  className={`${homeCardSizeClass} shrink-0 [perspective:1000px] ${card.kind === "deep" ? "sm:col-start-2 sm:row-start-1" : guidedPreview ? "sm:row-start-2" : ""}`}
                  initial={false}
                  animate={
                    drawn
                      ? { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }
                      : { opacity: 0, y: 150 - index * 8, scale: 0.74, filter: "blur(1.3px)" }
                  }
                  transition={{ duration: 0.72, delay: drawn ? 0.18 + index * 0.16 : 0, ease: [0.22, 1, 0.36, 1] }}
                >
                  <motion.div
                    className="relative h-full w-full [transform-style:preserve-3d]"
                    animate={{ rotateY: drawn ? 180 : 0 }}
                    transition={{ duration: 0.76, delay: drawn ? 0.58 + index * 0.16 : 0, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="absolute inset-0 [backface-visibility:hidden]">
                      <QuietCardBack />
                    </div>
                    <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
                      <CardFront card={card} active={drawn} />
                    </div>
                  </motion.div>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
