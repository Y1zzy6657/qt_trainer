// 概率题库逻辑的测试：判分、间隔重复、标签权重、组题。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAnswer, withinTolerance, grade, answerText, scheduleFor, schedules, tagStats, tagWeights,
  questionWeight, weightedSample, pickSession, validateBank, TAGS,
} from '../js/quiz.js';

// 本地时间某天某时 → 时间戳
const at = (m, d, hour = 10) => new Date(2026, m - 1, d, hour).getTime();
const attempt = (id, m, d, correct, hour = 10) => ({ id, at: at(m, d, hour), correct });

// ---------- 解析与判分 ----------

test('parseAnswer：小数、分数、百分数、科学计数法、千分位', () => {
  assert.equal(parseAnswer('0.25'), 0.25);
  assert.equal(parseAnswer('.25'), 0.25);
  assert.equal(parseAnswer('1/4'), 0.25);
  assert.equal(parseAnswer('25%'), 0.25);
  assert.equal(parseAnswer('3.2e7'), 32_000_000);
  assert.equal(parseAnswer('1,048,576'), 1_048_576);
  assert.equal(parseAnswer(' -2 '), -2);
  assert.equal(parseAnswer('0.5/2'), 0.25);
  for (const bad of ['', 'abc', '1/0', '1e', '--1', '1/2/3', '%', '1.2.3']) {
    assert.equal(parseAnswer(bad), null, `输入：${bad}`);
  }
});

test('容差：绝对误差 |x − x*| ≤ 0.01', () => {
  const tol = { abs: 0.01 };
  assert.equal(withinTolerance(0.17, 1 / 6, tol), true);   // 差 0.0033
  assert.equal(withinTolerance(0.176, 1 / 6, tol), true);  // 差 0.0093
  assert.equal(withinTolerance(0.18, 1 / 6, tol), false);  // 差 0.0133
  assert.equal(withinTolerance(0.31, 0.3, tol), true);     // 恰好在边界上（浮点误差不影响）
});

test('容差：相对误差 ≤ 1%', () => {
  const tol = { rel: 0.01 };
  assert.equal(withinTolerance(1_050_000, 1_048_576, tol), true);  // 0.14%
  assert.equal(withinTolerance(1_000_000, 1_048_576, tol), false); // 4.6%
  assert.equal(withinTolerance(-99.5, -100, tol), true);           // 负数按 |x*| 算
});

test('容差：同时给 abs 和 rel 时满足一个就行；默认是两者各 0.01', () => {
  assert.equal(withinTolerance(1000.5, 1000), true);   // 绝对差 0.5 超了，但相对误差 0.05% 没超
  assert.equal(withinTolerance(0.009, 0), true);       // 目标是 0 时只能靠绝对误差
  assert.equal(withinTolerance(0.02, 0), false);
});

test('grade：数值题和选择题', () => {
  const num = { type: 'numeric', answer: 0.375, tolerance: { abs: 0.005 } };
  assert.deepEqual(grade(num, '3/8'), { valid: true, correct: true });
  assert.deepEqual(grade(num, '37.5%'), { valid: true, correct: true });
  assert.deepEqual(grade(num, '0.38'), { valid: true, correct: true });
  assert.deepEqual(grade(num, '0.39'), { valid: true, correct: false });
  assert.deepEqual(grade(num, '三分之一'), { valid: false, correct: false });

  const choice = { type: 'choice', choices: ['A', 'B', 'C'], answer: 2 };
  assert.deepEqual(grade(choice, 2), { valid: true, correct: true });
  assert.deepEqual(grade(choice, 0), { valid: true, correct: false });
  assert.deepEqual(grade(choice, 3), { valid: false, correct: false });
});

test('answerText', () => {
  assert.equal(answerText({ type: 'numeric', answer: 1 / 6 }), '0.1667');
  assert.equal(answerText({ type: 'numeric', answer: 1048576 }), '1,048,576');
  assert.equal(answerText({ type: 'numeric', answer: 0.375 }), '0.375');
  assert.equal(answerText({ type: 'choice', choices: ['甲', '乙'], answer: 1 }), '乙');
});

// ---------- 间隔重复 ----------

test('没作答过：没有复习状态', () => {
  assert.equal(scheduleFor([]), null);
});

test('错 1 次 → 1 天后再出', () => {
  const s = scheduleFor([attempt('q', 12, 1, false)]);
  assert.equal(s.interval, 1);
  assert.equal(s.due, '2026-12-02');
});

test('错了之后再错 → 当天再出', () => {
  const s = scheduleFor([attempt('q', 12, 1, false), attempt('q', 12, 2, false)]);
  assert.equal(s.interval, 0);
  assert.equal(s.due, '2026-12-02'); // 第二次错在 12/2，当天就到期
});

test('错了以后连续答对：间隔 1 → 2 → 4 → 8', () => {
  const history = [attempt('q', 12, 1, false)];
  const expected = [
    [12, 2, '2026-12-04'], // 12/2 答对，间隔 2
    [12, 4, '2026-12-08'], // 12/4 答对，间隔 4
    [12, 8, '2026-12-16'], // 12/8 答对，间隔 8
    [12, 16, '2027-01-01'], // 12/16 答对，间隔 16，跨年
  ];
  const intervals = [];
  for (const [m, d, due] of expected) {
    history.push(attempt('q', m, d, true));
    const s = scheduleFor(history);
    intervals.push(s.interval);
    assert.equal(s.due, due);
  }
  assert.deepEqual(intervals, [2, 4, 8, 16]);
});

test('当天再错之后答对：间隔从 0 变成 1', () => {
  const s = scheduleFor([
    attempt('q', 12, 1, false), attempt('q', 12, 2, false, 9), attempt('q', 12, 2, true, 15),
  ]);
  assert.equal(s.interval, 1);
  assert.equal(s.due, '2026-12-03');
});

test('长间隔之后答错：回到 1 天（不是 0 天，因为上一次是对的）', () => {
  const s = scheduleFor([
    attempt('q', 11, 1, true), attempt('q', 11, 3, true), attempt('q', 11, 7, true), attempt('q', 11, 15, false),
  ]);
  assert.equal(s.interval, 1);
  assert.equal(s.due, '2026-11-16');
  assert.equal(s.wrongCount, 1);
  assert.equal(s.count, 4);
});

test('新题第一次就答对：2 天后复习', () => {
  const s = scheduleFor([attempt('q', 12, 5, true)]);
  assert.equal(s.interval, 2);
  assert.equal(s.due, '2026-12-07');
});

test('作答历史的顺序打乱不影响结果', () => {
  const history = [attempt('q', 12, 1, false), attempt('q', 12, 2, true), attempt('q', 12, 4, true)];
  const shuffled = [history[2], history[0], history[1]];
  assert.deepEqual(scheduleFor(shuffled), scheduleFor(history));
});

test('schedules：按题目分开算', () => {
  const s = schedules([attempt('a', 12, 1, false), attempt('b', 12, 1, true), attempt('a', 12, 2, false)]);
  assert.equal(s.a.due, '2026-12-02');
  assert.equal(s.a.interval, 0);
  assert.equal(s.b.due, '2026-12-03');
});

// ---------- 标签统计与权重 ----------

const BANK = [
  { id: 'p1', tags: ['概率'] },
  { id: 'p2', tags: ['概率'] },
  { id: 'e1', tags: ['期望'] },
  { id: 'e2', tags: ['期望', '博弈'] },
  { id: 'c1', tags: ['组合'] },
];

test('tagStats：各标签的正确率；多标签的题每个标签各算一次', () => {
  const stats = tagStats(BANK, [
    attempt('p1', 12, 1, true), attempt('p2', 12, 1, true), attempt('p1', 12, 2, false),
    attempt('e2', 12, 1, false),
  ]);
  assert.deepEqual(stats['概率'], { attempts: 3, correct: 2, accuracy: 2 / 3 });
  assert.deepEqual(stats['期望'], { attempts: 1, correct: 0, accuracy: 0 });
  assert.deepEqual(stats['博弈'], { attempts: 1, correct: 0, accuracy: 0 });
  assert.deepEqual(stats['组合'], { attempts: 0, correct: 0, accuracy: null });
  assert.deepEqual(Object.keys(stats), TAGS);
});

test('tagWeights：正确率最低的标签权重最高', () => {
  const stats = {
    强: { attempts: 20, correct: 19 },
    中: { attempts: 20, correct: 12 },
    弱: { attempts: 20, correct: 4 },
    新: { attempts: 0, correct: 0 },
  };
  const w = tagWeights(stats);
  assert.ok(w['弱'] > w['中'] && w['中'] > w['强']);
  assert.equal(w['新'], 2.5); // 没做过当作 50%
  for (const v of Object.values(w)) assert.ok(v > 1 && v < 4);
  // 题目权重取它各标签里最大的
  assert.equal(questionWeight({ tags: ['强', '弱'] }, w), w['弱']);
});

test('weightedSample：不重复；权重高的被抽中的频率更高', () => {
  const items = ['a', 'b', 'c'];
  const weight = { a: 1, b: 1, c: 8 };
  const firstPick = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 20000; i++) {
    const s = weightedSample(items, 3, (x) => weight[x]);
    assert.equal(new Set(s).size, 3);
    firstPick[s[0]] += 1;
  }
  assert.ok(Math.abs(firstPick.c / 20000 - 0.8) < 0.02, JSON.stringify(firstPick));
  assert.deepEqual(weightedSample(items, 5, () => 1).length, 3); // 不够就全给
});

test('pickSession：到期题优先（最早到期、上次答错的在前），再补新题', () => {
  const now = at(12, 10);
  const history = [
    attempt('p1', 12, 1, true),  // 间隔 2，12/3 到期 —— 已到期
    attempt('p2', 12, 8, false), // 间隔 1，12/9 到期 —— 已到期，比 p1 晚
    attempt('e1', 12, 9, true),  // 间隔 2，12/11 到期 —— 没到期
  ];
  const { questions, dueCount } = pickSession(BANK, history, { n: 4, now });
  assert.equal(dueCount, 2);
  assert.deepEqual(questions.slice(0, 2).map((q) => q.id), ['p1', 'p2']);
  // 剩下 2 道从新题 e2、c1 里出
  assert.deepEqual(questions.slice(2).map((q) => q.id).sort(), ['c1', 'e2']);
});

test('pickSession：同一天到期时，上次答错的排在前面', () => {
  const history = [
    attempt('p1', 12, 8, true), attempt('p1', 12, 8, true, 11), // 两次答对，间隔 4，12/12 到期
    attempt('p2', 12, 9, false),                                // 答错，间隔 1，12/10 到期
    attempt('e1', 12, 11, false),                               // 答错，间隔 1，12/12 到期
  ];
  const { questions } = pickSession(BANK, history, { n: 3, now: at(12, 12) });
  // p2 最早到期排第一；p1 和 e1 同一天到期，上次答错的 e1 在前
  assert.deepEqual(questions.map((q) => q.id), ['p2', 'e1', 'p1']);
});

test('pickSession：没有到期题、也没有新题时，提前复习旧题', () => {
  const history = BANK.map((q) => attempt(q.id, 12, 10, true)); // 全部 12/12 到期
  const { questions, dueCount } = pickSession(BANK, history, { n: 3, now: at(12, 10, 20) });
  assert.equal(dueCount, 0);
  assert.equal(questions.length, 3);
});

test('pickSession：弱标签的新题更容易被抽到', () => {
  const bank = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, tags: ['概率'] })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, tags: ['组合'] })),
    { id: 'pOld', tags: ['概率'] }, { id: 'cOld', tags: ['组合'] },
  ];
  // 历史：概率题 pOld 连对 10 次，组合题 cOld 连错 10 次
  const history = [];
  for (let k = 0; k < 10; k++) {
    history.push(attempt('pOld', 1, 1 + k, true), attempt('cOld', 1, 1 + k, false));
  }
  // 1/11 这天：cOld 到期（排第一道），pOld 间隔已经很长、没到期；第二道是按权重抽的新题。
  // 平滑正确率：概率 11/12、组合 1/12，权重 1.25 和 3.75，
  // 所以第二道是组合题的概率 = 3.75·10 / (3.75·10 + 1.25·10) = 0.75
  let comb = 0;
  for (let i = 0; i < 3000; i++) {
    const { questions } = pickSession(bank, history, { n: 3, now: at(1, 11) });
    assert.equal(questions[0].id, 'cOld');
    if (questions[1].tags[0] === '组合') comb += 1;
  }
  assert.ok(Math.abs(comb / 3000 - 0.75) < 0.04, `组合被抽中的比例 ${comb / 3000}`);
});

// ---------- 题库格式检查 ----------

test('validateBank：发现缺字段、标签不对、答案越界、id 重复', () => {
  const ok = { id: 'x', type: 'numeric', question: '题', explanation: '解', tags: ['概率'], difficulty: 1, answer: 0.5 };
  assert.deepEqual(validateBank([ok]), []);
  assert.equal(validateBank([ok, ok]).length, 1);
  assert.equal(validateBank([{ ...ok, tags: ['几何'] }]).length, 1);
  assert.equal(validateBank([{ ...ok, difficulty: 5 }]).length, 1);
  assert.equal(validateBank([{ ...ok, answer: 'abc' }]).length, 1);
  assert.equal(validateBank([{ ...ok, explanation: '' }]).length, 1);
  assert.equal(validateBank([{ ...ok, type: 'choice', choices: ['a', 'b'], answer: 2 }]).length, 1);
  assert.equal(validateBank([{ ...ok, tolerance: {} }]).length, 1);
});
