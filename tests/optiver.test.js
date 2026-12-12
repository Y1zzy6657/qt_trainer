// 心算模式 B（Optiver 风格）的测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateOptiverQuestion, startOptiverGame, answerChoice, typeOptiverInput, submitOptiverInput,
  optiverScore, optiverIsOver, optiverTimeLeftMs, optiverToRecord,
  CATEGORIES, OPTIVER_TOTAL, OPTIVER_DURATION_MS,
} from '../js/optiver.js';
import { parseRational, equals, toNumber } from '../js/rational.js';

const N = 4000;
const T0 = 5_000_000;

// 不用 rational.js，按题面用浮点数重新算一遍答案，交叉验证
function evalText(text) {
  const [a, op, b] = text.split(' ');
  const num = (s) => (s.endsWith('%') ? Number(s.slice(0, -1)) / 100 : s.includes('/') ? Number(s.split('/')[0]) / Number(s.split('/')[1]) : Number(s));
  const x = num(a), y = num(b);
  return { '+': x + y, '−': x - y, '×': x * y, '÷': x / y }[op];
}

test('每类题：题面按浮点数重算，和精确答案一致；答案为正', () => {
  for (const cat of CATEGORIES) {
    for (let i = 0; i < N; i++) {
      const q = generateOptiverQuestion(Math.random, [cat]);
      assert.equal(q.cat, cat);
      const exact = toNumber(q.answer);
      assert.ok(exact > 0, `答案必须为正：${q.text}`);
      assert.ok(Math.abs(evalText(q.text) - exact) < 1e-9, `${q.text} = ${exact}?`);
    }
  }
});

test('四个选项互不相同，正确选项就是答案，其余都不等于答案', () => {
  for (let i = 0; i < N; i++) {
    const q = generateOptiverQuestion();
    assert.equal(q.choices.length, 4);
    assert.equal(new Set(q.choices).size, 4, JSON.stringify(q.choices));
    assert.equal(q.choices[q.correctIndex], q.answerText);
    q.choices.forEach((c, k) => {
      const v = parseRational(c);
      assert.notEqual(v, null, `选项解析失败：${c}`);
      assert.ok(v.n > 0, `选项必须为正：${c}`);
      assert.equal(equals(v, q.answer), k === q.correctIndex, `${q.text}：${q.choices}`);
    });
  }
});

test('正确选项的位置大致均匀', () => {
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) counts[generateOptiverQuestion().correctIndex] += 1;
  for (const c of counts) assert.ok(Math.abs(c / N - 0.25) < 0.04, String(counts));
});

test('题目里确实有小数、分数、百分数', () => {
  const texts = Array.from({ length: 400 }, () => generateOptiverQuestion().text).join(' ');
  assert.match(texts, /\d\.\d/);
  assert.match(texts, /\d\/\d/);
  assert.match(texts, /%/);
});

test('一局的默认设置：80 题、8 分钟', () => {
  const game = startOptiverGame({ now: T0 });
  assert.equal(OPTIVER_TOTAL, 80);
  assert.equal(OPTIVER_DURATION_MS, 480_000);
  assert.equal(optiverTimeLeftMs(game, T0), 480_000);
  assert.equal(optiverIsOver(game, T0), false);
});

test('选择题：选对得分，选错不得分，都换下一题并记下用时', () => {
  const game = startOptiverGame({ now: T0 });
  const q1 = game.current;
  assert.equal(answerChoice(game, q1.correctIndex, T0 + 3000), 'correct');
  const q2 = game.current;
  assert.notEqual(q2, q1);
  assert.equal(answerChoice(game, (q2.correctIndex + 1) % 4, T0 + 5000), 'wrong');
  assert.equal(optiverScore(game), 1);
  assert.deepEqual(game.answered.map((a) => [a.correct, a.timeMs]), [[true, 3000], [false, 2000]]);
  assert.equal(game.answered[1].given, q2.choices[(q2.correctIndex + 1) % 4]);
});

test('填空题：数值相等就自动记对，0.75 和 3/4 都行；没打完时不动', () => {
  const game = startOptiverGame({ variant: 'input', now: T0 });
  game.current = { ...game.current, answer: { n: 3, d: 4 }, answerText: '3/4' };
  assert.equal(typeOptiverInput(game, '0.7', T0 + 100), 'pending');
  assert.equal(typeOptiverInput(game, '3/', T0 + 100), 'pending');
  assert.equal(game.answered.length, 0);
  assert.equal(typeOptiverInput(game, '0.75', T0 + 1500), 'correct');

  game.current = { ...game.current, answer: { n: 3, d: 4 }, answerText: '3/4' };
  assert.equal(typeOptiverInput(game, '6/8', T0 + 2500), 'correct');
  assert.equal(optiverScore(game), 2);
});

test('填空题按 Enter：不对或空着都记错并换题', () => {
  const game = startOptiverGame({ variant: 'input', now: T0 });
  const q1 = game.current;
  assert.equal(submitOptiverInput(game, '', T0 + 1000), 'wrong');
  assert.notEqual(game.current, q1);
  assert.equal(submitOptiverInput(game, game.current.answerText, T0 + 2000), 'correct');
  assert.equal(optiverScore(game), 1);
  assert.equal(game.answered.length, 2);
});

test('做满 80 题就结束，之后不再接受作答', () => {
  const game = startOptiverGame({ now: T0 });
  for (let i = 0; i < 80; i++) answerChoice(game, game.current.correctIndex, T0 + 1000 * (i + 1));
  assert.equal(optiverIsOver(game, T0 + 80_000), true);
  assert.equal(answerChoice(game, 0, T0 + 81_000), 'over');
  assert.equal(optiverScore(game), 80);

  const record = optiverToRecord(game, T0 + 200_000);
  assert.equal(record.elapsedMs, 80_000); // 按做完那一刻算，不是按存档时刻
  assert.equal(record.answeredCount, 80);
});

test('8 分钟到就结束；记录里的实际用时不超过 8 分钟', () => {
  const game = startOptiverGame({ now: T0 });
  answerChoice(game, game.current.correctIndex, T0 + 479_999);
  assert.equal(answerChoice(game, 0, T0 + 480_000), 'over');
  const record = optiverToRecord(game, T0 + 999_999);
  assert.deepEqual(
    { mode: record.mode, variant: record.variant, score: record.score, answeredCount: record.answeredCount, elapsedMs: record.elapsedMs },
    { mode: 'optiver', variant: 'choice', score: 1, answeredCount: 1, elapsedMs: 480_000 },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
});
