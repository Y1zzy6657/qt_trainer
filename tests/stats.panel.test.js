// 统计面板的测试：活动汇总、连续打卡、本周时长、通用的按日汇总。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activities, practiceDays, currentStreak, longestStreak, weekStart, weekTime, dailyScores,
} from '../js/stats.js';

const at = (m, d, hour = 10) => new Date(2026, m - 1, d, hour).getTime();
const days = (...keys) => new Set(keys);

test('activities：三个模块合成一个按时间排序的列表', () => {
  const data = {
    arith: [{ startedAt: at(12, 3), elapsedMs: 120_000, score: 40 }, { startedAt: at(12, 1), durationMs: 120_000, score: 35 }],
    quiz: { attempts: [{ id: 'p01', at: at(12, 2), correct: true, timeMs: 30_000 }] },
    mm: [{ startedAt: at(12, 4), elapsedMs: 90_000, pnl: {} }],
  };
  assert.deepEqual(activities(data), [
    { module: 'arith', at: at(12, 1), ms: 120_000 }, // 老记录没有 elapsedMs，用 durationMs
    { module: 'quiz', at: at(12, 2), ms: 30_000 },
    { module: 'arith', at: at(12, 3), ms: 120_000 },
    { module: 'mm', at: at(12, 4), ms: 90_000 },
  ]);
  assert.deepEqual(activities({}), []);
});

test('practiceDays：同一天多次练习只算一天', () => {
  const acts = [{ at: at(12, 1, 9) }, { at: at(12, 1, 22) }, { at: at(12, 3) }];
  assert.deepEqual([...practiceDays(acts)].sort(), ['2026-12-01', '2026-12-03']);
});

test('currentStreak：今天练了就从今天往前数', () => {
  assert.equal(currentStreak(days('2026-12-09', '2026-12-10', '2026-12-11'), '2026-12-11'), 3);
});

test('currentStreak：今天还没练，从昨天往前数（连续记录还没断）', () => {
  assert.equal(currentStreak(days('2026-12-09', '2026-12-10'), '2026-12-11'), 2);
});

test('currentStreak：昨天也没练就是 0；中间断一天就从断点之后算', () => {
  assert.equal(currentStreak(days('2026-12-08', '2026-12-09'), '2026-12-11'), 0);
  assert.equal(currentStreak(days('2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11'), '2026-12-11'), 2);
  assert.equal(currentStreak(days(), '2026-12-11'), 0);
});

test('currentStreak：跨月、跨年', () => {
  assert.equal(currentStreak(days('2026-12-30', '2026-12-31', '2027-01-01'), '2027-01-01'), 3);
  assert.equal(currentStreak(days('2026-11-30', '2026-12-01'), '2026-12-01'), 2);
});

test('longestStreak：历史上最长的一段', () => {
  assert.equal(longestStreak(days('2026-11-01', '2026-11-02', '2026-11-03', '2026-11-10', '2026-11-11')), 3);
  assert.equal(longestStreak(days('2026-11-01')), 1);
  assert.equal(longestStreak(days()), 0);
});

test('weekStart：周一到周日算一周', () => {
  assert.equal(weekStart('2026-12-07'), '2026-12-07'); // 周一
  assert.equal(weekStart('2026-12-11'), '2026-12-07'); // 周五
  assert.equal(weekStart('2026-12-13'), '2026-12-07'); // 周日
  assert.equal(weekStart('2026-12-14'), '2026-12-14'); // 下周一
  assert.equal(weekStart('2027-01-01'), '2026-12-28'); // 跨年
});

test('weekTime：只算本周一到今天，分模块合计', () => {
  const acts = [
    { module: 'arith', at: at(12, 6), ms: 120_000 },  // 上周日，不算
    { module: 'arith', at: at(12, 7), ms: 120_000 },  // 周一
    { module: 'quiz', at: at(12, 9), ms: 45_000 },
    { module: 'mm', at: at(12, 11, 8), ms: 60_000 },  // 今天上午
  ];
  assert.deepEqual(weekTime(acts, at(12, 11, 20)), { arith: 120_000, quiz: 45_000, mm: 60_000, total: 225_000 });
  // 到了下周一，清零重新算
  assert.deepEqual(weekTime(acts, at(12, 14)), { arith: 0, quiz: 0, mm: 0, total: 0 });
});

test('dailyScores：可以换成别的取值方式（概率题的每日正确率）', () => {
  const attempts = [
    { at: at(12, 1, 9), correct: true }, { at: at(12, 1, 10), correct: false },
    { at: at(12, 1, 11), correct: true }, { at: at(12, 2), correct: true },
  ];
  const daily = dailyScores(attempts, { value: (a) => (a.correct ? 100 : 0), time: (a) => a.at });
  assert.deepEqual(daily.map((d) => [d.day, d.count, Math.round(d.mean * 100) / 100]), [
    ['2026-12-01', 3, 66.67],
    ['2026-12-02', 1, 100],
  ]);
});
