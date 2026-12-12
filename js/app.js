// 入口：根据地址里 # 后面的部分（hash）决定显示哪个模块。
//   …/qt_trainer/#arith   心算
//   …/qt_trainer/#quiz    概率题
//   …/qt_trainer/#mm      做市
//   …/qt_trainer/#stats   统计
// 用 hash 而不是不同的网页，是因为 GitHub Pages 只能放静态文件；
// 改 hash 不会重新加载页面，浏览器的前进 / 后退也照样能用。

import * as arith from './ui/arith_view.js';
import * as quiz from './ui/quiz_view.js';
import * as mm from './ui/mm_view.js';
import * as stats from './ui/stats_view.js';

const views = { arith, quiz, mm, stats };
let current = null;

for (const view of Object.values(views)) view.init();

function route() {
  const wanted = location.hash.slice(1); // '#quiz' → 'quiz'
  const name = wanted in views ? wanted : 'arith';
  if (name === current) return;

  if (current) views[current].hide?.(); // ?.() ：有这个函数才调用
  for (const key of Object.keys(views)) {
    document.getElementById(`view-${key}`).hidden = key !== name;
  }
  for (const link of document.querySelectorAll('.nav-item')) {
    const on = link.dataset.view === name;
    link.classList.toggle('is-active', on);
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  current = name;
  window.scrollTo(0, 0);
  views[name].show(); // 先显示再让模块画图，隐藏着的元素量不出宽度
}

window.addEventListener('hashchange', route);

// 键盘事件只转发给当前显示的模块
document.addEventListener('keydown', (event) => {
  if (event.isComposing) return; // 正在用输入法打字时不处理
  views[current]?.onKey?.(event);
});

// 窗口大小变了，曲线按新宽度重画（短时间内连续变化只画最后一次）
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => views[current]?.onResize?.(), 120);
});

route();
