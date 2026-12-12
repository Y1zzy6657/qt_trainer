// 心算题目生成器（纯逻辑：不碰页面，浏览器和 Node 都能直接 import）

// 模式 A：Zetamac 默认设置。
// 减法、除法没有自己的范围，它们分别复用 add、mul 的范围（逆运算）。
export const ZETAMAC_DEFAULT = {
  ops: ['add', 'sub', 'mul', 'div'],
  add: { aMin: 2, aMax: 100, bMin: 2, bMax: 100 },
  mul: { aMin: 2, aMax: 12, bMin: 2, bMax: 100 },
};

// 题面上显示的运算符号（− 是真正的减号 U+2212，不是键盘上的连字符 -）
const SYMBOLS = { add: '+', sub: '−', mul: '×', div: '÷' };

/**
 * 返回闭区间 [lo, hi] 上均匀分布的整数。
 *
 * rng() 在 [0, 1) 上均匀，乘以 n = hi - lo + 1 后落在 [0, n)，
 * 向下取整得到 0, 1, ..., n-1，每个值对应一段长度为 1 的区间，所以概率都是 1/n。
 * （如果用 Math.round，两个端点各只对应半段区间，概率会只有中间值的一半。）
 *
 * @param {number} lo 下界（含）
 * @param {number} hi 上界（含）
 * @param {() => number} rng 随机源，返回 [0, 1) 上的数；测试时可以换成假的
 */
export function randInt(lo, hi, rng = Math.random) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/**
 * 生成一道题。
 *
 * @returns {{op: string, a: number, b: number, answer: number, text: string}}
 *   题面是 "a 符号 b"，answer 是正确答案。
 */
export function generateQuestion(config = ZETAMAC_DEFAULT, rng = Math.random) {
  // 1. 等概率选一种运算
  const op = config.ops[randInt(0, config.ops.length - 1, rng)];

  // 2. 加减法用 add 的范围，乘除法用 mul 的范围，先抽出一对 (x, y)
  let range;
  if (op === 'add' || op === 'sub') {
    range = config.add;
  } else if (op === 'mul' || op === 'div') {
    range = config.mul;
  } else {
    throw new Error(`未知的运算类型：${op}`);
  }
  const x = randInt(range.aMin, range.aMax, rng);
  const y = randInt(range.bMin, range.bMax, rng);

  // 3. 由 (x, y) 拼出题目。减法、除法是"先算出结果再倒过来问"，
  //    所以答案一定是正整数，不需要抽到不合格的再重抽。
  let a, b, answer;
  if (op === 'add') {
    a = x; b = y; answer = x + y;          // x + y = ?
  } else if (op === 'sub') {
    a = x + y; b = x; answer = y;          // (x + y) − x = y
  } else if (op === 'mul') {
    a = x; b = y; answer = x * y;          // x × y = ?
  } else {
    a = x * y; b = x; answer = y;          // (x × y) ÷ x = y
  }

  // 反引号是模板字符串，${...} 里可以放表达式，相当于 Python 的 f-string
  const text = `${a} ${SYMBOLS[op]} ${b}`;

  // { op, a } 是 { op: op, a: a } 的简写
  return { op, a, b, answer, text };
}

// ====================================================================
// 一局游戏的状态
//
// 时间一律用"毫秒时间戳"（Date.now() 的返回值，从 1970 年起的毫秒数），
// 并且由调用方通过参数 now 传进来。页面里不传就用真实时间；
// 测试里传假的时间，就不用真的等 120 秒。这和上面传 rng 是同一个思路。
// ====================================================================

export const ZETAMAC_DURATION_MS = 120 * 1000;

/**
 * 判断输入框里当前的内容相对于正确答案处于什么状态：
 *   'correct'  和答案完全一致
 *   'partial'  还没打完（是答案的前缀，包括空输入）
 *   'wrong'    已经不可能是答案了（用来做可选的错题提示）
 *
 * 例：答案 123 时，'12' → partial，'13' → wrong，'123' → correct。
 * 正因为能区分"没打完"和"打错了"，页面才能做到答对自动跳题、不用按回车。
 */
export function checkInput(question, input) {
  const typed = String(input).trim();        // trim() 去掉首尾空格
  const target = String(question.answer);
  if (typed === target) return 'correct';
  if (target.startsWith(typed)) return 'partial';
  return 'wrong';
}

/**
 * 开一局。
 *
 * 参数写成 { a = 默认值, b = 默认值 } = {} 的形式叫"解构"，
 * 效果相当于 Python 的关键字参数：startGame({ durationMs: 60000 })。
 *
 * @returns 游戏状态对象 game，之后传给下面几个函数
 */
export function startGame({
  mode = 'zetamac',
  config = ZETAMAC_DEFAULT,
  durationMs = ZETAMAC_DURATION_MS,
  now = Date.now(),
  rng = Math.random,
} = {}) {
  return {
    mode,
    config,
    rng,
    durationMs,
    startedAt: now,
    endsAt: now + durationMs,
    current: generateQuestion(config, rng), // 正在显示的题
    currentShownAt: now,                    // 这道题是什么时候显示出来的
    answered: [],                           // 已答对的题，每项 { op, text, answer, timeMs }
  };
}

/** 得分 = 答对的题数 */
export function score(game) {
  return game.answered.length;
}

/** 剩余时间（毫秒），到时以后恒为 0，不会变成负数 */
export function timeLeftMs(game, now = Date.now()) {
  return Math.max(0, game.endsAt - now);
}

/** 时间到了没有。恰好等于结束时刻也算到时。 */
export function isOver(game, now = Date.now()) {
  return now >= game.endsAt;
}

/**
 * 输入框内容每变一次就调用一次。
 *
 * 返回 'correct' | 'partial' | 'wrong' | 'over'。
 * 只有 'correct' 会改变 game：记下这道题的用时，换下一题。
 * 时间到了以后不再计分，一律返回 'over'。
 */
export function submitInput(game, input, now = Date.now()) {
  if (isOver(game, now)) return 'over';

  const status = checkInput(game.current, input);
  if (status === 'correct') {
    const q = game.current;
    game.answered.push({
      op: q.op,
      text: q.text,
      answer: q.answer,
      timeMs: now - game.currentShownAt, // 从题目显示到答对花了多久
    });
    game.current = generateQuestion(game.config, game.rng);
    game.currentShownAt = now;
  }
  return status;
}

/**
 * 把一局整理成要存档的记录。
 *
 * 只保留纯数据（数字、字符串、数组），不带 rng 这种函数，
 * 这样才能用 JSON.stringify 存进 localStorage、导出成文件。
 * 时间到时没答完的那道题不计入。
 */
export function toRecord(game) {
  return {
    mode: game.mode,
    startedAt: game.startedAt,
    durationMs: game.durationMs,
    elapsedMs: game.durationMs, // 模式 A 只有打满 120 秒的局才存档，实际用时就是总时长
    score: score(game),
    // 展开成新数组、新对象，免得之后改 game 时连带改到记录
    questions: game.answered.map((q) => ({ ...q })),
  };
}
