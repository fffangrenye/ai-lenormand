// Execute the actual Cloudflare bundle in workerd, with a fake auth/AI upstream.
// No production accounts, keys, money or database are touched.
const assert=require('node:assert/strict');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Miniflare,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const user=randomUUID(),other=randomUUID(),guidedUser=randomUUID();let calls=0,failNext=false;
let guidedCalls=0, failGuidedStep=false;
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'flora-test',modules:true,scriptPath:'.local-paid/cloud-api-build/index.js',compatibilityDate:'2026-09-04',compatibilityFlags:['nodejs_compat'],durableObjects:{LEDGER:{className:'FloraLedger',useSQLite:true}},bindings:{SUPABASE_URL:'https://test-auth.invalid',SUPABASE_ANON_KEY:'fake-anon',AI_KEY:'fake-ai',AI_MODEL:'test-model',CODE_SIGNING_KEY:'test-only-'.repeat(8),ADMIN_EMAILS:'owner@example.invalid',SALES_ENABLED:'0',GUIDED_ENABLED:'1'},outboundService:async request=>{
  if(request.url.startsWith('https://test-auth.invalid/')){
    const auth=request.headers.get('authorization');
    const account=auth.includes('guided')?[guidedUser,'guided@example.invalid']:auth.includes('other')?[other,'other@example.invalid']:[user,'owner@example.invalid'];
    return Response.json({id:account[0],email:account[1],email_confirmed_at:'2026-10-01'});
  }
  if(request.url==='https://api.deepseek.com/chat/completions'){
    calls++;
    const body=await request.json();
    if([1050,720,1900].includes(body.max_tokens)){
      guidedCalls++;
      if(body.max_tokens===720 && failGuidedStep){failGuidedStep=false;return Response.json({error:'fixture'},{status:503});}
      const result=body.max_tokens===1050?{topic:'顺着刚才的线索',hint:'看看活动沟通哪里还没有说清。',groups:[]}
        :body.max_tokens===720?{interpretation:'可以进一步观察现场情况。'}:{summary:'把已经出现的线索放回主问题。'};
      return Response.json({model:'test-model',choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
    }
    if(body.max_tokens===4800){
      assert.match(body.messages[0].content,/大桌牌 · Flora 试读版 1\.3\.2/);
      assert.match(body.messages[0].content,/12 个自然段/);
      assert.doesNotMatch(body.messages[0].content,/正文用 3–6/);
      assert.match(body.messages[1].content,/第5行第6列 36号位/);
    }
    if(failNext && body.max_tokens!==96){failNext=false;return Response.json({error:'fixture'},{status:503});}
    const result=body.max_tokens===96
      ? (body.messages[1].content.includes('暂停用药')?{decision:'block',category:'medical'}:{decision:'allow',category:'none'})
      : body.max_tokens<1000?{answer:'原牌追问答复'}:{conclusion:'完整结论',interpretation:'完整解读',advice:'自然建议',uncertainty:'仅供参考'};
    return Response.json({model:'test-model',choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
  }
  throw new Error('Unexpected upstream');
}}]}));
async function req(action='',body,token='valid-owner-token-1234567890'){
  const response=await mf.dispatchFetch(`https://floralenormand.site/api/flora${action?'/'+action:''}`,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,data:await response.json()};
}
(async()=>{try{
  assert.equal((await mf.dispatchFetch('https://example.invalid/api/flora')).status,401);
  assert.equal((await req()).data.balance.available,1);assert.equal((await req()).data.balance.available,1);
  assert.deepEqual((await req('reading-trash')).data.items,[]);
  assert.equal((await req('reading-trash',{readingId:randomUUID(),projectId:randomUUID()})).status,404);
  assert.equal((await req('card-catalog')).data.packages.some(x=>x.ready),false);
  assert.equal((await req('test-credits',{requestKey:randomUUID()})).status,404);
  assert.equal((await req('payment-simulate',{mode:'success'})).status,404);
  const day=(await req('daily-check-in',{})).data;assert.equal(day.totalDays,1);assert.deepEqual((await req('daily-check-in',{})).data.entry,day.entry);
  const project=(await req('projects',{title:'云端测试'})).data;
  const blockedBefore=await req('draw-session',{projectId:project.id,question:'该不该暂停用药？',spread:'three_card',requestKey:randomUUID()});
  assert.equal(blockedBefore.status,422);
  assert.equal((await req('projects/'+project.id+'/draw-session')).data,null);
  assert.deepEqual((await req('projects/'+project.id+'/readings')).data,[]);
  const guestQuestion={question:'怎么和朋友恢复联系？',spread:'three_card'};
  const guest=await req('guest-review',guestQuestion);
  assert.equal(guest.status,200);
  const guestClaim={...guestQuestion,approval:guest.data.approval,expectedUserId:other,requestKey:randomUUID(),slots:[0,1,2]};
  const otherToken='valid-other-token-1234567890';
  assert.equal((await req('claim-guest-draw',{...guestClaim,question:'不同问题'},otherToken)).data.code,'GUEST_REVIEW_EXPIRED');
  const claimed=await req('claim-guest-draw',guestClaim,otherToken);
  assert.equal(claimed.status,200);
  assert.equal((await req('unlock',{readingId:claimed.data.id,confirmReveal:true},otherToken)).status,200);
  assert.equal(calls,3);
  const draw=(await req('draw-session',{projectId:project.id,question:'未来发展如何？',spread:'h_seven',requestKey:randomUUID()})).data;
  assert.ok(draw.id);assert.equal(draw.selected.length,0);assert.equal(JSON.stringify(draw.deck).includes('nameZh'),false);
  const firstPick=await req('draw-pick',{sessionId:draw.id,token:draw.deck[0].token,expectedCount:0});
  assert.equal(firstPick.status,200);assert.deepEqual(firstPick.data.selected,[]);assert.equal(firstPick.data.selectedTokens.length,1);
  assert.deepEqual((await req('projects/'+project.id+'/draw-session')).data.selected,[]);
  const batchInput={sessionId:draw.id,tokens:draw.deck.slice(1,7).map(card=>card.token),expectedCount:1};
  const batchPick=await req('draw-picks',batchInput);assert.equal(batchPick.status,200,JSON.stringify(batchPick.data));const selected=batchPick.data;
  assert.deepEqual((await req('draw-picks',batchInput)).data,selected);
  assert.equal(selected.state,'completed');assert.equal(selected.selectedTokens.length,7);assert.deepEqual(selected.selected,[]);
  assert.deepEqual((await req('draw-sessions/'+draw.id)).data.selected,[]);
  assert.deepEqual((await req('projects/'+project.id+'/reading-page')).data.items[0].cards,[]);
  assert.deepEqual((await req('projects/'+project.id+'/readings')).data[0].cards,[]);
  const unlock={readingId:selected.readingId,confirmReveal:true};
  assert.equal((await req('unlock',{readingId:selected.readingId})).data.code,'CONFIRM_REVEAL');
  assert.equal(calls,4);assert.deepEqual((await req('summary')).data.balance,{available:1,reserved:0,consumed:0});
  failNext=true;assert.equal((await req('unlock',unlock)).status,503);
  const failed=(await req('readings/'+selected.readingId)).data;
  assert.equal(failed.state,'failed');assert.deepEqual(failed.cards,[]);
  assert.deepEqual((await req('summary')).data.balance,{available:1,reserved:0,consumed:0});
  assert.equal((await req('readings/'+selected.readingId,undefined,'valid-other-token-1234567890')).status,404);
  const read=await req('unlock',unlock);assert.equal(read.status,200,JSON.stringify(read.data));assert.equal(read.data.state,'completed');assert.equal(read.data.cards.length,7);
  assert.deepEqual((await req('unlock',unlock)).data.cards,read.data.cards);assert.equal(calls,6);assert.equal((await req()).data.balance.available,0);
  const blocked=(await req('draw',{projectId:project.id,question:'该不该暂停用药？',spread:'three_card',requestKey:randomUUID()})).data;
  const beforeBlocked=(await req('summary')).data.balance;
  const blockedReply=await req('unlock',{readingId:blocked.id,confirmReveal:true});
  assert.equal(blockedReply.status,422);
  assert.equal(blockedReply.data.code,'READING_TOPIC_UNSUPPORTED');
  assert.equal((await req('readings/'+blocked.id)).status,404);
  assert.deepEqual((await req('summary')).data.balance,beforeBlocked);
  assert.equal(calls,7);
  const profile=(await req('profile?section=usage&days=all')).data;assert.equal(profile.readings.length,1);assert.equal(profile.ledger.length,0);
  const ledgerPage=(await req('ledger')).data;assert.ok(ledgerPage.items.length>0);assert.ok(ledgerPage.items.length<=20);
  for(let i=0;i<2;i++)assert.equal((await req('follow-up',{readingId:selected.readingId,question:'下一步呢？',requestKey:randomUUID()})).status,200);
  assert.equal((await req('follow-up',{readingId:selected.readingId,question:'第三次呢？',requestKey:randomUUID()})).status,429);
  const batch=(await req('admin/codes/generate',{packageId:'five',quantity:1,requestKey:randomUUID(),reason:'workerd测试'})).data;
  const exported=(await req('admin/codes/export',{batchId:batch.id,requestKey:randomUUID(),reason:'workerd测试'})).data;assert.match(exported.codes[0],/^FLORA-/);assert.equal(exported.localOnly,false);
  const redeem=await req('redeem',{code:exported.codes[0],expectedUserId:user});assert.equal(redeem.status,200,JSON.stringify(redeem.data));assert.equal(redeem.data.balance.available,5);
  assert.equal((await req('redeem',{code:exported.codes[0],expectedUserId:user})).data.balance.available,5);
  assert.equal((await req('redeem',{code:'FLLOCAL-'+ 'A'.repeat(32),expectedUserId:user})).status,409);
  assert.equal((await req('admin/codes',undefined,'valid-other-token-1234567890')).status,403);
  // Exercise a different user so the combined suites stay within the real per-user rate limit.
  const grandReq=(action,body)=>req(action,body,otherToken);
  const grandStock=(await req('admin/codes/generate',{packageId:'five',quantity:1,requestKey:randomUUID(),reason:'grand fixture'})).data;
  const grandCode=(await req('admin/codes/export',{batchId:grandStock.id,requestKey:randomUUID(),reason:'grand fixture'})).data.codes[0];
  assert.equal((await grandReq('redeem',{code:grandCode,expectedUserId:other})).status,200);
  const grandProject=(await grandReq('projects',{title:'大桌牌试验'})).data;
  const grandInput={projectId:grandProject.id,question:"明年的事业方向如何？",spread:"grand_tableau",relationship:{selfGender:"woman",otherGender:"unspecified"},requestKey:randomUUID()};
  const grandSession=await grandReq("draw-session",grandInput);
  assert.equal(grandSession.status,200,JSON.stringify(grandSession.data));
  const grandBatch={sessionId:grandSession.data.id,tokens:grandSession.data.deck.map(c=>c.token),expectedCount:0};
  const picked=await grandReq('draw-picks',grandBatch);
  assert.equal(picked.status,200,JSON.stringify(picked.data));
  assert.equal(picked.data.selectedTokens.length,36);assert.deepEqual(picked.data.selected,[]);
  assert.equal((await grandReq('draw-picks',grandBatch)).data.readingId,picked.data.readingId);
  const grandUnlock={readingId:picked.data.readingId,confirmReveal:true};
  const beforeGrand=(await grandReq('summary')).data.balance;
  failNext=true;
  assert.equal((await grandReq('unlock',grandUnlock)).status,503);
  assert.deepEqual((await grandReq('summary')).data.balance,beforeGrand);
  const grand=await grandReq('unlock',grandUnlock);
  assert.equal(grand.status,200,JSON.stringify(grand.data));assert.equal(grand.data.spread,"grand_tableau");
  assert.equal(grand.data.result.promptVersion,"grand-v1.3.2");
  assert.equal(new Set(grand.data.cards.map(c=>c.number)).size,36);
  assert.equal((await grandReq('unlock',grandUnlock)).data.id,grand.data.id);
  assert.equal((await grandReq('summary')).data.balance.available,beforeGrand.available-2);
  assert.equal((await grandReq('projects/'+grandProject.id+'/reading-page')).data.items.find(r=>r.id===grand.data.id).spread,'grand_tableau');
  const usage=(await grandReq("profile?section=usage&days=all")).data.readings.find(r=>r.id===grand.data.id);
  assert.equal(usage.spread,"grand_tableau");assert.equal(usage.chargedPetals,2);
  const guestGrand=await grandReq('guest-review',grandInput);
  assert.equal(guestGrand.status,200);
  const claimedGrand=await grandReq('claim-guest-draw',{...grandInput,requestKey:randomUUID(),expectedUserId:other,approval:guestGrand.data.approval,slots:Array.from({length:36},(_,i)=>35-i)});
  assert.equal(claimedGrand.status,200,JSON.stringify(claimedGrand.data));assert.equal(claimedGrand.data.spread,'grand_tableau');
  console.log('Grand Tableau: guest and member draws, 36 cards, private prompt, settlement, failure release, history and idempotency verified.');
  const core='下个月怎样让社区读书活动更顺？', startInput={question:core,focus:'之前临时换过场地。',requestId:randomUUID()};
  const onion=(action,body)=>req(action,body,'valid-guided-token-1234567890');
  assert.equal((await onion('guided/start',startInput)).status,402);
  const setupDraw=(await onion('draw',{question:core,spread:'three_card',requestKey:randomUUID()})).data;
  assert.equal((await onion('unlock',{readingId:setupDraw.id,confirmReveal:true})).status,200);
  const guidedBatch=(await req('admin/codes/generate',{packageId:'five',quantity:1,requestKey:randomUUID(),reason:'guided workerd test'})).data;
  const guidedCodes=(await req('admin/codes/export',{batchId:guidedBatch.id,requestKey:randomUUID(),reason:'guided workerd test'})).data;
  assert.equal((await onion('redeem',{code:guidedCodes.codes[0],expectedUserId:guidedUser})).data.balance.available,5);
  assert.deepEqual((await onion('guided')).data,[]);
  const blockedGuided=await onion('guided/start',{question:'该不该暂停用药？',requestId:randomUUID()});
  assert.equal(blockedGuided.status,422);
  assert.deepEqual((await onion('guided')).data,[]);
  const newGuided=await onion('guided/start',startInput);assert.equal(newGuided.status,200,JSON.stringify(newGuided.data));
  const guided=newGuided.data;
  assert.equal(guided.petalPrice,5);assert(!Object.hasOwn(guided,'deck'));
  assert.equal((await req('guided/'+guided.id,undefined,otherToken)).status,404);
  const waitingGuided=(await onion('guided/start',{...startInput,requestId:randomUUID()})).data;
  const waitPlan=(await onion('guided/advance',{id:waitingGuided.id})).data.plan;
  const initialPlans=await Promise.all([onion('guided/advance',{id:guided.id}),onion('guided/advance',{id:guided.id})]);
  assert.equal(initialPlans[0].status,200,JSON.stringify(initialPlans[0].data));
  assert.equal(guidedCalls,2);
  assert.deepEqual(initialPlans[0].data.plan,initialPlans[1].data.plan);
  assert.equal((await onion('summary')).data.balance.available,5);
  let next=initialPlans[0].data;
  const nextMode=next.mode==='analysis'?'exploration':'analysis';
  const switchInput={id:guided.id,mode:nextMode,planId:next.plan.id};
  assert.equal((await req('guided/mode',switchInput,otherToken)).status,404);
  const switched=await onion('guided/mode',switchInput);
  assert.equal(switched.status,200,JSON.stringify(switched.data));
  assert.equal(switched.data.mode,nextMode);assert.equal(switched.data.plan,null);
  assert.deepEqual(switched.data.cards,[]);
  next=(await onion('guided/advance',{id:guided.id})).data;
  assert.equal(next.plan.mode,nextMode);
  assert.equal((await onion('summary')).data.balance.available,5);
  for(let step=0;step<9;step++){
    assert.deepEqual(next.plan.groups.map(group=>group.length),[3,3,3]);
    const drawInput={id:guided.id,step,planId:next.plan.id,question:next.plan.groups[0][0],custom:false};
    const drawn=await onion('guided/draw',drawInput);
    assert.equal(drawn.status,200,JSON.stringify(drawn.data));assert.equal(drawn.data.cards.length,step+1);
    if(step===0){
      const lockedMode=await onion('guided/mode',{id:guided.id,mode:'analysis',planId:next.plan.id});
      assert.equal(lockedMode.status,409);assert.equal(lockedMode.data.code,'GUIDED_MODE_LOCKED');
      const duplicate=await onion('guided/draw',drawInput);
      assert.deepEqual(duplicate.data.cards,drawn.data.cards);
      const insufficient=await onion('guided/draw',{id:waitingGuided.id,step:0,planId:waitPlan.id,question:waitPlan.groups[0][0],custom:false});
      assert.equal(insufficient.status,402);assert.deepEqual((await onion('guided/'+waitingGuided.id)).data.cards,[]);
      assert.equal((await onion('summary')).data.balance.available,0);
      failGuidedStep=true;
      const failedStep=await onion('guided/advance',{id:guided.id});assert.equal(failedStep.status,503);assert.match(failedStep.data.message,/重试不会再扣/);
      assert.deepEqual((await onion('guided/'+guided.id)).data.cards,drawn.data.cards);
    }
    const reading=await onion('guided/advance',{id:guided.id});
    assert.equal(reading.status,200);assert.ok(reading.data.rounds.at(-1).interpretation);
    const progressed=await onion('guided/advance',{id:guided.id});
    assert.equal(progressed.status,200,JSON.stringify(progressed.data));
    next=progressed.data;
  }
  assert.equal(guidedCalls,22);
  assert.equal(new Set(next.cards).size,9);assert.ok(next.final);
  assert.equal((await onion('guided/'+guided.id)).data.final,next.final);
  assert.equal((await onion('summary')).data.balance.available,0);
  assert.equal((await onion('ledger')).data.items.filter(entry=>entry.reason==='洋葱解牌').reduce((n,entry)=>n+entry.consumedDelta,0),5);
  assert.equal((await onion('guided/test-credits',{requestId:randomUUID()})).status,404);
  assert.equal((await mf.dispatchFetch('https://example.invalid/api/flora/login-gift',{method:'POST',body:'{}'})).status,401);
  assert.equal((await req('login-gift',{expectedUserId:other})).status,409);
  const beforeGift=(await req('summary')).data.balance.available;
  const startGift=Date.now();
  const gifts=await Promise.all(Array.from({length:6},()=>req('login-gift',{expectedUserId:user,quantity:999})));
  const endGift=Date.now();
  const open=t=>t>=Date.parse('2026-12-22T16:00:00Z')&&t<Date.parse('2026-12-23T08:15:00Z');
  assert.ok(gifts.every(r=>r.status===200));
  const granted=gifts.filter(r=>r.data.status==='granted').length;
  assert.ok(granted<=1);
  if(open(startGift)===open(endGift)){
    assert.equal(granted,open(startGift)?1:0);
    if(!open(startGift))assert.ok(gifts.every(r=>r.data.status==='closed'));
    assert.equal(gifts.filter(r=>r.data.status==='claimed').length,open(startGift)?5:0);
  }
  assert.equal((await req('summary')).data.balance.available,beforeGift+granted);
  console.log('Login gift concurrent requests verified:',granted,'grant(s)');
  console.log('Cloudflare runtime verified: normal readings, daily, vouchers, and nine guided rounds with one five-petal debit, blocked review, account isolation, no duplicate generation, retry and resume.');
}finally{await mf.dispose();}})().catch(error=>{console.error(error);process.exitCode=1;});

