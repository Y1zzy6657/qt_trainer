// 概率题库：判分、间隔重复、按标签加权出题。纯逻辑。
//
// 题目格式见 data/questions.json。作答历史是一个列表，每项
//   { id, at（毫秒时间戳）, correct（true/false）, given（用户填的内容）, timeMs }
// 所有"下次什么时候出这道题"的状态都由作答历史算出来，不单独存——
// 这样只要历史对，状态就一定对，也方便测试（给定历史 → 断言下次日期）。

import { dayKey, addDays } from './stats.js';

export const TAGS = ['概率', '期望', '组合', '条件概率', '博弈', '估算'];
export const DEFAULT_TOLERANCE = { abs: 0.01, rel: 0.01 };

// ---------- 判分 ----------

/**
 * 把输入解析成数：接受 '0.25'、'1/4'、'25%'、'3.2e7'、'1,048,576'、'-2'。
 * 不合法返回 null。
 */
export function parseAnswer(text) {
  const s = String(text).trim().replace(/[,，\s]/g, ''); // 去掉千分位逗号和空格
  if (s === '') return null;
  let m = s.match(/^(-?\d*\.?\d+)\/(\d*\.?\d+)$/); // 分数，分子分母可以是小数
  if (m) {
    const d = Number(m[2]);
    return d === 0 ? null : Number(m[1]) / d;
  }
  m = s.match(/^(-?\d*\.?\d+(?:e[+-]?\d+)?)%$/i); // 百分数
  if (m) return Number(m[1]) / 100;
  // 普通数和科学计数法。Number('') 是 0、Number('1e') 是 NaN，所以要先用正则把关
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return Number(s);
  return null;
}

/**
 * 数值是否在容差内。tolerance 可以有 abs（绝对误差）和/或 rel（相对误差），
 * 满足其中任何一个就算对：|x − x*| ≤ abs 或 |x − x*| ≤ rel · |x*|。
 */
export function withinTolerance(value, target, tolerance = DEFAULT_TOLERANCE) {
  const err = Math.abs(value - target);
  const eps = 1e-12; // 浮点误差的余量：0.1 + 0.2 和 0.3 之间差 5.5e-17
  if (tolerance.abs !== undefined && err <= tolerance.abs + eps) return true;
  if (tolerance.rel !== undefined && err <= tolerance.rel * Math.abs(target) + eps) return true;
  return false;
}

/**
 * 判一道题。数值题 input 是输入框的文字，选择题 input 是选项下标。
 * @returns {{ correct: boolean, valid: boolean }} valid 为 false 表示输入看不懂（不计入作答）
 */
export function grade(question, input) {
  if (question.type === 'choice') {
    const valid = Number.isInteger(input) && input >= 0 && input < question.choices.length;
    return { valid, correct: valid && input === question.answer };
  }
  const value = parseAnswer(input);
  if (value === null) return { valid: false, correct: false };
  return { valid: true, correct: withinTolerance(value, question.answer, question.tolerance ?? DEFAULT_TOLERANCE) };
}

/** 答案的显示文字 */
export function answerText(question) {
  if (question.type === 'choice') return question.choices[question.answer];
  const x = question.answer;
  if (Number.isInteger(x)) return x.toLocaleString('en-US'); // 1048576 → '1,048,576'
  return String(Number(x.toPrecision(4)));                   // 0.16666… → '0.1667'
}

// ---------- 间隔重复 ----------

/**
 * 由一道题的作答历史算出复习状态。规则（README 里的约定）：
 *   - 答错：如果上一次也答错（"再错"）→ 间隔 0 天，当天再出；否则 → 间隔 1 天
 *   - 答对：间隔翻倍，1 → 2 → 4 → 8 …；间隔为 0 时答对变成 1
 *   - 新题第一次答对：把"上一个间隔"当作 1，翻倍成 2
 * 下次出题日期 due = 最后一次作答的日期 + 间隔。
 *
 * @param attempts 这道题的作答历史（顺序不限，函数内会按时间排）
 * @returns 没作答过返回 null；否则 { interval, due, lastDay, lastCorrect, count, wrongCount }
 */
export function scheduleFor(attempts) {
  if (attempts.length === 0) return null;
  const sorted = [...attempts].sort((a, b) => a.at - b.at);

  let interval = 1;
  let prevCorrect = null; // 上一次作答对不对；null 表示还没有上一次
  for (const attempt of sorted) {
    if (attempt.correct) {
      interval = Math.max(1, interval * 2);
    } else {
      interval = prevCorrect === false ? 0 : 1;
    }
    prevCorrect = attempt.correct;
  }

  const last = sorted[sorted.length - 1];
  const lastDay = dayKey(last.at);
  return {
    interval,
    due: addDays(lastDay, interval),
    lastDay,
    lastCorrect: last.correct,
    count: sorted.length,
    wrongCount: sorted.filter((a) => !a.correct).length,
  };
}

/** 把作答历史按题目 id 分组：{ id: [作答, ...] } */
export function groupById(attempts) {
  const groups = {};
  for (const a of attempts) (groups[a.id] ??= []).push(a); // ??= ：左边是 null/undefined 时才赋值
  return groups;
}

/** 所有题目的复习状态：{ id: scheduleFor(...) 的结果 } */
export function schedules(attempts) {
  const result = {};
  for (const [id, list] of Object.entries(groupById(attempts))) result[id] = scheduleFor(list);
  return result;
}

// ---------- 标签统计与权重 ----------

/** 各标签的作答次数、答对次数、正确率。一道题有多个标签时每个标签各算一次。 */
export function tagStats(questions, attempts, tags = TAGS) {
  const tagsOf = new Map(questions.map((q) => [q.id, q.tags]));
  const stats = {};
  for (const tag of tags) stats[tag] = { attempts: 0, correct: 0, accuracy: null };
  for (const a of attempts) {
    for (const tag of tagsOf.get(a.id) ?? []) {
      if (!stats[tag]) continue;
      stats[tag].attempts += 1;
      if (a.correct) stats[tag].correct += 1;
    }
  }
  for (const s of Object.values(stats)) s.accuracy = s.attempts > 0 ? s.correct / s.attempts : null;
  return stats;
}

/**
 * 标签权重：正确率越低权重越高。
 * 用"平滑后的正确率" (答对 + 1) / (作答 + 2)，没做过的标签当作 50%，
 * 避免只做过一题、错了一次就被当成 0% 而霸占出题。
 *   权重 = 1 + 3 × (1 − 平滑正确率)，范围 (1, 4)
 */
export function tagWeights(stats) {
  const weights = {};
  for (const [tag, s] of Object.entries(stats)) {
    const smoothed = (s.correct + 1) / (s.attempts + 2);
    weights[tag] = 1 + 3 * (1 - smoothed);
  }
  return weights;
}

/** 一道题的权重 = 它的各标签权重里最大的那个 */
export function questionWeight(question, weights) {
  return Math.max(...question.tags.map((t) => weights[t] ?? 1));
}

/** 按权重不放回地抽 k 个。weightOf(item) 返回正数。 */
export function weightedSample(items, k, weightOf, rng = Math.random) {
  const pool = [...items];
  const picked = [];
  while (picked.length < k && pool.length > 0) {
    const ws = pool.map(weightOf);
    const total = ws.reduce((s, w) => s + w, 0);
    let r = rng() * total;
    let i = 0;
    while (i < pool.length - 1 && r >= ws[i]) { r -= ws[i]; i++; }
    picked.push(pool.splice(i, 1)[0]); // 从池子里拿出来，下次就抽不到了
  }
  return picked;
}

// ---------- 组一组练习 ----------

/**
 * 选出今天要练的 n 道题，顺序是：
 *   1. 到期的复习题（due ≤ 今天），最早到期的在前；上次答错的优先
 *   2. 不够就补新题，按标签权重抽（弱的标签更容易被抽到）
 *   3. 还不够就从没到期的旧题里按权重抽（提前复习）
 * @returns {{ questions, dueCount }} dueCount 是今天到期的总数（可能多于 n）
 */
export function pickSession(questions, attempts, { n = 5, now = Date.now(), rng = Math.random } = {}) {
  const today = dayKey(now);
  const sched = schedules(attempts);
  const weights = tagWeights(tagStats(questions, attempts));
  const weightOf = (q) => questionWeight(q, weights);

  const due = questions
    .filter((q) => sched[q.id] && sched[q.id].due <= today)
    .sort((a, b) => {
      const sa = sched[a.id], sb = sched[b.id];
      if (sa.due !== sb.due) return sa.due < sb.due ? -1 : 1;
      return Number(sa.lastCorrect) - Number(sb.lastCorrect); // false(0) 排在 true(1) 前面
    });
  const fresh = questions.filter((q) => !sched[q.id]);
  const notDue = questions.filter((q) => sched[q.id] && sched[q.id].due > today);

  const chosen = due.slice(0, n);
  chosen.push(...weightedSample(fresh, n - chosen.length, weightOf, rng));
  chosen.push(...weightedSample(notDue, n - chosen.length, weightOf, rng));
  return { questions: chosen, dueCount: due.length };
}

/** 题库的格式检查，返回问题列表（空数组表示没问题）。页面加载题库时和测试里都用。 */
export function validateBank(questions) {
  const problems = [];
  const ids = new Set();
  for (const q of questions) {
    const where = q.id ?? JSON.stringify(q).slice(0, 40);
    if (typeof q.id !== 'string' || q.id === '') problems.push(`${where}：缺少 id`);
    if (ids.has(q.id)) problems.push(`${where}：id 重复`);
    ids.add(q.id);
    if (typeof q.question !== 'string' || q.question.trim() === '') problems.push(`${where}：缺少题干`);
    if (typeof q.explanation !== 'string' || q.explanation.trim() === '') problems.push(`${where}：缺少解析`);
    if (!Array.isArray(q.tags) || q.tags.length === 0 || q.tags.some((t) => !TAGS.includes(t))) {
      problems.push(`${where}：标签必须是 ${TAGS.join('/')} 中的一个或几个`);
    }
    if (![1, 2, 3].includes(q.difficulty)) problems.push(`${where}：难度必须是 1、2、3`);
    if (q.type === 'numeric') {
      if (!Number.isFinite(q.answer)) problems.push(`${where}：数值答案不是有限的数`);
      const t = q.tolerance;
      if (t !== undefined && (typeof t !== 'object' || (t.abs === undefined && t.rel === undefined))) {
        problems.push(`${where}：容差要写成 { "abs": … } 或 { "rel": … }`);
      }
    } else if (q.type === 'choice') {
      if (!Array.isArray(q.choices) || q.choices.length < 2) problems.push(`${where}：选项至少 2 个`);
      else if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) problems.push(`${where}：答案下标越界`);
    } else {
      problems.push(`${where}：type 必须是 numeric 或 choice`);
    }
  }
  return problems;
}
