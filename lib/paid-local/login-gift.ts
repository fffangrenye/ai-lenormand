// Half-open interval. Only the ledger clock can authorize the grant.
export const loginGift = {
  id: "2026-12-23",
  start: Date.parse("2026-12-23T00:00:00+08:00"),
  end: Date.parse("2026-12-24T00:00:00+08:00"),
} as const;

export function loginGiftActive(now: number) {
  return now >= loginGift.start && now < loginGift.end;
}
