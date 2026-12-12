// 题目生成器的测试。在 qt_trainer/ 下运行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randInt, generateQuestion, ZETAMAC_DEFAULT } from '../js/arith.js';

const N = 10000; // 每个随机性质抽多少次

// 假随机源：恒为 0 时所有抽样都取下界，恒为 0.999999 时都取上界
const alwaysMin = () => 0;
const alwaysMax = () => 0.999999;

// 只出某一种运算的配置。{ ...obj, ops: [...] } 复制 obj 并覆盖 ops 这一项
const only = (op) => ({ ...ZETAMAC_DEFAULT, ops: [op] });

// 断言 x 是 [lo, hi] 内的整数；失败时把出问题的那道题打印出来
function assertIntIn(x, lo, hi, q) {
  assert.ok(
    Number.isInteger(x) && x >= lo && x <= hi,
    `${x} 不是 [${lo}, ${hi}] 内的整数，题目：${JSON.stringify(q)}`,
  );
}

// ---------- randInt ----------

test('randInt：结果是范围内的整数，两个端点都能取到', () => {
  const seen = new Set(); // Set 和 Python 的 set 一样
  for (let i = 0; i < N; i++) {
    const x = randInt(3, 8);
    assertIntIn(x, 3, 8);
    seen.add(x);
  }
  assert.equal(seen.size, 6); // 3, 4, 5, 6, 7, 8 全部出现过
});

test('randInt：假随机源下取到下界和上界', () => {
  assert.equal(randInt(2, 100, alwaysMin), 2);
  assert.equal(randInt(2, 100, alwaysMax), 100);
  assert.equal(randInt(5, 5, alwaysMin), 5); // 区间只有一个数
  assert.equal(randInt(5, 5, alwaysMax), 5);
});

test('randInt：近似均匀（端点的频率不比中间低）', () => {
  // 如果误用 Math.round，端点 1 和 6 的频率只有 1/10，而不是 1/6
  const counts = new Map();
  for (let i = 0; i < 6 * N; i++) {
    const x = randInt(1, 6);
    counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  // 每个值的频率 p = 1/6，标准差 sqrt(p(1-p)/n) ≈ 0.0015，容差 0.015 约为 10σ
  for (let k = 1; k <= 6; k++) {
    const freq = counts.get(k) / (6 * N);
    assert.ok(Math.abs(freq - 1 / 6) < 0.015, `P(X=${k}) ≈ ${freq}`);
  }
});

// ---------- 四种运算 ----------

test('加法：a、b 在 [2, 100]，答案是 a + b', () => {
  for (let i = 0; i < N; i++) {
    const q = generateQuestion(only('add'));
    assert.equal(q.op, 'add');
    assertIntIn(q.a, 2, 100, q);
    assertIntIn(q.b, 2, 100, q);
    assert.equal(q.answer, q.a + q.b);
  }
});

test('减法：答案是 a − b 且 > 0，减数和答案都在 [2, 100]', () => {
  for (let i = 0; i < N; i++) {
    const q = generateQuestion(only('sub'));
    assert.equal(q.op, 'sub');
    assert.equal(q.answer, q.a - q.b);
    assert.ok(q.answer > 0, `减法结果必须为正：${JSON.stringify(q)}`);
    assertIntIn(q.b, 2, 100, q);
    assertIntIn(q.answer, 2, 100, q);
  }
});

test('乘法：a 在 [2, 12]，b 在 [2, 100]，答案是 a × b', () => {
  for (let i = 0; i < N; i++) {
    const q = generateQuestion(only('mul'));
    assert.equal(q.op, 'mul');
    assertIntIn(q.a, 2, 12, q);
    assertIntIn(q.b, 2, 100, q);
    assert.equal(q.answer, q.a * q.b);
  }
});

test('除法：一定整除，除数在 [2, 12]，答案在 [2, 100]', () => {
  for (let i = 0; i < N; i++) {
    const q = generateQuestion(only('div'));
    assert.equal(q.op, 'div');
    assert.equal(q.a % q.b, 0, `必须整除：${JSON.stringify(q)}`);
    assertIntIn(q.b, 2, 12, q);
    assertIntIn(q.answer, 2, 100, q);
    assert.equal(q.answer, q.a / q.b);
  }
});

// ---------- 确定性与题面 ----------

test('假随机源下结果完全确定', () => {
  // deepEqual 逐项比较两个对象的内容（equal 只比较是不是同一个对象）
  assert.deepEqual(generateQuestion(ZETAMAC_DEFAULT, alwaysMin), {
    op: 'add', a: 2, b: 2, answer: 4, text: '2 + 2',
  });
  assert.deepEqual(generateQuestion(ZETAMAC_DEFAULT, alwaysMax), {
    op: 'div', a: 1200, b: 12, answer: 100, text: '1200 ÷ 12',
  });
});

test('题面格式是 "a 符号 b"', () => {
  const symbols = { add: '+', sub: '−', mul: '×', div: '÷' };
  for (let i = 0; i < 1000; i++) {
    const q = generateQuestion();
    assert.equal(q.text, `${q.a} ${symbols[q.op]} ${q.b}`);
  }
});

// ---------- 配置 ----------

test('配置生效：只出指定的运算，范围按配置来', () => {
  const config = {
    ops: ['add', 'mul'],
    add: { aMin: 10, aMax: 20, bMin: 30, bMax: 40 },
    mul: { aMin: 5, aMax: 6, bMin: 7, bMax: 9 },
  };
  for (let i = 0; i < N; i++) {
    const q = generateQuestion(config);
    if (q.op === 'add') {
      assertIntIn(q.a, 10, 20, q);
      assertIntIn(q.b, 30, 40, q);
    } else if (q.op === 'mul') {
      assertIntIn(q.a, 5, 6, q);
      assertIntIn(q.b, 7, 9, q);
    } else {
      assert.fail(`不该出现的运算：${q.op}`);
    }
  }
});

test('未知的运算类型会报错', () => {
  assert.throws(() => generateQuestion({ ...ZETAMAC_DEFAULT, ops: ['pow'] }));
});

test('默认配置下四种运算各占约 25%', () => {
  const counts = { add: 0, sub: 0, mul: 0, div: 0 };
  for (let i = 0; i < N; i++) {
    counts[generateQuestion().op] += 1;
  }
  // 频率的标准差 sqrt(0.25 × 0.75 / 10^4) ≈ 0.0043，容差 0.03 约为 7σ
  for (const op of Object.keys(counts)) {
    const freq = counts[op] / N;
    assert.ok(Math.abs(freq - 0.25) < 0.03, `${op} 的频率是 ${freq}`);
  }
});
