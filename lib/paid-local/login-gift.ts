// Half-open interval. Only the ledger clock can authorize the grant.
export const loginGift = {
  id: "2026-12-23",
  start: Date.parse("2026-12-23T00:00:00+08:00"),
  // Closed early at the owner’s request. Keep the existing batch and ledger entries.
  end: Date.parse("2026-12-23T16:15:00+08:00"),
} as const;

export function loginGiftActive(now: number) {
  return now >= loginGift.start && now < loginGift.end;
}
