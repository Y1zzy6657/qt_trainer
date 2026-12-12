// 做市游戏页面。

import {
  VARIANTS, startMMGame, currentRound, submitQuote, mmIsOver, mmToRecord, validateQuote,
} from '../mmgame.js';
import { addMMRecord, loadData } from '../storage.js';
import { dailyScores } from '../stats.js';
import {
  $, make, num, signed, drawDailyChart, makeChartBlock, loadPrefs, savePrefs, bindSegmented, setSegmented,
} from './dom.js';

let screens, els, chart;
let phase = 'setup';   // 'setup' | 'quote' | 'review' | 'result'
let game = null;
let variant = 'dice';

const VARIANT_RULE = {
  dice: 'V = D₁ + D₂ + D₃，每颗骰子独立均匀取 1–6。E[V] = 10.5。',
  cards: 'V = 从一副 52 张牌里不放回抽 3 张的点数和（A = 1，J、Q、K = 11、12、13）。E[V] = 21。',
};

function history() {
  try {
    return loadData().mm;
  } catch {
    return [];
  }
}

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

// ---------- 设置页 ----------

// 价宽上限按玩法分别记住：扑克牌的 σ 大约是骰子的两倍，合适的价宽也不一样
function widthFor(v) {
  const saved = loadPrefs()[`mmWidth:${v}`];
  return Number.isFinite(saved) ? saved : VARIANTS[v].defaultWidth;
}

function applyVariant() {
  setSegmented(els.variant, variant);
  els.width.value = widthFor(variant);
  els.ruleV.textContent = VARIANT_RULE[variant];
}

function renderSetup() {
  phase = 'setup';
  showScreen('setup');
  const records = history();
  els.historyLine.hidden = records.length === 0;
  chart.block.hidden = records.length === 0;
  if (records.length === 0) return;

  const avg = (f) => records.reduce((s, r) => s + f(r), 0) / records.length;
  els.historyLine.textContent =
    `已玩 ${records.length} 局 · 平均 PnL ${signed(avg((r) => r.pnl.total))}` +
    ` · 其中噪声 ${signed(avg((r) => r.pnl.noise))}、知情 ${signed(avg((r) => r.pnl.informed))}`;
  drawDailyChart(chart.box, chart.svg, dailyScores(records, { value: (r) => r.pnl.total }), {
    describe: (d) => `${d.count} 局平均 PnL ${num(d.mean)}`,
    zeroLine: true,
  });
}

// 从设置框读参数，不合法返回 null 并显示原因
function readSettings() {
  const w = Number(els.width.value);
  const pi = Number(els.pi.value);
  let problem = null;
  if (!(w > 0 && w <= 12)) problem = '价宽上限要在 0 到 12 之间';
  else if (!(pi >= 0 && pi <= 1)) problem = '噪声概率要在 0 到 1 之间';
  els.settingsError.hidden = problem === null;
  els.settingsError.textContent = problem ?? '';
  return problem ? null : { maxWidth: w, noiseProb: pi };
}

// ---------- 牌面 ----------

// 骰子画成 3×3 的点阵：每个点数亮哪几个格子
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function itemTile(item, revealed) {
  if (!revealed) {
    const t = make('div', `tile-face is-hidden ${game.variant === 'cards' ? 'is-card' : 'is-die'}`);
    t.append(make('span', 'tile-q', '?'));
    return t;
  }
  if (game.variant === 'dice') {
    const t = make('div', 'tile-face is-die');
    t.setAttribute('aria-label', `骰子 ${item.value}`);
    for (let i = 0; i < 9; i++) t.append(make('span', PIPS[item.value].includes(i) ? 'pip on' : 'pip'));
    return t;
  }
  const suit = item.label.slice(-1);
  const t = make('div', `tile-face is-card${suit === '♥' || suit === '♦' ? ' is-red' : ''}`);
  t.append(make('span', 'card-rank', item.label.slice(0, -1)), make('span', 'card-suit', suit), make('span', 'card-value', `= ${item.value}`));
  return t;
}

function renderBoard(container, revealedCount) {
  container.replaceChildren(...game.hidden.map((item, i) => itemTile(item, i < revealedCount)));
}

// ---------- 报价 ----------

function startGame() {
  const settings = readSettings();
  if (!settings) return;
  savePrefs({ mmVariant: variant, [`mmWidth:${variant}`]: settings.maxWidth, mmPi: settings.noiseProb, mmShowFair: els.showFair.checked });
  game = startMMGame({ variant, ...settings });
  showScreen('play');
  els.params.replaceChildren(
    make('span', 'chip', VARIANTS[variant].title),
    make('span', 'chip chip-muted', `w ≤ ${num(game.maxWidth)}`),
    make('span', 'chip chip-muted', `π = ${num(game.noiseProb)}`),
  );
  showQuoteStep();
}

// 两段各自不断行，窄屏时整段换到下一行
function showTheory(info) {
  els.theory.replaceChildren(
    make('span', 'nowrap', `公允价 F = E[V | 已揭开] = ${num(info.fair, 3)}`),
    make('span', 'nowrap', `剩余标准差 σ = ${num(info.std, 3)}`),
  );
}

function showQuoteStep() {
  phase = 'quote';
  const info = currentRound(game);
  els.roundLabel.textContent = `第 ${info.k} / ${game.n} 轮`;
  renderBoard(els.board, info.revealed.length);
  if (els.showFair.checked) showTheory(info);
  else els.theory.textContent = info.revealed.length === 0 ? '还没揭开任何一个，先报出你的价。' : `已揭开 ${info.revealed.length} ${VARIANTS[game.variant].unit}，报出你的价。`;
  els.form.hidden = false;
  els.quoteError.hidden = true;
  els.roundResult.hidden = true;
  els.bid.value = '';
  els.ask.value = '';
  els.bid.disabled = els.ask.disabled = false;
  els.bid.focus();
}

function onQuote() {
  if (phase !== 'quote') return;
  // 允许用全角或中文逗号之类的习惯输入：只认数字
  const bid = els.bid.value.trim() === '' ? NaN : Number(els.bid.value);
  const ask = els.ask.value.trim() === '' ? NaN : Number(els.ask.value);
  const problem = validateQuote(bid, ask, game.maxWidth);
  if (problem) {
    els.quoteError.textContent = problem;
    els.quoteError.hidden = false;
    return;
  }
  els.quoteError.hidden = true;
  const round = submitQuote(game, bid, ask);
  showReview(round);
}

const TRADE_TEXT = {
  'informed:-1': '从你这买走 1 手',
  'informed:1': '卖给你 1 手',
  'noise:-1': '从你这买走 1 手',
  'noise:1': '卖给你 1 手',
};

function showReview(round) {
  phase = 'review';
  els.bid.disabled = els.ask.disabled = true;
  els.form.hidden = true;
  showTheory(round);

  if (round.trades.length === 0) {
    els.trades.replaceChildren(make('li', 'trade trade-none', '没有成交：知情交易者觉得你的价没便宜可占，噪声交易者这轮也没来。'));
  } else {
    els.trades.replaceChildren(...round.trades.map((t) => {
      const li = make('li', `trade trade-${t.who}`);
      li.append(
        make('span', 'trade-who', t.who === 'informed' ? '知情' : '噪声'),
        make('span', 'trade-text', `${TRADE_TEXT[`${t.who}:${t.side}`]} @ ${num(t.price)}`),
        make('span', 'trade-edge', `相对公允价 ${signed(t.side * (t.fair - t.price))}`),
      );
      return li;
    }));
  }

  const center = (round.bid + round.ask) / 2;
  const width = round.ask - round.bid;
  const items = [
    ['你的报价', `[${num(round.bid)}, ${num(round.ask)}]`],
    ['中心离公允价', `${signed(center - round.fair)}`],
    ['价宽 / 剩余 σ', round.std > 1e-9 ? `${num(width)} / ${num(round.std)} = ${num(width / round.std)}` : `${num(width)} / 0（V 已知）`],
    ['这组报价的期望 PnL', signed(round.expected.total)],
    ['最优报价（期望）', `[${num(round.best.bid)}, ${num(round.best.ask)}]（${signed(round.best.expected)}）`],
  ];
  els.review.replaceChildren(...items.flatMap(([k, v]) => [make('dt', '', k), make('dd', '', v)]));
  els.next.innerHTML = mmIsOver(game) ? '结算 <kbd>Enter</kbd>' : '下一轮 <kbd>Enter</kbd>';
  els.roundResult.hidden = false;
  els.next.focus();
}

function next() {
  if (phase !== 'review') return;
  if (mmIsOver(game)) finish();
  else showQuoteStep();
}

// ---------- 结算 ----------

function finish() {
  const record = mmToRecord(game);
  let saved = true;
  try {
    addMMRecord(record);
  } catch {
    saved = false;
  }
  phase = 'result';
  showScreen('result');

  const p = record.pnl;
  const shown = game.hidden.map((h) => (game.variant === 'dice' ? h.value : h.label)).join(' + ');
  els.resultEyebrow.textContent = `结算 · V = ${shown} = ${record.V}${saved ? '' : ' · 这一局没能保存'}`;
  els.total.textContent = signed(p.total);
  els.total.className = `final-score ${p.total > 0 ? 'is-pos' : p.total < 0 ? 'is-neg' : ''}`;
  renderBoard(els.boardFinal, game.n);

  const trades = record.rounds.flatMap((r) => r.trades);
  const nNoise = trades.filter((t) => t.who === 'noise').length;
  const nInformed = trades.length - nNoise;
  els.noise.textContent = signed(p.noise);
  els.noiseSub.textContent = `${nNoise} 笔成交`;
  els.informed.textContent = signed(p.informed);
  els.informedSub.textContent = nInformed === 0 ? '没被抓到' : `${nInformed} 笔成交`;
  els.splitNote.textContent =
    `另一种拆法：成交时相对公允价赚的价差 ${signed(p.spread)}，加上成交后价值变动（markout）${signed(p.markout)}，` +
    `合计 ${signed(p.total)}。噪声交易者那部分 markout 的期望是 0，知情交易者的 markout 永远对你不利。期末持仓 ${signed(p.position, 0)} 手。`;

  els.roundsBody.replaceChildren(...record.rounds.map((r) => {
    const tr = make('tr');
    const tradesText = r.trades.length === 0 ? '—' : r.trades
      .map((t) => `${t.who === 'informed' ? '知情' : '噪声'}${t.side > 0 ? '卖' : '买'} @${num(t.price)}`).join('，');
    const cells = [
      String(r.k), num(r.fair, 3), num(r.std, 3), `[${num(r.bid)}, ${num(r.ask)}]`,
      signed((r.bid + r.ask) / 2 - r.fair), r.std > 1e-9 ? num((r.ask - r.bid) / r.std) : '—',
      tradesText, signed(r.expected), `[${num(r.best.bid)}, ${num(r.best.ask)}] ${signed(r.best.expected)}`,
    ];
    tr.append(...cells.map((c) => make('td', '', c)));
    return tr;
  }));
  game = null;
}

function quit() {
  game = null;
  renderSetup();
}

// ---------- 对外的接口 ----------

export function init() {
  screens = { setup: $('#mm-setup'), play: $('#mm-play'), result: $('#mm-result') };
  els = {
    variant: $('#mm-variant'), ruleV: $('#mm-rule-v'), width: $('#mm-width'), pi: $('#mm-pi'),
    showFair: $('#mm-show-fair'), start: $('#mm-start'), settingsError: $('#mm-settings-error'),
    historyLine: $('#mm-history-line'),
    roundLabel: $('#mm-round-label'), params: $('#mm-params'), board: $('#mm-board'), theory: $('#mm-theory'),
    form: $('#mm-quote-form'), bid: $('#mm-bid'), ask: $('#mm-ask'), quoteError: $('#mm-quote-error'),
    roundResult: $('#mm-round-result'), trades: $('#mm-trades'), review: $('#mm-review'), next: $('#mm-next'),
    quit: $('#mm-quit'),
    resultEyebrow: $('#mm-result-eyebrow'), total: $('#mm-total'), boardFinal: $('#mm-board-final'),
    noise: $('#mm-noise'), noiseSub: $('#mm-noise-sub'), informed: $('#mm-informed'), informedSub: $('#mm-informed-sub'),
    splitNote: $('#mm-split-note'), roundsBody: $('#mm-rounds-body'), again: $('#mm-again'), home: $('#mm-home'),
  };
  chart = makeChartBlock('每日平均 PnL', '当日平均 PnL');
  chart.block.hidden = true;
  $('#mm-chart-slot').append(chart.block);

  const prefs = loadPrefs();
  variant = prefs.mmVariant === 'cards' ? 'cards' : 'dice';
  if (Number.isFinite(prefs.mmPi)) els.pi.value = prefs.mmPi;
  if (typeof prefs.mmShowFair === 'boolean') els.showFair.checked = prefs.mmShowFair;
  applyVariant();

  bindSegmented(els.variant, (value) => { variant = value; savePrefs({ mmVariant: variant }); applyVariant(); });
  els.start.addEventListener('click', startGame);
  els.again.addEventListener('click', startGame);
  els.home.addEventListener('click', renderSetup);
  els.quit.addEventListener('click', quit);
  els.next.addEventListener('click', next);
  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    onQuote();
  });
}

export function show() {
  if (phase === 'setup') renderSetup();
}

export function onResize() {
  if (phase === 'setup') renderSetup();
}

export function onKey(event) {
  if (event.key === 'Enter') {
    if (phase === 'setup') { event.preventDefault(); startGame(); }
    else if (phase === 'review') { event.preventDefault(); next(); }
    else if (phase === 'result') { event.preventDefault(); startGame(); }
  } else if (event.key === 'Escape') {
    if (phase === 'quote' || phase === 'review') quit();
    else if (phase === 'result') renderSetup();
  }
}
