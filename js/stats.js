// 成绩统计（纯逻辑）。输入都是存档里的普通数据，输出也是普通数据，不碰页面。
//
// 这里的"题目"指记录里的一项：{ op, text, answer, timeMs }
// "记录"指一局：{ mode, startedAt, durationMs, score, questions: [题目, ...] }

export const OPS = ['add', 'sub', 'mul', 'div'];

const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

/**
 * 一组题目的用时概况。没有题目时各项是 null（而不是 0 或 NaN），
 * 这样页面可以明确地显示"—"。
 */
export function timeSummary(questions) {
  const times = questions.map((q) => q.timeMs);
  if (times.length === 0) {
    return { count: 0, meanMs: null, minMs: null, maxMs: null };
  }
  return {
    count: times.length,
    meanMs: mean(times),
    // 不用 Math.min(...times)：数组有几十万项时，展开成参数会超出调用栈
    minMs: times.reduce((a, b) => Math.min(a, b)),
    maxMs: times.reduce((a, b) => Math.max(a, b)),
  };
}

/**
 * 按运算类型分组，算每种的题数和平均用时。
 * 返回 { add: { count, meanMs }, sub: {...}, mul: {...}, div: {...} }，
 * 某种运算一道都没有时 count 为 0、meanMs 为 null。
 * 不在 ops 里的类型会被忽略。
 */
export function statsByOp(questions, ops = OPS) {
  const result = {};
  for (const op of ops) {
    const times = questions.filter((q) => q.op === op).map((q) => q.timeMs);
    result[op] = {
      count: times.length,
      meanMs: times.length > 0 ? mean(times) : null,
    };
  }
  return result;
}

/**
 * 平均用时最长的运算类型；全都没有数据时返回 null。
 * 并列时取排在前面的那个。
 */
export function slowestOp(byOp) {
  let slowest = null;
  for (const [op, stat] of Object.entries(byOp)) {
    if (stat.count === 0) continue;
    if (slowest === null || stat.meanMs > byOp[slowest].meanMs) slowest = op;
  }
  return slowest;
}

/** 用时最长的 n 道题，从慢到快。不改动传进来的数组。 */
export function slowestQuestions(questions, n = 3) {
  // sort 会直接改原数组，所以先用 [...] 复制一份
  return [...questions].sort((a, b) => b.timeMs - a.timeMs).slice(0, n);
}

/** 把很多局的题目摊平成一个列表，用来算历史平均 */
export function allQuestions(records) {
  // flatMap = 先 map 再把得到的各个数组接起来
  return records.flatMap((record) => record.questions);
}

// ====================================================================
// 按日期汇总（成绩曲线用）
//
// 日期统一用 'YYYY-MM-DD' 这样的字符串（下面叫"日期键"），按本地时区算。
// 好处：字符串直接比大小就是日期先后，存取和测试都方便。
// 日期的加减都按"年月日"来算，不用"加 86400000 毫秒"——
// 美国有夏令时，换时那天一天是 23 或 25 小时，按毫秒加会差出一天。
// ====================================================================

const pad2 = (n) => String(n).padStart(2, '0'); // 7 → '07'

// 日期键 → [年, 月, 日] 三个数
const parseDay = (day) => day.split('-').map(Number);

/** 毫秒时间戳 → 本地日期键，例如 '2026-12-03' */
export function dayKey(ms) {
  const d = new Date(ms);
  // getMonth() 从 0 开始数（0 = 一月），所以要 +1
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 往后数 n 天（n 可以是负数）。跨月、跨年由 Date 自动进位。 */
export function addDays(day, n) {
  const [y, m, d] = parseDay(day);
  // 取中午 12 点而不是 0 点，避开夏令时切换的那一小时
  return dayKey(new Date(y, m - 1, d + n, 12).getTime());
}

/** 从 from 到 to 隔了几天（to 在后面时为正） */
export function daysBetween(from, to) {
  const utc = (day) => {
    const [y, m, d] = parseDay(day);
    return Date.UTC(y, m - 1, d); // UTC 没有夏令时，每天都是整 24 小时
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/**
 * 把各局成绩按日期汇总，只列出有练习的日子，按日期从早到晚：
 *   [{ day, count, mean, best }, ...]
 * count 是当天局数，mean 是当天平均分，best 是当天最高分。
 *
 * 默认取每条记录的 score 和 startedAt；别的模块可以传自己的取法，例如概率题：
 *   dailyScores(attempts, { value: (a) => (a.correct ? 100 : 0), time: (a) => a.at })
 * 得到的 mean 就是当天的正确率（%）。
 */
export function dailyScores(records, { value = (r) => r.score, time = (r) => r.startedAt } = {}) {
  const byDay = new Map(); // 日期键 → 当天各条记录的值
  for (const record of records) {
    const day = dayKey(time(record));
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(value(record));
  }
  return [...byDay.keys()].sort().map((day) => {
    const scores = byDay.get(day);
    return { day, count: scores.length, mean: mean(scores), best: Math.max(...scores) };
  });
}

/**
 * 滑动平均。对第一个练习日到最后一个练习日之间的每一个日历日 t，
 * 取 [t − (window − 1), t] 这 window 天里有练习的日子，把它们的当日平均分再求平均：
 *
 *   MA(t) = (1 / |S_t|) · Σ_{d ∈ S_t} mean_d，  S_t = 窗口里有练习的日子
 *
 * 没练的日子不算 0 分，只是不参与平均；窗口里一天都没练时值为 null。
 * 返回 [{ day, value }, ...]，每个日历日一项。
 *
 * @param daily dailyScores 的返回值
 */
export function movingAverage(daily, window = 7) {
  if (daily.length === 0) return [];

  const meanOf = new Map(daily.map((d) => [d.day, d.mean]));
  const first = daily[0].day;
  const span = daysBetween(first, daily[daily.length - 1].day);

  const result = [];
  for (let i = 0; i <= span; i++) {
    const day = addDays(first, i);
    const inWindow = [];
    for (let back = 0; back < window; back++) {
      const value = meanOf.get(addDays(day, -back));
      if (value !== undefined) inWindow.push(value); // Map 里没有这个键时 get 返回 undefined
    }
    result.push({ day, value: inWindow.length > 0 ? mean(inWindow) : null });
  }
  return result;
}

// ====================================================================
// 统计面板：打卡天数、练习时长
// ====================================================================

/**
 * 把三个模块的存档摊平成"练习活动"列表：[{ module, at, ms }]
 * at 是开始时刻，ms 是用时（毫秒）。
 *   心算：每局一条，用时取 elapsedMs（老记录没有这个字段时用 durationMs）
 *   概率题：每次作答一条，用时是答这道题花的时间
 *   做市：每局一条
 */
export function activities(data) {
  const list = [];
  for (const r of data.arith ?? []) list.push({ module: 'arith', at: r.startedAt, ms: r.elapsedMs ?? r.durationMs ?? 0 });
  for (const a of data.quiz?.attempts ?? []) list.push({ module: 'quiz', at: a.at, ms: a.timeMs ?? 0 });
  for (const r of data.mm ?? []) list.push({ module: 'mm', at: r.startedAt, ms: r.elapsedMs ?? 0 });
  return list.sort((x, y) => x.at - y.at);
}

/** 有练习的日期集合 */
export const practiceDays = (acts) => new Set(acts.map((a) => dayKey(a.at)));

/**
 * 当前连续打卡天数：从今天往前数连续有练习的天数。
 * 今天还没练时，从昨天开始数（连续记录还没断，只是今天还没来得及练）。
 */
export function currentStreak(days, today) {
  let day = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

/** 历史最长连续打卡天数 */
export function longestStreak(days) {
  let best = 0;
  for (const day of days) {
    if (days.has(addDays(day, -1))) continue; // 只从一段连续记录的第一天开始数
    let len = 1;
    while (days.has(addDays(day, len))) len += 1;
    best = Math.max(best, len);
  }
  return best;
}

/** 这一天所在那一周的周一（周一到周日算一周） */
export function weekStart(day) {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(y, m - 1, d, 12).getDay(); // 0 = 周日，1 = 周一，…，6 = 周六
  return addDays(day, -((weekday + 6) % 7));
}

/** 本周（周一到今天）各模块的练习时长和合计，单位毫秒 */
export function weekTime(acts, now = Date.now()) {
  const today = dayKey(now);
  const monday = weekStart(today);
  const result = { arith: 0, quiz: 0, mm: 0, total: 0 };
  for (const a of acts) {
    const day = dayKey(a.at);
    if (day < monday || day > today) continue;
    result[a.module] += a.ms;
    result.total += a.ms;
  }
  return result;
}

/** 历史最高分；一局都没有时返回 null */
export function bestScore(records) {
  if (records.length === 0) return null;
  return records.reduce((best, record) => Math.max(best, record.score), -Infinity);
}
