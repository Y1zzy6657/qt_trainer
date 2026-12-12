// 成绩曲线。分成两半：
//   1. 算坐标（纯逻辑，有测试）：scoreChartModel 把数据变成"每个点画在哪"
//   2. 画出来（碰 DOM）：renderScoreChart 照着算好的坐标生成 SVG 元素
//
// SVG 是用标签描述图形的格式：<circle> 是圆，<line> 是线段，<path> 是任意折线。
// 坐标原点在左上角，x 向右、y 向下——所以分数越高，y 反而越小。

import { addDays, daysBetween } from './stats.js';

// ---------- 1. 算坐标 ----------

/**
 * 给纵轴挑一组"好看"的刻度，覆盖 [lo, hi]。
 * 步长只取 1、2、5 乘以 10 的幂（1, 2, 5, 10, 20, 50, ...），且不小于 minStep。
 * 例：niceTicks(33, 58) → [30, 40, 50, 60]
 */
export function niceTicks(lo, hi, { target = 4, minStep = 1 } = {}) {
  if (lo === hi) {           // 只有一个值时人为撑开一点，否则没法定比例
    lo = lo >= 0 ? Math.max(0, lo - 1) : lo - 1; // 非负数据不撑到 0 以下
    hi += 1;
  }
  const rawStep = (hi - lo) / target;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const niceStep = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rawStep);
  const step = Math.max(niceStep, minStep);

  const start = Math.floor(lo / step) * step;
  const count = Math.round((Math.ceil(hi / step) * step - start) / step);
  // Array.from({ length: n }, f) 生成 [f(·,0), f(·,1), ..., f(·,n-1)]
  return Array.from({ length: count + 1 }, (_, i) => start + i * step);
}

/**
 * 把一串点变成 SVG 折线的路径字符串："M x y" 是提笔移到，"L x y" 是画线到。
 * 遇到 null 就断开，下一个点重新提笔。
 * 例：[{x:0,y:0}, {x:10,y:5}, null, {x:30,y:5}] → 'M0 0 L10 5 M30 5'
 */
export function linePath(points) {
  const round = (v) => Math.round(v * 10) / 10; // 保留一位小数就够了
  const parts = [];
  let penDown = false;
  for (const p of points) {
    if (p === null) {
      penDown = false;
      continue;
    }
    parts.push(`${penDown ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`);
    penDown = true;
  }
  return parts.join(' ');
}

/** '2026-12-03' → '12/3' */
export function formatDayLabel(day) {
  const [, m, d] = day.split('-').map(Number);
  return `${m}/${d}`;
}

/**
 * 算出画图需要的全部坐标。
 *
 * @param daily  dailyScores 的返回值：[{ day, count, mean, best }]
 * @param ma     movingAverage 的返回值：[{ day, value }]
 * @param width  图的像素宽度
 * @param height 图的像素高度
 * @param maxDays 最多显示最近多少天
 * @param minDays 横轴至少铺开多少天（数据很少时，点不会挤在一起或拉成一条线）
 * @param describe 鼠标停在点上时，日期后面显示的文字；参数是 dailyScores 的一项
 * @param zeroLine 纵轴范围包含 0 时，是否把 0 那条线加粗（做市 PnL 用）
 * @returns 没有数据时返回 null，否则
 *   { width, height, plot: {left, right, top, bottom},
 *     xTicks: [{x, label}], yTicks: [{y, label}],
 *     dots: [{x, y, title}], maPath }
 */
export function scoreChartModel(daily, ma, {
  width,
  height = 220,
  maxDays = 90,
  minDays = 14,
  margin = { top: 12, right: 14, bottom: 26, left: 34 },
  describe = (d) => (d.count === 1
    ? `${d.mean} 分`
    : `${d.count} 局平均 ${d.mean.toFixed(1)} 分 · 最高 ${d.best} 分`),
  zeroLine = false,
} = {}) {
  if (daily.length === 0) return null;

  const plot = {
    left: margin.left,
    right: width - margin.right,
    top: margin.top,
    bottom: height - margin.bottom,
  };

  // 横轴：从 start 这天开始，一共铺 spanDays 天
  const lastDay = daily[daily.length - 1].day;
  const earliest = addDays(lastDay, -(maxDays - 1));
  const start = daily[0].day > earliest ? daily[0].day : earliest; // 日期键可以直接比大小
  const spanDays = Math.max(daysBetween(start, lastDay), minDays - 1);
  const x = (day) => plot.left + (plot.right - plot.left) * (daysBetween(start, day) / spanDays);

  const visibleDaily = daily.filter((d) => d.day >= start);
  const visibleMa = ma.filter((p) => p.day >= start);

  // 纵轴：范围要同时盖住每日的点和均线
  const values = [
    ...visibleDaily.map((d) => d.mean),
    ...visibleMa.filter((p) => p.value !== null).map((p) => p.value),
  ];
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const y = (value) => plot.bottom - (plot.bottom - plot.top) * ((value - yMin) / (yMax - yMin));

  // 横轴刻度：大约 6 个，按整数天等距
  const tickEvery = Math.max(1, Math.ceil(spanDays / 6));
  const xTicks = [];
  for (let i = 0; i <= spanDays; i += tickEvery) {
    const day = addDays(start, i);
    xTicks.push({ x: x(day), label: formatDayLabel(day) });
  }

  const dots = visibleDaily.map((d) => {
    const [, m, dd] = d.day.split('-').map(Number);
    return { x: x(d.day), y: y(d.mean), title: `${m}月${dd}日 · ${describe(d)}` };
  });

  const maPath = linePath(
    visibleMa.map((p) => (p.value === null ? null : { x: x(p.day), y: y(p.value) })),
  );

  return {
    width,
    height,
    plot,
    xTicks,
    yTicks: ticks.map((value) => ({ y: y(value), label: String(value), zero: zeroLine && value === 0 })),
    dots,
    maPath,
  };
}

// ---------- 2. 画出来 ----------

// SVG 元素不能用 document.createElement 建，必须用 createElementNS 并带上这个"命名空间"，
// 否则浏览器会把 <circle> 当成一个不认识的 HTML 标签，什么都不显示。
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = '') {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.textContent = text;
  return el;
}

/** 照着 scoreChartModel 的结果，把图画进一个 <svg> 元素里（会先清空它）。 */
export function renderScoreChart(svg, model) {
  const { width, height, plot } = model;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('height', height);

  const children = [];

  // 横向网格线 + 纵轴数字
  for (const tick of model.yTicks) {
    children.push(svgEl('line', { class: tick.zero ? 'grid zero' : 'grid', x1: plot.left, x2: plot.right, y1: tick.y, y2: tick.y }));
    children.push(svgEl('text', { class: 'tick-label', x: plot.left - 8, y: tick.y, 'text-anchor': 'end', 'dominant-baseline': 'middle' }, tick.label));
  }

  // 横轴日期
  for (const tick of model.xTicks) {
    children.push(svgEl('text', { class: 'tick-label', x: tick.x, y: plot.bottom + 18, 'text-anchor': 'middle' }, tick.label));
  }

  // 7 日均线
  if (model.maPath !== '') children.push(svgEl('path', { class: 'ma', d: model.maPath }));

  // 每日的点；<title> 是鼠标停上去时浏览器显示的提示
  for (const dot of model.dots) {
    const circle = svgEl('circle', { class: 'dot', cx: dot.x, cy: dot.y, r: 3.5 });
    circle.append(svgEl('title', {}, dot.title));
    children.push(circle);
  }

  svg.replaceChildren(...children);
}
