// 成绩曲线"算坐标"部分的测试。画图部分要碰 DOM，放在浏览器里人工验收。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks, linePath, formatDayLabel, scoreChartModel } from '../js/chart.js';
import { dailyScores, movingAverage } from '../js/stats.js';

const round = (score, y, m, d) => ({ score, startedAt: new Date(y, m - 1, d, 10).getTime() });

// 由一组记录直接得到图的坐标
function modelOf(records, options) {
  const daily = dailyScores(records);
  return scoreChartModel(daily, movingAverage(daily, 7), { width: 620, height: 220, ...options });
}

// ---------- niceTicks ----------

test('niceTicks：步长是 1、2、5 乘 10 的幂，首尾盖住数据范围', () => {
  assert.deepEqual(niceTicks(33, 58), [30, 40, 50, 60]);
  assert.deepEqual(niceTicks(41, 47), [40, 42, 44, 46, 48]);
  assert.deepEqual(niceTicks(0, 100), [0, 50, 100]);
  assert.deepEqual(niceTicks(12, 19), [12, 14, 16, 18, 20]);
});

test('niceTicks：范围很小时步长不小于 1（分数是整数，不要出现 41.5 这种刻度）', () => {
  assert.deepEqual(niceTicks(41, 42), [41, 42]);
  assert.deepEqual(niceTicks(41.2, 41.9), [41, 42]);
});

test('niceTicks：只有一个值时上下各撑开 1，但不低于 0', () => {
  assert.deepEqual(niceTicks(42, 42), [41, 42, 43]);
  assert.deepEqual(niceTicks(0, 0), [0, 1]);
});

test('niceTicks：负数也行（做市 PnL）', () => {
  assert.deepEqual(niceTicks(-3, -3), [-4, -3, -2]);
  assert.deepEqual(niceTicks(-7, 4), [-10, -5, 0, 5]); // 跨度 11，目标 4 格 → 每格 2.75 → 取 5
});

test('scoreChartModel：可以自定义提示文字；zeroLine 标出 0 刻度', () => {
  const daily = dailyScores([round(-2, 2026, 12, 1), round(3, 2026, 12, 2)]);
  const model = scoreChartModel(daily, movingAverage(daily, 7), {
    width: 620, describe: (d) => `PnL ${d.mean}`, zeroLine: true,
  });
  assert.equal(model.dots[0].title, '12月1日 · PnL -2');
  assert.deepEqual(model.yTicks.filter((t) => t.zero).map((t) => t.label), ['0']);
});

test('niceTicks：随机范围下总是递增、等距、盖住 [lo, hi]', () => {
  for (let i = 0; i < 500; i++) {
    const lo = Math.random() * 160 - 80; // 正负都有
    const hi = lo + Math.random() * 60;
    const ticks = niceTicks(lo, hi);
    assert.ok(ticks[0] <= lo && ticks[ticks.length - 1] >= hi, `${lo}..${hi} → ${ticks}`);
    assert.ok(ticks.length >= 2 && ticks.length <= 8, `${lo}..${hi} → ${ticks}`);
    const step = ticks[1] - ticks[0];
    for (let k = 1; k < ticks.length; k++) assert.equal(ticks[k] - ticks[k - 1], step);
  }
});

// ---------- linePath ----------

test('linePath：第一个点用 M，之后用 L，遇到 null 断开', () => {
  assert.equal(linePath([{ x: 0, y: 0 }, { x: 10, y: 5 }]), 'M0 0 L10 5');
  assert.equal(
    linePath([{ x: 0, y: 0 }, { x: 10, y: 5 }, null, null, { x: 30, y: 5 }, { x: 40, y: 2 }]),
    'M0 0 L10 5 M30 5 L40 2',
  );
  assert.equal(linePath([null, { x: 1, y: 2 }]), 'M1 2');
  assert.equal(linePath([]), '');
  assert.equal(linePath([null, null]), '');
});

test('linePath：坐标保留一位小数', () => {
  assert.equal(linePath([{ x: 1.26, y: 2.04 }]), 'M1.3 2');
});

test('formatDayLabel', () => {
  assert.equal(formatDayLabel('2026-12-03'), '12/3');
  assert.equal(formatDayLabel('2026-01-25'), '1/25');
});

// ---------- scoreChartModel ----------

test('没有数据时返回 null', () => {
  assert.equal(modelOf([]), null);
});

test('分数越高，点越靠上（y 越小）；日期越晚，点越靠右', () => {
  const model = modelOf([round(30, 2026, 12, 1), round(50, 2026, 12, 5), round(40, 2026, 12, 9)]);
  const [a, b, c] = model.dots;
  assert.ok(a.x < b.x && b.x < c.x);
  assert.ok(b.y < c.y && c.y < a.y); // 50 分最高，30 分最低
});

test('所有的点、刻度都落在绘图区内', () => {
  const records = Array.from({ length: 30 }, (_, i) =>
    round(20 + Math.floor(Math.random() * 50), 2026, 11, 1 + i));
  const model = modelOf(records);
  const { left, right, top, bottom } = model.plot;
  for (const p of [...model.dots, ...model.xTicks]) {
    assert.ok(p.x >= left - 1e-9 && p.x <= right + 1e-9);
  }
  for (const p of [...model.dots, ...model.yTicks]) {
    assert.ok(p.y >= top - 1e-9 && p.y <= bottom + 1e-9);
  }
});

test('横轴：第一天在最左边；数据不足 14 天时也铺开 14 天', () => {
  const model = modelOf([round(30, 2026, 12, 1), round(40, 2026, 12, 3)]);
  const { left, right } = model.plot;
  assert.equal(model.dots[0].x, left);
  // 12/3 是第 2 天，一共铺 13 个间隔
  assert.ok(Math.abs(model.dots[1].x - (left + (right - left) * (2 / 13))) < 1e-9);
  assert.equal(model.xTicks[0].label, '12/1');
});

test('横轴：数据超过 14 天时，最后一天在最右边', () => {
  const model = modelOf([round(30, 2026, 11, 1), round(40, 2026, 12, 10)]);
  assert.equal(model.dots[0].x, model.plot.left);
  assert.ok(Math.abs(model.dots[1].x - model.plot.right) < 1e-9);
});

test('只显示最近 maxDays 天', () => {
  const records = [round(10, 2026, 1, 1), round(40, 2026, 12, 1), round(50, 2026, 12, 10)];
  const model = modelOf(records, { maxDays: 30 });
  assert.equal(model.dots.length, 2);           // 1 月那局不在范围内
  assert.deepEqual(model.yTicks.map((t) => t.label), ['40', '45', '50']); // 纵轴也不受它影响
  assert.equal(model.xTicks[0].label, '11/11'); // 12/10 往前数 29 天
});

test('纵轴刻度从下到上递增', () => {
  const model = modelOf([round(33, 2026, 12, 1), round(58, 2026, 12, 2)]);
  assert.deepEqual(model.yTicks.map((t) => t.label), ['30', '40', '50', '60']);
  assert.equal(model.yTicks[0].y, model.plot.bottom);
  assert.equal(model.yTicks[3].y, model.plot.top);
});

test('点的提示文字：一局时只写分数，多局时写平均和最高', () => {
  const model = modelOf([
    round(41, 2026, 12, 3),
    round(40, 2026, 12, 4), round(45, 2026, 12, 4), round(41, 2026, 12, 4),
  ]);
  assert.equal(model.dots[0].title, '12月3日 · 41 分');
  assert.equal(model.dots[1].title, '12月4日 · 3 局平均 42.0 分 · 最高 45 分');
});

test('均线：只有一天时路径只有一个提笔点；中间断档超过 7 天时路径断开', () => {
  assert.equal(modelOf([round(42, 2026, 12, 5)]).maPath.match(/M/g).length, 1);
  assert.equal(modelOf([round(42, 2026, 12, 5)]).maPath.includes('L'), false);

  const gap = modelOf([round(30, 2026, 12, 1), round(35, 2026, 12, 2), round(50, 2026, 12, 20)]);
  assert.equal(gap.maPath.match(/M/g).length, 2); // 两段
});
