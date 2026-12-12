// 一局游戏状态的测试。所有时间都是假的，不需要真的等。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkInput, startGame, submitInput, score, timeLeftMs, isOver, toRecord,
  ZETAMAC_DURATION_MS,
} from '../js/arith.js';

const T0 = 1_000_000; // 假的开局时刻（数字里的下划线只是分隔符，方便读）

// 把当前题的正确答案当作输入交上去
const answerCorrectly = (game, now) => submitInput(game, String(game.current.answer), now);

// ---------- checkInput ----------

test('checkInput：区分答对、没打完、打错', () => {
  const q = { answer: 123 };
  assert.equal(checkInput(q, '123'), 'correct');
  assert.equal(checkInput(q, ''), 'partial');
  assert.equal(checkInput(q, '1'), 'partial');
  assert.equal(checkInput(q, '12'), 'partial');
  assert.equal(checkInput(q, '13'), 'wrong');
  assert.equal(checkInput(q, '2'), 'wrong');
  assert.equal(checkInput(q, '1234'), 'wrong');
  assert.equal(checkInput(q, 'abc'), 'wrong');
});

test('checkInput：忽略首尾空格', () => {
  assert.equal(checkInput({ answer: 45 }, ' 45 '), 'correct');
  assert.equal(checkInput({ answer: 45 }, ' 4'), 'partial');
});

// ---------- 开局 ----------

test('开局：有第一道题，得分 0，剩余时间是 120 秒', () => {
  const game = startGame({ now: T0 });
  assert.equal(ZETAMAC_DURATION_MS, 120_000);
  assert.equal(score(game), 0);
  assert.equal(timeLeftMs(game, T0), 120_000);
  assert.equal(isOver(game, T0), false);
  assert.equal(typeof game.current.text, 'string');
  assert.ok(Number.isInteger(game.current.answer));
});

// ---------- 作答 ----------

test('答对：得分 +1，换下一题', () => {
  const game = startGame({ now: T0 });
  const first = game.current;
  assert.equal(answerCorrectly(game, T0 + 2000), 'correct');
  assert.equal(score(game), 1);
  assert.notEqual(game.current, first); // 换了一个新的题目对象
});

test('没打完或打错：状态完全不变', () => {
  const game = startGame({ now: T0 });
  const first = game.current;
  const wrong = String(first.answer + 1); // 和答案等长但末位不同，一定是 wrong
  assert.equal(submitInput(game, '', T0 + 500), 'partial');
  assert.equal(submitInput(game, wrong, T0 + 900), 'wrong');
  assert.equal(score(game), 0);
  assert.equal(game.current, first);
  assert.equal(game.currentShownAt, T0);
});

test('每题用时 = 答对时刻 − 这道题显示的时刻', () => {
  const game = startGame({ now: T0 });
  const q1 = game.current;
  answerCorrectly(game, T0 + 2500);
  const q2 = game.current;
  submitInput(game, 'x', T0 + 3000);   // 中间打错不影响计时起点
  answerCorrectly(game, T0 + 3200);

  assert.deepEqual(game.answered, [
    { op: q1.op, text: q1.text, answer: q1.answer, timeMs: 2500 },
    { op: q2.op, text: q2.text, answer: q2.answer, timeMs: 700 },
  ]);
});

// ---------- 时间 ----------

test('到时：最后 1 毫秒还算，结束时刻及以后不算', () => {
  const game = startGame({ now: T0 });
  assert.equal(answerCorrectly(game, T0 + 119_999), 'correct');
  assert.equal(score(game), 1);

  assert.equal(isOver(game, T0 + 120_000), true);
  assert.equal(answerCorrectly(game, T0 + 120_000), 'over');
  assert.equal(answerCorrectly(game, T0 + 999_999), 'over');
  assert.equal(score(game), 1);
});

test('剩余时间随时间减少，到时后是 0 而不是负数', () => {
  const game = startGame({ now: T0 });
  assert.equal(timeLeftMs(game, T0 + 30_000), 90_000);
  assert.equal(timeLeftMs(game, T0 + 120_000), 0);
  assert.equal(timeLeftMs(game, T0 + 500_000), 0);
});

test('可以自定义时长', () => {
  const game = startGame({ now: T0, durationMs: 5000 });
  assert.equal(timeLeftMs(game, T0), 5000);
  assert.equal(answerCorrectly(game, T0 + 4999), 'correct');
  assert.equal(answerCorrectly(game, T0 + 5000), 'over');
});

test('模拟一整局：每 1.5 秒答对一题，得 79 分', () => {
  // 第 k 题在 1500k 毫秒答对，要求 1500k < 120000，即 k ≤ 79
  const game = startGame({ now: T0 });
  for (let k = 1; k <= 100; k++) {
    answerCorrectly(game, T0 + 1500 * k);
  }
  assert.equal(score(game), 79);
  assert.ok(game.answered.every((q) => q.timeMs === 1500));
});

// ---------- 存档记录 ----------

test('toRecord：字段齐全，经过 JSON 来回一趟内容不变', () => {
  const game = startGame({ now: T0 });
  answerCorrectly(game, T0 + 1000);
  answerCorrectly(game, T0 + 4000);
  const record = toRecord(game);

  assert.equal(record.mode, 'zetamac');
  assert.equal(record.startedAt, T0);
  assert.equal(record.durationMs, 120_000);
  assert.equal(record.score, 2);
  assert.equal(record.questions.length, 2);
  assert.deepEqual(record.questions.map((q) => q.timeMs), [1000, 3000]);
  for (const q of record.questions) {
    assert.ok(['add', 'sub', 'mul', 'div'].includes(q.op));
  }

  // 存进 localStorage 就是 JSON.stringify，读出来就是 JSON.parse
  assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
});

test('toRecord：记录是独立的副本，之后继续玩不会改到它', () => {
  const game = startGame({ now: T0 });
  answerCorrectly(game, T0 + 1000);
  const record = toRecord(game);
  answerCorrectly(game, T0 + 2000);
  game.answered[0].timeMs = -1;

  assert.equal(record.score, 1);
  assert.equal(record.questions.length, 1);
  assert.equal(record.questions[0].timeMs, 1000);
});

test('一局里各题用时之和不超过总时长', () => {
  const game = startGame({ now: T0 });
  let t = T0;
  while (!isOver(game, t)) {
    t += 300 + Math.floor(Math.random() * 3000);
    answerCorrectly(game, t);
  }
  const total = toRecord(game).questions.reduce((sum, q) => sum + q.timeMs, 0);
  assert.ok(total <= 120_000, `用时之和 ${total}`);
});
