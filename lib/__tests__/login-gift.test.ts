import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { PaidLocalStore } from "../paid-local/store";

test("Dec 23 login gift: Beijing window, once per account, additive and durable", () => {
  const before = { ...process.env };
  const file = path.join(process.cwd(), ".local-paid", `login-gift-${randomUUID()}.sqlite`);
  Object.assign(process.env, { NODE_ENV:"test", PAID_LOCAL_MODE:"1", PAID_LOCAL_MODEL:"mock", PAID_LOCAL_DB:file, NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:9", SUPABASE_SERVICE_ROLE_KEY:"", DEEPSEEK_API_KEY:"" });
  let now = Date.parse("2026-12-21T01:00:00Z");
  let store = new PaidLocalStore(file, () => now);
  try {
    const a = store.login("legacy").userId;
    store.checkIn(a);
    now += 86400000;
    store.checkIn(a);
    now = Date.parse("2026-12-22T15:59:59.999Z");
    assert.equal(store.claimLoginGift(a,a).status, "closed");
    now++;
    const b = store.login("new").userId;
    assert.throws(() => store.claimLoginGift(a,b), /账号已变更/);
    assert.equal(store.claimLoginGift(a,a).status, "granted");
    assert.equal(store.dailyStatus(a).signed, false);
    assert.equal(store.checkIn(a).balance.available, 3);
    store.close();
    store = new PaidLocalStore(file, () => now);
    assert.equal(store.claimLoginGift(a,a).status, "claimed");
    assert.equal(store.ledgerPage(a).items.filter(item=>item.kind==="login_gift").length, 1);
    assert.equal(store.summary(b).balance.available, 1);
    now = Date.parse("2026-12-23T08:14:59.999Z");
    const db = new DatabaseSync(file);
    try {
      db.exec("CREATE TRIGGER fail_gift BEFORE INSERT ON credit_ledger WHEN NEW.kind='login_gift' BEGIN SELECT RAISE(ABORT,'test failure'); END;");
      assert.throws(() => store.claimLoginGift(b,b), /test failure/);
      assert.equal(store.summary(b).balance.available, 1);
      db.exec("DROP TRIGGER fail_gift");
    } finally { db.close(); }
    assert.equal(store.claimLoginGift(b,b).status, "granted");
    assert.equal(store.summary(b).balance.available, 2);
    now++;
    const c=store.login("other").userId;
    assert.equal(store.claimLoginGift(c,c).status,"closed");
    assert.equal(store.summary(c).balance.available, 1);
    now = Date.parse("2026-12-23T15:59:59.999Z");
    assert.equal(store.claimLoginGift(c,c).status,"closed");
    assert.equal(store.claimLoginGift(a,a).status,"closed");
    assert.equal(store.login("other").userId,c);
    assert.equal(store.summary(c).balance.available,1);
    assert.equal(store.ledgerPage(c).items.filter(item=>item.kind==="login_gift").length,0);
    assert.equal(store.ledgerPage(a).items.filter(item=>item.kind==="login_gift").length,1);
    assert.equal(store.summary(a).balance.available, 3);
    assert.equal(store.summary(b).balance.available, 2);
  } finally { store.close(); process.env = before; }
});
