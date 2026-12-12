// 各个页面共用的小工具（这里开始的 js/ui/ 下的文件都会碰 DOM，不写单元测试，在浏览器里验收）。

import { scoreChartModel, renderScoreChart } from '../chart.js';
import { movingAverage } from '../stats.js';

/** 按 CSS 选择器找一个元素：$('#score') */
export const $ = (selector, root = document) => root.querySelector(selector);

/**
 * 新建一个元素：make('span', 'time', '1.20 秒') 相当于 <span class="time">1.20 秒</span>
 * 用 textContent 而不是拼 HTML 字符串，内容里就算有 < > 也只会被当成普通文字。
 */
export function make(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== '') el.textContent = text;
  return el;
}

/**
 * 重新播放一个 CSS 动画：去掉 class → 强制浏览器重新计算一次布局 → 再加回来。
 * 中间那一步不能省，否则浏览器会认为 class 根本没变，动画不会重播。
 */
export function replayAnimation(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

/** 毫秒 → '1.23 秒'；null 显示破折号 */
export const formatSeconds = (ms) => (ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(2)} 秒`);

/** 毫秒 → '1 小时 5 分' / '12 分' / '40 秒' */
export function formatDuration(ms) {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin === 0) return `${Math.round(ms / 1000)} 秒`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h} 小时${m > 0 ? ` ${m} 分` : ''}` : `${m} 分`;
}

/** 带正负号的数：signed(2) → '+2'，signed(-1.5) → '−1.5'（用真正的减号） */
export function signed(x, digits = 2) {
  const v = Number(x.toFixed(digits)); // 先按位数取整，避免出现 '−0'
  if (v === 0) return '0';
  const s = String(Math.abs(v));
  return v > 0 ? `+${s}` : `−${s}`;
}

/** 普通的数：去掉多余的 0，负号换成真正的减号 */
export function num(x, digits = 2) {
  const v = Number(x.toFixed(digits));
  return v < 0 ? `−${Math.abs(v)}` : String(v);
}

/**
 * 画一条成绩曲线：daily 是 dailyScores 的结果。
 * box 是 svg 外面那个容器，用它的实际像素宽度来画（隐藏着时宽度是 0，返回 false）。
 */
export function drawDailyChart(box, svg, daily, options = {}) {
  const width = box.clientWidth;
  if (width === 0 || daily.length === 0) return false;
  const model = scoreChartModel(daily, movingAverage(daily, 7), { width, height: 200, ...options });
  renderScoreChart(svg, model);
  return true;
}

/** 一块"标题 + 图例 + 曲线"的组件，返回 { block, box, svg } */
export function makeChartBlock(title, pointLabel) {
  const block = make('div', 'chart-block');
  const head = make('div', 'chart-head');
  const legend = make('p', 'chart-legend');
  legend.append(make('span', 'legend-dot'), pointLabel, make('span', 'legend-line'), '7 日均线');
  head.append(make('h2', '', title), legend);
  const box = make('div', 'chart-box');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  box.append(svg);
  block.append(head, box);
  return { block, box, svg };
}

// ---------- 界面偏好（选了哪个模式之类），和成绩分开存 ----------

const PREFS_KEY = 'qt_trainer:prefs';

export function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) ?? {};
  } catch {
    return {};
  }
}

export function savePrefs(patch) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    // 无痕模式下写不进去，就不记了
  }
}

/** 分段选择器（几个按钮里选一个）：点击时调用 onChange(value) */
export function bindSegmented(container, onChange) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-value]'); // closest：从自己往上找第一个匹配的祖先
    if (!button) return;
    setSegmented(container, button.dataset.value); // data-value="x" 在 JS 里是 dataset.value
    onChange(button.dataset.value);
  });
}

export function setSegmented(container, value) {
  for (const b of container.querySelectorAll('button[data-value]')) {
    const on = b.dataset.value === value;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}
