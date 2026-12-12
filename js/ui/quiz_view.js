// 概率题库页面。题库从 data/questions.json 读取，作答历史存进 localStorage。

import {
  grade, answerText, scheduleFor, schedules, tagStats, pickSession, validateBank, TAGS,
} from '../quiz.js';
import { addQuizAttempt, loadData } from '../storage.js';
import { dailyScores, dayKey, daysBetween } from '../stats.js';
import { $, make, drawDailyChart, makeChartBlock } from './dom.js';

const SESSION_SIZE = 5;
const DIFFICULTY = { 1: '简单', 2: '中等', 3: '较难' };

let screens, els, chart;
let bank = [];           // 全部题目
let phase = 'home';      // 'home' | 'question' | 'feedback' | 'done'
let session = null;      // { questions, index, results: [{ question, correct, given }] }
let shownAt = 0;         // 当前这题显示出来的时刻

function attempts() {
  try {
    return loadData().quiz.attempts;
  } catch {
    return [];
  }
}

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

// ---------- 首页 ----------

function renderHome() {
  showScreen('home');
  phase = 'home';
  if (bank.length === 0) return;

  const history = attempts();
  const today = dayKey(Date.now());
  const sched = schedules(history);
  const dueCount = Object.values(sched).filter((s) => s.due <= today).length;
  const seen = Object.keys(sched).filter((id) => bank.some((q) => q.id === id)).length;
  const correct = history.filter((a) => a.correct).length;

  els.due.textContent = `${dueCount} 道`;
  els.seen.textContent = `${seen} / ${bank.length}`;
  els.accuracy.textContent = history.length ? `${Math.round((100 * correct) / history.length)}%` : '—';
  els.startNote.textContent = dueCount > 0
    ? `先出到期的 ${Math.min(dueCount, SESSION_SIZE)} 道复习题，不够再补新题。`
    : seen < bank.length ? '今天没有到期的复习题，出新题。' : '全部做过了，今天提前复习。';

  // 各标签正确率：横条 + 数字
  const stats = tagStats(bank, history);
  const totalByTag = Object.fromEntries(TAGS.map((t) => [t, bank.filter((q) => q.tags.includes(t)).length]));
  const weakest = TAGS.filter((t) => stats[t].attempts > 0)
    .sort((a, b) => stats[a].accuracy - stats[b].accuracy)[0];
  els.tags.replaceChildren(...TAGS.map((tag) => {
    const s = stats[tag];
    const row = make('div', 'tag-row');
    if (tag === weakest && s.accuracy < 1) row.classList.add('is-weak');
    const bar = make('span', 'tag-bar');
    const fill = make('span', 'tag-bar-fill');
    fill.style.transform = `scaleX(${s.accuracy ?? 0})`;
    bar.append(fill);
    row.append(
      make('span', 'tag-name', tag),
      bar,
      make('span', 'tag-num', s.accuracy === null ? '—' : `${Math.round(s.accuracy * 100)}%`),
      make('span', 'tag-count', `${s.attempts} 次 · ${totalByTag[tag]} 题`),
    );
    return row;
  }));

  // 每日正确率曲线
  chart.block.hidden = history.length === 0;
  if (history.length > 0) {
    drawDailyChart(chart.box, chart.svg, dailyScores(history, { value: (a) => (a.correct ? 100 : 0), time: (a) => a.at }), {
      describe: (d) => `${d.count} 题 · 正确率 ${Math.round(d.mean)}%`,
    });
  }
}

// ---------- 做题 ----------

function startSession() {
  if (bank.length === 0) return;
  const { questions } = pickSession(bank, attempts(), { n: SESSION_SIZE });
  session = { questions, index: 0, results: [] };
  showScreen('question');
  showQuestion();
}

function showQuestion() {
  const q = session.questions[session.index];
  phase = 'question';
  shownAt = Date.now();

  els.progress.textContent = `第 ${session.index + 1} / ${session.questions.length} 题`;
  const chips = [...q.tags.map((t) => make('span', 'chip', t)), make('span', 'chip chip-muted', DIFFICULTY[q.difficulty])];
  const s = scheduleFor(attempts().filter((a) => a.id === q.id));
  if (s) chips.push(make('span', s.lastCorrect ? 'chip chip-muted' : 'chip chip-warn', s.lastCorrect ? '复习' : '错题复习'));
  els.meta.replaceChildren(...chips);
  els.question.textContent = q.question;

  els.feedback.hidden = true;
  els.inputError.hidden = true;
  const isChoice = q.type === 'choice';
  els.form.hidden = isChoice;
  els.choices.hidden = !isChoice;
  els.input.value = '';
  els.input.disabled = false;
  if (isChoice) {
    els.choices.replaceChildren(...q.choices.map((text, i) => {
      const b = make('button', 'choice choice-wide');
      b.type = 'button';
      b.dataset.index = String(i);
      b.append(make('kbd', '', String(i + 1)), make('span', 'choice-text', text));
      return b;
    }));
  } else {
    els.input.focus();
  }
}

function submit(input) {
  if (phase !== 'question') return;
  const q = session.questions[session.index];
  const result = grade(q, input);
  if (!result.valid) {
    els.inputError.hidden = false;
    els.input.focus();
    return;
  }

  const given = q.type === 'choice' ? q.choices[input] : String(input).trim();
  const attempt = { id: q.id, at: Date.now(), correct: result.correct, given, timeMs: Date.now() - shownAt };
  let saved = true;
  try {
    addQuizAttempt(attempt);
  } catch {
    saved = false;
  }
  session.results.push({ question: q, correct: result.correct, given });
  showFeedback(q, result.correct, given, input, saved);
}

function describeDue(s) {
  if (!s) return '';
  const days = daysBetween(dayKey(Date.now()), s.due);
  const [, m, d] = s.due.split('-').map(Number);
  if (days <= 0) return '今天还会再出这道题。';
  if (days === 1) return `下次复习：明天（${m}月${d}日）。`;
  return `下次复习：${days} 天后（${m}月${d}日）。`;
}

function showFeedback(q, correct, given, input, saved) {
  phase = 'feedback';
  els.inputError.hidden = true;
  els.input.disabled = true;
  if (q.type === 'choice') {
    for (const b of els.choices.children) {
      const i = Number(b.dataset.index);
      b.disabled = true;
      if (i === q.answer) b.classList.add('is-right');
      else if (i === input) b.classList.add('is-wrong');
    }
  }
  els.verdict.textContent = correct ? '答对了' : '答错了';
  els.verdict.className = `verdict ${correct ? 'is-right' : 'is-wrong'}`;
  els.correctAnswer.textContent = answerText(q);
  els.yourAnswer.textContent = correct || q.type === 'choice' ? '' : `你答 ${given}`;
  els.explanation.textContent = q.explanation;
  els.nextDue.textContent = saved
    ? describeDue(scheduleFor(attempts().filter((a) => a.id === q.id)))
    : '这次作答没能保存：浏览器不允许写入本地存储。';
  els.next.innerHTML = session.index + 1 < session.questions.length ? '下一题 <kbd>Enter</kbd>' : '看结果 <kbd>Enter</kbd>';
  els.feedback.hidden = false;
  els.next.focus();
}

function next() {
  if (phase !== 'feedback') return;
  session.index += 1;
  if (session.index < session.questions.length) showQuestion();
  else showDone();
}

function showDone() {
  phase = 'done';
  showScreen('done');
  const right = session.results.filter((r) => r.correct).length;
  els.doneScore.textContent = right;
  els.doneUnit.textContent = `/ ${session.results.length}`;
  els.doneList.replaceChildren(...session.results.map((r) => {
    const li = make('li', r.correct ? 'is-right' : 'is-wrong');
    li.append(
      make('span', 'done-mark', r.correct ? '✓' : '✗'),
      make('span', 'done-text', r.question.question),
      make('span', 'done-answer', r.correct ? answerText(r.question) : `答案 ${answerText(r.question)}`),
    );
    return li;
  }));
}

function quit() {
  // 已经提交的题已经存档了；没做完的不算
  if (session && session.results.length > 0) showDone();
  else renderHome();
}

// ---------- 对外的接口 ----------

export function init() {
  screens = { home: $('#quiz-home'), question: $('#quiz-play'), done: $('#quiz-done') };
  els = {
    due: $('#quiz-due'), seen: $('#quiz-seen'), accuracy: $('#quiz-accuracy'),
    start: $('#quiz-start'), startNote: $('#quiz-start-note'), tags: $('#quiz-tags'),
    progress: $('#quiz-progress'), meta: $('#quiz-meta'), question: $('#quiz-question'),
    form: $('#quiz-form'), input: $('#quiz-input'), choices: $('#quiz-choices'), inputError: $('#quiz-input-error'),
    feedback: $('#quiz-feedback'), verdict: $('#quiz-verdict'), correctAnswer: $('#quiz-correct-answer'),
    yourAnswer: $('#quiz-your-answer'), explanation: $('#quiz-explanation'), nextDue: $('#quiz-next-due'),
    next: $('#quiz-next'), quit: $('#quiz-quit'),
    doneScore: $('#quiz-done-score'), doneUnit: $('#quiz-done-unit'), doneList: $('#quiz-done-list'),
    again: $('#quiz-again'), home: $('#quiz-home-button'),
  };
  chart = makeChartBlock('每日正确率', '当日正确率 %');
  chart.block.hidden = true;
  $('#quiz-chart-slot').append(chart.block);

  els.start.addEventListener('click', startSession);
  els.again.addEventListener('click', startSession);
  els.home.addEventListener('click', renderHome);
  els.quit.addEventListener('click', quit);
  els.next.addEventListener('click', next);
  // 表单的 submit 事件：按 Enter 或点提交按钮都会触发；preventDefault 阻止浏览器刷新页面
  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(els.input.value);
  });
  els.choices.addEventListener('click', (event) => {
    const button = event.target.closest('button.choice');
    if (button && !button.disabled) submit(Number(button.dataset.index));
  });
  els.input.addEventListener('input', () => { els.inputError.hidden = true; });

  // fetch 是浏览器发网络请求的函数，返回一个 Promise（"将来会有结果"的对象）；
  // await 等它有结果。这里用 .then 链式写法，效果一样。
  fetch('data/questions.json')
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((json) => {
      const problems = validateBank(json.questions ?? []);
      if (problems.length > 0) throw new Error(`题库格式有误：${problems[0]}`);
      bank = json.questions;
      els.start.disabled = false;
      if (phase === 'home' && !screens.home.hidden) renderHome();
    })
    .catch((error) => {
      els.startNote.textContent = `题库加载失败（${error.message}）。如果是直接双击打开的 index.html，请改用本地服务器打开。`;
      els.startNote.classList.add('error');
    });
}

export function show() {
  if (phase === 'home') renderHome();
}

export function onResize() {
  if (phase === 'home') renderHome();
}

export function onKey(event) {
  const inInput = event.target === els.input;
  if (event.key === 'Enter') {
    if (phase === 'home' && bank.length > 0) { event.preventDefault(); startSession(); }
    else if (phase === 'feedback') { event.preventDefault(); next(); }
    else if (phase === 'done') { event.preventDefault(); startSession(); }
  } else if (event.key === 'Escape') {
    if (phase === 'question' || phase === 'feedback') quit();
    else if (phase === 'done') renderHome();
  } else if (phase === 'question' && !inInput && /^[1-9]$/.test(event.key)) {
    const q = session.questions[session.index];
    const i = Number(event.key) - 1;
    if (q.type === 'choice' && i < q.choices.length) { event.preventDefault(); submit(i); }
  }
}

