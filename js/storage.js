// 成绩存档（纯逻辑 + 一个可替换的"存储"）。
//
// localStorage 是浏览器给每个网站的一小块本地存储：只能存字符串，
// 用 getItem(键) 读、setItem(键, 值) 写，关掉浏览器也不会丢。
// 所以存档的做法是：整份数据 → JSON.stringify 变成字符串 → 存在一个键下面。
//
// Node 里没有浏览器的 localStorage，所以每个函数都多一个参数 store，
// 测试时传一个假的进来（和 rng、now 是同一个思路）。
//
// 数据的形状（导出 / 导入的 JSON 也是这个）：
//   {
//     version: 1,
//     arith: [心算每局的记录],
//     quiz:  { attempts: [概率题每次作答] },
//     mm:    [做市游戏每局的记录],
//   }

export const STORAGE_KEY = 'qt_trainer';
export const DATA_VERSION = 1;

export function emptyData() {
  return { version: DATA_VERSION, arith: [], quiz: { attempts: [] }, mm: [] };
}

// 存档读坏了时，原文留一份在这个键下面，不直接丢掉
const CORRUPT_BACKUP_KEY = `${STORAGE_KEY}:corrupt`;

const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isTime = (x) => Number.isFinite(x) && x > 0;

/**
 * 把读到的（或导入的）对象整理成标准形状：缺的部分补上，格式不对的条目丢掉，
 * 不认识的键原样保留。不是对象时返回 null。
 */
export function normalizeData(parsed) {
  if (!isPlainObject(parsed)) return null;
  // 先铺一层默认值，再用读到的内容覆盖
  const data = { ...emptyData(), ...parsed };
  data.arith = Array.isArray(data.arith)
    ? data.arith.filter((r) => isPlainObject(r) && isTime(r.startedAt) && Number.isFinite(r.score))
    : [];
  const quiz = isPlainObject(data.quiz) ? data.quiz : {};
  data.quiz = {
    ...quiz,
    attempts: Array.isArray(quiz.attempts)
      ? quiz.attempts.filter((a) => isPlainObject(a) && typeof a.id === 'string' && isTime(a.at) && typeof a.correct === 'boolean')
      : [],
  };
  data.mm = Array.isArray(data.mm)
    ? data.mm.filter((r) => isPlainObject(r) && isTime(r.startedAt) && isPlainObject(r.pnl))
    : [];
  return data;
}

/**
 * 读出全部存档。没有存档、或者存档坏了，都返回一份空的，不会抛错。
 * @param store 有 getItem / setItem 的对象，默认是浏览器的 localStorage
 */
export function loadData(store = globalThis.localStorage) {
  const raw = store.getItem(STORAGE_KEY);
  if (raw === null) return emptyData(); // 这个键从没写过时，getItem 返回 null

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 不是合法的 JSON，下面按"坏了"处理
  }
  const data = normalizeData(parsed);
  if (data === null) {
    store.setItem(CORRUPT_BACKUP_KEY, raw);
    return emptyData();
  }
  return data;
}

/** 把全部存档写回去 */
export function saveData(data, store = globalThis.localStorage) {
  store.setItem(STORAGE_KEY, JSON.stringify(data));
}

// 读出来、改一下、写回去
function update(change, store) {
  const data = loadData(store);
  change(data);
  saveData(data, store);
  return data;
}

/** 追加一局心算记录，返回写入后的全部存档 */
export function addArithRecord(record, store = globalThis.localStorage) {
  return update((data) => data.arith.push(record), store);
}

/** 全部心算记录，按写入顺序（也就是时间顺序） */
export function listArithRecords(store = globalThis.localStorage) {
  return loadData(store).arith;
}

/** 追加一次概率题作答 */
export function addQuizAttempt(attempt, store = globalThis.localStorage) {
  return update((data) => data.quiz.attempts.push(attempt), store);
}

/** 追加一局做市游戏记录 */
export function addMMRecord(record, store = globalThis.localStorage) {
  return update((data) => data.mm.push(record), store);
}

// ---------- 导出 / 导入 ----------

/** 导出用的 JSON 文本（缩进 2 格，方便人看） */
export function exportText(data) {
  return JSON.stringify(data, null, 2);
}

/** 导出文件名：qt_trainer_2026-12-11.json */
export function exportFileName(now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `qt_trainer_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

/**
 * 解析导入的文件内容。
 * @returns {{ ok: true, data } | { ok: false, error }}
 */
export function parseImport(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: '文件不是合法的 JSON' };
  }
  if (!isPlainObject(parsed) || !('arith' in parsed || 'quiz' in parsed || 'mm' in parsed)) {
    return { ok: false, error: '文件里没有 qt_trainer 的成绩数据' };
  }
  if (Number.isFinite(parsed.version) && parsed.version > DATA_VERSION) {
    return { ok: false, error: `文件来自更新的版本（v${parsed.version}），请先更新网页` };
  }
  return { ok: true, data: normalizeData(parsed) };
}

/**
 * 把导入的数据合并进现有数据：已经有的记录（同一时刻开始的同一种记录）不重复添加。
 * 合并而不是覆盖，这样在两台电脑上各练了一些，导来导去都不会丢。
 * @returns {{ data, added: { arith, quiz, mm } }} added 是每类新增了几条
 */
export function mergeData(current, incoming) {
  const merge = (a, b, keyOf, timeOf) => {
    const seen = new Set(a.map(keyOf));
    const fresh = b.filter((x) => !seen.has(keyOf(x)) && seen.add(keyOf(x)));
    return { list: [...a, ...fresh].sort((x, y) => timeOf(x) - timeOf(y)), added: fresh.length };
  };
  const arith = merge(current.arith, incoming.arith, (r) => `${r.mode}|${r.startedAt}`, (r) => r.startedAt);
  const quiz = merge(current.quiz.attempts, incoming.quiz.attempts, (a) => `${a.id}|${a.at}`, (a) => a.at);
  const mm = merge(current.mm, incoming.mm, (r) => String(r.startedAt), (r) => r.startedAt);
  return {
    data: { ...incoming, ...current, arith: arith.list, quiz: { ...current.quiz, attempts: quiz.list }, mm: mm.list },
    added: { arith: arith.added, quiz: quiz.added, mm: mm.added },
  };
}
