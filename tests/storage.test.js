// 存档的测试。用一个假的 store 代替浏览器的 localStorage。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, emptyData, normalizeData, loadData, saveData, addArithRecord, listArithRecords,
  addQuizAttempt, addMMRecord, exportText, exportFileName, parseImport, mergeData,
} from '../js/storage.js';

// 假的 localStorage：内部用一个 Map，行为和真的一样（只存字符串，没有的键返回 null）
function fakeStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

const record = (score, startedAt = 1_000_000, mode = 'zetamac') => ({
  mode,
  startedAt,
  durationMs: 120_000,
  score,
  questions: [{ op: 'add', text: '2 + 3', answer: 5, timeMs: 1200 }],
});
const quizAttempt = (id, at, correct = true) => ({ id, at, correct, given: '1/2', timeMs: 9000 });
const mmRecord = (startedAt, total = 3) => ({ variant: 'dice', startedAt, elapsedMs: 60_000, pnl: { total } });

test('没有存档时读到一份空的', () => {
  const store = fakeStore();
  assert.deepEqual(loadData(store), { version: 1, arith: [], quiz: { attempts: [] }, mm: [] });
  assert.deepEqual(listArithRecords(store), []);
});

test('存一局再读出来，内容一致', () => {
  const store = fakeStore();
  addArithRecord(record(42), store);
  assert.deepEqual(listArithRecords(store), [record(42)]);
});

test('多局按写入顺序排列', () => {
  const store = fakeStore();
  addArithRecord(record(30, 1), store);
  addArithRecord(record(35, 2), store);
  addArithRecord(record(33, 3), store);
  assert.deepEqual(listArithRecords(store).map((r) => r.score), [30, 35, 33]);
});

test('三个模块的记录都存在同一个键下面的 JSON 字符串里', () => {
  const store = fakeStore();
  addArithRecord(record(42), store);
  addQuizAttempt(quizAttempt('p01', 2_000_000), store);
  addMMRecord(mmRecord(3_000_000), store);
  assert.deepEqual([...store.map.keys()], [STORAGE_KEY]);
  assert.deepEqual(JSON.parse(store.getItem(STORAGE_KEY)), {
    version: 1,
    arith: [record(42)],
    quiz: { attempts: [quizAttempt('p01', 2_000_000)] },
    mm: [mmRecord(3_000_000)],
  });
});

test('saveData 和 loadData 互为逆操作', () => {
  const store = fakeStore();
  const data = { ...emptyData(), arith: [record(10), record(20, 2)], mm: [mmRecord(5)] };
  saveData(data, store);
  assert.deepEqual(loadData(store), data);
});

test('每次读到的是新对象，改它不会影响存档', () => {
  const store = fakeStore();
  addArithRecord(record(42), store);
  const data = loadData(store);
  data.arith.push(record(99));
  data.arith[0].score = -1;
  assert.deepEqual(listArithRecords(store), [record(42)]);
});

test('存档损坏：读到空的，原文留一份备份，之后还能正常存', () => {
  for (const broken of ['{不是 JSON', '[1, 2, 3]', 'null', '"一段字符串"', '42']) {
    const store = fakeStore({ [STORAGE_KEY]: broken });
    assert.deepEqual(loadData(store), emptyData(), `原文：${broken}`);
    assert.equal(store.getItem(`${STORAGE_KEY}:corrupt`), broken);

    addArithRecord(record(7), store);
    assert.deepEqual(listArithRecords(store), [record(7)]);
  }
});

test('normalizeData：各部分格式不对时补成空的，坏条目丢掉', () => {
  assert.deepEqual(normalizeData({ arith: 'oops', quiz: 5, mm: null }), emptyData());
  const data = normalizeData({
    arith: [record(1, 10), { score: 3 }, null, record(2, 20)],
    quiz: { attempts: [quizAttempt('a', 5), { id: 'b' }, quizAttempt('c', 6, false)] },
    mm: [mmRecord(7), { startedAt: 8 }],
  });
  assert.deepEqual(data.arith.map((r) => r.score), [1, 2]);
  assert.deepEqual(data.quiz.attempts.map((a) => a.id), ['a', 'c']);
  assert.deepEqual(data.mm.map((r) => r.startedAt), [7]);
  assert.equal(normalizeData([1, 2]), null);
});

test('不认识的键原样保留（以后加新模块，旧代码不会把它的数据冲掉）', () => {
  const store = fakeStore({
    [STORAGE_KEY]: JSON.stringify({ version: 1, arith: [], future: { x: 1 } }),
  });
  addArithRecord(record(42), store);
  const data = loadData(store);
  assert.deepEqual(data.future, { x: 1 });
  assert.equal(data.arith.length, 1);
});

test('写入失败时把错误抛给调用方（由页面决定怎么提示）', () => {
  const store = fakeStore();
  store.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => addArithRecord(record(42), store), /QuotaExceededError/);
});

// ---------- 导出 / 导入 ----------

test('导出再导入，内容不变', () => {
  const data = {
    ...emptyData(),
    arith: [record(30, 1), record(40, 2, 'optiver')],
    quiz: { attempts: [quizAttempt('p01', 3)] },
    mm: [mmRecord(4)],
  };
  const result = parseImport(exportText(data));
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, data);
});

test('导出文件名带日期', () => {
  assert.equal(exportFileName(new Date(2026, 11, 3, 15).getTime()), 'qt_trainer_2026-12-03.json');
});

test('导入：不是 JSON、不是成绩数据、版本太新时给出错误说明', () => {
  assert.match(parseImport('{坏了').error, /不是合法的 JSON/);
  assert.match(parseImport('[1,2]').error, /没有 qt_trainer/);
  assert.match(parseImport('{"name": "别的文件"}').error, /没有 qt_trainer/);
  assert.match(parseImport('{"version": 9, "arith": []}').error, /更新的版本/);
});

test('合并：新记录加进来，已有的不重复，结果按时间排序', () => {
  const current = {
    ...emptyData(),
    arith: [record(30, 100), record(35, 300)],
    quiz: { attempts: [quizAttempt('p01', 100)] },
    mm: [mmRecord(100)],
  };
  const incoming = {
    ...emptyData(),
    arith: [record(30, 100), record(33, 200), record(50, 200, 'optiver')], // 第一条重复；后两条同一时刻但模式不同
    quiz: { attempts: [quizAttempt('p01', 100), quizAttempt('p02', 100), quizAttempt('p01', 50, false)] },
    mm: [mmRecord(100), mmRecord(50, -2)],
  };
  const { data, added } = mergeData(current, incoming);
  assert.deepEqual(added, { arith: 2, quiz: 2, mm: 1 });
  assert.deepEqual(data.arith.map((r) => [r.startedAt, r.mode]), [[100, 'zetamac'], [200, 'zetamac'], [200, 'optiver'], [300, 'zetamac']]);
  assert.deepEqual(data.quiz.attempts.map((a) => `${a.id}@${a.at}`), ['p01@50', 'p01@100', 'p02@100']);
  assert.deepEqual(data.mm.map((r) => r.startedAt), [50, 100]);
});

test('合并：同一份数据导入两次，第二次什么都不加', () => {
  const current = emptyData();
  const incoming = { ...emptyData(), arith: [record(1, 1)], quiz: { attempts: [quizAttempt('a', 1)] }, mm: [mmRecord(1)] };
  const once = mergeData(current, incoming);
  const twice = mergeData(once.data, incoming);
  assert.deepEqual(twice.added, { arith: 0, quiz: 0, mm: 0 });
  assert.deepEqual(twice.data, once.data);
});

test('合并：导入文件自身有重复条目时也只留一条', () => {
  const incoming = { ...emptyData(), arith: [record(1, 1), record(1, 1)] };
  assert.equal(mergeData(emptyData(), incoming).data.arith.length, 1);
});
