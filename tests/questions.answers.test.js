// 题库的格式检查 + 每道题答案的独立验算。
//
// "独立"的意思：不照抄解析里的公式，而是尽量用穷举、递推或蒙特卡洛重新算一遍。
// 以后你自己加题时，也在 CHECKS 里给它补一个验算函数——没有验算函数的题会让测试失败。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateBank, withinTolerance, DEFAULT_TOLERANCE } from '../js/quiz.js';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8'));
const questions = bank.questions;

// ---------- 工具 ----------

// 带种子的伪随机数（mulberry32）：每次跑测试结果都一样，不会偶尔失败
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const MC = 400_000; // 蒙特卡洛的模拟次数
const rng = seeded(20261211);
const die = () => 1 + Math.floor(rng() * 6);
const flip = () => rng() < 0.5; // true = 正面

const range = (n) => Array.from({ length: n }, (_, i) => i);
function* permutations(arr) {           // function* 是生成器：用 yield 一个一个地产出结果
  if (arr.length <= 1) { yield arr; return; }
  for (let i = 0; i < arr.length; i++) {
    for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) yield [arr[i], ...rest];
  }
}
const mean = (f, n = MC) => { let s = 0; for (let i = 0; i < n; i++) s += f(); return s / n; };
const prob = (f, n = MC) => mean(() => (f() ? 1 : 0), n);

// 抛硬币直到出现图案 pattern（字符串，H/T），返回所用次数
function waitFor(pattern) {
  let s = '';
  while (!s.endsWith(pattern)) s += flip() ? 'H' : 'T';
  return s.length;
}

// 赌徒破产：每局赢的概率 p，从 start 出发，到 target 的概率（反复迭代方程直到收敛）
function ruin(p, start, target) {
  const P = range(target + 1).map((i) => (i === target ? 1 : 0));
  for (let it = 0; it < 20000; it++) {
    for (let i = 1; i < target; i++) P[i] = p * P[i + 1] + (1 - p) * P[i - 1];
  }
  return P[start];
}

// 在 [lo, hi] 上按步长 step 找 f 的最大值点
function argmax(f, lo, hi, step) {
  let best = lo;
  for (let x = lo; x <= hi + 1e-12; x += step) if (f(x) > f(best)) best = x;
  return best;
}

// ---------- 每道题的验算 ----------
// 返回 { value, tol }：value 是独立算出的答案，tol 是允许和题库答案相差多少
// （穷举、递推是精确的，tol 取 1e-9；蒙特卡洛按标准差留余量）
const exact = (value) => ({ value, tol: 1e-9 });
const approx = (value, tol) => ({ value, tol });

const CHECKS = {
  p01: () => { let c = 0; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= 10) c++; return exact(c / 36); },
  p02: () => exact(range(8).filter((m) => [0, 1, 2].filter((k) => (m >> k) & 1).length === 2).length / 8),
  p03: () => {
    let same = 0, all = 0;
    for (let i = 0; i < 52; i++) for (let j = 0; j < 52; j++) if (i !== j) { all++; if (i % 4 === j % 4) same++; }
    return exact(same / all);
  },
  p04: () => { let c = 0; for (let m = 0; m < 6 ** 4; m++) { let x = m, six = false; for (let k = 0; k < 4; k++) { if (x % 6 === 5) six = true; x = Math.floor(x / 6); } if (six) c++; } return exact(c / 6 ** 4); },
  p05: () => { let none = 1; for (let k = 0; k < 5; k++) none *= (365 - k) / 365; return exact(1 - none); },
  p06: () => approx(prob(() => Math.abs(rng() - rng()) < 0.5), 0.004),
  p07: () => approx(prob(() => {
    const [a, b] = [rng(), rng()].sort((x, y) => x - y);
    return Math.max(a, b - a, 1 - b) < 0.5;
  }), 0.004),
  p08: () => approx(prob(() => {
    const pts = range(4).map(() => rng()).sort((x, y) => x - y);
    const gaps = pts.map((p, i) => (i === 0 ? pts[0] + 1 - pts[3] : p - pts[i - 1]));
    return Math.max(...gaps) >= 0.5; // 有一段空白至少半圈 ⇔ 全部在某个半圆里
  }), 0.005),
  p09: () => { let s = 0; for (let k = 2; k < 200; k += 2) s += 0.5 ** k; return exact(s); },
  p10: () => approx(prob(() => { for (let turn = 0; ; turn++) if (die() === 6) return turn % 2 === 0; }), 0.004),
  p11: () => exact(range(100).map((i) => i + 1).filter((x) => x % 3 === 0 || x % 5 === 0).length / 100),
  p12: () => { let adj = 0, all = 0; for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if (i !== j) { all++; if (Math.abs(i - j) === 1) adj++; } return exact(adj / all); },
  p13: () => { let ok = 0, all = 0; for (let i = 0; i < 52; i++) for (let j = 0; j < 52; j++) if (i !== j) { all++; if (i % 13 === 0 && j % 13 === 12) ok++; } return exact(ok / all); },
  p14: () => approx(prob(() => rng() * rng() < 0.5), 0.004),
  p15: () => {
    const pHHfirst = prob(() => { let prev = flip(); for (;;) { const cur = flip(); if (prev && cur) return true; if (prev && !cur) return false; prev = cur; } });
    return exact(Math.abs(pHHfirst - 0.5) < 0.005 ? 2 : pHHfirst > 0.5 ? 0 : 1);
  },
  e01: () => exact(range(6).reduce((s, i) => s + (i + 1) ** 2, 0) / 6),
  e02: () => approx(mean(() => { let n = 1; while (die() < 5) n++; return n; }), 0.03),
  e03: () => approx(mean(() => waitFor('HH'), 200_000), 0.06),
  e04: () => approx(mean(() => waitFor('HT'), 200_000), 0.03),
  e05: () => approx(mean(() => { const seen = new Set(); let n = 0; while (seen.size < 6) { seen.add(die()); n++; } return n; }, 200_000), 0.07),
  e06: () => { let fixed = 0, n = 0; for (const p of permutations(range(8))) { n++; fixed += p.filter((v, i) => v === i).length; } return exact(fixed / n); },
  e07: () => { let s = 0; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) s += Math.max(a, b); return exact(s / 36); },
  e08: () => approx(mean(() => Math.max(rng(), rng(), rng())), 0.003),
  e09: () => approx(mean(() => Math.abs(rng() - rng())), 0.003),
  e10: () => exact(Math.max(...[1, 2, 3, 4, 5, 6, 7].map((t) => range(6).reduce((s, i) => s + (i + 1 >= t ? i + 1 : 3.5), 0) / 6))),
  e11: () => {
    let total = 0, count = 0;
    for (let m = 0; m < 1 << 10; m++) {
      const bits = range(10).map((k) => (m >> k) & 1);
      if (bits.reduce((s, b) => s + b, 0) !== 5) continue;
      count++;
      for (let k = 1; k < 10; k++) if (bits[k] !== bits[k - 1]) total++;
    }
    return exact(total / count);
  },
  e12: () => approx(mean(() => {
    const p = range(10); for (let i = 9; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    let best = -1, rec = 0; for (const v of p) if (v > best) { best = v; rec++; } return rec;
  }, 200_000), 0.012),
  e13: () => {
    let runs = 0;
    for (let m = 0; m < 1 << 20; m++) for (let k = 0; k < 20; k++) if ((m >> k) & 1 && (k === 0 || !((m >> (k - 1)) & 1))) runs++;
    return exact(runs / 2 ** 20);
  },
  c01: () => exact(range(1 << 10).filter((m) => m.toString(2).split('1').length - 1 === 3).length),
  c02: () => exact(new Set([...permutations([...'LEVELS'])].map((p) => p.join(''))).size),
  c03: () => { let c = 0; for (let a = 0; a <= 8; a++) for (let b = 0; a + b <= 8; b++) c++; return exact(c); },
  c04: () => { let c = 0; for (let x = 1; x <= 10; x++) for (let y = 1; x + y < 10; y++) c++; return exact(c); },
  c05: () => { const g = range(7).map(() => Array(7).fill(1)); for (let i = 1; i < 7; i++) for (let j = 1; j < 7; j++) g[i][j] = g[i - 1][j] + g[i][j - 1]; return exact(g[6][6]); },
  c06: () => { let c = 0; for (const p of permutations(range(6))) if (p[0] === 0) c++; return exact(c); },
  c07: () => {
    let pair = 0, all = 0;
    const cnt = new Array(13);
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) {
      all++;
      cnt.fill(0);
      cnt[a % 13]++; cnt[b % 13]++; cnt[c % 13]++; cnt[d % 13]++; cnt[e % 13]++;
      let twos = 0, ones = 0;
      for (const k of cnt) { if (k === 2) twos++; else if (k === 1) ones++; }
      if (twos === 1 && ones === 3) pair++;
    }
    return exact(pair / all);
  },
  c08: () => exact(range(10000).filter((x) => new Set(String(x).padStart(4, '0')).size < 4).length),
  c09: () => { let c = 0; for (const p of permutations(range(5))) if (p.every((v, i) => v !== i)) c++; return exact(c); },
  c10: () => { let c = 0; for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (j - i !== 1 && j - i !== 7) c++; return exact(c); },
  c11: () => exact(range(1 << 8).filter((m) => (m & 1) && m.toString(2).split('1').length - 1 === 4).length),
  b01: () => {
    // 模拟 200 万人：每人先按 1% 决定有没有病，再按灵敏度 / 误报率决定检测结果
    let pos = 0, sickPos = 0;
    for (let i = 0; i < 2_000_000; i++) {
      const sick = rng() < 0.01;
      if (rng() < (sick ? 0.95 : 0.05)) { pos++; if (sick) sickPos++; }
    }
    return approx(sickPos / pos, 0.005);
  },
  b02: () => { const kids = [['B', 'B'], ['B', 'G'], ['G', 'B'], ['G', 'G']].filter((k) => k.includes('B')); return exact(kids.filter((k) => k[0] === 'B' && k[1] === 'B').length / kids.length); },
  b03: () => approx(prob(() => {
    const prize = Math.floor(rng() * 4), pick = Math.floor(rng() * 4);
    const openable = range(4).filter((d) => d !== pick && d !== prize);
    const opened = openable[Math.floor(rng() * openable.length)];
    const others = range(4).filter((d) => d !== pick && d !== opened);
    return others[Math.floor(rng() * others.length)] === prize;
  }), 0.004),
  b04: () => { const balls = [...'RRRW'].map((c) => ['A', c]).concat([...'RWWW'].map((c) => ['B', c])).filter(([, c]) => c === 'R'); return exact(balls.filter(([bag]) => bag === 'A').length / balls.length); },
  b05: () => { const fair = 0.5 * 0.5 ** 3, dbl = 0.5 * 1; return exact(dbl / (fair + dbl)); },
  b06: () => { let cond = 0, ok = 0; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a === 6 || b === 6) { cond++; if (a + b === 10) ok++; } return exact(ok / cond); },
  b07: () => { let cond = 0, ok = 0; for (let i = 0; i < MC; i++) { const x = rng(), y = rng(); if (x + y < 1) { cond++; if (x < 0.5) ok++; } } return approx(ok / cond, 0.005); },
  b08: () => exact([2, 4, 6].filter((x) => x > 3).length / 3),
  b09: () => { const faces = [['RR', 'R', 'R'], ['RR', 'R', 'R'], ['WW', 'W', 'W'], ['WW', 'W', 'W'], ['RW', 'R', 'W'], ['RW', 'W', 'R']].filter(([, up]) => up === 'R'); return exact(faces.filter(([, , down]) => down === 'R').length / faces.length); },
  g01: () => approx(prob(() => { let s = ''; for (;;) { s += flip() ? 'H' : 'T'; if (s.endsWith('THH')) return true; if (s.endsWith('HHH')) return false; } }), 0.004),
  g02: () => {
    const lose = []; // lose[n]：剩 n 根轮到你时是否必输
    for (let n = 0; n <= 21; n++) lose[n] = n === 0 ? true : ![1, 2, 3].some((k) => k <= n && lose[n - k]);
    return exact([1, 2, 3].find((k) => lose[21 - k]));
  },
  g03: () => approx(ruin(0.5, 3, 10), 1e-6),
  g04: () => approx(ruin(0.6, 1, 3), 1e-6),
  g05: () => approx(argmax((x) => -x * Math.log(x), 0.01, 0.99, 0.0001), 0.001),
  g06: () => { let v = 3.5; for (let r = 0; r < 2; r++) v = range(6).reduce((s, i) => s + Math.max(i + 1, v), 0) / 6; return exact(v); },
  g07: () => approx(argmax((f) => 0.6 * Math.log(1 + f) + 0.4 * Math.log(1 - f), 0, 0.99, 0.0001), 0.001),
  g08: () => approx(argmax((b) => (b / 100) * (0.75 * b - b), 0, 100, 0.01), 0.01),
  f01: () => exact(365.25 * 24 * 3600),
  f02: () => exact(2 ** 20),
  f03: () => exact(Math.exp(3)),
  f04: 'fact', // 事实数据，无法验算：美国人口普查局 2024 年年中估计约 3.40 亿
  f05: () => approx(2 * Math.PI * 6378.137, 1), // WGS84 赤道半径 6378.137 km
  f06: () => { let f = 1n; for (let k = 1n; k <= 100n; k++) f *= k; return exact(String(f).length); }, // 1n 是 BigInt，可以表示任意大的整数
  f07: () => exact(Math.log(2) / Math.log(1.07)),
  f08: () => exact(1.01 ** 100),
  f09: () => exact(Math.E ** Math.PI > Math.PI ** Math.E ? 0 : 1),
  f10: () => exact(Math.sqrt(50)),
};

// ---------- 测试 ----------

test('题库格式正确，至少 50 道', () => {
  assert.deepEqual(validateBank(questions), []);
  assert.ok(questions.length >= 50, `只有 ${questions.length} 道`);
});

test('六个标签都有题，难度 1–3 都有', () => {
  const tags = new Set(questions.flatMap((q) => q.tags));
  assert.deepEqual([...tags].sort(), ['估算', '博弈', '期望', '条件概率', '概率', '组合'].sort());
  assert.deepEqual([...new Set(questions.map((q) => q.difficulty))].sort(), [1, 2, 3]);
});

test('每道题都有验算函数', () => {
  const missing = questions.filter((q) => !(q.id in CHECKS)).map((q) => q.id);
  assert.deepEqual(missing, []);
});

for (const q of questions) {
  const check = CHECKS[q.id];
  if (check === undefined || check === 'fact') continue;
  test(`验算 ${q.id}：${q.question.slice(0, 24)}…`, () => {
    const { value, tol } = check();
    assert.ok(Math.abs(value - q.answer) <= tol, `题库答案 ${q.answer}，验算得 ${value}`);
    // 验算出的精确值本身也应该能按题目的容差判对（防止容差设得比答案的有效数字还严）
    if (q.type === 'numeric' && tol === 1e-9) {
      assert.ok(withinTolerance(value, q.answer, q.tolerance ?? DEFAULT_TOLERANCE));
    }
  });
}
