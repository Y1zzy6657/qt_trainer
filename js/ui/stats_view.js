// 统计面板：打卡、本周时长、最近 16 周日历、各模块曲线、导出 / 导入。

import {
  loadData, saveData, exportText, exportFileName, parseImport, mergeData,
} from '../storage.js';
import {
  activities, practiceDays, currentStreak, longestStreak, weekTime, weekStart, dailyScores, dayKey, addDays,
} from '../stats.js';
import { $, make, num, formatDuration, drawDailyChart, makeChartBlock } from './dom.js';

let els;
let charts = []; // [{ box, svg, daily, options }]，窗口变宽变窄时要重画

function safeLoad() {
  try {
    return loadData();
  } catch {
    return null;
  }
}

function render() {
  const data = safeLoad();
  if (data === null) {
    showMessage('浏览器不允许读取本地存储（比如在无痕模式下），统计不可用。', true);
    return;
  }
  const acts = activities(data);
  const days = practiceDays(acts);
  const today = dayKey(Date.now());

  // 三个数字
  const streak = currentStreak(days, today);
  els.streak.textContent = streak;
  els.streakSub.textContent = days.has(today)
    ? `今天已打卡 · 最长 ${longestStreak(days)} 天`
    : streak > 0 ? `今天还没练 · 最长 ${longestStreak(days)} 天` : `最长 ${longestStreak(days)} 天`;

  const week = weekTime(acts);
  const minutes = week.total / 60_000;
  els.week.textContent = minutes >= 60 ? num(minutes / 60, 1) : Math.round(minutes);
  els.weekUnit.textContent = minutes >= 60 ? '小时' : '分钟';
  els.weekSub.textContent = week.total === 0
    ? '本周还没练'
    : [['心算', week.arith], ['概率题', week.quiz], ['做市', week.mm]]
      .filter(([, ms]) => ms > 0).map(([name, ms]) => `${name} ${formatDuration(ms)}`).join(' · ');

  els.days.textContent = days.size;
  els.totalSub.textContent =
    `心算 ${data.arith.length} 局 · 概率题 ${data.quiz.attempts.length} 次 · 做市 ${data.mm.length} 局`;

  renderCalendar(acts, today);
  renderCharts(data);
}

// 最近 16 周的日历格子：每列一周（周一在上），颜色深浅表示当天练了多久
function renderCalendar(acts, today) {
  const msByDay = new Map();
  for (const a of acts) {
    const d = dayKey(a.at);
    msByDay.set(d, (msByDay.get(d) ?? 0) + Math.max(a.ms, 1));
  }
  const firstMonday = addDays(weekStart(today), -7 * 15);
  const columns = [];
  for (let w = 0; w < 16; w++) {
    const col = make('div', 'cal-col');
    for (let d = 0; d < 7; d++) {
      const day = addDays(firstMonday, 7 * w + d);
      const ms = msByDay.get(day) ?? 0;
      const level = day > today ? 'future' : ms === 0 ? 'lv0' : ms < 3 * 60_000 ? 'lv1' : ms < 10 * 60_000 ? 'lv2' : ms < 25 * 60_000 ? 'lv3' : 'lv4';
      const cell = make('span', `cal-cell ${level}${day === today ? ' is-today' : ''}`);
      const [, m, dd] = day.split('-').map(Number);
      cell.title = `${m}月${dd}日 · ${ms === 0 ? '没练' : formatDuration(ms)}`;
      col.append(cell);
    }
    columns.push(col);
  }
  els.calendar.replaceChildren(...columns);
}

function renderCharts(data) {
  const specs = [
    {
      title: '心算 · 模式 A（Zetamac）', point: '当日平均分',
      daily: dailyScores(data.arith.filter((r) => r.mode === 'zetamac')),
    },
    {
      title: '心算 · 模式 B（四选一）', point: '当日平均分',
      daily: dailyScores(data.arith.filter((r) => r.mode === 'optiver' && (r.variant ?? 'choice') === 'choice')),
    },
    {
      title: '心算 · 模式 B（填空）', point: '当日平均分',
      daily: dailyScores(data.arith.filter((r) => r.mode === 'optiver' && r.variant === 'input')),
    },
    {
      title: '概率题 · 每日正确率（%）', point: '当日正确率',
      daily: dailyScores(data.quiz.attempts, { value: (a) => (a.correct ? 100 : 0), time: (a) => a.at }),
      options: { describe: (d) => `${d.count} 题 · 正确率 ${Math.round(d.mean)}%` },
    },
    {
      title: '做市 · 每局 PnL', point: '当日平均 PnL',
      daily: dailyScores(data.mm, { value: (r) => r.pnl.total }),
      options: { describe: (d) => `${d.count} 局平均 PnL ${num(d.mean)}`, zeroLine: true },
    },
  ].filter((s) => s.daily.length > 0);

  charts = specs.map((s) => {
    const { block, box, svg } = makeChartBlock(s.title, s.point);
    return { block, box, svg, daily: s.daily, options: s.options ?? {} };
  });
  els.charts.replaceChildren(...charts.map((c) => c.block));
  els.empty.hidden = charts.length > 0;
  drawCharts();
}

function drawCharts() {
  for (const c of charts) drawDailyChart(c.box, c.svg, c.daily, c.options);
}

function showMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.hidden = false;
  els.message.classList.toggle('error', isError);
}

// ---------- 导出 / 导入 ----------

function exportData() {
  const data = safeLoad();
  if (data === null) return showMessage('读取存档失败，无法导出。', true);
  // Blob 是"一段二进制数据"；createObjectURL 给它一个临时地址，再让一个 <a download> 去"下载"这个地址
  const blob = new Blob([exportText(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = make('a');
  a.href = url;
  a.download = exportFileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // 用完把临时地址释放掉
  showMessage(`已导出 ${a.download}：心算 ${data.arith.length} 局、概率题 ${data.quiz.attempts.length} 次、做市 ${data.mm.length} 局。`);
}

async function importData(file) {
  // async 函数里可以用 await 等一个 Promise 出结果；file.text() 读出文件内容
  const text = await file.text();
  const parsed = parseImport(text);
  if (!parsed.ok) return showMessage(`导入失败：${parsed.error}`, true);
  const current = safeLoad();
  if (current === null) return showMessage('读取存档失败，无法导入。', true);
  const { data, added } = mergeData(current, parsed.data);
  try {
    saveData(data);
  } catch {
    return showMessage('导入失败：浏览器不允许写入本地存储。', true);
  }
  const total = added.arith + added.quiz + added.mm;
  showMessage(total === 0
    ? '文件里的记录这里都已经有了，没有新增。'
    : `导入成功：新增心算 ${added.arith} 局、概率题 ${added.quiz} 次、做市 ${added.mm} 局。`);
  render();
}

// ---------- 对外的接口 ----------

export function init() {
  els = {
    streak: $('#st-streak'), streakSub: $('#st-streak-sub'),
    week: $('#st-week'), weekUnit: $('#st-week-unit'), weekSub: $('#st-week-sub'),
    days: $('#st-days'), totalSub: $('#st-total-sub'),
    calendar: $('#st-calendar'), charts: $('#st-charts'), empty: $('#st-empty'),
    exportButton: $('#st-export'), importInput: $('#st-import'), message: $('#st-message'),
  };
  els.exportButton.addEventListener('click', exportData);
  els.importInput.addEventListener('change', () => {
    const file = els.importInput.files[0];
    if (file) importData(file);
    els.importInput.value = ''; // 清空，下次选同一个文件也能触发 change
  });
}

export function show() {
  els.message.hidden = true;
  render();
}

export function onResize() {
  drawCharts();
}
