// 做市游戏。纯逻辑。
//
// 规则（以骰子为例）：
//   隐藏变量 V = D₁ + D₂ + D₃，Dⱼ 独立均匀于 {1,…,6}
//   共 n 轮，第 k 轮时已揭开前 k − 1 个（第 1 轮一个都没揭开），你报价 [b, a]，要求 a − b ≤ w；
//   最后一个到结算才揭开
//   对手方：
//     知情交易者：知道 V。V > a 就按 a 从你这买 1 手；V < b 就按 b 卖给你 1 手
//     噪声交易者：以概率 π 随机买或卖 1 手（各一半），不看 V
//   最后按 V 结算持仓。
//
// 方向的约定：side 是从「你」的角度看的。+1 = 你买入（对方卖给你，价格是你的 bid），
// −1 = 你卖出（对方从你这买，价格是你的 ask）。一笔成交最终的盈亏是 side · (V − price)。
//
// PnL 拆分。记第 k 轮的公允价 F_k = E[V | 已揭开的部分]，每笔成交
//   side·(V − p) = side·(F_k − p)  +  side·(V − F_k)
//                  价差（成交时相对公允价赚的）   事后价值变动（markout）
// 噪声交易者不看 V，所以它那部分 markout 的期望是 0，长期来看你从它身上赚的就是价差；
// 知情交易者只在对你不利时成交，它那部分 side·(V − p) 恒 ≤ 0，就是逆向选择的损失。

import { randInt } from './arith.js';

// ---------- 两种变体 ----------

const DIE_VAR = 35 / 12; // 一颗骰子的方差：E[X²] − E[X]² = 91/6 − 49/4

const RANK_NAMES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];

export const VARIANTS = {
  dice: {
    label: '骰子',
    title: '三颗骰子之和',
    // 默认价宽上限：约 1.35 倍开局 σ，这时最优报价的期望略为正（见测试）
    defaultWidth: 4,
    unit: '颗骰子',
    // 抽出 n 个隐藏的东西
    draw(n, rng) {
      return Array.from({ length: n }, () => ({ value: randInt(1, 6, rng), label: null }));
    },
    // 已揭开 revealed（数值列表）时 V 的分布
    distribution(revealed, n) {
      const base = revealed.reduce((s, x) => s + x, 0);
      let dist = new Map([[base, 1]]);
      for (let i = revealed.length; i < n; i++) dist = convolve(dist, uniformDie());
      return sortedEntries(dist);
    },
  },
  cards: {
    label: '扑克牌',
    title: '一副牌抽三张的点数和',
    defaultWidth: 8,
    unit: '张牌',
    // 52 张牌，A = 1，J = 11，Q = 12，K = 13，不放回地抽 n 张
    draw(n, rng) {
      const deck = [];
      for (let r = 1; r <= 13; r++) for (const s of SUITS) deck.push({ value: r, label: `${RANK_NAMES[r - 1]}${s}` });
      const hand = [];
      for (let i = 0; i < n; i++) hand.push(deck.splice(randInt(0, deck.length - 1, rng), 1)[0]);
      return hand;
    },
    distribution(revealed, n) {
      const counts = Array(14).fill(4); // counts[r]：点数 r 还剩几张
      counts[0] = 0;
      for (const r of revealed) counts[r] -= 1;
      const remaining = [];
      for (let r = 1; r <= 13; r++) for (let c = 0; c < counts[r]; c++) remaining.push(r);
      const base = revealed.reduce((s, x) => s + x, 0);
      // 从剩下的牌里不放回地取 n − k 张，枚举所有组合（每个组合等可能）
      const dist = new Map();
      let total = 0;
      for (const sum of comboSums(remaining, n - revealed.length)) {
        dist.set(base + sum, (dist.get(base + sum) ?? 0) + 1);
        total += 1;
      }
      for (const [v, c] of dist) dist.set(v, c / total);
      return sortedEntries(dist);
    },
  },
};

function uniformDie() {
  return new Map([1, 2, 3, 4, 5, 6].map((v) => [v, 1 / 6]));
}

// 两个独立随机变量之和的分布（卷积）
function convolve(a, b) {
  const out = new Map();
  for (const [x, px] of a) for (const [y, py] of b) out.set(x + y, (out.get(x + y) ?? 0) + px * py);
  return out;
}

const sortedEntries = (map) => [...map.entries()].sort((p, q) => p[0] - q[0]);

// 从数组里取 m 个元素的所有组合，逐个产出它们的和
function* comboSums(arr, m, start = 0, acc = 0) {
  if (m === 0) { yield acc; return; }
  for (let i = start; i <= arr.length - m; i++) yield* comboSums(arr, m - 1, i + 1, acc + arr[i]);
}

/** 分布的均值和标准差。dist 是 [[值, 概率], …] */
export function moments(dist) {
  const mean = dist.reduce((s, [v, p]) => s + v * p, 0);
  const variance = dist.reduce((s, [v, p]) => s + p * (v - mean) ** 2, 0);
  return { mean, std: Math.sqrt(Math.max(0, variance)) };
}

/** 骰子版的公允价公式：E[V | D₁…D_k] = ΣDⱼ + (n − k)·3.5 */
export function diceFairValue(revealed, n = 3) {
  return revealed.reduce((s, x) => s + x, 0) + (n - revealed.length) * 3.5;
}

/** 骰子版剩余部分的标准差：√((n − k)·35/12) */
export function diceRemainingStd(k, n = 3) {
  return Math.sqrt((n - k) * DIE_VAR);
}

// ---------- 报价与成交 ----------

/** 检查报价，合法返回 null，否则返回错误说明 */
export function validateQuote(bid, ask, maxWidth) {
  if (!Number.isFinite(bid) || !Number.isFinite(ask)) return '买价和卖价都要填数字';
  if (bid > ask) return '买价不能高于卖价';
  if (ask - bid > maxWidth + 1e-9) return `价宽 ${ask - bid} 超过了上限 ${maxWidth}`;
  return null;
}

/** 知情交易者：V > ask 就买（你卖出），V < bid 就卖（你买入），否则不成交 */
export function informedTrade(V, bid, ask) {
  if (V > ask) return { who: 'informed', side: -1, price: ask };
  if (V < bid) return { who: 'informed', side: +1, price: bid };
  return null;
}

/** 噪声交易者：以概率 π 来，来了各一半概率买或卖 */
export function noiseTrade(bid, ask, noiseProb, rng = Math.random) {
  if (rng() >= noiseProb) return null;
  return rng() < 0.5
    ? { who: 'noise', side: -1, price: ask } // 对方买，你卖
    : { who: 'noise', side: +1, price: bid }; // 对方卖，你买
}

/**
 * 某一轮报价的理论期望 PnL（按当时的 V 分布算）：
 *   噪声部分 = π·(a − b)/2   （对方买时你赚 a − F，卖时你赚 F − b，各一半概率，F 被消掉）
 *   知情部分 = −E[(V − a)⁺] − E[(b − V)⁺]
 */
export function expectedQuotePnl(dist, bid, ask, noiseProb) {
  const noise = (noiseProb * (ask - bid)) / 2;
  const informed = -dist.reduce((s, [v, p]) => s + p * (Math.max(v - ask, 0) + Math.max(bid - v, 0)), 0);
  return { noise, informed, total: noise + informed };
}

/**
 * 在步长为 step 的价格网格上找期望 PnL 最大的报价。
 * 期望一样时，选中心离公允价最近的。
 */
export function bestQuote(dist, maxWidth, noiseProb, step = 0.5) {
  const { mean } = moments(dist);
  const lo = Math.floor((dist[0][0] - maxWidth) / step) * step;
  const hi = Math.ceil(dist[dist.length - 1][0] / step) * step;
  let best = null;
  for (let bid = lo; bid <= hi + 1e-9; bid += step) {
    for (let w = 0; w <= maxWidth + 1e-9; w += step) {
      const ask = bid + w;
      const e = expectedQuotePnl(dist, bid, ask, noiseProb).total;
      const off = Math.abs((bid + ask) / 2 - mean);
      if (best === null || e > best.expected + 1e-12 || (Math.abs(e - best.expected) <= 1e-12 && off < best.off - 1e-12)) {
        best = { bid, ask, expected: e, off };
      }
    }
  }
  return { bid: best.bid, ask: best.ask, expected: best.expected };
}

// ---------- 一局 ----------

export function startMMGame({
  variant = 'dice', n = 3, maxWidth = VARIANTS[variant].defaultWidth, noiseProb = 0.6, now = Date.now(), rng = Math.random,
} = {}) {
  const hidden = VARIANTS[variant].draw(n, rng);
  return {
    variant, n, maxWidth, noiseProb, rng,
    hidden,
    V: hidden.reduce((s, h) => s + h.value, 0),
    rounds: [],
    startedAt: now,
    finishedAt: null,
  };
}

/** 当前这一轮的信息：第几轮、已揭开的、V 的条件分布、公允价、剩余标准差 */
export function currentRound(game) {
  const k = game.rounds.length + 1;
  // 第 1 轮什么都不揭开；之后每轮先多揭开一个；最后一个留到结算才揭开
  const revealed = game.hidden.slice(0, k - 1);
  const dist = VARIANTS[game.variant].distribution(revealed.map((h) => h.value), game.n);
  const { mean, std } = moments(dist);
  // 概率相加有浮点误差（10.500000000000002），规整到 1e-9，存档和显示都干净
  const tidy = (x) => Math.round(x * 1e9) / 1e9;
  return { k, revealed, dist, fair: tidy(mean), std: tidy(std) };
}

export const mmIsOver = (game) => game.rounds.length >= game.n;

/**
 * 报价，成交，返回这一轮的结果（同时记进 game.rounds）。
 * 报价不合法时抛错（页面应该先用 validateQuote 检查）。
 */
export function submitQuote(game, bid, ask, now = Date.now()) {
  if (mmIsOver(game)) throw new Error('这一局已经结束了');
  const problem = validateQuote(bid, ask, game.maxWidth);
  if (problem) throw new Error(problem);

  const { k, dist, fair, std } = currentRound(game);
  const trades = [informedTrade(game.V, bid, ask), noiseTrade(bid, ask, game.noiseProb, game.rng)]
    .filter((t) => t !== null)
    .map((t) => ({ ...t, fair }));

  const round = {
    k, bid, ask, fair, std, trades,
    expected: expectedQuotePnl(dist, bid, ask, game.noiseProb),
    best: bestQuote(dist, game.maxWidth, game.noiseProb),
  };
  game.rounds.push(round);
  if (mmIsOver(game)) game.finishedAt = now;
  return round;
}

/**
 * 按 V 结算并拆分 PnL。trades 里每笔要有 who、side、price、fair。
 *   total    = Σ side·(V − p)
 *   noise    = 噪声交易者那几笔的 Σ side·(V − p)
 *   informed = 知情交易者那几笔的 Σ side·(V − p)   （恒 ≤ 0）
 *   spread   = Σ side·(F − p)      所有成交相对当时公允价赚的价差
 *   markout  = Σ side·(V − F)      成交之后价值变动带来的盈亏
 * 恒等式：total = noise + informed = spread + markout
 */
export function settle(trades, V) {
  const sum = (list, f) => list.reduce((s, t) => s + f(t), 0);
  const pnl = (t) => t.side * (V - t.price);
  return {
    total: sum(trades, pnl),
    noise: sum(trades.filter((t) => t.who === 'noise'), pnl),
    informed: sum(trades.filter((t) => t.who === 'informed'), pnl),
    spread: sum(trades, (t) => t.side * (t.fair - t.price)),
    markout: sum(trades, (t) => t.side * (V - t.fair)),
    position: sum(trades, (t) => t.side),
    tradeCount: trades.length,
  };
}

/** 一局的全部成交 */
export const allTrades = (game) => game.rounds.flatMap((r) => r.trades);

/** 存档记录（纯数据） */
export function mmToRecord(game) {
  return {
    variant: game.variant,
    n: game.n,
    maxWidth: game.maxWidth,
    noiseProb: game.noiseProb,
    startedAt: game.startedAt,
    elapsedMs: (game.finishedAt ?? game.startedAt) - game.startedAt,
    hidden: game.hidden.map((h) => ({ ...h })),
    V: game.V,
    rounds: game.rounds.map((r) => ({
      k: r.k, bid: r.bid, ask: r.ask, fair: r.fair, std: r.std,
      trades: r.trades.map((t) => ({ ...t })),
      expected: r.expected.total,
      best: { ...r.best },
    })),
    pnl: settle(allTrades(game), game.V),
  };
}
