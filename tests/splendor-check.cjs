/**
 * 《璀璨宝石 · 猎魔人》行为回归测试，基线 c48ac40
 * node tests/splendor-check.cjs ./index.html --all-levels
 * 直接执行受信任的项目脚本，仅模拟用到的界面、时间和随机数。Node.js vm 不提供安全隔离。
 */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const code = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(code, '找不到游戏内联脚本，请核对项目版本');
const script = new vm.Script(code, {filename: 'game-inline.js'});
const blob = crypto.createHash('sha1')
  .update('blob ' + Buffer.byteLength(html) + '\0').update(html).digest('hex');
console.log('Git blob', blob, blob === 'd747d3639d8fd69153499efe9908413e96306b40' ? '基线版本' : '待验证版本');
function randomGenerator(seed) {
  return () => (seed = seed*16807%2147483647) / 2147483647;
}
function start(seed = 601) {
  const nodes = new Map(), tasks = new Map();
  let now = 0, id = 0;
  function el(key) {
    if (!nodes.has(key)) {
      const events = {}, classes = new Set();
      let txt = '', markup = '';
      const node = {
        id:key, style:{},
        classList: {
          add: x => classes.add(x), remove: x => classes.delete(x),
          contains: x => classes.has(x),
          toggle(x, on) { if (on) classes.add(x); else classes.delete(x); }
        },
        get textContent() { return txt; },
        set textContent(v) { txt = String(v); markup = ''; },
        get innerHTML() { return markup; },
        set innerHTML(v) { markup = v; txt = ''; },
        addEventListener(event, callback) { (events[event] ??= []).push(callback); },
        click(dataset = {}) {
          const event = {target:{closest: () => ({dataset})}};
          for (const f of events.click || []) f(event);
          this.onclick?.(event);
        }
      };
      nodes.set(key, node);
    }
    return nodes.get(key);
  }
  const ctx = {
    console, performance, Math:Object.create(Math),
    document:{getElementById:el, querySelector:el, querySelectorAll:()=>[], body:el('body')},
    setTimeout(f, delay) { tasks.set(++id, {at:now+delay, f}); return id; },
    clearTimeout(key) { tasks.delete(key); }
  };
  ctx.Math.random = randomGenerator(seed);
  ctx.window = ctx;
  vm.createContext(ctx);
  script.runInContext(ctx);
  function tick(dt) {
    const stop = now+dt;
    for (let j=0;j<100;j++) {
      const next = [...tasks].filter(([,t]) => t.at<=stop).sort((a,b) => a[1].at-b[1].at)[0];
      if (!next) { now=stop; return; }
      const [key,task]=next;
      now=task.at;
      tasks.delete(key);
      task.f();
    }
    throw Error('定时器执行次数异常');
  }
  const val = expression => vm.runInContext(expression, ctx);
  const get = () => val('G');
  const press = (...colors) => colors.forEach(g=>el('pool').click({g}));
  function card(button='sRes', level=1, cardId=get().rows[level][0].id) {
    el('.market').click({id:cardId});
    if (!el('sheet').classList.contains('on') || el(button).style.display==='none') return false;
    el(button).click();
    return true;
  }
  function gems(who, amounts) {
    const game=get();
    for (const [color,n] of Object.entries(amounts)) {
      game.pool[color]-=n;
      game.players[who].gems[color]+=n;
      assert.ok(game.pool[color]>=0);
    }
    ctx.render();
  }
  function take(...colors) {
    press(...colors);
    assert.ok(el('tip').innerHTML.includes('confirmGems'), '未出现确认按钮');
    ctx.confirmGems();
  }
  return {ctx, val, get, el, tick, press, card, gems, take};
}

let passed=0, failed=0;
function test(label, body) {
  try {
    body(start());
    console.log('通过',label);
    passed++;
  } catch (error) {
    console.log('未通过',label,'｜',error.message.split('\n')[0]);
    failed++;
  }
}
const ten = {white:2,blue:2,green:2,red:2,black:2};
const nine = {...ten,black:1};
const triple = ['white','blue','green'];
const count = p => Object.values(p.gems).reduce((a,b)=>a+b,0);
const deckOf = ctx => ctx.buildDeck().map((c,n)=>({...c,id:'c'+n}));
test('对照 1 · 正常拿三色', ({take,get})=>{
  take(...triple);
  assert.equal(count(get().players.me),3);
  assert.equal(get().turn,'ai');
  assert.ok(triple.every(g=>get().pool[g]===3));
});
test('对照 2 · 库存四枚可拿同色两枚', ({take,get})=>{
  take('red','red');
  assert.equal(get().players.me.gems.red,2);
  assert.equal(get().pool.red,2);
});
test('对照 3 · 折扣、金币补差和补牌', ({ctx,get,card,gems})=>{
  const g=get(), p=g.players.me;
  g.rows[1][0]=deckOf(ctx)[7];
  p.cards.red=1;
  gems('me',{red:1,gold:1});
  assert.ok(card('sBuy',1,'c7'));
  assert.equal(count(p),0);
  assert.equal(p.cards.white,1);
  assert.equal(g.rows[1].length,4);
});
test('对照 4 · 先手先到 15 分，后手仍能行动', ({get,ctx})=>{
  const g=get();
  g.players.me.pts=15;
  ctx.endTurn();
  assert.ok(!g.over && g.turn==='ai' && g.finalRound);
});
test('B01 · 后手先到 15 分，双方同轮结束', ({get,ctx,card,tick,gems})=>{
  const g=get(), deck=deckOf(ctx);
  g.turn='ai';
  g.players.ai.pts=g.players.me.pts=14;
  g.players.me.cards.red=1;
  g.rows[1][0]=deck[0];
  g.rows[2][0]=deck[10];
  gems('me',{red:4});
  gems('ai',{green:4});
  ctx.execAI(ctx.allMoves(g,'ai').find(m=>m.t==='buy'&&m.c.id==='c0'));
  tick(450);
  const ended=g.over;
  if (!ended) card('sBuy',2,'c10');
  assert.ok(ended, '后手达标未结算，先手多买一张后比分 '+g.players.me.pts+' 比 '+g.players.ai.pts);
});
test('B02 · 待退筹码时禁止再预留', ({get,gems,take,card})=>{
  gems('me',nine);
  take(...triple);
  card();
  const p=get().players.me;
  assert.ok(get().turn==='me' && !p.reserved.length, '已预留 '+p.reserved.length+' 张，持有 '+count(p)+' 枚，当前行动方 '+get().turn);
});
for (const who of ['me','ai']) {
  test('B03 · 预留后执行十枚上限 / '+who, ({get,ctx,gems,card,tick})=>{
    const g=get();
    g.turn=who;
    gems(who,ten);
    if (who==='me') card();
    else {
      ctx.execAI(ctx.allMoves(g,who).find(m=>m.t==='res'));
      tick(450);
    }
    const n=count(g.players[who]);
    assert.ok(n<=10 || g.turn===who, '带着 '+n+' 枚筹码交出回合');
  });
}
test('B04 · 重开取消上一局的 AI 回调', ({get,el,take,val,tick})=>{
  val('DIFF=0');
  take(...triple);
  tick(100);
  el('restartBtn').click();
  tick(2000);
  const g=get();
  assert.ok(g.turn==='me' && !g.log.length && !count(g.players.ai), '新局 AI 行动记录 '+g.log.length+' 条，持有 '+count(g.players.ai)+' 枚');
});
test('B05 · 退筹码时重开后可以正常选取', ({el,gems,take,press})=>{
  gems('me',nine);
  take(...triple);
  el('restartBtn').click();
  press(...triple);
  assert.ok(el('tip').innerHTML.includes('confirmGems'), '新局点完三色没有确认按钮');
});
test('B06a · AI 能区分终局输赢和同分时的卡数', ({ctx,get})=>{
  const g=get(), a=g.players.ai, b=g.players.me;
  a.cards.red=3;
  b.cards.white=4;
  const scores=[[15,11],[11,15],[15,15]].map(([ai,me])=>{
    a.pts=ai;
    b.pts=me;
    return Math.sign(ctx.terminalValue(g,'ai'));
  });
  assert.ok(scores.join()==='1,-1,1', '三次评估的正负号为 '+scores.join(' / '));
});
function finalPosition({ctx,get,gems}) {
  const g=get(), deck=deckOf(ctx);
  g.turn='ai';
  g.finalRound=true;
  g.players.me.pts=15;
  g.players.ai.pts=10;
  Object.assign(g.players.ai.cards,{white:3,blue:3,green:2,red:1,black:2});
  g.nobles=[7,0,3].map(n=>ctx.buildNobles()[n]);
  const rows={1:[0,1,2,3],2:[44,8,26,80],3:[33,69,15,87]};
  const ids=Object.values(rows).flat();
  for (const lv of [1,2,3]) {
    g.rows[lv]=rows[lv].map(i=>deck[i]);
    g.decks[lv]=deck.filter((c,n)=>c.lv===lv&&!ids.includes(n));
  }
  gems('ai',{white:4,green:4});
}
test('B06b · 100% AI 末轮选能获胜的牌', s=>{
  const alt=start();
  finalPosition(alt);
  const legal=alt.ctx.allMoves(alt.get(),'ai').find(m=>m.t==='buy'&&m.c.id==='c44');
  assert.ok(legal);
  alt.ctx.execAI(legal);
  alt.tick(450);
  assert.equal(alt.get().players.ai.pts,16);
  finalPosition(s);
  s.ctx.aiThink();
  s.tick(450);
  const g=s.get();
  assert.ok(g.over && g.players.ai.pts>15, '实选 '+g.players.ai.pts+' 分，同局面买 c44 可到 16 分');
});
function dualNoble({ctx,get,tick}) {
  const g=get(), a=g.players.ai;
  g.turn='ai';
  g.nobles=[4,7,1].map(i=>ctx.buildNobles()[i]);
  Object.assign(a.cards,{white:3,blue:3,green:2,black:3});
  g.rows[1][0]=deckOf(ctx)[37];
  const mv=ctx.allMoves(g,'ai').find(m=>m.t==='buy'&&m.c.id==='c37');
  const sim=ctx.applyMove(g,'ai',mv).players.ai.pts;
  ctx.execAI(mv);
  tick(450);
  return {sim, actual:a.pts};
}
test('B07 · 同时满足两名贵族，推演和实走应同分', s=>{
  const {sim,actual}=dualNoble(s);
  assert.ok(actual===3 && sim===actual, '推演 '+sim+' 分，实走 '+actual+' 分');
});
test('B08 · 下一回合只拿宝石也应结算仍然达标的贵族', s=>{
  dualNoble(s);
  const g=s.get();
  s.take('white','blue','red');
  // 用独立环境复现下一回合，指定 AI 拿宝石，避免随机出牌影响断言。
  const next=start();
  const h=next.get();
  h.turn='ai';
  h.nobles=g.nobles.slice();
  Object.assign(h.players.ai.cards,g.players.ai.cards);
  h.players.ai.nobles=g.players.ai.nobles.slice();
  h.players.ai.pts=g.players.ai.pts;
  Object.assign(h.pool,g.pool);
  Object.assign(h.players.me.gems,g.players.me.gems);
  next.ctx.execAI({t:'gems',gs:['white','red','green']});
  next.tick(450);
  assert.ok(h.players.ai.pts===6, '下一回合结束仍为 '+h.players.ai.pts+' 分');
});
test('B09 · 只剩两色可拿时允许拿两种不同颜色', ({gems,get,press,ctx,el})=>{
  for (const p of ['me','ai']) gems(p,{white:2,blue:2,green:2,red:1,black:1});
  press('red','black');
  const player=el('tip').innerHTML.includes('confirmGems');
  const ai=ctx.allMoves(get(),'ai').some(m=>m.t==='gems');
  assert.ok(player && ai, '玩家可确认 '+player+'，AI 有取筹动作 '+ai);
});
test('B10 · 改预留后清空之前的宝石选择', ({gems,get,press,card,ctx,tick,val})=>{
  gems('me',{white:2});
  gems('ai',{white:1});
  press('white');
  card();
  ctx.execAI({t:'gems',gs:['white','red','black']});
  tick(335);
  assert.equal(get().pool.white,0);
  press('white');
  press('blue');
  assert.ok(val('picked.join()')==='blue','剩余选项 '+val('picked.join()')+'，钻石库存为零');
});
test('B11 · 单项费用满足时及时刷新提示', ({get,ctx,gems,el})=>{
  const g=get(), c=g.rows[3][0]=deckOf(ctx)[14];
  ctx.render();
  gems('me',{white:3});
  const cost = markup => markup.split('class="cost">')[1].split('</div>')[0];
  assert.ok(cost(el('row3').innerHTML)===cost(ctx.cardHTML(c)), '白色已满足 3 枚，整行缓存仍保留原来的费用提示');
});
test('B12 · 金币耗尽时预留按钮不承诺金币', ({el,gems,get})=>{
  const label=html.match(/<button id="sRes"[^>]*>([^<]*)/)[1];
  el('sRes').textContent=label;
  gems('me',{gold:2});
  gems('ai',{gold:3});
  el('.market').click({id:get().rows[1][0].id});
  const visible=el('sRes').textContent || el('sRes').innerHTML;
  assert.ok(!visible.includes('+1金币'),'库存为 0，按钮仍显示「'+visible+'」');
});
test('B01b · 先手达标后 AI 只接一次，完全同分时共享胜利', s=>{
  const {get,ctx,el,tick}=s;
  const g=get();
  g.players.me.pts=15;
  ctx.endTurn();
  g.players.ai.pts=15;
  ctx.execAI({t:'gems',gs:triple});
  tick(2200);
  assert.ok(g.over && el('ovTitle').textContent==='平 分');
  assert.equal(g.log.length,1);
});
test('B01c · 先手在同分时靠更少的发展卡获胜，搜索视角相反', ({get,ctx,el})=>{
  const g=get();
  g.players.me.pts=g.players.ai.pts=15;
  g.players.ai.cards.blue=5;
  g.players.me.cards.blue=3;
  g.turn='ai';
  ctx.endTurn();
  assert.ok(g.over && el('ovTitle').textContent==='胜 利');
  assert.ok(ctx.terminalValue(g,'me')>0 && ctx.terminalValue(g,'ai')<0);
});
test('B02b · 超限时市场、已预留牌和重复确认均不能多走一步', s=>{
  const {get,gems,take,ctx,press,el,tick,val}=s;
  const g=get(),p=g.players.me;
  val('DIFF=0');
  p.cards.red=2; p.cards.black=1;
  const c=deckOf(ctx)[7];
  p.reserved.push(c);
  gems('me',nine);
  take(...triple);
  const before=JSON.stringify(g);
  el('myReserved').click({rvid:c.id});
  ctx.buyCard(c,0);
  ctx.reserveCard(g.rows[1][0],1);
  ctx.confirmGems();
  assert.equal(JSON.stringify(g),before);
  press('white','green');
  assert.equal(count(p),10);
  assert.equal(g.turn,'ai');
  tick(2000);
  assert.equal(g.turn,'me');
  assert.equal(g.log.filter(x=>x.startsWith('猎魔人')).length,1);
});
test('B03b · 预留金币后可退金币，金币及预留牌守恒', ({get,gems,card,press,val})=>{
  const g=get(), c=g.rows[1][0];
  gems('me',ten);
  card();
  assert.ok(val('returning') && g.turn==='me');
  press('gold');
  assert.ok(!val('returning') && g.turn==='ai');
  assert.equal(g.pool.gold,5);
  assert.equal(g.players.me.gems.gold,0);
  assert.equal(g.players.me.reserved[0],c);
  assert.ok(!g.rows[1].includes(c));
});
test('B03c · AI 预留超限时推演和实战的资源相同', ({get,gems,ctx,tick})=>{
  const g=get();
  g.turn='ai';
  gems('ai',ten);
  const mv=ctx.allMoves(g,'ai').find(m=>m.t==='res');
  const predicted=ctx.applyMove(g,'ai',mv);
  ctx.execAI(mv);
  tick(500);
  for(const key of ['pool','players','rows','turn'])assert.deepEqual(g[key],predicted[key]);
  assert.equal(count(g.players.ai),10);
});
test('B04b · 等待行动、思考中、动画中、连续重开均清空旧计时器', ()=>{
  for(const dt of [0,299,300,325,349,350,400,650]){
    const {take,el,tick,get,val}=start();
    val('DIFF=0');
    take(...triple);
    tick(dt);
    el('restartBtn').click();
    el('restartBtn').click();
    const state=JSON.stringify(get());
    tick(3000);
    assert.equal(JSON.stringify(get()),state);
    take(...triple);
    tick(1200);
    assert.equal(get().turn,'me');
    assert.equal(get().log.filter(x=>x.startsWith('猎魔人')).length,1);
  }
});
test('B05b · 重开会清除已打开的卡牌弹窗和旧引用', ({get,el,ctx})=>{
  const old=get().rows[1][0];
  el('.market').click({id:old.id});
  el('restartBtn').click();
  el('sRes').click();
  ctx.reserveCard(old,1);
  assert.ok(!el('sheet').classList.contains('on'));
  assert.equal(get().players.me.reserved.length,0);
});
test('B06c · AI 后手可立刻达标时直接选胜着，推演不允许额外反击', s=>{
  finalPosition(s);
  const g=s.get();
  g.finalRound=false;
  g.players.me.pts=14;
  const before=JSON.stringify(g);
  const mv=s.ctx.strongChoose(g,'ai',s.val('LEVELS[3]'));
  const future=s.ctx.applyMove(g,'ai',mv);
  assert.ok(future.over && future.players.ai.pts===16);
  assert.equal(JSON.stringify(g),before);
});
test('B07b · 玩家可指定第二位贵族，双击也只结算一次', ({get,el,card,ctx,press})=>{
  const g=get(),p=g.players.me;
  g.nobles=[4,7,1].map(i=>ctx.buildNobles()[i]);
  Object.assign(p.cards,{white:3,blue:3,green:2,black:3});
  const c=deckOf(ctx)[37];
  g.rows[1][0]=c;
  card('sBuy',1,c.id);
  const buttons=el('nobles').innerHTML;
  assert.ok(buttons.includes('data-noble="0"')&&buttons.includes('data-noble="1"'));
  assert.ok(!buttons.includes('data-noble="2"'));
  el('nobles').click({noble:'2'});
  press('blue');
  assert.ok(!card());
  assert.equal(p.pts,0);
  el('nobles').click({noble:'1'});
  el('nobles').click({noble:'0'});
  assert.equal(p.pts,3);
  assert.equal(p.nobles[0].name,'史凯利格');
  assert.equal(g.turn,'ai');
  assert.equal(g.nobles.length,2);
});
test('B08b · 退筹完成后才领贵族，贵族使先手达到 15 分', ({get,ctx,gems,card,press})=>{
  const g=get(),p=g.players.me;
  g.nobles=[ctx.buildNobles()[0]];
  Object.assign(p.cards,{white:4,black:4});
  p.pts=12;
  gems('me',ten);
  card();
  assert.equal(p.pts,12);
  press('gold');
  assert.ok(g.finalRound && !g.over && g.turn==='ai' && p.pts===15);
});
test('B09b · 只剩一种颜色时能确认单枚，库存不足四枚不能拿双枚', ({gems,take,get,ctx})=>{
  gems('me',{white:2,blue:2,green:2,red:2,black:1});
  gems('ai',{white:2,blue:2,green:2,red:2,black:2});
  const g=get();
  assert.equal(ctx.allMoves(g,'ai').filter(m=>m.t==='gems').length,1);
  take('black');
  assert.equal(g.pool.black,0);
  assert.equal(g.turn,'ai');
});
test('B09c · 强制确认时也须验证颜色和库存', ({get,ctx,val,press,el,gems})=>{
  gems('me',{white:1});
  const g=get(), before=JSON.stringify(g);
  for(const pick of [['white'],['white','white'],['white','blue'],['red','green','gold']]){
    val('picked='+JSON.stringify(pick));
    ctx.confirmGems();
    assert.equal(JSON.stringify(g),before);
  }
  press('white','white');
  assert.equal(val('picked.length'),0);
  assert.ok(!el('tip').innerHTML.includes('confirmGems'));
});
test('B10b · 选宝石后购买已预留牌，清空选项和确认入口', ({get,ctx,press,el,val})=>{
  const g=get(),p=g.players.me,c=deckOf(ctx)[7];
  p.cards.red=2; p.cards.black=1;
  p.reserved.push(c);
  press(...triple);
  el('myReserved').click({rvid:c.id});
  assert.equal(p.reserved.length,0);
  assert.equal(val('picked.length'),0);
  assert.equal(g.turn,'ai');
  ctx.confirmGems();
  assert.equal(count(p),0);
});
test('B12b · 金币耗尽可继续预留，重开后恢复正常文案', ({get,gems,el,card})=>{
  gems('me',{gold:2});
  gems('ai',{gold:3});
  card();
  assert.equal(get().players.me.reserved.length,1);
  assert.equal(get().players.me.gems.gold,2);
  el('restartBtn').click();
  el('.market').click({id:get().rows[1][0].id});
  assert.ok(el('sRes').textContent.includes('+1金币'));
});

// AI 强化回归。构造局面只改变公开牌和资源，不使用固定的发牌结果作为答案。
function testBoard(s,ids){
  const g=s.get(), deck=deckOf(s.ctx);
  g.turn='ai';
  g.rows={1:[],2:[],3:[]};
  g.nobles=[];
  for(const id of ids)g.rows[deck[id].lv].push(deck[id]);
  for(const lv of [1,2,3])g.decks[lv]=deck.filter((c,i)=>c.lv===lv && !ids.includes(i));
  return g;
}
function chooseForTest(s,d=2){
  return s.ctx.strongChoose(s.get(),s.get().turn,{depth:d,time:750,noise:0,branch:12});
}
test('AI01 · 拦截对手的零分贵族胜着', s=>{
  const g=testBoard(s,[37,2,3,8,10,33]);
  g.nobles=[s.ctx.buildNobles()[7]];
  const p=g.players.me;
  p.pts=12;
  Object.assign(p.cards,{white:3,blue:3,green:2});
  const m=chooseForTest(s);
  assert.equal(m.t,'res');
  assert.equal(m.c.id,'c37');
  assert.equal(s.ctx.winningThreat(s.ctx.applyMove(g,'ai',m),'ai'),null);
});
test('AI02 · 购买自己预留的牌直接获胜', s=>{
  const g=testBoard(s,[33,37,8,10,2]);
  const p=g.players.ai;
  p.reserved.push(g.rows[3].pop());
  p.pts=11;
  p.cards.white=3;
  s.gems('ai',{white:4});
  const mv=chooseForTest(s);
  assert.equal(mv.t,'buy');
  assert.equal(mv.L,0);
  assert.equal(mv.c.id,'c33');
  assert.equal(s.ctx.applyMove(g,'ai',mv).players.ai.pts,15);
});
test('AI03 · 搜索不读取暗牌顺序，不修改原局面', s=>{
  const g=s.get();
  g.turn='ai';
  const visible=()=>JSON.stringify([g.rows,g.nobles,g.players,g.pool,g.turn]);
  const before=visible();
  for(const lv of [1,2,3])Object.defineProperty(g.decks,lv,{get(){throw Error('尝试查看牌堆 '+lv);}});
  const mv=chooseForTest(s);
  assert.ok(s.ctx.legalAction(g,'ai',mv));
  assert.equal(visible(),before);
});
test('AI04 · 超限时保住预留胜牌需要的四枚同色筹码', s=>{
  const g=testBoard(s,[10,1,2]);
  const p=g.players.ai;
  p.reserved.push(g.rows[2].pop());
  p.pts=13;
  p.cards.red=1;
  s.gems('ai',{red:4,blue:2,green:2,black:2,white:1});
  s.ctx.autoReturn(g,p);
  assert.equal(p.gems.red,4);
  assert.equal(count(p),10);
  assert.ok(s.ctx.canBuy(p,p.reserved[0]));
});
test('AI05 · 选择能一手凑齐预留牌费用的同色双枚', s=>{
  const g=testBoard(s,[44]);
  const p=g.players.ai;
  p.reserved.push(g.rows[2].pop());
  p.pts=12;
  p.cards.green=4;
  const m=chooseForTest(s,1);
  assert.equal(m.t,'gems');
  assert.equal(m.gs.join(','),'green,green');
});
test('AI06 · 末轮已有合格贵族时不为零分多买一张卡', s=>{
  const g=testBoard(s,[37]);
  g.nobles=[s.ctx.buildNobles()[7]];
  g.finalRound=true;
  g.players.me.pts=15;
  g.players.me.cards.black=10;
  const p=g.players.ai;
  Object.assign(p.cards,{white:3,blue:3,green:3});
  p.pts=12;
  const mv=chooseForTest(s);
  assert.notEqual(mv.t,'buy');
  const later=s.ctx.applyMove(g,'ai',mv);
  assert.ok(later.over && s.ctx.terminalValue(later,'ai')>0);
  assert.equal(s.ctx.lastReply(g,'me'),s.ctx.terminalValue(later,'me'));
});
test('AI07 · 搜索中纳入取筹而非只保留预留动作', s=>{
  const g=s.get();
  g.turn='ai';
  const ordered=s.ctx.orderedAIMoves(g,'ai',6);
  assert.ok(ordered.some(m=>m.t==='gems'));
  assert.ok(ordered.every(m=>s.ctx.legalAction(g,'ai',m)));
});
test('AI08 · 满十枚换筹后主动改变手牌，不重复原组合', s=>{
  const g=testBoard(s,[]);
  s.gems('ai',ten);
  const before=s.ctx.handKey(g.players.ai);
  const next=s.ctx.applyMove(g,'ai',{t:'gems',gs:['white','blue','green']});
  assert.equal(count(next.players.ai),10);
  assert.notEqual(s.ctx.handKey(next.players.ai),before);
  assert.equal(s.ctx.handKey(g.players.ai),before);
  assert.equal(g.players.ai.recentHands,undefined);
});
test('AI09 · 接连满手换筹后买入或预留，且重开后丢弃旧记录',s=>{
  const g=testBoard(s,[7,8,26,69]);
  s.gems('ai',ten);
  g.players.ai.recentHands=['3,1,2,2,2','2,1,3,2,2'];
  const m=chooseForTest(s);
  assert.ok(m.t==='buy'||m.t==='res');
  const after=s.ctx.applyMove(g,'ai',m);
  assert.equal(after.players.ai.recentHands,undefined);
  assert.equal(g.players.ai.recentHands.length,2);
  s.el('restartBtn').click();
  assert.equal(s.get().players.ai.recentHands,undefined);
});
test('AI10 · 快速计算的末手结果和穷举全部合法动作相同', ()=>{
  for(let seed=41;seed<81;seed++){
    const s=start(seed),g=s.get(),p=g.players.ai;
    g.finalRound=true;
    g.turn='ai';
    g.players.me.pts=15+seed%4;
    p.pts=9+seed%6;
    g.players.me.cards.black=11;
    s.gems('ai',{white:1,blue:1,green:1,gold:seed%3});
    for(const [i,c] of Object.keys(p.cards).entries())p.cards[c]=(seed*(i+1)+i)%5;
    p.reserved.push(g.decks[2].pop());
    const moves=s.ctx.allMoves(g,'ai');
    const values=moves.map(m=>s.ctx.terminalValue(s.ctx.applyMove(g,'ai',m),'ai'));
    assert.equal(s.ctx.lastReply(g,'ai'),Math.max(...values));
    assert.equal(s.ctx.lastReply(g,'me'),-Math.max(...values)||0);
  }
});

test('AI11 · 同色两枚与另一种颜色至少分两手拿',s=>{
  const g=s.get(),p=g.players.ai;
  const c=deckOf(s.ctx)[7];
  assert.equal(s.ctx.supplyTurns(g,p,c,3),2);
  s.gems('ai',{gold:1});
  assert.equal(s.ctx.supplyTurns(g,p,c,3),1);
});
test('AI12 · 一枚金币不能同时补两种颜色，预留满时也不能再拿金',s=>{
  const g=s.get(),p=g.players.ai;
  const c={cost:{blue:2,black:2}};
  s.gems('ai',{gold:1});
  assert.equal(s.ctx.supplyTurns(g,p,c,4),2);
  s.gems('me',{black:4});
  p.reserved=deckOf(s.ctx).slice(0,3);
  assert.equal(s.ctx.supplyTurns(g,p,c,4),5);
  p.reserved.pop();
  assert.equal(s.ctx.supplyTurns(g,p,c,4),2);
});
test('AI13 · 7 枚同色即便储备满，也不能连拿双枚',s=>{
  const g=s.get(),p=g.players.ai,c={cost:{red:7}};
  assert.equal(s.ctx.supplyTurns(g,p,c,7),5);
  p.cards.red=2;
  assert.equal(s.ctx.supplyTurns(g,p,c,5),4);
  p.cards.red=3;
  assert.equal(s.ctx.supplyTurns(g,p,c,4),3);
});
test('AI14 · 不同模拟分支独立，购买预留、补牌和拿筹都不污染上层状态',s=>{
  const g=s.get(),p=g.players.ai;
  g.turn='ai';
  Object.assign(p.cards,{white:5,red:5,green:5,black:5,blue:5});
  p.reserved.push(g.decks[1].pop());
  const before=JSON.stringify(g);
  const moves=s.ctx.allMoves(g,'ai');
  assert.ok(moves.some(m=>m.t==='buy'&&m.L===0));
  const branches=moves.map(m=>s.ctx.applyMove(g,'ai',m));
  const snapshot=JSON.stringify(branches);
  for(const next of branches){
    for(const move of s.ctx.allMoves(next,'me'))s.ctx.applyMove(next,'me',move);
  }
  assert.equal(JSON.stringify(g),before);
  assert.equal(JSON.stringify(branches),snapshot);
});
test('AI15 · 能挡对手或能立刻解锁高分牌的预留不扣分',s=>{
  const g=testBoard(s,[7,10,33]);
  const p=g.players.ai;
  p.reserved.push(g.rows[2].pop());
  p.cards.red=1;
  s.gems('ai',{red:3});
  const mv={t:'res',c:g.rows[3][0],L:3};
  const cost=()=>s.ctx.reserveCost(g,s.ctx.applyMove(g,'ai',mv),'ai',mv,true);
  assert.equal(cost(),0);
  p.reserved=[];
  assert.ok(cost()>0);
  g.players.me.cards.white=7;
  assert.equal(cost(),0);
});
test('AI16 · 开局同样两张发展卡，先覆盖两种颜色',s=>{
  const g=testBoard(s,[]),p=g.players.ai;
  p.cards.green=2;
  const stacked=s.ctx.positionValue(g,'ai');
  p.cards.green=1;
  p.cards.black=1;
  assert.ok(s.ctx.positionValue(g,'ai')>stacked);
});

console.log('定向检查通过 '+passed+' 项，未通过 '+failed+' 项。');

// 从正常开局运行，不直接设置分数、牌或宝石。只设置难度和固定随机序列。
function runBatch(difficulty,firstSeed,lastSeed) {
  const result={finished:0,extra:0,flipped:0,tiedAfterExtra:0,overflow:0,meOverflow:0,aiOverflow:0};
  const flips=[];
  let completedRounds=0, choiceTurns=0, refundAfterReserve=0;
  function checkState(g) {
    for (const color of ['white','green','blue','black','red','gold']) {
      const amounts=[g.pool[color],g.players.me.gems[color],g.players.ai.gems[color]];
      assert.ok(amounts.every(x=>Number.isInteger(x)&&x>=0));
      assert.equal(amounts.reduce((a,b)=>a+b),color==='gold'?5:4);
    }
    let total=0, nobles=g.nobles.length;
    const cards=[...Object.values(g.rows).flat(), ...Object.values(g.decks).flat()];
    for (const p of Object.values(g.players)) {
      assert.ok(p.reserved.length<=3 && count(p)<=10);
      cards.push(...p.reserved);
      total+=Object.values(p.cards).reduce((a,b)=>a+b);
      nobles+=p.nobles.length;
    }
    assert.equal(nobles,3);
    assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
    assert.equal(cards.length+total,90);
  }
  for (let seed=firstSeed;seed<=lastSeed;seed++) {
    const {get,el,card,val,ctx,press,tick,take}=start(seed);
    val('DIFF='+difficulty);
    const g=get(), p=g.players.me, a=g.players.ai;
    let pre=null, meOver=false, aiOver=false, rand=seed;
    const pick=n=>(rand=rand*48271%2147483647)%n;
    for (let round=1;round<=95 && !g.over;round++) {
      const moves=ctx.allMoves(g,'me');
      if (!moves.length) break;
      const buys=moves.filter(m=>m.t==='buy').sort((x,y)=>y.c.pts-x.c.pts);
      let takes=moves.filter(m=>m.t==='gems'&&m.gs.length===3);
      if (!takes.length) takes=moves.filter(m=>m.t==='gems');
      const move=buys[0]||takes[pick(takes.length)]||moves[0];
      if (g.finalRound && a.pts>=15 && p.pts<15 && !pre) {
        pre={seed,round,before:[p.pts,a.pts]};
        result.extra++;
      }
      if (move.t==='buy') {
        if (move.L) assert.ok(card('sBuy',move.L,move.c.id));
        else el('myReserved').click({rvid:move.c.id});
      } else if (move.t==='gems') {
        take(...move.gs);
      } else assert.ok(card('sRes',move.L,move.c.id));
      // 预留也会触发退筹。多位贵族可选时点击第一位，沿用基线选择顺序。
      if (move.t==='res' && val('returning')) refundAfterReserve++;
      for (let i=0;i<6&&val('returning');i++) {
        press(Object.keys(p.gems).sort((x,y)=>p.gems[y]-p.gems[x])[0]);
      }
      const option=el('nobles').innerHTML.match(/data-noble="(\d+)"/);
      if (option) {
        choiceTurns++;
        el('nobles').click({noble:option[1]});
      }
      assert.equal(g.turn,'ai','先手提交并结算后应轮到 AI');
      checkState(g);
      tick(1250);
      checkState(g);
      completedRounds++;
      assert.equal(g.log.length,2*round,'一轮应恰有两次行动');
      assert.equal(g.over,Math.max(a.pts,p.pts)>=15,'本轮双方行动后应正确结算');
      if (count(a)>10) aiOver=true;
      if (count(p)>10) meOver=true;
      assert.ok(g.over || g.turn==='me','回合未正常交替，种子 '+seed);
    }
    if (g.over) result.finished++;
    if (meOver||aiOver) result.overflow++;
    if (meOver) result.meOverflow++;
    if (aiOver) result.aiOverflow++;
    if (pre && p.pts>a.pts) {
      result.flipped++;
      flips.push({...pre,after:[p.pts,a.pts]});
    }
    if (pre && p.pts===a.pts) result.tiedAfterExtra++;
  }
  console.log('固定开局 '+firstSeed+'–'+lastSeed+'，'+(difficulty+1)*25+'% AI，比分顺序为玩家、AI');
  console.log(JSON.stringify({result,flips,completedRounds,choiceTurns,refundAfterReserve},null,2));
  if (failed || result.finished!==lastSeed-firstSeed+1 || result.extra || result.overflow) process.exitCode=1;
}
runBatch(0,1,100);
if(process.argv.includes('--all-levels')){
  for(const difficulty of [1,2,3])runBatch(difficulty,39,39);
}
