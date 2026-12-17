/**
 * node tests/ai-duel.cjs before.html index.html [firstSeed=101] [pairs=1] [timeLimit=750]
 * 设置环境变量 TRACE=1 时在每局数据里附带双方逐步操作。
 * 仅在受信任的项目版本上运行。旧版、新版各执一次先手，使用相同的初始牌序。
 * 默认取两个版本自己的最高难度配置。缩短时间的对局只用于调试。
 */
'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const [before,after,first='101',pairs='1',limit='750']=process.argv.slice(2);
assert(before && after && +first>0 && +pairs>0 && +limit>0);
function loadGame(path){
  const html=fs.readFileSync(path,'utf8');
  const js=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  // 使用真实开局、出牌、退筹、贵族和结算函数。省去绘制和动画等待。
  const noop=()=>{};
  const dummy={addEventListener:noop,classList:{remove:noop,add:noop,toggle:noop},style:{}};
  const sandbox={performance,Math:Object.create(Math),window:{},document:{
    getElementById:()=>dummy,querySelector:()=>dummy,querySelectorAll:()=>[],body:dummy
  },clearTimeout:noop,setTimeout:noop};
  return vm.runInNewContext(js+`
    render=()=>{};
    ({
      start(seed){
        Math.random=()=> (seed=seed*16807%2147483647)/2147483647;
        newGame();
        return G;
      },
      choose(S){return strongChoose(S,S.turn,{...LEVELS[3],time:Math.min(LEVELS[3].time,${Number(limit)})});},
      legalAction,applyMove,comparePlayers,gemN,cardN,allMoves
    });
  `,sandbox,{filename:path});
}
const old=loadGame(before),fresh=loadGame(after);
let wins=0,losses=0,draws=0,stalled=0;
function match(seed,firstNew){
  const engines=firstNew?{me:fresh,ai:old}:{me:old,ai:fresh};
  const names=firstNew?['me','ai']:['ai','me'];
  let g=fresh.start(seed);
  const original=old.start(seed);
  assert.equal(JSON.stringify(g.rows),JSON.stringify(original.rows));
  assert.equal(JSON.stringify(g.decks),JSON.stringify(original.decks));
  assert.equal(JSON.stringify(g.nobles),JSON.stringify(original.nobles));
  const stats={me:{ms:0,buy:0,gems:0,res:0},ai:{ms:0,buy:0,gems:0,res:0}};
  let ply=0;
  const history=[];
  while(!g.over && ply<160){
    const who=g.turn,bot=engines[who],snapshot=JSON.stringify(g),t=performance.now();
    const move=bot.choose(g);
    stats[who].ms+=Math.round(performance.now()-t);
    assert.equal(JSON.stringify(g),snapshot,'决策不得改变棋盘');
    if(!move){assert.equal(bot.allMoves(g,who).length,0);break;}
    assert.ok(old.legalAction(g,who,move) && fresh.legalAction(g,who,move),'非法操作');
    stats[who][move.t]++;
    g=bot.applyMove(g,who,move);
    assert.ok(fresh.gemN(g.players[who])<=10 && g.players[who].reserved.length<=3);
    for(const c of Object.keys(g.pool)){
      assert.equal(g.pool[c]+g.players.me.gems[c]+g.players.ai.gems[c],c==='gold'?5:4);
    }
    ply++;
    if(process.env.TRACE)history.push({ply,who,action:move.t,target:move.c?.id??move.gs,score:[g.players.me.pts,g.players.ai.pts]});

  }
  const [p,q]=names.map(n=>g.players[n]);
  const v=fresh.comparePlayers(p,q);
  if(!g.over)stalled++;
  else if(v>0)wins++;
  else if(v<0)losses++;
  else draws++;
  console.log(JSON.stringify({seed,firstNew,turns:ply/2,result:!g.over?'unfinished':v>0?'win':v<0?'loss':'draw',
    score:[p.pts,q.pts],cards:[fresh.cardN(p),fresh.cardN(q)],nobles:[p.nobles.length,q.nobles.length],
    history:process.env.TRACE?history:undefined,stats:names.map(n=>stats[n])}));
}
for(let i=0;i<Number(pairs);i++){
  match(Number(first)+i,true);
  match(Number(first)+i,false);
}
console.log(JSON.stringify({wins,losses,draws,stalled,limit:Number(limit)}));
if(stalled)process.exitCode=1;
