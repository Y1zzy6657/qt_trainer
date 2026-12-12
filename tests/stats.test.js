// 统计函数的测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OPS, timeSummary, statsByOp, slowestOp, slowestQuestions, allQuestions, bestScore,
} from '../js/stats.js';

const q = (op, timeMs, text = '?') => ({ op, text, answer: 0, timeMs });

// 一组手算过的数据：
//   add: 1000, 2000, 3000 → 均值 2000
//   sub: 4000             → 均值 4000
//   mul: 1500, 2500       → 均值 2000
//   div: 没有
const SAMPLE = [
  q('add', 1000), q('mul', 1500), q('add', 2000),
  q('sub', 4000), q('mul', 2500), q('add', 3000),
];

// ---------- timeSummary ----------

test('timeSummary：题数、均值、最快、最慢', () => {
  assert.deepEqual(timeSummary(SAMPLE), {
    count: 6,
    meanMs: 14000 / 6,
    minMs: 1000,
    maxMs: 4000,
  });
});

test('timeSummary：没有题目时各项是 null，不是 NaN', () => {
  assert.deepEqual(timeSummary([]), { count: 0, meanMs: null, minMs: null, maxMs: null });
});

test('timeSummary：题目很多时也不会栈溢出', () => {
  const many = Array.from({ length: 300_000 }, (_, i) => q('add', i + 1));
  const s = timeSummary(many);
  assert.equal(s.minMs, 1);
  assert.equal(s.maxMs, 300_000);
});

// ---------- statsByOp ----------

test('statsByOp：每种运算的题数和平均用时', () => {
  assert.deepEqual(statsByOp(SAMPLE), {
    add: { count: 3, meanMs: 2000 },
    sub: { count: 1, meanMs: 4000 },
    mul: { count: 2, meanMs: 2000 },
    div: { count: 0, meanMs: null },
  });
});

test('statsByOp：没有题目时四种运算都在，题数为 0', () => {
  const byOp = statsByOp([]);
  assert.deepEqual(Object.keys(byOp), OPS);
  for (const op of OPS) {
    assert.deepEqual(byOp[op], { count: 0, meanMs: null });
  }
});

test('statsByOp：各类题数之和等于总题数，加权平均等于总平均', () => {
  const byOp = statsByOp(SAMPLE);
  const total = OPS.reduce((sum, op) => sum + byOp[op].count, 0);
  const weighted = OPS.reduce((sum, op) => sum + byOp[op].count * (byOp[op].meanMs ?? 0), 0);
  assert.equal(total, SAMPLE.length);
  assert.equal(weighted / total, timeSummary(SAMPLE).meanMs);
});

test('statsByOp：不认识的类型被忽略', () => {
  const byOp = statsByOp([q('add', 1000), q('pow', 9999)]);
  assert.deepEqual(byOp.add, { count: 1, meanMs: 1000 });
  assert.equal('pow' in byOp, false);
});

// ---------- slowestOp ----------

test('slowestOp：平均用时最长的那种', () => {
  assert.equal(slowestOp(statsByOp(SAMPLE)), 'sub');
});

test('slowestOp：没有数据的运算不参与比较；全都没有时是 null', () => {
  assert.equal(slowestOp(statsByOp([q('div', 500)])), 'div');
  assert.equal(slowestOp(statsByOp([])), null);
});

test('slowestOp：并列时取排在前面的', () => {
  assert.equal(slowestOp(statsByOp([q('mul', 2000), q('add', 2000)])), 'add');
});

// ---------- slowestQuestions ----------

test('slowestQuestions：从慢到快取前 n 道，不改动原数组', () => {
  const before = SAMPLE.map((x) => x.timeMs);
  assert.deepEqual(slowestQuestions(SAMPLE, 3).map((x) => x.timeMs), [4000, 3000, 2500]);
  assert.deepEqual(SAMPLE.map((x) => x.timeMs), before);
});

test('slowestQuestions：题目不够 n 道时有几道给几道', () => {
  assert.equal(slowestQuestions([q('add', 1)], 3).length, 1);
  assert.deepEqual(slowestQuestions([], 3), []);
});

// ---------- 多局 ----------

test('allQuestions：把多局的题目按顺序接成一个列表', () => {
  const records = [
    { score: 2, questions: [q('add', 1), q('sub', 2)] },
    { score: 0, questions: [] },
    { score: 1, questions: [q('mul', 3)] },
  ];
  assert.deepEqual(allQuestions(records).map((x) => x.timeMs), [1, 2, 3]);
  assert.deepEqual(allQuestions([]), []);
});

test('bestScore：历史最高分；没有记录时是 null', () => {
  assert.equal(bestScore([{ score: 30 }, { score: 45 }, { score: 41 }]), 45);
  assert.equal(bestScore([{ score: 0 }]), 0);
  assert.equal(bestScore([]), null);
});
