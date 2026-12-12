// 有理数（分数）运算。纯逻辑。
//
// 为什么不直接用 JS 的小数：JS 的数字是二进制浮点数，0.1 + 0.2 === 0.30000000000000004，
// 判分时会把对的答案判错。所以模式 B 的题目和答案都用"分子 / 分母"两个整数表示，
// 加减乘除都是精确的，最后需要显示时再转成小数或分数。
//
// 一个有理数就是 { n, d }：n 是分子，d 是分母，约分到最简，且 d > 0。

export function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) [a, b] = [b, a % b]; // 辗转相除；[a, b] = [x, y] 是同时赋值
  return a;
}

/** 造一个有理数并约分：rat(6, -8) → { n: -3, d: 4 } */
export function rat(n, d = 1) {
  if (!Number.isInteger(n) || !Number.isInteger(d)) throw new Error(`分子分母必须是整数：${n}/${d}`);
  if (d === 0) throw new Error('分母不能为 0');
  if (d < 0) { n = -n; d = -d; }
  const g = gcd(n, d) || 1;
  // n / g 可能得到 -0，加 0 把它变回 0（-0 + 0 === 0）
  return { n: n / g + 0, d: d / g };
}

export const add = (x, y) => rat(x.n * y.d + y.n * x.d, x.d * y.d);
export const sub = (x, y) => rat(x.n * y.d - y.n * x.d, x.d * y.d);
export const mul = (x, y) => rat(x.n * y.n, x.d * y.d);
export const div = (x, y) => rat(x.n * y.d, x.d * y.n);
export const equals = (x, y) => x.n === y.n && x.d === y.d; // 都是最简形式，直接比
export const toNumber = (x) => x.n / x.d;

/** 分母只含因子 2 和 5 时，能写成有限小数（1/8 = 0.125），否则不能（1/3） */
export function isTerminating(x) {
  let d = x.d;
  while (d % 2 === 0) d /= 2;
  while (d % 5 === 0) d /= 5;
  return d === 1;
}

/** 精确地写成小数：rat(-5, 8) → '-0.625'。不能写成有限小数时抛错。 */
export function toDecimalString(x) {
  if (!isTerminating(x)) throw new Error(`${x.n}/${x.d} 不是有限小数`);
  // 找最小的 k 使 d 整除 10^k，然后把分子放大成"整数 × 10^-k"
  let k = 0;
  while ((10 ** k) % x.d !== 0) k++;
  const scaled = Math.abs(x.n) * (10 ** k / x.d);
  const digits = String(scaled).padStart(k + 1, '0');
  const intPart = digits.slice(0, digits.length - k);
  const fracPart = digits.slice(digits.length - k);
  const sign = x.n < 0 ? '-' : '';
  return k === 0 ? `${sign}${intPart}` : `${sign}${intPart}.${fracPart}`;
}

/** 显示用：整数 → '12'；分数风格 → '3/4'；否则能写成小数就写小数，不能就写分数 */
export function format(x, style = 'auto') {
  if (x.d === 1) return String(x.n);
  if (style === 'fraction' || !isTerminating(x)) return `${x.n}/${x.d}`;
  return toDecimalString(x);
}

/**
 * 把用户输入解析成有理数，接受 '12'、'-3'、'0.75'、'.5'、'3/4'、'-3/4'。
 * 格式不对返回 null（不抛错，因为用户打字打到一半时经常是不完整的）。
 */
export function parseRational(text) {
  const s = String(text).trim().replace(/\s+/g, '');
  // 正则表达式：^ 开头，$ 结尾，-? 可有可无的负号，\d+ 一个或多个数字
  let m = s.match(/^(-?)(\d+)\/(\d+)$/);
  if (m) {
    const d = Number(m[3]);
    if (d === 0) return null;
    return rat((m[1] ? -1 : 1) * Number(m[2]), d);
  }
  m = s.match(/^(-?)(\d*)(?:\.(\d+))?$/);
  if (m && (m[2] !== '' || m[3] !== undefined)) {
    const intPart = m[2] === '' ? 0 : Number(m[2]);
    const frac = m[3] ?? '';
    const scale = 10 ** frac.length;
    const n = intPart * scale + (frac === '' ? 0 : Number(frac));
    return rat((m[1] ? -1 : 1) * n, scale);
  }
  return null;
}
