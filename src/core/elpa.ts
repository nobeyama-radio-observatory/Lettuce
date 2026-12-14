/**
 * 仰角と回転角（LST に対する変化）。
 *
 * いまの便利ツール（仰角と回転角の確認）と同じ結果を出すように作る。式とその作りは docs/sources.md の
 * 「仰角と回転角」にある。いまのツールに合わせて、天体の位置は J2000 の赤経赤緯のまま LST と比べる
 * （観測の日への歳差を入れない）。
 */

const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;

/** 45m 鏡の緯度 [rad]（35°56′40.3″）。LST を横軸にするので、経度と標高は使わない */
export const SITE_LATITUDE = (35 + 56 / 60 + 40.3 / 3600) * DEG;

/** 座標系。J2000 と B1950 は赤経赤緯、GAL は銀経銀緯 */
export type CoordSystem = "J2000" | "B1950" | "GAL";

export interface Source {
  name: string;
  system: CoordSystem;
  /** 赤経 [時] または銀経 [度] */
  x: number;
  /** 赤緯または銀緯 [度] */
  y: number;
}

/**
 * 60進の数（"05:35:14.5"、"-05:22:30"）か10進の数（"83.5"）を読む。単位は書いたままの単位（時または度）。
 * 誤りは RangeError で止める。
 */
export function parseSexagesimal(text: string): number {
  const s = text.trim();
  const m = /^([+-]?)(\d+(?:\.\d*)?)(?::(\d+(?:\.\d*)?))?(?::(\d+(?:\.\d*)?))?$/.exec(s);
  if (!m) throw new RangeError(`cannot read "${text}" as a number or hh:mm:ss / dd:mm:ss`);
  const [, sign, a, b, c] = m;
  if ((b !== undefined && Number(b) >= 60) || (c !== undefined && Number(c) >= 60)) {
    throw new RangeError(`minutes and seconds must be less than 60: "${text}"`);
  }
  const v = Number(a) + Number(b ?? 0) / 60 + Number(c ?? 0) / 3600;
  return sign === "-" ? -v : v;
}

/** 天体の値の範囲を確かめる。誤りは RangeError で止める */
export function checkSource(src: Source): void {
  if (src.system === "GAL") {
    if (!(src.x >= 0 && src.x < 360)) throw new RangeError(`${src.name}: galactic longitude must be 0-360°`);
    if (!(src.y >= -90 && src.y <= 90)) throw new RangeError(`${src.name}: galactic latitude must be -90 to 90°`);
  } else {
    if (!(src.x >= 0 && src.x < 24)) throw new RangeError(`${src.name}: right ascension must be 0-24 h`);
    if (!(src.y >= -90 && src.y <= 90)) throw new RangeError(`${src.name}: declination must be -90 to 90°`);
  }
}

// ---- 座標の変換 ----

/** IAU 1976 の歳差（Lieske 1977）。jd1 の平均の赤道座標を jd2 の平均の赤道座標にする */
function precess(ra: number, dec: number, jd1: number, jd2: number): [number, number] {
  const T = (jd1 - 2451545.0) / 36525;
  const t = (jd2 - jd1) / 36525;
  const k = 2306.2181 + 1.39656 * T - 0.000139 * T * T;
  const zeta = (k * t + (0.30188 - 0.000344 * T) * t * t + 0.017998 * t ** 3) * ARCSEC;
  const z = (k * t + (1.09468 + 0.000066 * T) * t * t + 0.018203 * t ** 3) * ARCSEC;
  const theta =
    ((2004.3109 - 0.8533 * T - 0.000217 * T * T) * t - (0.42665 + 0.000217 * T) * t * t - 0.041833 * t ** 3) *
    ARCSEC;
  const A = Math.cos(dec) * Math.sin(ra + zeta);
  const B = Math.cos(theta) * Math.cos(dec) * Math.cos(ra + zeta) - Math.sin(theta) * Math.sin(dec);
  const C = Math.sin(theta) * Math.cos(dec) * Math.cos(ra + zeta) + Math.cos(theta) * Math.sin(dec);
  return [wrap2pi(Math.atan2(A, B) + z), Math.asin(Math.min(1, Math.max(-1, C)))];
}

const JD_B1950 = 2433282.4235;
const JD_J2000 = 2451545.0;

// 銀河座標の北極（J2000）と、銀河面と赤道の昇交点の銀経
const GP_RA = 192.85948 * DEG;
const GP_DEC = 27.12825 * DEG;
const GAL_NODE = 32.93192 * DEG;

/** J2000 の赤経赤緯 [rad] から銀経銀緯 [rad] */
export function equatorialToGalactic(ra: number, dec: number): [number, number] {
  const sb = Math.sin(dec) * Math.sin(GP_DEC) + Math.cos(dec) * Math.cos(GP_DEC) * Math.cos(ra - GP_RA);
  const b = Math.asin(Math.min(1, Math.max(-1, sb)));
  const l = Math.atan2(Math.sin(dec) - sb * Math.sin(GP_DEC), Math.cos(dec) * Math.sin(ra - GP_RA) * Math.cos(GP_DEC));
  return [wrap2pi(l + GAL_NODE), b];
}

/** 銀経銀緯 [rad] から J2000 の赤経赤緯 [rad] */
export function galacticToEquatorial(l: number, b: number): [number, number] {
  const sd = Math.sin(b) * Math.sin(GP_DEC) + Math.cos(b) * Math.cos(GP_DEC) * Math.sin(l - GAL_NODE);
  const dec = Math.asin(Math.min(1, Math.max(-1, sd)));
  const ra = Math.atan2(
    Math.cos(b) * Math.cos(l - GAL_NODE),
    Math.sin(b) * Math.cos(GP_DEC) - Math.cos(b) * Math.sin(GP_DEC) * Math.sin(l - GAL_NODE),
  );
  return [wrap2pi(ra + GP_RA), dec];
}

/** 天体の J2000 の赤経赤緯 [rad] */
export function toJ2000(src: Source): [number, number] {
  switch (src.system) {
    case "J2000":
      return [src.x * 15 * DEG, src.y * DEG];
    case "B1950":
      return precess(src.x * 15 * DEG, src.y * DEG, JD_B1950, JD_J2000);
    case "GAL":
      return galacticToEquatorial(src.x * DEG, src.y * DEG);
  }
}

/**
 * 銀河座標で指定した天体の、赤緯の向きと銀緯の向きのなす角 [rad]。赤道座標の天体は 0。
 * いまのツールと同じく、銀緯の向きに 10″ ずらした点の赤経赤緯の差から求める。
 */
export function galacticAxisAngle(src: Source): number {
  if (src.system !== "GAL") return 0;
  const step = 10 * ARCSEC;
  const [r1, d1] = toJ2000(src);
  const [l1, b1] = equatorialToGalactic(r1, d1);
  const [r2, d2] = galacticToEquatorial(l1, b1 + step);
  // いまのツールは acos の引数を [-1, 1] に収めていない（銀河座標の極の近くで止まる）。ここでは収める
  const angle = Math.acos(Math.min(1, Math.max(-1, (d2 - d1) / step)));
  const dra = wrapPi(r2 - r1);
  return dra * Math.cos(d2) < 0 ? -angle : angle;
}

// ---- 仰角と回転角 ----

export interface ElpaPoint {
  /** LST [時] */
  lst: number;
  /** 仰角 [度] */
  el: number;
  /** 回転角 [度]。[-180, 180] には収めない（いまのツールと同じ） */
  rot: number;
}

/**
 * LST における仰角と回転角。
 *
 * 回転角 = −（パララクティック角）+ 仰角 + 初めの角 + 銀河座標の軸の角（galacticAxisAngle）。
 * いまのツールに合わせ、赤緯が観測所の緯度より北の天体は、パララクティック角から 180° を引く。
 */
export function elpaAt(lstHours: number, ra: number, dec: number, offsetDeg: number, axisAngle: number): ElpaPoint {
  const phi = SITE_LATITUDE;
  const h = wrapPi(lstHours * 15 * DEG - ra);
  const el = Math.asin(Math.sin(dec) * Math.sin(phi) + Math.cos(dec) * Math.cos(phi) * Math.cos(h));
  const q0 = Math.atan2(
    Math.sin(h) * Math.cos(phi),
    Math.cos(dec) * Math.sin(phi) - Math.sin(dec) * Math.cos(phi) * Math.cos(h),
  );
  const q = wrapPi(dec > phi ? q0 - Math.PI : q0);
  return { lst: lstHours, el: el / DEG, rot: (-q + el + offsetDeg * DEG + axisAngle) / DEG };
}

/** LST 0〜24 時を1分ごとに計算する（いまのツールと同じ刻み。終わりは 24 時で、0 時と同じ値） */
export function elpaCurve(src: Source, offsetDeg: number): ElpaPoint[] {
  checkSource(src);
  const [ra, dec] = toJ2000(src);
  const axis = galacticAxisAngle(src);
  const points: ElpaPoint[] = [];
  for (let i = 0; i < 24 * 60; i++) points.push(elpaAt(i / 60, ra, dec, offsetDeg, axis));
  points.push({ ...points[0]!, lst: 24 });
  return points;
}

export interface Visibility {
  /** 南中の LST [時] */
  transitLst: number;
  /** 最も高い仰角 [度] */
  maxEl: number;
  /** 仰角が下限以上の時間 [時] */
  hoursAbove: number;
}

/** 曲線から、南中の時刻、最も高い仰角、仰角が elMinDeg 以上の時間を求める */
export function visibility(src: Source, elMinDeg: number): Visibility {
  const [ra, dec] = toJ2000(src);
  const maxEl = 90 - Math.abs(dec - SITE_LATITUDE) / DEG;
  const curve = elpaCurve(src, 0).slice(0, -1);
  const above = curve.filter((p) => p.el >= elMinDeg).length / 60;
  return { transitLst: wrap2pi(ra) / DEG / 15, maxEl, hoursAbove: above };
}

function wrap2pi(x: number): number {
  const t = x % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

function wrapPi(x: number): number {
  let t = wrap2pi(x);
  if (t > Math.PI) t -= 2 * Math.PI;
  return t;
}
