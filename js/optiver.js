// 心算模式 B（Optiver 风格）：80 题 8 分钟，含小数、分数、百分数，四选一或填空。纯逻辑。
//
// 和模式 A 的区别：
//   - 答案可能是小数或分数，所以全部用 rational.js 精确计算
//   - 打错不会卡住：选择题选了就算，填空题按 Enter 交卷（空着按 Enter 就是跳过）
//   - 做完 80 题或 8 分钟到，先到先结束
//
// 时间 now 和随机源 rng 仍然从外面传进来，测试时可以用假的。

import { rat, add, sub, mul, div, equals, format, parseRational } from './rational.js';
import { randInt } from './arith.js';

export const OPTIVER_TOTAL = 80;
export const OPTIVER_DURATION_MS = 8 * 60 * 1000;
export const CATEGORIES = ['int', 'dec', 'frac', 'pct'];
export const CATEGORY_LABELS = { int: '整数', dec: '小数', frac: '分数', pct: '百分数' };

const pick = (arr, rng) => arr[randInt(0, arr.length - 1, rng)];

// 小数的显示：rat(3, 10) → '0.3'
const fmt = (x) => format(x);
const fmtFrac = (x) => format(x, 'fraction');

// 一个真分数 p/q（0 < p < q，且已经是最简），分母从常见的几个里选
const DENOMS = [2, 3, 4, 5, 6, 8, 10, 12];
function properFraction(rng) {
  const q = pick(DENOMS, rng);
  let p;
  do { p = randInt(1, q - 1, rng); } while (rat(p, q).d !== q); // 不要 2/4 这种没约分的
  return rat(p, q);
}

// ---------- 四类题目的生成 ----------
// 每个生成函数返回 { cat, text, answer（有理数）, style（显示答案用 'fraction' 还是 'auto'）, mistakes }
// mistakes 是这道题"常见的算错结果"，用来做选择题的干扰项。

function genInt(rng) {
  const kind = pick(['add', 'sub', 'mul', 'div'], rng);
  if (kind === 'add') {
    const a = randInt(101, 999, rng), b = randInt(101, 999, rng);
    return { text: `${a} + ${b}`, answer: rat(a + b), mistakes: [rat(a + b + 10), rat(a + b - 10), rat(a + b + 100)] };
  }
  if (kind === 'sub') {
    const b = randInt(12, 499, rng), c = randInt(12, 499, rng); // 差 c 一定为正
    return { text: `${b + c} − ${b}`, answer: rat(c), mistakes: [rat(c + 10), rat(c - 10), rat(c + 2)] };
  }
  if (kind === 'mul') {
    const a = randInt(12, 39, rng), b = randInt(12, 99, rng);
    return { text: `${a} × ${b}`, answer: rat(a * b), mistakes: [rat(a * b + a), rat(a * b - b), rat(a * b + 10)] };
  }
  const b = randInt(3, 25, rng), c = randInt(12, 99, rng);
  return { text: `${b * c} ÷ ${b}`, answer: rat(c), mistakes: [rat(c + 1), rat(c - 1), rat(c + 10)] };
}

function genDec(rng) {
  const kind = pick(['add', 'sub', 'mul', 'mulSmall', 'div'], rng);
  const tenth = () => rat(randInt(11, 999, rng), 10); // 1.1 到 99.9，一位小数
  if (kind === 'add') {
    const a = tenth(), b = rat(randInt(11, 999, rng), 100); // 一位小数 + 两位小数
    const ans = add(a, b);
    return { text: `${fmt(a)} + ${fmt(b)}`, answer: ans, mistakes: [add(ans, rat(1, 10)), add(a, mul(b, rat(10))), sub(ans, rat(1, 100))] };
  }
  if (kind === 'sub') {
    let a = tenth(), b = tenth();
    while (equals(a, b)) b = tenth();            // 两个数相同时差是 0，重抽
    if (a.n * b.d < b.n * a.d) [a, b] = [b, a]; // 保证结果为正
    const ans = sub(a, b);
    return { text: `${fmt(a)} − ${fmt(b)}`, answer: ans, mistakes: [add(ans, rat(1)), add(ans, rat(1, 10)), add(ans, rat(2, 10))] };
  }
  if (kind === 'mul') {
    const a = rat(randInt(11, 99, rng), 10), k = randInt(3, 9, rng); // 如 4.7 × 6
    const ans = mul(a, rat(k));
    return { text: `${fmt(a)} × ${k}`, answer: ans, mistakes: [mul(ans, rat(10)), mul(ans, rat(1, 10)), add(ans, rat(1, 10))] };
  }
  if (kind === 'mulSmall') {
    const a = rat(randInt(2, 9, rng), 10), b = rat(randInt(11, 99, rng), 100); // 如 0.6 × 0.35
    const ans = mul(a, b);
    return { text: `${fmt(a)} × ${fmt(b)}`, answer: ans, mistakes: [mul(ans, rat(10)), mul(ans, rat(1, 10)), add(ans, rat(1, 100))] };
  }
  // 除以一个小数：c ÷ 0.x 或 c ÷ 0.0x，答案是整数
  const divisor = pick([rat(2, 10), rat(4, 10), rat(5, 10), rat(25, 100), rat(5, 100), rat(8, 10), rat(125, 1000)], rng);
  const ans = rat(randInt(3, 60, rng) * pick([1, 2, 3], rng));
  const dividend = mul(ans, divisor);
  return { text: `${fmt(dividend)} ÷ ${fmt(divisor)}`, answer: ans, mistakes: [mul(ans, rat(10)), mul(ans, rat(1, 10)), mul(dividend, divisor)] };
}

function genFrac(rng) {
  const kind = pick(['add', 'sub', 'mul', 'of'], rng);
  if (kind === 'of') {
    const f = properFraction(rng);
    const n = f.d * randInt(2, 15, rng); // 保证结果是整数
    const ans = mul(f, rat(n));
    return { text: `${fmtFrac(f)} × ${n}`, answer: ans, style: 'auto', mistakes: [add(ans, rat(f.d)), sub(ans, rat(1)), div(rat(n), f)] };
  }
  const a = properFraction(rng);
  let b = properFraction(rng);
  if (kind === 'add') {
    const ans = add(a, b);
    return { text: `${fmtFrac(a)} + ${fmtFrac(b)}`, answer: ans, style: 'fraction', mistakes: [rat(a.n + b.n, a.d + b.d), add(ans, rat(1, ans.d)), sub(ans, rat(1, ans.d))] };
  }
  if (kind === 'sub') {
    while (equals(a, b)) b = properFraction(rng);
    const [x, y] = a.n * b.d > b.n * a.d ? [a, b] : [b, a]; // 大减小
    const ans = sub(x, y);
    return { text: `${fmtFrac(x)} − ${fmtFrac(y)}`, answer: ans, style: 'fraction', mistakes: [add(ans, rat(1, ans.d)), rat(Math.abs(x.n - y.n) || 1, Math.abs(x.d - y.d) || x.d), add(x, y)] };
  }
  const ans = mul(a, b);
  return { text: `${fmtFrac(a)} × ${fmtFrac(b)}`, answer: ans, style: 'fraction', mistakes: [div(a, b), rat(a.n * b.n, a.d + b.d), add(ans, rat(1, ans.d))] };
}

function genPct(rng) {
  const p = pick([5, 10, 12.5, 15, 20, 25, 30, 35, 40, 45, 60, 75, 80, 120, 150], rng);
  const n = randInt(2, 40, rng) * pick([4, 8, 10, 20], rng);
  const pr = rat(p * 10, 1000); // p% = p / 100；12.5 先乘 10 变成整数
  const ans = mul(pr, rat(n));
  return { text: `${p}% × ${n}`, answer: ans, mistakes: [mul(ans, rat(10)), mul(ans, rat(1, 10)), add(ans, rat(n, 100))] };
}

const GENERATORS = { int: genInt, dec: genDec, frac: genFrac, pct: genPct };

/**
 * 生成一道题。
 * @returns {{cat, text, answer, answerText, choices, correctIndex}}
 *   answer 是有理数；answerText 是显示用的答案；
 *   choices 是 4 个选项的文字，correctIndex 是正确选项的下标（0–3）。
 */
export function generateOptiverQuestion(rng = Math.random, categories = CATEGORIES) {
  const cat = pick(categories, rng);
  const q = GENERATORS[cat](rng);
  const style = q.style ?? 'auto';
  const show = (x) => format(x, style);

  // 干扰项：先放"常见算错的结果"，再补"差一点的数"，去掉非正数、重复的和等于答案的
  const unit = q.answer.d === 1 ? rat(q.answer.n >= 100 ? 10 : 1) : rat(1, q.answer.d);
  const candidates = [
    ...q.mistakes,
    add(q.answer, unit), sub(q.answer, unit), add(q.answer, mul(unit, rat(2))), mul(q.answer, rat(2)),
  ];
  const seen = new Set([show(q.answer)]);
  const distractors = [];
  for (const c of candidates) {
    const text = show(c);
    if (c.n <= 0 || seen.has(text)) continue;
    seen.add(text);
    distractors.push(text);
    if (distractors.length === 3) break;
  }
  // 极少数情况下上面凑不够 3 个，就继续往上加 unit
  for (let k = 3; distractors.length < 3; k++) {
    const text = show(add(q.answer, mul(unit, rat(k))));
    if (!seen.has(text)) { seen.add(text); distractors.push(text); }
  }

  // 正确答案插到随机位置
  const correctIndex = randInt(0, 3, rng);
  const choices = [...distractors];
  choices.splice(correctIndex, 0, show(q.answer)); // splice(位置, 删几个, 插入的元素)

  return { cat, text: q.text, answer: q.answer, answerText: show(q.answer), choices, correctIndex };
}

// ---------- 一局 ----------

/** variant：'choice'（四选一）或 'input'（填空） */
export function startOptiverGame({
  variant = 'choice',
  total = OPTIVER_TOTAL,
  durationMs = OPTIVER_DURATION_MS,
  categories = CATEGORIES,
  now = Date.now(),
  rng = Math.random,
} = {}) {
  return {
    mode: 'optiver',
    variant,
    total,
    durationMs,
    categories,
    rng,
    startedAt: now,
    endsAt: now + durationMs,
    current: generateOptiverQuestion(rng, categories),
    currentShownAt: now,
    answered: [], // 每项 { op, text, answer, given, correct, timeMs }
    finishedAt: null,
  };
}

export const optiverScore = (game) => game.answered.filter((q) => q.correct).length;

export function optiverTimeLeftMs(game, now = Date.now()) {
  return Math.max(0, game.endsAt - now);
}

/** 时间到，或者题目做完了 */
export function optiverIsOver(game, now = Date.now()) {
  return game.finishedAt !== null || now >= game.endsAt;
}

// 记下当前这题的作答，换下一题；做满 total 题就结束
function record(game, given, correct, now) {
  const q = game.current;
  game.answered.push({
    op: q.cat, text: q.text, answer: q.answerText, given, correct, timeMs: now - game.currentShownAt,
  });
  if (game.answered.length >= game.total) {
    game.finishedAt = now;
  } else {
    game.current = generateOptiverQuestion(game.rng, game.categories);
    game.currentShownAt = now;
  }
}

/** 选择题：选了第 index 个选项。返回 'correct' | 'wrong' | 'over' */
export function answerChoice(game, index, now = Date.now()) {
  if (optiverIsOver(game, now)) return 'over';
  const correct = index === game.current.correctIndex;
  record(game, game.current.choices[index] ?? '', correct, now);
  return correct ? 'correct' : 'wrong';
}

/**
 * 填空题，输入框每变一次调用一次：数值等于答案就自动记对、换题，返回 'correct'；
 * 否则什么都不改，返回 'pending'。'0.75' 和 '3/4' 都算对。
 */
export function typeOptiverInput(game, input, now = Date.now()) {
  if (optiverIsOver(game, now)) return 'over';
  const value = parseRational(input);
  if (value !== null && equals(value, game.current.answer)) {
    record(game, String(input).trim(), true, now);
    return 'correct';
  }
  return 'pending';
}

/** 填空题按了 Enter：对就记对，不对（包括空着）就记错，都换下一题 */
export function submitOptiverInput(game, input, now = Date.now()) {
  if (optiverIsOver(game, now)) return 'over';
  const value = parseRational(input);
  const correct = value !== null && equals(value, game.current.answer);
  record(game, String(input).trim(), correct, now);
  return correct ? 'correct' : 'wrong';
}

/** 整理成存档记录（纯数据） */
export function optiverToRecord(game, now = Date.now()) {
  const end = game.finishedAt ?? Math.min(now, game.endsAt);
  return {
    mode: 'optiver',
    variant: game.variant,
    startedAt: game.startedAt,
    durationMs: game.durationMs,
    elapsedMs: end - game.startedAt,
    score: optiverScore(game),
    answeredCount: game.answered.length,
    questions: game.answered.map((q) => ({ ...q })),
  };
}
