// 心算页面：把 arith.js（模式 A）和 optiver.js（模式 B）接到网页上。
// 这个文件只做三件事：读用户的操作（事件）、调用逻辑、把结果写回页面（DOM）。

import { startGame, submitInput, score, timeLeftMs, isOver, toRecord } from '../arith.js';
import {
  startOptiverGame, answerChoice, typeOptiverInput, submitOptiverInput, optiverScore,
  optiverTimeLeftMs, optiverIsOver, optiverToRecord, CATEGORIES, CATEGORY_LABELS,
} from '../optiver.js';
import { addArithRecord, listArithRecords } from '../storage.js';
import {
  OPS, timeSummary, statsByOp, slowestOp, slowestQuestions, allQuestions, bestScore, dailyScores,
} from '../stats.js';
import {
  $, make, replayAnimation, formatSeconds, drawDailyChart, loadPrefs, savePrefs, bindSegmented, setSegmented,
} from './dom.js';

// 两种模式的"题型"标签：模式 A 按运算，模式 B 按数的类型
const OP_LABELS = {
  add: { symbol: '+', name: '加法' },
  sub: { symbol: '−', name: '减法' },
  mul: { symbol: '×', name: '乘法' },
  div: { symbol: '÷', name: '除法' },
  int: { symbol: '#', name: CATEGORY_LABELS.int },
  dec: { symbol: '.', name: CATEGORY_LABELS.dec },
  frac: { symbol: '⁄', name: CATEGORY_LABELS.frac },
  pct: { symbol: '%', name: CATEGORY_LABELS.pct },
};

// 把两种模式包装成同一套接口，下面的页面代码就不用到处写 if (mode === ...)
const ENGINES = {
  zetamac: {
    ops: OPS,
    start: () => startGame(),
    timeLeft: (g) => timeLeftMs(g),
    over: (g) => isOver(g),
    score: (g) => score(g),
    record: (g) => toRecord(g),
  },
  optiver: {
    ops: CATEGORIES,
    start: (variant) => startOptiverGame({ variant }),
    timeLeft: (g) => optiverTimeLeftMs(g),
    over: (g) => optiverIsOver(g),
    score: (g) => optiverScore(g),
    record: (g) => optiverToRecord(g),
  },
};

// 历史记录按"模式 + 题型"分开比较：四选一和填空难度不同，不放在一条曲线上
const historyKey = (mode, variant) => (mode === 'optiver' ? `optiver:${variant}` : 'zetamac');
const recordKey = (r) => historyKey(r.mode, r.variant ?? 'choice');

let screens, els;

// ---------- 页面自己的状态 ----------
let phase = 'start';   // 现在显示哪个屏幕：'start' | 'play' | 'result'
let mode = 'zetamac';  // 'zetamac'（模式 A）| 'optiver'（模式 B）
let variant = 'choice'; // 模式 B 的题型：'choice' | 'input'
let game = null;       // 逻辑层的游戏状态；不在答题时是 null
let timerId = null;    // setInterval 返回的编号，停表时要用
let resultShownAt = 0; // 结果屏是什么时候出现的
let locked = false;    // 模式 B 选择题答完后的一小段动画时间里不接受新的点击

// 刚到时的一小段时间内不响应 Enter，免得手还在键盘上就把结果跳过去了
const RESULT_ENTER_GUARD_MS = 800;

function loadHistory(key) {
  try {
    return listArithRecords().filter((r) => recordKey(r) === key);
  } catch {
    return []; // 浏览器禁用了本地存储时当作没有
  }
}

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  phase = name;
}

// ---------- 开始屏 ----------

function applyMode() {
  const isB = mode === 'optiver';
  setSegmented(els.mode, mode);
  setSegmented(els.variant, variant);
  els.variant.hidden = !isB;
  els.rulesA.hidden = isB;
  els.rulesB.hidden = !isB;
  els.title.innerHTML = isB ? '80 题 8 分钟，<br>小数、分数、百分数。' : '120 秒，<br>能答对几道？';
  els.note.textContent = !isB
    ? '答对自动跳到下一题，不用按回车。'
    : variant === 'choice'
      ? '点选项或按数字键 1–4 作答，选了就算，直接下一题。'
      : '填空：0.75 和 3/4 都算对，打对自动跳题；不会就按 Enter 跳过（算错）。';
  els.hintLabel.hidden = isB;
  renderHome();
}

// 首页下半部分：一行历史概况 + 成绩曲线。没有存档时两样都不显示。
// 必须在首页已经显示出来之后调用：隐藏着的元素宽度是 0，量不出图该画多宽。
function renderHome() {
  const key = historyKey(mode, variant);
  const records = loadHistory(key);
  const has = records.length > 0;
  els.historyLine.hidden = !has;
  els.chartBlock.hidden = !has;
  if (!has) return;

  const last = records[records.length - 1];
  els.historyLine.textContent =
    `已练 ${records.length} 局 · 最高 ${bestScore(records)} 分 · 上一局 ${last.score} 分`;
  els.chartTitle.textContent = mode === 'optiver'
    ? `成绩曲线 · 模式 B（${variant === 'choice' ? '四选一' : '填空'}）`
    : '成绩曲线 · 模式 A';
  drawDailyChart(els.chartBox, els.chart, dailyScores(records));
}

// ---------- 答题屏 ----------

function renderQuestion() {
  const q = game.current;
  els.question.textContent = q.text;
  els.answer.value = '';
  els.answer.classList.remove('is-wrong');

  const isChoice = mode === 'optiver' && variant === 'choice';
  els.answer.hidden = isChoice;
  els.answerBlank.hidden = !isChoice;
  els.choices.hidden = !isChoice;
  if (isChoice) {
    const buttons = q.choices.map((text, i) => {
      const b = make('button', 'choice');
      b.type = 'button';
      b.dataset.index = String(i);
      b.append(make('kbd', '', String(i + 1)), make('span', 'choice-text', text));
      return b;
    });
    els.choices.replaceChildren(...buttons);
  }
  if (mode === 'optiver') els.progress.textContent = `${game.answered.length + 1} / ${game.total}`;
}

function renderClock() {
  const engine = ENGINES[mode];
  const left = engine.timeLeft(game);
  els.timeLeft.textContent = Math.ceil(left / 1000);
  // 进度条靠横向缩放来变短：scaleX(1) 是满的，scaleX(0) 是空的
  els.timebarFill.style.transform = `scaleX(${left / game.durationMs})`;
  screens.play.classList.toggle('is-low', left <= 10_000);
}

function beginRound() {
  game = ENGINES[mode].start(variant);
  showScreen('play');
  els.score.textContent = '0';
  els.progressItem.hidden = mode !== 'optiver';
  els.playHint.textContent = mode === 'optiver' && variant === 'input' ? 'Enter 提交 / 跳过 · ' : '';
  renderQuestion();
  renderClock();
  if (!els.answer.hidden) els.answer.focus(); // 把光标放进输入框，可以直接打字
  timerId = setInterval(tick, 100);          // 每 100 毫秒刷新一次倒计时
}

function tick() {
  if (ENGINES[mode].over(game)) endRound();
  else renderClock();
}

function stopTimer() {
  clearInterval(timerId);
  timerId = null;
}

// 答完一题之后（模式 B）：更新分数、闪一下对错、换题或结束
function afterAnswer(status) {
  els.score.textContent = ENGINES[mode].score(game);
  if (status === 'correct') replayAnimation(els.score, 'bump');
  replayAnimation(els.questionRow, status === 'correct' ? 'flash-correct' : 'flash-wrong');
  if (ENGINES[mode].over(game)) {
    endRound();
  } else {
    renderQuestion();
    replayAnimation(els.question, 'swap');
  }
}

function onChoose(index) {
  if (phase !== 'play' || locked || mode !== 'optiver' || variant !== 'choice') return;
  const status = answerChoice(game, index);
  if (status === 'over') return endRound();
  if (status === 'correct') return afterAnswer('correct');

  // 选错：选错的标红、正确的标绿，停 0.25 秒让你看一眼再换题
  locked = true;
  const last = game.answered[game.answered.length - 1];
  for (const b of els.choices.children) {
    if (Number(b.dataset.index) === index) b.classList.add('is-wrong');
    if (b.querySelector('.choice-text').textContent === last.answer) b.classList.add('is-right');
  }
  setTimeout(() => {
    locked = false;
    if (phase === 'play') afterAnswer('wrong'); // 这 0.25 秒里时间可能已经到了
  }, 250);
}

// 毫秒 → '7 分 32 秒'
function minSec(ms) {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`;
}

function endRound() {
  stopTimer();
  const record = ENGINES[mode].record(game);
  game = null;
  locked = false;

  // 先读出之前的记录（用来比较），再把这一局存进去。
  // 存档可能失败（比如无痕模式禁用了本地存储），失败了也要照常显示结果。
  const previous = loadHistory(recordKey(record));
  let saved = true;
  try {
    addArithRecord(record);
  } catch {
    saved = false;
  }

  renderResult(record, previous, saved);
  showScreen('result');
  resultShownAt = Date.now();
}

function quitRound() {
  stopTimer();
  game = null;
  locked = false;
  goHome(); // 放弃的局不存档
}

function goHome() {
  showScreen('start'); // 先显示，再画图（见 renderHome 上面的说明）
  renderHome();
}

// ---------- 结果屏 ----------

// record：刚打完的这一局；previous：之前的同类局（不含这一局）；saved：这一局存上了没有
function renderResult(record, previous, saved) {
  const isB = record.mode === 'optiver';
  const previousBest = bestScore(previous); // 之前一局都没有时是 null
  const best = Math.max(record.score, previousBest ?? 0); // a ?? b：a 是 null 时用 b

  els.finalScore.textContent = record.score;
  els.finalUnit.textContent = isB ? `/ ${record.answeredCount} 对` : '分';
  els.newBest.hidden = !(previousBest !== null && record.score > previousBest);
  const ended = isB && record.answeredCount >= 80 ? '做完了' : '时间到';
  if (saved) {
    els.resultEyebrow.textContent = `${ended} · 第 ${previous.length + 1} 局`;
    els.saveNote.textContent = isB
      ? `用时 ${minSec(record.elapsedMs)} · 正确率 ${record.answeredCount ? Math.round((100 * record.score) / record.answeredCount) : 0}% · 历史最高 ${best} 分`
      : `已保存在这个浏览器里 · 历史最高 ${best} 分`;
  } else {
    els.resultEyebrow.textContent = ended;
    els.saveNote.textContent = '这一局没能保存：浏览器不允许写入本地存储（比如在无痕模式下）。';
  }

  const summary = timeSummary(record.questions);
  els.statAvg.textContent = formatSeconds(summary.meanMs);
  els.statFast.textContent = formatSeconds(summary.minMs);
  els.statSlow.textContent = formatSeconds(summary.maxMs);

  // 一题都没答：没有可统计的，把下面几块藏起来
  els.detailBlock.hidden = summary.count === 0;
  if (summary.count === 0) return;

  const ops = ENGINES[record.mode].ops;
  renderOpStats(record.questions, allQuestions(previous), ops, isB);

  const wrong = record.questions.filter((q) => q.correct === false);
  els.wrongBlock.hidden = wrong.length === 0;
  els.wrongList.replaceChildren(...wrong.slice(0, 8).map((q) => {
    const li = make('li');
    li.append(
      make('span', '', `${q.text} = ${q.answer}`),
      make('span', 'time', q.given === '' ? '跳过' : `你答 ${q.given}`),
    );
    return li;
  }));

  const items = slowestQuestions(record.questions, 3).map((q) => {
    const li = make('li');
    li.append(make('span', '', `${q.text} = ${q.answer}`), make('span', 'time', formatSeconds(q.timeMs)));
    return li;
  });
  els.slowestList.replaceChildren(...items); // 清空列表，换成新的这几项
}

// "按题型"那张表。questions：这一局；historyQuestions：之前各局合起来
function renderOpStats(questions, historyQuestions, ops, isB) {
  const current = statsByOp(questions, ops);
  const history = statsByOp(historyQuestions, ops);
  const slowest = slowestOp(current);
  const opsWithData = ops.filter((op) => current[op].count > 0).length;
  const longestMean = Math.max(...ops.map((op) => current[op].meanMs ?? 0));

  const head = make('div', 'op-row op-head');
  head.append(
    make('span'), make('span'), make('span', 'op-bar-head'),
    make('span', 'op-num', isB ? '答对' : '题数'), make('span', 'op-num', '本局'), make('span', 'op-num', '历史'),
  );

  const rows = ops.map((op) => {
    const stat = current[op];
    const row = make('div', 'op-row');
    const name = make('span', 'op-name', OP_LABELS[op].name);

    if (stat.count === 0) row.classList.add('is-empty');
    // 只有一种题型有数据时，说它"最慢"没有意义
    if (op === slowest && opsWithData >= 2) {
      row.classList.add('is-slowest');
      name.append(make('span', 'op-tag', '最慢'));
    }

    // 横条长度 = 这种题型的平均用时 ÷ 各题型里最长的平均用时
    const bar = make('span', 'op-bar');
    const fill = make('span', 'op-bar-fill');
    fill.style.transform = `scaleX(${stat.count > 0 ? stat.meanMs / longestMean : 0})`;
    bar.append(fill);

    const correct = questions.filter((q) => q.op === op && q.correct !== false).length;
    row.append(
      make('span', 'op-symbol', OP_LABELS[op].symbol),
      name,
      bar,
      make('span', 'op-num op-count', isB ? `${correct}/${stat.count}` : String(stat.count)),
      make('span', 'op-num op-mean', formatSeconds(stat.meanMs)),
      make('span', 'op-num op-history', formatSeconds(history[op].meanMs)),
    );
    return row;
  });

  els.opStats.replaceChildren(head, ...rows);
}

// ---------- 对外的接口（由 js/app.js 调用） ----------

export function init() {
  screens = { start: $('#screen-start'), play: $('#screen-play'), result: $('#screen-result') };
  els = {
    title: $('#arith-title'), mode: $('#arith-mode'), variant: $('#optiver-variant'),
    rulesA: $('#rules-zetamac'), rulesB: $('#rules-optiver'), note: $('#arith-note'),
    startButton: $('#start-button'), hintToggle: $('#hint-toggle'), hintLabel: $('#hint-label'),
    historyLine: $('#history-line'), chartBlock: $('#chart-block'), chartTitle: $('#chart-title'),
    chartBox: $('#chart-box'), chart: $('#score-chart'),
    timeLeft: $('#time-left'), timebarFill: $('#timebar-fill'), score: $('#score'),
    progressItem: $('#progress-item'), progress: $('#progress'),
    questionRow: $('#question-row'), question: $('#question'), answer: $('#answer'), answerBlank: $('#answer-blank'),
    choices: $('#choice-grid'), playHint: $('#play-hint'), quitButton: $('#quit-button'),
    resultEyebrow: $('#result-eyebrow'), finalScore: $('#final-score'), finalUnit: $('#final-unit'),
    newBest: $('#new-best'), saveNote: $('#save-note'),
    statAvg: $('#stat-avg'), statFast: $('#stat-fast'), statSlow: $('#stat-slow'),
    detailBlock: $('#detail-block'), opStats: $('#op-stats'),
    wrongBlock: $('#wrong-block'), wrongList: $('#wrong-list'), slowestList: $('#slowest-list'),
    againButton: $('#again-button'), homeButton: $('#home-button'),
  };

  const prefs = loadPrefs();
  mode = prefs.arithMode === 'optiver' ? 'optiver' : 'zetamac';
  variant = prefs.optiverVariant === 'input' ? 'input' : 'choice';
  if (typeof prefs.hint === 'boolean') els.hintToggle.checked = prefs.hint;

  bindSegmented(els.mode, (value) => { mode = value; savePrefs({ arithMode: mode }); applyMode(); });
  bindSegmented(els.variant, (value) => { variant = value; savePrefs({ optiverVariant: variant }); applyMode(); });
  els.hintToggle.addEventListener('change', () => savePrefs({ hint: els.hintToggle.checked }));

  els.startButton.addEventListener('click', beginRound);
  els.againButton.addEventListener('click', beginRound);
  els.quitButton.addEventListener('click', quitRound);
  els.homeButton.addEventListener('click', goHome);

  // 'input' 事件：输入框的内容每变一次就触发一次（打字、删除、粘贴都算）。
  // 每敲一个键就判一次，这就是"答对自动跳题、不用按回车"的做法。
  els.answer.addEventListener('input', () => {
    if (phase !== 'play') return;
    if (mode === 'zetamac') {
      const status = submitInput(game, els.answer.value);
      if (status === 'correct') {
        els.score.textContent = score(game);
        renderQuestion();
        replayAnimation(els.question, 'swap');
        replayAnimation(els.score, 'bump');
      } else if (status === 'over') {
        endRound();
      } else {
        // 'partial' 或 'wrong'：只有打错且开了提示才标红
        els.answer.classList.toggle('is-wrong', status === 'wrong' && els.hintToggle.checked);
      }
    } else {
      const status = typeOptiverInput(game, els.answer.value);
      if (status === 'correct') afterAnswer('correct');
      else if (status === 'over') endRound();
    }
  });

  // 模式 B 填空：Enter 交卷（空着就是跳过）
  els.answer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || phase !== 'play' || mode !== 'optiver') return;
    event.preventDefault();
    const status = submitOptiverInput(game, els.answer.value);
    if (status === 'over') endRound();
    else afterAnswer(status);
  });

  // 选项按钮：用"事件委托"——监听挂在父元素上，点到哪个按钮从 event.target 往上找
  els.choices.addEventListener('click', (event) => {
    const button = event.target.closest('button.choice');
    if (button) onChoose(Number(button.dataset.index));
  });

  // 答题时点到页面别处，光标会离开输入框；点一下答题区就放回去
  screens.play.addEventListener('click', (event) => {
    if (event.target !== els.quitButton && !els.answer.hidden) els.answer.focus();
  });

  applyMode();
}

export function show() {
  if (phase === 'start') renderHome();
}

// 离开这个页面（切到别的模块）时，正在进行的一局作废
export function hide() {
  if (phase === 'play') quitRound();
}

export function onResize() {
  if (phase === 'start') renderHome();
}

// 键盘快捷键（app.js 只在这个页面显示时转发过来）
export function onKey(event) {
  if (event.key === 'Enter' && phase === 'start') {
    event.preventDefault(); // 阻止默认行为：否则焦点在按钮上时，按钮还会再被"点"一次
    beginRound();
  } else if (event.key === 'Enter' && phase === 'result') {
    event.preventDefault();
    if (Date.now() - resultShownAt >= RESULT_ENTER_GUARD_MS) beginRound();
  } else if (event.key === 'Escape' && phase === 'play') {
    quitRound();
  } else if (event.key === 'Escape' && phase === 'result') {
    goHome();
  } else if (phase === 'play' && mode === 'optiver' && variant === 'choice' && /^[1-4]$/.test(event.key)) {
    event.preventDefault();
    onChoose(Number(event.key) - 1);
  }
}
