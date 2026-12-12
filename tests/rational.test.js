// 有理数运算的测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gcd, rat, add, sub, mul, div, equals, toNumber, isTerminating, toDecimalString, format, parseRational,
} from '../js/rational.js';

test('gcd', () => {
  assert.equal(gcd(12, 18), 6);
  assert.equal(gcd(-12, 18), 6);
  assert.equal(gcd(7, 0), 7);
  assert.equal(gcd(0, 0), 0);
});

test('rat：自动约分，分母恒为正，0 统一成 0/1', () => {
  assert.deepEqual(rat(6, 8), { n: 3, d: 4 });
  assert.deepEqual(rat(6, -8), { n: -3, d: 4 });
  assert.deepEqual(rat(-6, -8), { n: 3, d: 4 });
  assert.deepEqual(rat(0, -5), { n: 0, d: 1 });
  assert.ok(Object.is(rat(0, -5).n, 0)); // 不是 -0
  assert.deepEqual(rat(5), { n: 5, d: 1 });
  assert.throws(() => rat(1, 0));
  assert.throws(() => rat(0.5, 1));
});

test('四则运算是精确的（没有 0.1 + 0.2 的问题）', () => {
  assert.deepEqual(add(rat(1, 10), rat(2, 10)), rat(3, 10));
  assert.deepEqual(add(rat(1, 2), rat(1, 3)), rat(5, 6));
  assert.deepEqual(sub(rat(1, 4), rat(3, 4)), rat(-1, 2));
  assert.deepEqual(mul(rat(2, 3), rat(9, 4)), rat(3, 2));
  assert.deepEqual(div(rat(3, 4), rat(3, 8)), rat(2));
  assert.equal(toNumber(rat(3, 8)), 0.375);
  assert.ok(equals(rat(2, 4), rat(1, 2)));
});

test('有限小数的判断与精确转换', () => {
  assert.equal(isTerminating(rat(1, 8)), true);
  assert.equal(isTerminating(rat(7, 20)), true);
  assert.equal(isTerminating(rat(1, 3)), false);
  assert.equal(isTerminating(rat(1, 6)), false);
  assert.equal(toDecimalString(rat(5, 8)), '0.625');
  assert.equal(toDecimalString(rat(-5, 8)), '-0.625');
  assert.equal(toDecimalString(rat(21, 1000)), '0.021');
  assert.equal(toDecimalString(rat(1234, 10)), '123.4');
  assert.equal(toDecimalString(rat(42)), '42');
  assert.throws(() => toDecimalString(rat(1, 3)));
});

test('format：整数、小数、分数', () => {
  assert.equal(format(rat(12)), '12');
  assert.equal(format(rat(3, 4)), '0.75');
  assert.equal(format(rat(3, 4), 'fraction'), '3/4');
  assert.equal(format(rat(2, 3)), '2/3');      // 不能写成有限小数就写分数
  assert.equal(format(rat(6, 3), 'fraction'), '2');
});

test('parseRational：各种合法写法', () => {
  assert.deepEqual(parseRational('12'), rat(12));
  assert.deepEqual(parseRational(' -3 '), rat(-3));
  assert.deepEqual(parseRational('0.75'), rat(3, 4));
  assert.deepEqual(parseRational('.5'), rat(1, 2));
  assert.deepEqual(parseRational('3/4'), rat(3, 4));
  assert.deepEqual(parseRational('6/8'), rat(3, 4));
  assert.deepEqual(parseRational('-1/2'), rat(-1, 2));
  assert.deepEqual(parseRational('2.50'), rat(5, 2));
});

test('parseRational：不完整或不合法时返回 null', () => {
  // '7.' 是打 '7.5' 打到一半的样子，也当作不完整
  for (const s of ['', '-', '.', '7.', '3/', '/4', '3/0', 'abc', '1.2.3', '1/2/3', '1e3', '--1']) {
    assert.equal(parseRational(s), null, `输入：${JSON.stringify(s)}`);
  }
});

test('parseRational 与 format 互逆', () => {
  for (const [n, d] of [[3, 4], [-7, 8], [5, 6], [123, 10], [0, 1], [41, 1]]) {
    const x = rat(n, d);
    assert.deepEqual(parseRational(format(x)), x);
    assert.deepEqual(parseRational(format(x, 'fraction')), x);
  }
});
