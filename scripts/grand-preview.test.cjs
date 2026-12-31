// Run with node --test scripts/grand-preview.test.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const db = path.resolve(".local-paid", "grand-test-" + randomUUID() + ".sqlite");
Object.assign(process.env, { NEXT_PUBLIC_PAID_LOCAL_MODE:"1", NEXT_PUBLIC_GRAND_TABLEAU_PREVIEW:"1",
  NODE_ENV:"test", PAID_LOCAL_MODE:"1", PAID_LOCAL_MODEL:"mock", PAID_LOCAL_DB:db,
  NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:9", SUPABASE_SERVICE_ROLE_KEY:"", DEEPSEEK_API_KEY:"" });
require("./typescript-register.cjs");
const { getDeepSpread } = require("../lib/deep-spreads");
const { lenormandCards } = require("../lib/lenormand-cards");
const { PaidLocalStore } = require("../lib/paid-local/store");
const { paidMainMessages } = require("../lib/paid-local/provider");
const { validGuestSlots } = require("../lib/paid-local/guest-draw");
const { recoverDrawTokens } = require("../lib/paid-local/draw-draft");
const spread = "grand_tableau";
const relationship = { selfGender:"woman", otherGender:"man" };
test("36 unique placements and correct corners, middle, footer", () => {
  const { positions, paths } = getDeepSpread(spread);
  assert.equal(new Set(positions.map(p=>p.row*8+p.col)).size,36);
  assert.deepEqual(positions.slice(-4).map(p=>p.col),[2,3,4,5]);
  assert.deepEqual(paths.map(p=>p.indices),[[0,7,24,31],[11,12,19,20],[32,33,34,35]]);
  const slots = positions.map((_,i)=>i);
  assert.ok(validGuestSlots(slots,spread));
  assert.ok(!validGuestSlots([...slots.slice(1),1],spread));
});
test("batch draw, draft recovery, retries, fixed genders and isolated prompt", () => {
  const s = new PaidLocalStore(db);
  try {
    const u = s.login("new").userId;
    const projectId = s.saveProject(u,{title:"测试"}).id;
    const input = { question:"我们的互动有什么变化？", spread, projectId, requestKey:randomUUID() };
    assert.throws(()=>s.startDrawSession(u,input),/性别/);
    const session = s.startDrawSession(u,{...input,relationship});
    const tokens = session.deck.map(d=>d.token).reverse();
    assert.throws(()=>s.pickDrawCards(u,session.id,[tokens[0],tokens[0]],0));
    const first = s.pickDrawCards(u,session.id,tokens.slice(0,17),0);
    const draft = {sessionId:session.id,projectId,baseTokens:[],tokens};
    assert.deepEqual(recoverDrawTokens({...first, selectedTokens:tokens.slice(0,17)},draft),tokens.slice(17));
    const done = s.pickDrawCards(u,session.id,tokens.slice(17),17);
    assert.equal(done.readingId,s.pickDrawCards(u,session.id,tokens.slice(17),17).readingId);
    const reading = s.reading(u,done.readingId);
    assert.deepEqual(reading.relationship,relationship);
    assert.equal(new Set(reading.cards.map(c=>c.number)).size,36);
    assert.equal(s.overview(u).balance.available,1);
    const {system,user} = paidMainMessages(reading);
    assert.match(system,/大桌牌 · Flora 试读版 1\.3\.2/);
    assert.match(user,/长期记忆：未提供/);
    assert.throws(()=>s.reserveReading(u,reading.id),err=>err.code==="NO_CREDITS");
    assert.equal(s.overview(u).balance.available,1);
    s.grantTestCredits(u,randomUUID(),2);
    const hold=s.reserveReading(u,reading.id);
    assert.equal(s.reserveReading(u,reading.id).runId,null);
    assert.deepEqual(s.overview(u).balance,{available:4,reserved:2,consumed:0});
    s.releaseReading(u,reading.id,hold.runId);
    s.releaseReading(u,reading.id,hold.runId);
    assert.deepEqual(s.overview(u).balance,{available:6,reserved:0,consumed:0});
    const second=s.reserveReading(u,reading.id);
    const result={conclusion:"测试",interpretation:"测试",advice:"",uncertainty:"",model:"mock",promptVersion:"test"};
    s.completeReading(u,reading.id,second.runId,result);
    s.completeReading(u,reading.id,second.runId,result);
    assert.deepEqual(s.overview(u).balance,{available:4,reserved:0,consumed:2});
    const sameBatch=s.startDrawSession(u,{...input,relationship,requestKey:randomUUID()});
    const another=s.pickDrawCards(u,sameBatch.id,sameBatch.deck.map(d=>d.token),0).readingId;
    const last=s.reserveReading(u,another);
    assert.equal(s.overview(u).balance.reserved,2);
    s.completeReading(u,another,last.runId,result);
    assert.deepEqual(s.overview(u).balance,{available:2,reserved:0,consumed:4});
    assert.deepEqual(s.usagePage(u).items.map(r=>r.chargedPetals),[2,2]);
    assert.match(system,/1800–2000/);
    assert.doesNotMatch(system,/正文用 3–6/);
    const ordinary = paidMainMessages({...reading,spread:"three_card",relationship:undefined,cards:reading.cards.slice(0,3)});
    assert.match(ordinary.system,/正文用 3–6/);
    assert.doesNotMatch(ordinary.system,/1800–2000|大桌牌 · Flora/);
    assert.match(user,/我方：女（女人牌）。对方：男（男人牌）/);
    assert.doesNotMatch(user,/H 牌阵/);
    assert.match(paidMainMessages({...reading,relationship:{selfGender:"man",otherGender:"man"}}).user,/我方：男（不绑定人物牌）。对方：男（不绑定人物牌）/);
    assert.match(paidMainMessages({...reading,relationship:{selfGender:"woman",otherGender:"unspecified"}}).user,/我方：女（女人牌）。对方：不指定（不绑定人物牌）/);
    assert.throws(()=>paidMainMessages({...reading,cards:reading.cards.slice(1)}));
    const ordered = [...lenormandCards];
    [ordered[27],ordered[7]] = [ordered[7],ordered[27]];
    const edge = paidMainMessages({...reading,cards:ordered}).user.split("\n").find(line=>line.startsWith("第1行第8列 "));
    assert.equal(edge.split("、").length,3);
    assert.match(edge,/棺材宫落男人；男人宫里是棺材牌/);
    assert.doesNotMatch(edge,/花束/);
    const adjacent = paidMainMessages({...reading,cards:lenormandCards}).user;
    assert.match(adjacent,/男人牌与女人牌直接相邻/);
    assert.match(adjacent,/第5行第3列 33号位/);
    assert.match(adjacent,/第5行第6列 36号位/);
    const footer = [...lenormandCards];
    [footer[27],footer[32]] = [footer[32],footer[27]];
    [footer[28],footer[35]] = [footer[35],footer[28]];
    assert.match(paidMainMessages({...reading,cards:footer}).user,/之间依次是鱼、锚/);
  } finally { s.close(); }
});

test("new Onion sessions charge five once on the first draw", async () => {
  const s = new PaidLocalStore(db);
  try {
    const u=s.login("other").userId;
    const g=s.guidedPreview();
    assert.throws(()=>g.start(u,"新工作怎么样？","",randomUUID()),e=>e.code==="NO_CREDITS");
    const before=s.grantTestCredits(u,randomUUID(),5).balance.available;
    const session=g.start(u,"新工作怎么样？","",randomUUID());
    assert.equal(session.petalPrice,5);
    const {plan}=await g.advance(u,session.id);
    const draw=()=>g.draw(u,session.id,0,plan.groups[0][0],false,plan.id);
    draw();draw();
    assert.equal(s.overview(u).balance.available,before-5);
  } finally {s.close();}
});
