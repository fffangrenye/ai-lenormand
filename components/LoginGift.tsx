"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Flower2 } from "lucide-react";
import { loginGift, loginGiftActive } from "@/lib/paid-local/login-gift";
import { getPaidSiteSession, paidSiteEnabled, paidSiteRequest, subscribePaidSiteRefresh } from "@/lib/paid-local/site-bridge";

type Result = { status: "granted" | "claimed" | "closed" };
type View = Result["status"] | "guest" | "retry" | "hidden";
const inflight = new Map<string, Promise<Result>>();
const confirmed = new Set<string>();

function claim(owner: string) {
  const key = `flora:login-gift:${loginGift.id}:${owner}`;
  try { if (localStorage.getItem(key) === "1") confirmed.add(owner); } catch { /* optional cache */ }
  if (confirmed.has(owner)) return Promise.resolve<Result>({ status: "claimed" });
  const pending = inflight.get(owner);
  if (pending) return pending;
  const work = paidSiteRequest<Result>("login-gift", { expectedUserId: owner }).then(result => {
    if (result.status === "granted" || result.status === "claimed") {
      confirmed.add(owner);
      try { localStorage.setItem(key, "1"); } catch { /* still cached in memory */ }
    }
    return result;
  }).finally(() => inflight.delete(owner));
  inflight.set(owner, work);
  return work;
}

export function LoginGift() {
  const path = usePathname();
  const [view, setView] = useState<View>("hidden");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!paidSiteEnabled || Date.now() >= loginGift.end) return;
    let alive = true, sequence = 0;
    let dismiss: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      if (!alive || document.hidden) return;
      const current = ++sequence;
      clearTimeout(dismiss);
      if (!loginGiftActive(Date.now())) { setView("hidden"); return; }
      const owner = getPaidSiteSession()?.userId;
      if (!owner) { setView("guest"); return; }
      setView("hidden");
      const valid = () => alive && current === sequence && getPaidSiteSession()?.userId === owner && loginGiftActive(Date.now());
      claim(owner).then(({ status }) => {
        if (!valid()) return;
        setView(status);
        if (status === "granted") dismiss = setTimeout(() => setView("claimed"), 5500);
      }).catch(() => { if (valid()) setView("retry"); });
    }
    refresh();
    const stop = subscribePaidSiteRefresh(reason => {
      if (reason === "account" || reason === "resume") refresh();
    });
    const start = Date.now() < loginGift.start ? setTimeout(refresh, loginGift.start - Date.now() + 10) : undefined;
    const end = setTimeout(() => { sequence++; setView("hidden"); }, Math.max(0, loginGift.end - Date.now()));
    return () => { alive = false; stop(); clearTimeout(start); clearTimeout(end); clearTimeout(dismiss); };
  }, [path, retry]);

  const home = path === "/";
  const style = "flex min-h-10 items-center justify-center gap-2 bg-[#F4E5DF] px-3 py-2 text-center font-serif text-[13px] text-[#762F44]";
  const flower = <Flower2 size={16} strokeWidth={1.5} aria-hidden="true" />;
  if (view === "guest" && home) return <a className={style} href="/login?returnTo=%2Fprofile">{flower}12 月 23 日 · 今日登录送 1 花瓣<span aria-hidden="true">→</span></a>;
  if (view === "guest" && path === "/login") return <div className={style}>{flower}北京时间今日 24 点前登录，额外送 1 花瓣</div>;
  if (view === "claimed" && home) return <div className={style}>{flower}今日登录礼 · 1 花瓣已领取</div>;
  if (view === "retry" && (home || path === "/profile" || path === "/login")) return (
    <button type="button" className={style + " w-full"} onClick={() => setRetry(n => n + 1)}>登录礼暂未确认，点此重试</button>
  );
  if (view !== "granted") return null;
  return <div role="status" className={style + (home ? "" : " pointer-events-none fixed inset-x-0 top-4 z-[90] mx-auto w-fit rounded-full border border-[#762F44]/10 shadow-sm")}>
    {flower}今日登录礼 · 1 花瓣已到账
  </div>;
}
