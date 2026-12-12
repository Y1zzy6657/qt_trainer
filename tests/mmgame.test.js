// 做市游戏的测试：公允价、成交、PnL 拆分、理论期望、整局流程。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VARIANTS, moments, diceFairValue, diceRemainingStd, validateQuote, informedTrade, noiseTrade,
  expectedQuotePnl, bestQuote, startMMGame, currentRound, submitQuote, mmIsOver, settle, allTrades, mmToRecord,
} from '../js/mmgame.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// 按顺序吐出给定数字的假随机源（用完就报错，防止测试悄悄用到真随机）
function scripted(values) {
  let i = 0;
  return () => {
    if (i >= values.length) throw new Error('假随机数用完了');
    return values[i++];
  };
}

// 造一局隐藏值已知的骰子游戏：rng 先用来抽骰子，再用来决定噪声交易
// randInt(1, 6) = 1 + floor(6r)，所以要抽到 d 就给 r = (d − 0.5)/6
const dieR = (d) => (d - 0.5) / 6;

// ---------- 公允价与分布 ----------

test('骰子：揭开 k 颗后的公允价 = 已揭开之和 + (3 − k)·3.5', () => {
  assert.equal(diceFairValue([4]), 11);
  assert.equal(diceFairValue([4, 2]), 9.5);
  assert.equal(diceFairValue([4, 2, 5]), 11);
  assert.equal(diceFairValue([]), 10.5);
});

test('骰子：剩余标准差 = √((3 − k)·35/12)', () => {
  assert.ok(close(diceRemainingStd(0), Math.sqrt(3 * 35 / 12)));
  assert.ok(close(diceRemainingStd(1), Math.sqrt(70 / 12)));
  assert.ok(close(diceRemainingStd(2), Math.sqrt(35 / 12)));
  assert.equal(diceRemainingStd(3), 0);
});

test('骰子：枚举出的条件分布和公式一致（均值、标准差、概率和为 1）', () => {
  for (const revealed of [[], [1], [6], [3, 5], [2, 2, 2]]) {
    const dist = VARIANTS.dice.distribution(revealed, 3);
    const { mean, std } = moments(dist);
    assert.ok(close(dist.reduce((s, [, p]) => s + p, 0), 1));
    assert.ok(close(mean, diceFairValue(revealed)), `${revealed}`);
    assert.ok(close(std, diceRemainingStd(revealed.length)), `${revealed}`);
  }
  // 揭开一颗 4 之后，V 的取值范围是 4 + 2 … 4 + 12
  const dist = VARIANTS.dice.distribution([4], 3);
  assert.equal(dist[0][0], 6);
  assert.equal(dist[dist.length - 1][0], 16);
  assert.ok(close(dist.find(([v]) => v === 11)[1], 6 / 36)); // 另两颗和为 7 的概率
});

test('扑克牌：条件均值 = 已揭开之和 + 剩余张数 × 剩余牌的平均点数', () => {
  // 一副牌点数总和 4 × (1 + … + 13) = 364，平均 7
  const d0 = moments(VARIANTS.cards.distribution([], 3));
  assert.ok(close(d0.mean, 21));
  // 揭开一张 K（13）后，剩下 51 张总和 351，平均 351/51
  const d1 = moments(VARIANTS.cards.distribution([13], 3));
  assert.ok(close(d1.mean, 13 + 2 * (351 / 51)));
  // 揭开 K、K 后，剩下 50 张总和 338
  const d2 = moments(VARIANTS.cards.distribution([13, 13], 3));
  assert.ok(close(d2.mean, 26 + 338 / 50));
  // 不放回抽样的方差比放回的小：Var = m·σ²·(N − m)/(N − 1)
  const N = 51, m = 2;
  const vals = [];
  for (let r = 1; r <= 13; r++) for (let c = 0; c < (r === 13 ? 3 : 4); c++) vals.push(r);
  const mu = vals.reduce((s, x) => s + x, 0) / N;
  const sigma2 = vals.reduce((s, x) => s + (x - mu) ** 2, 0) / N;
  assert.ok(close(d1.std ** 2, m * sigma2 * (N - m) / (N - 1)));
});

test('扑克牌：抽出的牌不重复，点数在 1–13', () => {
  for (let i = 0; i < 2000; i++) {
    const hand = VARIANTS.cards.draw(3, Math.random);
    assert.equal(new Set(hand.map((h) => h.label)).size, 3);
    for (const h of hand) assert.ok(h.value >= 1 && h.value <= 13);
  }
});

// ---------- 报价与成交 ----------

test('validateQuote：价宽上限、买价不高于卖价、必须是数字', () => {
  assert.equal(validateQuote(9, 13, 4), null);
  assert.equal(validateQuote(10, 10, 4), null);
  assert.match(validateQuote(9, 13.5, 4), /超过/);
  assert.match(validateQuote(13, 9, 4), /不能高于/);
  assert.match(validateQuote(NaN, 9, 4), /数字/);
});

test('知情交易者：V 高于卖价就买，低于买价就卖，在区间内（含端点）不成交', () => {
  assert.deepEqual(informedTrade(14, 9, 13), { who: 'informed', side: -1, price: 13 });
  assert.deepEqual(informedTrade(7, 9, 13), { who: 'informed', side: +1, price: 9 });
  assert.equal(informedTrade(11, 9, 13), null);
  assert.equal(informedTrade(13, 9, 13), null);
  assert.equal(informedTrade(9, 9, 13), null);
});

test('噪声交易者：概率 π 来，来了买卖各一半', () => {
  assert.equal(noiseTrade(9, 13, 0.6, scripted([0.7])), null);                         // 0.7 ≥ π：不来
  assert.deepEqual(noiseTrade(9, 13, 0.6, scripted([0.1, 0.2])), { who: 'noise', side: -1, price: 13 });
  assert.deepEqual(noiseTrade(9, 13, 0.6, scripted([0.1, 0.8])), { who: 'noise', side: +1, price: 9 });
  let came = 0, buys = 0;
  for (let i = 0; i < 40000; i++) {
    const t = noiseTrade(9, 13, 0.3);
    if (t) { came++; if (t.side === -1) buys++; }
  }
  assert.ok(Math.abs(came / 40000 - 0.3) < 0.01);
  assert.ok(Math.abs(buys / came - 0.5) < 0.015);
});

// ---------- PnL ----------

test('settle：手算例子，两种拆法都对得上', () => {
  // V = 11，三笔成交：
  //   噪声交易者在 F = 11 时按 13 买走 1 手（你卖）
  //   噪声交易者在 F = 9.5 时按 8 卖给你 1 手（你买）
  //   知情交易者在 F = 11 时按 8 买走 1 手（你的卖价 8 低于 V，被它捡了便宜）
  const trades = [
    { who: 'noise', side: -1, price: 13, fair: 11 },
    { who: 'noise', side: +1, price: 8, fair: 9.5 },
    { who: 'informed', side: -1, price: 8, fair: 11 },
  ];
  const s = settle(trades, 11);
  assert.equal(s.noise, (13 - 11) + (11 - 8));       // 2 + 3 = 5
  assert.equal(s.informed, 8 - 11);                  // −3
  assert.equal(s.total, 2);
  assert.equal(s.spread, (13 - 11) + (9.5 - 8) + (8 - 11)); // 2 + 1.5 − 3 = 0.5
  assert.equal(s.markout, 0 + (11 - 9.5) + 0);       // 1.5
  assert.equal(s.position, -1);
  assert.equal(s.tradeCount, 3);
});

test('settle：没有成交时全是 0', () => {
  assert.deepEqual(settle([], 11), { total: 0, noise: 0, informed: 0, spread: 0, markout: 0, position: 0, tradeCount: 0 });
});

test('随机整局：恒等式成立，知情交易者部分恒 ≤ 0', () => {
  for (let i = 0; i < 3000; i++) {
    const game = startMMGame({ variant: i % 2 ? 'cards' : 'dice', maxWidth: 1 + (i % 6) });
    while (!mmIsOver(game)) {
      const { fair } = currentRound(game);
      const off = (Math.random() - 0.5) * 6, w = Math.random() * game.maxWidth;
      submitQuote(game, fair + off - w / 2, fair + off + w / 2);
    }
    const s = settle(allTrades(game), game.V);
    assert.ok(close(s.total, s.noise + s.informed));
    assert.ok(close(s.total, s.spread + s.markout));
    assert.ok(s.informed <= 1e-12, `知情部分 ${s.informed}`);
  }
});

// ---------- 理论期望 ----------

test('expectedQuotePnl：噪声部分 = π·宽度/2，和报价中心无关', () => {
  const dist = VARIANTS.dice.distribution([4], 3);
  assert.ok(close(expectedQuotePnl(dist, 9, 13, 0.6).noise, 1.2));
  assert.ok(close(expectedQuotePnl(dist, 0, 4, 0.6).noise, 1.2));
});

test('expectedQuotePnl：和蒙特卡洛模拟一致', () => {
  const dist = VARIANTS.dice.distribution([2], 3);
  const [bid, ask, pi] = [8, 11.5, 0.6];
  const theory = expectedQuotePnl(dist, bid, ask, pi);
  let total = 0;
  const N = 300_000;
  for (let i = 0; i < N; i++) {
    const V = 2 + 1 + Math.floor(Math.random() * 6) + 1 + Math.floor(Math.random() * 6);
    for (const t of [informedTrade(V, bid, ask), noiseTrade(bid, ask, pi)]) if (t) total += t.side * (V - t.price);
  }
  assert.ok(Math.abs(total / N - theory.total) < 0.02, `模拟 ${total / N}，理论 ${theory.total}`);
});

test('bestQuote：期望不低于网格上任何报价；对称分布时中心就是公允价', () => {
  const dist = VARIANTS.dice.distribution([4], 3); // 关于 11 对称
  const best = bestQuote(dist, 4, 0.6);
  assert.equal((best.bid + best.ask) / 2, 11);
  for (let b = 2; b <= 18; b += 0.5) {
    for (let w = 0; w <= 4; w += 0.5) {
      assert.ok(expectedQuotePnl(dist, b, b + w, 0.6).total <= best.expected + 1e-12);
    }
  }
});

test('bestQuote：最后一轮 V 已知时，用满价宽、把 V 包在里面，期望 = π·w/2', () => {
  const dist = VARIANTS.dice.distribution([4, 2, 5], 3);
  const best = bestQuote(dist, 4, 0.6);
  assert.ok(best.bid <= 11 && best.ask >= 11);
  assert.equal(best.ask - best.bid, 4);
  assert.ok(close(best.expected, 1.2));
});

// ---------- 整局流程 ----------

test('整局：3 轮，第 1 轮不揭开、之后每轮多揭开一个；成交和 PnL 与手算一致', () => {
  // 骰子 4、2、5（V = 11）。之后每轮噪声交易者：第 1 轮来、买；第 2 轮来、卖；第 3 轮不来
  const rng = scripted([dieR(4), dieR(2), dieR(5), 0.1, 0.2, 0.1, 0.9, 0.99]);
  const game = startMMGame({ variant: 'dice', maxWidth: 4, noiseProb: 0.6, now: 1000, rng });
  assert.deepEqual(game.hidden.map((h) => h.value), [4, 2, 5]);
  assert.equal(game.V, 11);

  let info = currentRound(game);
  assert.equal(info.k, 1);
  assert.deepEqual(info.revealed, []);
  assert.ok(close(info.fair, 10.5));
  const r1 = submitQuote(game, 9, 13, 2000);
  assert.deepEqual(r1.trades, [{ who: 'noise', side: -1, price: 13, fair: 10.5 }]);

  info = currentRound(game);
  assert.equal(info.k, 2);
  assert.deepEqual(info.revealed.map((h) => h.value), [4]);
  assert.ok(close(info.fair, 11));
  const r2 = submitQuote(game, 6, 10, 3000); // V = 11 > 10：知情交易者买走；噪声卖给你
  assert.deepEqual(r2.trades, [
    { who: 'informed', side: -1, price: 10, fair: 11 },
    { who: 'noise', side: +1, price: 6, fair: 11 },
  ]);

  info = currentRound(game);
  assert.deepEqual(info.revealed.map((h) => h.value), [4, 2]);
  assert.ok(close(info.fair, 9.5));
  assert.ok(info.std > 1.7); // 最后一轮还剩一颗没揭开，不是明牌
  submitQuote(game, 9, 13, 4000);
  assert.equal(mmIsOver(game), true);
  assert.throws(() => submitQuote(game, 9, 13));

  const rec = mmToRecord(game);
  assert.equal(rec.elapsedMs, 3000);
  assert.deepEqual(rec.pnl, {
    total: (13 - 11) + (10 - 11) + (11 - 6), // 2 − 1 + 5 = 6
    noise: 2 + 5,
    informed: -1,
    spread: (13 - 10.5) + (10 - 11) + (11 - 6), // 2.5 − 1 + 5 = 6.5
    markout: -(11 - 10.5) + -(11 - 11) + (11 - 11), // −0.5
    position: -1,
    tradeCount: 3,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(rec)), rec);
});

test('默认参数下每一轮都有正期望的报价（游戏是能赢的），但价宽太窄就不行', () => {
  for (const variant of ['dice', 'cards']) {
    const game = startMMGame({ variant });
    assert.equal(game.maxWidth, VARIANTS[variant].defaultWidth);
    while (!mmIsOver(game)) {
      const { dist, fair } = currentRound(game);
      assert.ok(bestQuote(dist, game.maxWidth, game.noiseProb).expected > 0, `${variant} 第 ${game.rounds.length + 1} 轮`);
      submitQuote(game, fair - 1, fair + 1);
    }
  }
  // 扑克牌开局 σ ≈ 6.35，价宽只给 4 时知情交易者吃掉的比噪声给的多
  assert.ok(bestQuote(VARIANTS.cards.distribution([], 3), 4, 0.6).expected < 0);
});

test('不合法的报价会被拒绝，不改变局面', () => {
  const game = startMMGame({ maxWidth: 2 });
  assert.throws(() => submitQuote(game, 9, 12), /超过/);
  assert.equal(game.rounds.length, 0);
});

test('每轮结果带上理论期望和最优报价，方便页面做复盘', () => {
  const game = startMMGame({ variant: 'cards' });
  const { fair } = currentRound(game);
  const r = submitQuote(game, fair - 2, fair + 2);
  assert.ok(Number.isFinite(r.expected.total));
  assert.ok(r.best.expected >= r.expected.total - 1e-12);
  assert.ok(r.best.ask - r.best.bid <= game.maxWidth);
});
