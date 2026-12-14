import assert from "node:assert/strict";
import { test } from "node:test";
import {
  elpaAt,
  elpaCurve,
  equatorialToGalactic,
  galacticAxisAngle,
  galacticToEquatorial,
  parseSexagesimal,
  toJ2000,
  visibility,
  type CoordSystem,
  type Source,
} from "./elpa.ts";

const DEG = Math.PI / 180;

/**
 * 期待値は、いまの便利ツール（仰角と回転角の確認）の計算を、同じ座標変換のライブラリ（pyephem 4.2.1）を使って
 * Python 3 で書き直して求めた値（docs/sources.md の「仰角と回転角」）。points は [LST 時, 仰角 度, 回転角 度]。
 */
const REFERENCE: {
  system: CoordSystem;
  x: string;
  y: string;
  offset: number;
  raDeg: number;
  decDeg: number;
  axisDeg: number;
  points: [number, number, number][];
}[] = [
  { system: "J2000", x: "05:35:14.5", y: "-05:22:30", offset: 0, raDeg: 83.810416667, decDeg: -5.375000000, axisDeg: 0.000000000, points: [[0, 1.829068658, 55.466042467], [3.5, 39.320155364, 72.265313944], [5.5, 48.662182633, 50.268458582], [12, -8.157304588, -62.556536720], [20, -44.870290745, -2.454399466]] },
  { system: "J2000", x: "03:00:00", y: "+60:00:00", offset: 10, raDeg: 45.000000000, decDeg: 60.000000000, axisDeg: 0.000000000, points: [[0, 52.616562200, -7.923722561], [3, 65.944527778, 75.944527778], [6, 52.616562200, 133.156846961], [15.25, 5.994456347, -160.953641490]] },
  { system: "J2000", x: "12:00:00", y: "+35:00:00", offset: 0, raDeg: 180.000000000, decDeg: 35.000000000, axisDeg: 0.000000000, points: [[11, 77.759703130, 158.994658205], [12.5, 83.821052638, 4.777393441], [23, -17.691175327, -30.396532177]] },
  { system: "B1950", x: "05:32:49", y: "-05:25:00", offset: 0, raDeg: 83.818536585, decDeg: -5.385204841, axisDeg: 0.000000000, points: [[5, 47.850258720, 58.508431206], [7, 44.144308984, 20.087260825]] },
  { system: "GAL", x: "0", y: "0", offset: 0, raDeg: 266.404994801, decDeg: -28.936173960, axisDeg: -58.598010924, points: [[17, 24.237127789, -24.249341360], [18.5, 24.284126617, -44.155022645]] },
  { system: "GAL", x: "120:00:00", y: "+2:00:00", offset: -20, raDeg: 5.985773886, decDeg: 64.715115935, axisDeg: -6.118506580, points: [[1, 60.725053378, 49.640859594], [9.75, 15.358140220, 136.780914308]] },
  { system: "GAL", x: "300:30:00", y: "-45:00:00", offset: 5, raDeg: 18.438251545, decDeg: -72.022730516, axisDeg: 172.971326877, points: [[2, -18.272909261, 149.859604554], [14, -53.431382793, 288.735964527]] },
];

function near(actual: number, expected: number, tol: number, what: string): void {
  assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} != ${expected}`);
}

test("いまのツールと同じ J2000 の位置、軸の角、仰角、回転角を出す", () => {
  for (const c of REFERENCE) {
    const src: Source = { name: c.x, system: c.system, x: parseSexagesimal(c.x), y: parseSexagesimal(c.y) };
    const [ra, dec] = toJ2000(src);
    const what = `${c.system} ${c.x} ${c.y}`;
    near(ra / DEG, c.raDeg, 1e-6, `${what} RA`); // 0.004″
    near(dec / DEG, c.decDeg, 1e-6, `${what} Dec`);
    const axis = galacticAxisAngle(src);
    near(axis / DEG, c.axisDeg, 1e-6, `${what} axis`);
    for (const [lst, el, rot] of c.points) {
      const p = elpaAt(lst, ra, dec, c.offset, axis);
      near(p.el, el, 1e-6, `${what} EL at ${lst}`);
      near(p.rot, rot, 1e-6, `${what} rot at ${lst}`);
    }
  }
});

test("60進と10進の数を読む", () => {
  assert.equal(parseSexagesimal("05:30:00"), 5.5);
  assert.equal(parseSexagesimal("-00:30"), -0.5);
  assert.equal(parseSexagesimal(" +12.25 "), 12.25);
  assert.throws(() => parseSexagesimal("05:60:00"), RangeError);
  assert.throws(() => parseSexagesimal("5h30m"), RangeError);
  assert.throws(() => parseSexagesimal(""), RangeError);
});

test("銀河座標と赤道座標の変換は往復で元に戻る", () => {
  for (const [l, b] of [[0, 0], [45, 30], [200, -60], [359, 89]]) {
    const [ra, dec] = galacticToEquatorial(l! * DEG, b! * DEG);
    const [l2, b2] = equatorialToGalactic(ra, dec);
    near(l2 / DEG, l!, 1e-9, "l");
    near(b2 / DEG, b!, 1e-9, "b");
  }
});

test("曲線は1分ごとの 1441 点で、24 時は 0 時と同じ値", () => {
  const curve = elpaCurve({ name: "a", system: "J2000", x: 5, y: 10 }, 0);
  assert.equal(curve.length, 24 * 60 + 1);
  assert.equal(curve.at(-1)!.lst, 24);
  assert.equal(curve.at(-1)!.el, curve[0]!.el);
});

test("範囲の外の座標は RangeError で止める", () => {
  assert.throws(() => elpaCurve({ name: "a", system: "J2000", x: 24, y: 0 }, 0), RangeError);
  assert.throws(() => elpaCurve({ name: "a", system: "GAL", x: 10, y: 91 }, 0), RangeError);
});

test("南中の時刻、最も高い仰角、下限より上にある時間", () => {
  const v = visibility({ name: "a", system: "J2000", x: 3, y: 80 }, 12);
  near(v.transitLst, 3, 1e-12, "transit");
  near(v.maxEl, 90 - (80 - (35 + 56 / 60 + 40.3 / 3600)), 1e-9, "max EL");
  assert.equal(v.hoursAbove, 24); // 最も低いときも仰角 25.9°
});
