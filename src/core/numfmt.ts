/**
 * 小数の書き方。観測指示書（nro45-interfaces の observation-script v1）の数は、nobs の書き方とバイト単位で
 * そろえる必要がある。JavaScript の toFixed、toExponential は、ちょうど半分のときに大きいほうへ丸めるので、
 * ここでは倍精度の値を正確な10進に直してから、偶数への丸め（半分なら偶数の側）で書く。
 */

/** 倍精度の値の正確な10進の表し方。|x| = digits × 10^exp10 */
interface ExactDecimal {
  negative: boolean;
  digits: bigint;
  exp10: number;
}

function exactDecimal(x: number): ExactDecimal {
  if (!Number.isFinite(x)) throw new RangeError(`not a finite number: ${x}`);
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const hi = view.getUint32(0);
  const lo = view.getUint32(4);
  const negative = hi >>> 31 === 1;
  const biased = (hi >>> 20) & 0x7ff;
  let mantissa = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let exp2: number;
  if (biased === 0) {
    exp2 = -1074;
  } else {
    mantissa |= 1n << 52n;
    exp2 = biased - 1075;
  }
  if (exp2 >= 0) return { negative, digits: mantissa << BigInt(exp2), exp10: 0 };
  // m / 2^k = m × 5^k / 10^k
  return { negative, digits: mantissa * 5n ** BigInt(-exp2), exp10: exp2 };
}

/** value / 10^shift を整数に丸める（偶数への丸め、または 0 から遠いほうへの丸め） */
function divRound(value: bigint, shift: number, mode: "even" | "away"): bigint {
  if (shift <= 0) return value * 10n ** BigInt(-shift);
  const div = 10n ** BigInt(shift);
  const q = value / div;
  const r2 = (value % div) * 2n;
  if (r2 > div) return q + 1n;
  if (r2 < div) return q;
  return mode === "away" || q % 2n === 1n ? q + 1n : q;
}

/** 小数 d 桁の固定小数点（Python の "{:.df}" と同じ）。負の 0 は "-0.0…" になる */
export function formatFixed(x: number, d: number): string {
  const { negative, digits, exp10 } = exactDecimal(x);
  const n = divRound(digits, -(exp10 + d), "even");
  let s = n.toString().padStart(d + 1, "0");
  if (d > 0) s = `${s.slice(0, -d)}.${s.slice(-d)}`;
  return (negative ? "-" : "") + s;
}

/** 仮数を小数 d 桁にした指数の形（Python の "{:.dE}" と同じ。例：4.300000E+10） */
export function formatSci(x: number, d: number): string {
  const { negative, digits, exp10 } = exactDecimal(x);
  const sign = negative ? "-" : "";
  if (digits === 0n) return `${sign}0.${"0".repeat(d)}E+00`;
  let p = digits.toString().length - 1 + exp10;
  let n = divRound(digits, p - d - exp10, "even");
  if (n.toString().length > d + 1) {
    n /= 10n;
    p += 1;
  }
  const s = n.toString();
  const mant = d > 0 ? `${s[0]}.${s.slice(1)}` : s;
  const e = `${p < 0 ? "-" : "+"}${String(Math.abs(p)).padStart(2, "0")}`;
  return `${sign}${mant}E${e}`;
}

/**
 * 周波数の書き方（FOREST を含まないとき。observation-script v1 の「周波数の書き方」）。
 * 有効数字7桁の指数の形から、仮数の末尾の 0、指数の + と先頭の 0 を削る。0 は "0"。
 * 例：43e9 → "4.3E10"、6e9 → "6.0E9"、43059520000 → "4.305952E10"
 */
export function formatFreq(x: number): string {
  if (x === 0) return "0";
  return formatSci(x, 6)
    .replace("E+", "E")
    .replace(/0+E/, "E")
    .replace(/E0+/, "E")
    .replace(".E", ".0E");
}

/** 整数への丸め。半分なら 0 から遠いほうへ（nobs が 2nd LO を 1 kHz に丸めるときの丸め） */
export function roundHalfAway(x: number, decimals = 0): number {
  const { negative, digits, exp10 } = exactDecimal(x);
  const n = divRound(digits, -(exp10 + decimals), "away");
  const v = decimals >= 0 ? Number(n) / 10 ** decimals : Number(n) * 10 ** -decimals;
  return negative ? -v : v;
}

/** 整数への丸め。半分なら偶数の側へ */
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return r;
}
