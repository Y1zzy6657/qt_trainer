// 按日期汇总和滑动平均的测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, addDays, daysBetween, dailyScores, movingAverage } from '../js/stats.js';

// 本地时间的某年某月某日某时 → 毫秒时间戳。
// 用本地时间来造数据，测试在哪个时区跑结果都一样。
const at = (y, m, d, hour = 10) => new Date(y, m - 1, d, hour).getTime();
const round = (score, y, m, d, hour) => ({ score, startedAt: at(y, m, d, hour) });

// ---------- 日期键 ----------

test('dayKey：本地日期，月和日补零', () => {
  assert.equal(dayKey(at(2026, 12, 3)), '2026-12-03');
  assert.equal(dayKey(at(2026, 1, 9, 0)), '2026-01-09');   // 当天 0 点
  assert.equal(dayKey(at(2026, 1, 9, 23)), '2026-01-09');  // 当天 23 点
});

test('addDays：跨月、跨年、闰年、负数', () => {
  assert.equal(addDays('2026-12-03', 1), '2026-12-04');
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29'); // 2028 是闰年
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-12-03', 0), '2026-12-03');
  assert.equal(addDays('2026-12-03', -6), '2026-11-27');
});

test('addDays / daysBetween：跨过夏令时切换日也不差一天', () => {
  // 美国 2026-03-08 拨快一小时、2026-11-01 拨回一小时
  assert.equal(addDays('2026-03-07', 1), '2026-03-08');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(addDays('2026-10-31', 2), '2026-11-02');
  assert.equal(daysBetween('2026-03-01', '2026-03-15'), 14);
  assert.equal(daysBetween('2026-10-25', '2026-11-08'), 14);
});

test('daysBetween：与 addDays 互逆', () => {
  assert.equal(daysBetween('2026-12-03', '2026-12-03'), 0);
  assert.equal(daysBetween('2026-12-03', '2026-12-10'), 7);
  assert.equal(daysBetween('2026-12-10', '2026-12-03'), -7);
  assert.equal(daysBetween('2025-12-31', '2026-12-31'), 365);
  for (const n of [-400, -1, 0, 1, 59, 366]) {
    assert.equal(daysBetween('2026-06-15', addDays('2026-06-15', n)), n);
  }
});

// ---------- dailyScores ----------

test('dailyScores：同一天的各局合成一项，算局数、平均、最高', () => {
  const records = [
    round(30, 2026, 12, 1, 9),
    round(40, 2026, 12, 1, 21),
    round(35, 2026, 12, 2),
  ];
  assert.deepEqual(dailyScores(records), [
    { day: '2026-12-01', count: 2, mean: 35, best: 40 },
    { day: '2026-12-02', count: 1, mean: 35, best: 35 },
  ]);
});

test('dailyScores：记录顺序打乱也按日期从早到晚输出；没练的日子不出现', () => {
  const records = [round(50, 2026, 12, 9), round(30, 2026, 11, 28), round(40, 2026, 12, 2)];
  assert.deepEqual(dailyScores(records).map((d) => d.day), ['2026-11-28', '2026-12-02', '2026-12-09']);
  assert.deepEqual(dailyScores([]), []);
});

// ---------- movingAverage ----------

// 手算的例子（12 月）：1 日 30 分，2 日 40 分，4 日 50 分，12 日 60 分，其余没练
const DAILY = dailyScores([
  round(30, 2026, 12, 1), round(40, 2026, 12, 2), round(50, 2026, 12, 4), round(60, 2026, 12, 12),
]);

test('movingAverage：7 日窗口，没练的日子不参与平均', () => {
  const ma = movingAverage(DAILY, 7);
  assert.deepEqual(ma.map((p) => p.day), [
    '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12',
  ]);
  assert.deepEqual(ma.map((p) => p.value), [
    30,   // 1 日：{30}
    35,   // 2 日：{30, 40}
    35,   // 3 日：没练，窗口里还是 {30, 40}
    40,   // 4 日：{30, 40, 50}
    40,   // 5 日
    40,   // 6 日
    40,   // 7 日：窗口是 1–7 日，仍是 {30, 40, 50}
    45,   // 8 日：窗口 2–8 日，1 日滑出去了，{40, 50}
    50,   // 9 日：窗口 3–9 日，{50}
    50,   // 10 日：窗口 4–10 日，{50}
    null, // 11 日：窗口 5–11 日，一天都没练
    60,   // 12 日：{60}
  ]);
});

test('movingAverage：窗口为 1 时，有练的日子等于当日平均，没练的日子是 null', () => {
  const ma = movingAverage(DAILY, 1);
  assert.deepEqual(ma.filter((p) => p.value !== null), [
    { day: '2026-12-01', value: 30 },
    { day: '2026-12-02', value: 40 },
    { day: '2026-12-04', value: 50 },
    { day: '2026-12-12', value: 60 },
  ]);
});

test('movingAverage：每天都练时就是普通的 7 日算术平均', () => {
  const scores = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const daily = dailyScores(scores.map((s, i) => round(s, 2026, 12, 1 + i)));
  const ma = movingAverage(daily, 7);
  assert.equal(ma[6].value, (10 + 20 + 30 + 40 + 50 + 60 + 70) / 7); // 第 7 天
  assert.equal(ma[8].value, (30 + 40 + 50 + 60 + 70 + 80 + 90) / 7); // 第 9 天
});

test('movingAverage：均值总在窗口内的最小值和最大值之间', () => {
  const daily = dailyScores(
    Array.from({ length: 40 }, (_, i) => round(20 + Math.floor(Math.random() * 40), 2026, 10, 1 + i)),
  );
  const lo = Math.min(...daily.map((d) => d.mean));
  const hi = Math.max(...daily.map((d) => d.mean));
  for (const p of movingAverage(daily, 7)) {
    assert.ok(p.value >= lo && p.value <= hi);
  }
});

test('movingAverage：没有数据时返回空数组；只有一天时只有一项', () => {
  assert.deepEqual(movingAverage([], 7), []);
  assert.deepEqual(movingAverage(dailyScores([round(42, 2026, 12, 5)]), 7), [
    { day: '2026-12-05', value: 42 },
  ]);
});
