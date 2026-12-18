/**
 * 観測指示書（.start、.tune、.dat、.obpt）を作る。nobs の作り直しの中核の試作。
 *
 * 出力の形式は nro45-interfaces の observation-script v1、入力は observation-table v1。nobs 2.230904_public の
 * 出力とバイト単位でそろえることを目標にし、テストケース（test/fixtures/nobs-cases）と突き合わせる。
 *
 * いまの範囲：線スペクトルの SP（1点の位置スイッチ）と OTF。受信機は T70、Z45、H40、H22 と、FOREST（1ビームと4ビーム）。
 * サブアレイと SpW、FOREST とほかの受信機を混ぜること、太陽系の天体は、まだ扱わない。詳しくは docs/obsscript.md。
 */
import { formatFixed, formatFreq, roundHalfAway, roundHalfEven } from "./numfmt.ts";
import { ObsTableError, checkLineTables, type AngleForm, type ObsTable } from "./obstable.ts";

/** ブラウザの中では分からず、呼ぶ側が与える値 */
export interface ScriptOptions {
  /** OBS_USER（観測プロジェクト）。観測者が画面で選ぶ。OBSERVER にも同じ値を入れる（聞き取り 2026-12-15） */
  obsUser: string;
  /** GROUP。観測者が画面で選ぶ（nobs は3つとも動かした利用者のログイン名を入れる） */
  group: string;
  /** # GENERATED_TIME_AND_DATE= の値 */
  generatedAt: string;
  /** # NOBS_VERSION= の値 */
  version: string;
  /** SEND MLPPS の引数（引用符の中）。受信機ごとの LO を切り替える外部のプログラム。既定は '<LO_SWITCH>' */
  loSwitch?: Partial<Record<"H40" | "Z45", string>>;
}

/** 指示書のファイルの組。名前は <name>.start などになる */
export interface ObsScript {
  name: string;
  start: string;
  tune: string;
  dat: string;
  obpt: string;
}

export const LO_SWITCH_PLACEHOLDER = "<LO_SWITCH>";

const MUST_BE_FE = "the Array has no receiver (FEID_IF).";

// ---- 受信機 ----

interface Receiver {
  /** シンセサイザ（SG）の番号 */
  syn: number;
  /** 別名1（FEn、SAM45 RX_NAME、.dat） */
  alias1: string;
  /** 別名2（SG と RXT の RX_NAME） */
  alias2: string;
  /** 1st LO を共有する系 */
  family: string;
}

const RECEIVERS: Record<string, Receiver> = {
  T70H: { syn: 3, alias1: "T70H", alias2: "T70H", family: "T70H" },
  T70V: { syn: 5, alias1: "T70V", alias2: "T70V", family: "T70V" },
  FORESTH: { syn: 6, alias1: "TMULTH", alias2: "TMULTH", family: "FORESTH" },
  FORESTV: { syn: 7, alias1: "TMULTV", alias2: "TMULTV", family: "FORESTV" },
  H40: { syn: 11, alias1: "H40", alias2: "H40", family: "H40" },
  Z45H: { syn: 11, alias1: "Z45H", alias2: "Z45H", family: "Z45" },
  Z45V: { syn: 11, alias1: "Z45V", alias2: "Z45V", family: "Z45" },
  H22R: { syn: 12, alias1: "H20ch1", alias2: "H22", family: "H22" },
  H22L: { syn: 12, alias1: "H20ch2", alias2: "H22", family: "H22" },
};

/** SG の記号（11 → SYNTHE_K） */
const synthName = (n: number) => `SYNTHE_${String.fromCharCode(64 + n)}`;

type RxGroup = "H40" | "H22" | "Z45" | "T70" | "FOREST";
const GROUP_OF: Record<string, RxGroup> = {
  H40: "H40", H22R: "H22", H22L: "H22", Z45H: "Z45", Z45V: "Z45", T70H: "T70", T70V: "T70", FORESTH: "FOREST", FORESTV: "FOREST",
};

/**
 * 受信機を混ぜたとき、どの受信機として扱うか。nobs は、分光計の計算（POINTING、較正の初期化、INTERRUPT の
 * SYNTHE）と、.dat と SG の追尾の行とで、優先の順が違う（observation-table v1 の「移植のときに扱いを決めるもの」の 21）。
 */
function pick(groups: Set<RxGroup>, order: RxGroup[]): RxGroup {
  for (const g of order) if (groups.has(g)) return g;
  throw new ObsTableError("TC_MESSAGE", "ERROR: FE is improper. Please check device table.");
}

// ---- 値の書き方 ----

const coord = (x: number, y: number) => `(${formatFixed(x, 6)},${formatFixed(y, 6)})`;
const pad2 = (n: number) => String(n).padStart(2, "0");
const list = (items: (string | number)[]) => `(${items.join(",")})`;
/** 周波数の並び。0 と値のない要素は zero(i)（i は 1 から） */
function freqList(values: (number | undefined)[], fq: (v: number) => string, zero: (i: number) => string = () => "0"): string {
  return list(values.map((v, i) => (v === undefined || v === 0 ? zero(i + 1) : fq(v))));
}
/** FOREST を含む指示書は、周波数を小数1桁の固定小数点で書く（observation-script v1 の「値の書き方」） */
const freqFormatter = (forest: boolean) => (v: number) => (v === 0 ? formatFreq(0) : forest ? formatFixed(v, 1) : formatFreq(v));
const fill = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i + 1));
/** Python の str(float) の形（整数なら .0 を付ける） */
const pyFloatStr = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

// ---- 分光計の Array ----

const FFT_POINTS = 512 * 1024;
const FFT_BAND = 2e9;
const FFT_SEP = FFT_BAND / (FFT_POINTS - 1);
const CHAN_AVG: Record<string, number> = {
  "3.81": 1, "7.63": 2, "15.26": 4, "30.52": 8, "61.04": 16, "122.07": 32, "244.14": 64, "488.28": 128,
};
const N_CHANNEL = 4096;

interface ArrayCalc {
  used: boolean;
  sb: string;
  band: number | undefined;
  /** 窓の両端と中心の RF [Hz]（下端、中心、上端の ch の順） */
  rf: [number, number, number];
  /** FQDAT_CH の2つ */
  ch: [number, number];
  /** 窓の FFT ch（始め、中心、終わり） */
  spw: [number, number, number];
  chanAvg: number;
  /** 2nd LO [Hz]（1 kHz に丸めたもの）。FOREST の .dat に書く */
  lodc: number;
}

const UNUSED_ARRAY: ArrayCalc = { used: false, sb: "", band: undefined, rf: [0, 0, 0], ch: [0, 0], spw: [0, 0, 0], chanAvg: 0, lodc: 0 };

/**
 * 1つの Array の窓と周波数（observation-script v1 の「nobs の計算」）。
 * 静止周波数から 2nd LO（1 kHz に丸める）と FFT の ch を求め、ch の幅にそろえた窓の両端と中心の RF を出す。
 */
function calcArray(ifName: string, lo1: number, rest: number, chanAvg: number): ArrayCalc {
  const band = FFT_BAND * ((chanAvg * N_CHANNEL) / FFT_POINTS);
  const setRf = [rest - band / 2, rest, rest + band / 2];
  const usb = ifName.includes("USB");
  const high = ifName.includes("-H");
  const if1 = setRf.map((f) => (usb ? f - lo1 : lo1 - f));
  const c1 = usb ? rest - lo1 : lo1 - rest;
  if (if1.some((f) => f < 0)) throw new ObsTableError("TC_MESSAGE", `ERROR: Invalid IF frequency for ${ifName}.`);
  const if2 = if1.map((f) => (high ? 15e9 - f : f));
  const c2 = high ? 15e9 - c1 : c1;
  if (if2.some((f) => f < 0)) throw new ObsTableError("TC_MESSAGE", "ERROR: Invalid IF2 frequency.");
  const lodc = roundHalfAway(c2 + 3e9, -3);
  if (lodc < 7e9) throw new ObsTableError("TC_MESSAGE", "ERROR: Invalid Down-Converter LO frequency.(< 7.0 GHz)");
  if (lodc > 11e9) throw new ObsTableError("TC_MESSAGE", "ERROR: Invalid Down-Converter LO frequency.(>11.0 GHz)");
  let ch = if2.map((f) => (4e9 - (lodc - f)) / FFT_SEP);
  const min = Math.min(...ch);
  const max = Math.max(...ch);
  // FFT の範囲を外れたら全体をずらす
  const shift = min < 0 ? min : max > FFT_POINTS - 1 ? max - (FFT_POINTS - 1) : 0;
  ch = ch.map((c) => c - shift);
  const unit = chanAvg * 8;
  const start = roundHalfEven(Math.min(...ch) / unit) * unit;
  const end = roundHalfEven(Math.max(...ch) / unit) * unit - 1;
  const center = start / 2 + end / 2;
  const label = [start + (chanAvg - 1) / 2, center, end - (chanAvg - 1) / 2];
  const rf = label.map((l) => {
    const fIf2 = lodc - (4e9 - l * FFT_SEP);
    const fIf1 = high ? 15e9 - fIf2 : fIf2;
    return usb ? lo1 + fIf1 : lo1 - fIf1;
  }) as [number, number, number];
  return {
    used: true,
    sb: ifName.split("-")[0] ?? "",
    band,
    rf,
    ch: usb ? [N_CHANNEL, 1] : [1, N_CHANNEL],
    spw: [start, center, end],
    chanAvg,
    lodc,
  };
}

// ---- 入力から指示書の値へ ----

const sysName = (s: string) => (s.includes("J2000") || s.includes("B1950") ? "RADEC" : s === "LB" ? "LB" : "AZEL");
const epochOf = (s: string) => (s.includes("B1950") ? "B1950" : "J2000");

/** 位置スイッチの OFF 点。OFFSET はそのまま、ABSOLUTE は天体との差に直す。OFF は位置角で回さない */
function offPoints(t: ObsTable, src: [number, number]): Map<number, [number, number]> {
  const type = t.text("REF_TYPE");
  const sys = t.text("REF_COORD_SYS");
  const xForm: AngleForm = type === "OFFSET" ? "offset" : sys.startsWith("RADEC") ? "hour" : "deg360";
  const points = new Map<number, [number, number]>();
  for (let i = 1; i <= 9; i++) {
    if (!t.has(`REF_POS_X_0${i}`)) continue;
    const x = t.angle(`REF_POS_X_0${i}`, xForm);
    const y = t.angle(`REF_POS_Y_0${i}`, "deg90");
    let dx = x;
    let dy = y;
    if (type === "ABSOLUTE") {
      const DEG = Math.PI / 180;
      dx = (2 * Math.asin(Math.cos(y * DEG) * Math.sin((x - src[0]) * DEG * 0.5))) / DEG;
      dy = y - src[1];
    }
    // 角 0 で回す（nobs と同じ計算で、負の 0 の符号もそろえる）
    points.set(i, [dx * Math.cos(0) + dy * Math.sin(0), -dx * Math.sin(0) + dy * Math.cos(0)]);
  }
  return points;
}

/** 系列 SEQ_PATTERN の検査（line） */
function checkPattern(key: string, pattern: string, offs: Map<number, unknown>): void {
  if (!/^[1-9*]*$/.test(pattern)) throw new ObsTableError(key, "includes wrong char");
  if (!pattern.includes("*")) throw new ObsTableError(key, 'sequence must contain an "ON" point.');
  if (!/^[1-9]/.test(pattern)) throw new ObsTableError(key, 'sequence must start with an "OFF" point.');
  if (/\*{8}/.test(pattern)) throw new ObsTableError(key, "Number of successive on-points must be <= 7.");
  for (const c of pattern) {
    if (c !== "*" && !offs.has(Number(c))) {
      throw new ObsTableError(`REF_POS_X_0${c}`, `Reference point(${c}) is not specified. Check Reference table.`);
    }
  }
}

// ---- OTF ----

/** SPAN の時間の書き方。Python の整数の割り算で時、分、秒に分け、時だけ2桁にする */
function span(sec: number): string {
  const v = Math.trunc(sec);
  return `(${String(Math.floor(v / 3600)).padStart(2, "0")}:${Math.floor((v % 3600) / 60)}:${v % 60})`;
}

/**
 * ヘッダの LMAIN。nobs は SCAN_LENGTH_OTF の3語を「度×10000 + 分×100 + 秒」として小数1桁で書く
 * （"0 4 0" は 400.0）。角秒の長さではない（nobs のまま）
 */
function lmainText(text: string): string {
  const w = text.trim().split(/\s+/).map(Number);
  return formatFixed((w[0] ?? 0) * 10000 + (w[1] ?? 0) * 100 + (w[2] ?? 0), 1);
}

interface OtfPlan {
  /** 走査の点の並び（行ごとに加速点、始点、終点）。位置角で回したもの */
  points: [number, number][];
  /** 観測の並び（1回ぶん）。数字は OFF、* は1行の走査、calib、offcal、last_off */
  seq: string[];
  /** 1回ぶんの記号の数（ヘッダのコメントの total scan の分母） */
  totalScan: number;
  /** 走査する行の数 */
  totalOn: number;
}

/**
 * OTF の走査の点と観測の並び（observation-script v1 の「位置の計算」と「OTF」）。
 * 並びは PATTERN を、* の数が ROW_END − ROW_BEGIN + 1 になるまで巡回して区切り、最後に OFF を足し、
 * 区切りの CALIB_INTERVAL 個ごとに OFF と較正を挟む。ブロックが複数でも行の数はこの式のまま（nobs のまま）
 */
function planOtf(t: ObsTable, pattern: string, posAngle: number, calibInterval: number, nSeq: number): OtfPlan {
  const dx0 = t.angle("DX0_OTF", "offset");
  const dy0 = t.angle("DY0_OTF", "offset");
  const length = t.angle("SCAN_LENGTH_OTF", "offset");
  const spacing = t.angle("SCAN_SPACING_OTF", "offset");
  const tScan = t.int("T_ON_OTF");
  const tApp = t.int("SCAN_T_APP_OTF");
  const rowBegin = t.int("ROW_BEGIN_OTF");
  const rowEnd = t.int("ROW_END_OTF");
  const nRow = t.int("N_ROW_OTF");
  const blockBegin = t.int("BLOCK_BEGIN_OTF");
  const blockEnd = t.int("BLOCK_END_OTF");
  const bSpacing = t.float("BLOCK_SPACING_OTF") / 3600;
  if (tScan === 0) throw new ObsTableError("T_ON_OTF", "must be positive");
  const x = t.text("DIRECTION_OTF") === "X";
  const acc = (length * tApp) / tScan;
  // 方向 X なら長さと助走が x、行とブロックの間隔が y（numpy の要素ごとの計算と同じ順に足す）
  const vec = (along: number, across: number): [number, number] => (x ? [along, across] : [across, along]);
  const lng = vec(length, 0);
  const spc = vec(0, spacing);
  const bsp = vec(0, bSpacing);
  const acl = vec(acc, 0);
  const all: [number, number][][] = [];
  for (let b = 1; b <= blockEnd; b++) {
    const db = [dx0 + (b - 1) * bsp[0], dy0 + (b - 1) * bsp[1]];
    for (let r = 1; r <= nRow; r++) {
      // 奇数の行は始めから終わりへ、偶数の行は逆へ走査する
      const sh = (i: number) => (r - 1) * spc[i]!;
      const odd = r % 2 === 1;
      const pAcc = [0, 1].map((i) => (odd ? db[i]! - acl[i]! : db[i]! + lng[i]! + acl[i]!) + sh(i));
      const pStart = [0, 1].map((i) => (odd ? db[i]! : db[i]! + lng[i]!) + sh(i));
      const pEnd = [0, 1].map((i) => (odd ? db[i]! + lng[i]! : db[i]!) + sh(i));
      all.push([pAcc, pStart, pEnd] as [number, number][]);
    }
  }
  const nBegin = (blockBegin - 1) * nRow + rowBegin;
  const nEnd = (blockEnd - 1) * nRow + rowEnd;
  const a = posAngle * (Math.PI / 180);
  const points = all.slice(nBegin - 1, nEnd).flat().map(([px, py]): [number, number] => [px * Math.cos(a) + py * Math.sin(a), -px * Math.sin(a) + py * Math.cos(a)]);

  const rowNum = rowEnd - rowBegin + 1;
  const chunks: string[][] = [];
  let i = 1;
  while (i <= rowNum) {
    const chunk: string[] = [];
    for (const c of pattern) {
      if (i > rowNum) break;
      if (c === "*") i++;
      chunk.push(c);
    }
    chunks.push(chunk);
  }
  const totalOn = chunks.flat().filter((c) => c === "*").length;
  chunks[chunks.length - 1]!.push("last_off");
  const seq: string[] = [];
  chunks.forEach((chunk, k) => {
    if (k === 0) seq.push("calib");
    else if (k % calibInterval === 0) seq.push("offcal", "calib");
    seq.push(...chunk);
  });
  // nobs は、くり返しの区切りの記号も含めて数える
  const total = (seq.length + 1) * nSeq;
  if (total > 1000) throw new ObsTableError("TC_MESSAGE", `Total Scan Number(=${total}) exceeds the upper limit of 1000.`);
  return { points, seq, totalScan: seq.length, totalOn };
}

/**
 * 観測テーブルの組から、指示書のファイルの組を作る。誤りは ObsTableError で止める（nobs と同じく、
 * どれか1つでも作れなければ1つも返さない）。
 */
export function generateScript(t: ObsTable, opt: ScriptOptions): ObsScript {
  checkLineTables(t);
  const scanType = t.text("SCAN_TYPE");

  // ---- 受信機 ----
  const fe = fill(8, (i) => t.text(`FE${pad2(i)}`));
  const groups = new Set<RxGroup>();
  for (const f of fe) if (f !== "") groups.add(GROUP_OF[f]!);
  const forest = groups.has("FOREST");

  // ---- テーブルをまたぐ検査 ----
  const srcSys = t.text("COORD_SYS_SRC");
  const refSys = t.text("REF_COORD_SYS");
  const refType = t.text("REF_TYPE");
  if (t.text("SRC_TYPE") === "SOLAR") {
    if (refType === "ABSOLUTE") {
      throw new ObsTableError("TC_MESSAGE", "Position TYPE must be Offset (not Absolute) for the Solar System objects");
    }
    throw new ObsTableError("SRC_TYPE", "Solar system objects are not supported yet.");
  }
  const otf = scanType === "OTF";
  // ON の座標系。SP は天体の座標系、OTF は走査の表の ON_COORD_SYS_OTF
  const onCoordSys = otf ? t.text("ON_COORD_SYS_OTF") : srcSys;
  // スキャンの座標系。SP は REF_COORD_SYS とみなす
  const scanSys = otf ? onCoordSys : refSys;
  if (refType === "ABSOLUTE" && !(srcSys === refSys && refSys === scanSys)) {
    throw new ObsTableError("TC_MESSAGE", "Source, Reference, Scan coordinate system must be the same for Absolute coordinate system.");
  }
  if (refType === "OFFSET" && refSys !== scanSys) {
    throw new ObsTableError("TC_MESSAGE", "Reference and Scan coordinate system must be the same for OFFSET coordinate system.");
  }
  if (refType === "OFFSET" && srcSys.startsWith("RADEC") && refSys.startsWith("RADEC") && srcSys !== refSys) {
    throw new ObsTableError("TC_MESSAGE", "The EPOCH of reference coordinate system must be the same as one of Source coordinate system.");
  }
  const calibMode = t.text(`CALIB_MODE_${scanType}`);
  if (forest) {
    const nBeam = t.int("N_BEAM");
    if (nBeam === 2 && scanType !== "O2") throw new ObsTableError("DEVICE_TABLE", "Device table is for On-On obs. Change Device table.");
    if (nBeam !== 2 && scanType === "O2") throw new ObsTableError("DEVICE_TABLE", "Device table is not for On-On obs.");
    if (calibMode !== "LDM1SKYM1") throw new ObsTableError("TC_MESSAGE", "Calibration mode must be 'LDM1SKYM1 for FOREST.'");
  } else {
    if (scanType === "O2") throw new ObsTableError("DEVICE_TABLE", "Device table is not suitable for On-On obs.");
    if (calibMode !== "RSKY") throw new ObsTableError("TC_MESSAGE", "Calibration mode must be 'RSKY.'");
    if (t.text(`BEAM_ANGLE_${scanType}`) !== "0") throw new ObsTableError("TC_MESSAGE", "Beam Rotation Angle must be '0'.");
  }
  if (scanType !== "SP" && scanType !== "OTF") throw new ObsTableError("SCAN_TYPE", `SCAN_TYPE=${scanType} is not supported yet.`);
  if (forest && groups.size > 1) throw new ObsTableError("TC_MESSAGE", "FOREST with other receivers is not supported yet.");
  if (forest && t.bool("SPWIN")) throw new ObsTableError("SPWIN", "SpW of FOREST is not supported yet.");
  // FOREST のビームの数。書かなければ 0 で、nobs は4ビームとして扱う（observation-table v1 の 22。手元で nobs を動かして確かめた）。
  // ただし SYNFENUM の書き直しは「4 でない」ときに行うので、0 でも書き直す
  const nBeam = t.int("N_BEAM");
  const fq = freqFormatter(forest);

  // ---- 位置 ----
  const src: [number, number] = [t.angle("SRC_POS_X", srcSys.startsWith("RADEC") ? "hour" : "deg360"), t.angle("SRC_POS_Y", "deg90")];
  const offs = offPoints(t, src);
  const st = scanType;
  if (otf) {
    const rowBegin = t.int("ROW_BEGIN_OTF");
    const rowEnd = t.int("ROW_END_OTF");
    const nRow = t.int("N_ROW_OTF");
    if (rowBegin > nRow) throw new ObsTableError("ROW_BEGIN_OTF", "must be #ROW_BEGIN <= #SCAN_ROWS");
    if (rowEnd > nRow) throw new ObsTableError("ROW_END_OTF", "must be #ROW_END <= #SCAN_ROWS");
    // ブロックは 1 に固定する（nobs と違う。observation-script v1 の癖 27、聞き取り 2026-12-16 問4）
    for (const k of ["N_BLOCK_OTF", "BLOCK_BEGIN_OTF", "BLOCK_END_OTF"]) {
      if (t.int(k) !== 1) throw new ObsTableError(k, "must be 1 (the number of blocks is fixed to 1)");
    }
    if (t.int("BLOCK_BEGIN_OTF") === t.int("BLOCK_END_OTF") && rowBegin >= rowEnd) {
      throw new ObsTableError("ROW_END_OTF", "must be #ROW_BEGIN < #ROW_END");
    }
  }
  const pattern = t.text(`SEQ_PATTERN_${st}`);
  checkPattern(`SEQ_PATTERN_${st}`, pattern, offs);
  const tOn = t.int(`T_ON_${st}`);
  const tOff = otf ? t.int("T_OFF_OTF") : tOn;
  const calibTinteg = t.int(`CALIB_TINTEG_${st}`);
  const calibInterval = t.int(`CALIB_INTERVAL_${st}`);
  const nSeq = t.int(`N_SEQUENCE_${st}`);
  if (calibInterval < 1) throw new ObsTableError(`CALIB_INTERVAL_${st}`, "must be positive");
  if (nSeq < 1) throw new ObsTableError(`N_SEQUENCE_${st}`, "must be positive");
  // 位置角。SP は 0。OTF は入力の値（小数）
  const posAngle = otf ? t.float("POS_ANGLE_OTF") : 0;
  const otfPlan = otf ? planOtf(t, pattern, posAngle, calibInterval, nSeq) : undefined;

  // ---- 周波数と SG ----
  const ifs = fill(8, (i) => t.text(`IF${pad2(i)}`));
  const signedIf = fill(8, (i): number | undefined => {
    const f = t.freqHz(`IFFREQ${pad2(i)}`);
    return ifs[i - 1]!.includes("LSB") ? -f : ifs[i - 1]!.includes("USB") ? f : undefined;
  });
  const lsbUsb = ifs.some((s) => s.startsWith("USB")) && ifs.some((s) => s.startsWith("LSB"));
  if (lsbUsb && new Set(fill(8, (i) => t.freqHz(`IFFREQ${pad2(i)}`)).filter((f) => f !== 0)).size > 1) {
    throw new ObsTableError("TC_MESSAGE", "IF frequencies are different.\nYou need to set the same IF frequency when you use USB and LSB.");
  }
  let synFe = t.text("SYNFENUM").split(",").map((s) => Number(s.trim()));
  if (forest && nBeam !== 4) {
    // nobs は、4ビームでない FOREST では SYNFENUM を書き直す。IF が LSB-L、USB-L、LSB-H、USB-H の順で最初に
    // 見つかった FE の番号 k について (k, k+1)（H と V が隣にある前提）。書いた値は使わない
    const k = ["LSB-L", "USB-L", "LSB-H", "USB-H"].map((x) => ifs.indexOf(x)).find((i) => i >= 0);
    if (k !== undefined) synFe = [k + 1, k + 2];
  }
  if (synFe.length < 1 || synFe.length > 2 || synFe.some((n) => !Number.isInteger(n) || n < 1 || n > 8 || fe[n - 1] === "")) {
    throw new ObsTableError("SYNFENUM", `Value=${t.text("SYNFENUM")} is invalid. Give one or two FE numbers (e.g. 1 or 1,3).`);
  }
  const loOf = new Map<string, number>();
  for (const n of synFe) loOf.set(RECEIVERS[fe[n - 1]!]!.family, t.freqHz(`TRFREQ${pad2(n)}`) - (signedIf[n - 1] ?? 0));
  fe.forEach((f, i) => {
    if (f === "") return;
    const lo = loOf.get(RECEIVERS[f]!.family);
    if (lo === undefined) throw new ObsTableError("SYNFENUM", `FE${pad2(i + 1)} (${f}) is not in SYNFENUM.`);
    if (lo !== t.freqHz(`TRFREQ${pad2(i + 1)}`) - (signedIf[i] ?? 0)) {
      throw new ObsTableError("TC_MESSAGE", "LO frequencies are different.\nPlease check Track or IF frequency.");
    }
  });
  const synths = synFe.map((n) => {
    const rx = RECEIVERS[fe[n - 1]!]!;
    return { fe: n, rx, name: synthName(rx.syn), freq: t.freqHz(`TRFREQ${pad2(n)}`), ifFreq: signedIf[n - 1], sb: ifs[n - 1]!.split("-")[0]! };
  });

  // 受信機ごとの違い
  const samGroup = pick(groups, ["H40", "H22", "Z45", "T70", "FOREST"]);
  const postGroup = pick(groups, ["T70", "H22", "Z45", "H40", "FOREST"]);
  const pointing = samGroup === "T70" ? fe[0]! : samGroup === "FOREST" ? "TMULT" : samGroup;
  const initMmc = samGroup === "T70" || samGroup === "FOREST" ? "AON" : "AOF";
  const interruptSynthe = samGroup === "T70" || samGroup === "FOREST" ? "" : "SYNTHE";
  const syntheOnLine = postGroup !== "T70" && postGroup !== "FOREST";
  // FOREST の多ビーム（観測の装置 MULT_MMC と、ビームの回転 RXR）
  const multNum = !forest ? fill(32, () => 0) : nBeam === 1 ? [...[1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0], ...fill(16, () => 0)] : fill(32, (i) => [1, 1, 2, 2, 3, 3, 4, 4][(i - 1) % 8]!);
  const multMode = forest && nBeam !== 1 ? "ON" : "OFF";
  const loSwitch = groups.has("H40") ? "H40" : groups.has("Z45") ? "Z45" : undefined;

  // ---- 分光計 ----
  const use = fill(32, (i) => t.bool(`USE${pad2(i)}`));
  const subarray = t.bool("SUBARRAY");
  const feOfArray = (a: number) => {
    const id = t.text(`FEID_IF${pad2(a)}`);
    return id === "" ? undefined : Number(id.slice(2));
  };
  const arrays = fill(16, (a): ArrayCalc => {
    if (!use[a - 1]) return UNUSED_ARRAY;
    const n = feOfArray(a);
    if (n === undefined || fe[n - 1] === "") throw new ObsTableError(`FEID_IF${pad2(a)}`, MUST_BE_FE);
    const resKey = a <= 8 || !subarray ? "RES11KHZ" : "RES21KHZ";
    const chanAvg = CHAN_AVG[t.text(resKey)];
    if (chanAvg === undefined) throw new ObsTableError(resKey, `resolution is not set for Array ${a}`);
    const lo1 = loOf.get(RECEIVERS[fe[n - 1]!]!.family)!;
    return calcArray(ifs[n - 1]!, lo1, t.freqHz(`RSFREQ${pad2(a)}`), chanAvg);
  });
  const arrayFe = fill(16, (a) => {
    const n = feOfArray(a);
    return n === undefined ? undefined : n;
  });
  const firstUsed = (from: number) => {
    const k = arrays.slice(from, from + 8).findIndex((x) => x.used);
    return arrays[from + Math.max(k, 0)]!;
  };
  const anyA = arrays.slice(0, 8).some((x) => x.used);
  const sub1 = !subarray && !anyA ? firstUsed(8) : firstUsed(0);
  const sub2 = firstUsed(8);
  const win = (x: ArrayCalc) => ({
    start: `(${formatFixed(x.spw[0], 0)},0)`,
    end: `(${formatFixed(x.spw[2], 0)},0)`,
    avg: `(${x.chanAvg},0)`,
  });
  const w1 = win(sub1);
  const w2 = win(sub2);

  const sam = {
    restFreq: freqList([...arrays.map((x) => x.rf[1]), ...fill(16, () => undefined)], fq, (i) => (i <= 16 ? "0.0" : "0")),
    f0: freqList([...arrays.map((x) => x.rf[1]), ...fill(16, () => undefined)], fq),
    obsFreq: freqList([...arrayFe.map((n) => (n === undefined ? undefined : t.freqHz(`TRFREQ${pad2(n)}`))), ...fill(16, () => undefined)], fq),
    freqIf1: freqList([...arrayFe.map((n) => (n === undefined ? undefined : signedIf[n - 1])), ...fill(16, () => undefined)], fq),
    rxName: [...arrayFe.map((n) => (n === undefined || fe[n - 1] === "" ? "" : RECEIVERS[fe[n - 1]!]!.alias1)), ...fill(16, () => "")].join(","),
    sidbd: [...arrays.map((x) => x.sb), ...fill(16, () => "")].join(","),
    refNum: list([
      ...fill(16, (a) => {
        if (!t.has(`RSFREQ${pad2(a)}`)) return 0;
        const n = feOfArray(a);
        if (n === undefined || fe[n - 1] === "") throw new ObsTableError(`FEID_IF${pad2(a)}`, MUST_BE_FE);
        return RECEIVERS[fe[n - 1]!]!.syn;
      }),
      ...fill(16, () => 0),
    ]),
    band: freqList([...arrays.map((x) => x.band), ...fill(16, () => undefined)], fq),
    array: list(use.map((u) => (u ? 1 : 0))),
    ifatt: list([...fill(16, (a) => (use[a - 1] ? t.int(`ATT${pad2(a)}`) : 0)), ...fill(16, () => 0)]),
    fqdatFq: freqList([...arrays.flatMap((x) => [x.rf[0], x.rf[2]]), ...fill(32, () => undefined)], fq),
    fqdatCh: list([...arrays.flatMap((x) => x.ch), ...fill(32, () => 0)]),
  };
  const ifattCmd = list(fill(16, (a) => t.int(`ATT${pad2(a)}`)));

  // ---- 共通の値 ----
  const obsUser = opt.obsUser;
  const group = opt.group;
  const project = t.text("PROJECT");
  const obsName = t.obsName;
  const srcName = t.text("SRC_NAME");
  const velo = formatFixed(t.float("VELO") * 1000, 1);
  const vdef = t.text("VDEF");
  const vref = t.text("VREF");
  const epoch = epochOf(srcSys);
  const trk = sysName(srcSys);
  const onSys = sysName(onCoordSys);
  const refSystem = sysName(refSys);
  const srcPos = coord(src[0], src[1]);
  const beamAngle = t.text(`BEAM_ANGLE_${st}`);
  // 位置角の書き方。SP は整数に丸めた形（0 は 0）。OTF は小数6桁（0 は 0.0）。.obpt と MULT_OFF は別の書き方
  const posAngleText = otf ? (posAngle === 0 ? "0.0" : formatFixed(posAngle, 6)) : posAngle === 0 ? "0" : formatFixed(posAngle, 0);
  const otfMode = otf ? "ON" : "OFF";

  // ---- ヘッダ ----
  const synthBySyn = new Map(synths.map((s) => [s.rx.syn, s]));
  const header: string[] = [
    "##################################",
    "# obstable for the 45m Telescope #",
    "##################################",
    `% OBSERVER=${obsUser}`,
    `% GROUP=${group}`,
    `% PROJECT=${project}`,
    `% OBS_NAME=${obsName}`,
    `% CHAPTER=${obsName}`,
    `% SRC_NAME=${srcName}`,
    `% SRC_COMMENT=${srcName}`,
    "% SW_MODE=POS",
    `% POS_ANGLE=${posAngleText}`,
    `% EPOCH=${epoch}`,
    `% VELO=${velo}`,
    `% VDEF=${vdef}`,
    `% VREF=${vref}`,
    "% OBS_MODE=NORMAL",
    `% SCAN_TYPE=${otf ? "RASTER" : "CENTER"}`,
    ...fill(24, (n) => `% OBS_FREQ${n}=${fq(synthBySyn.get(n)?.freq ?? 0)}`),
    ...fill(24, (n) => `% FREQ_IF${n}=${fq(synthBySyn.get(n)?.ifFreq ?? 0)}`),
    ...fill(24, (n) => `% FE${n}=${synthBySyn.get(n)?.rx.alias1 ?? ""}`),
    `% MMC_CMD1=${forest ? "LDM1" : "MCL"}`,
    `% MMC_CMD2=${forest ? "SKYM1" : "MOP"}`,
    "% MMC_CMD3=",
    "% MMC_CMD4=",
    `% ON_NTOTAL=${otfPlan ? otfPlan.totalOn : [...pattern].filter((c) => c === "*").length}`,
    `% ON_NSEQUENCE=${otfPlan ? otfPlan.totalOn : [...pattern].filter((c) => c === "*").length}`,
    `% ON_TINTEG=${tOn}`,
    `% ON_COORD_SYS=${onSys}`,
    `% OFF_NUSED=${offs.size}`,
    `% OFF_TINTEG=${tOff}`,
    `% OFF_COORD_SYS=${refSystem}`,
    ...fill(9, (n) => {
      const p = offs.get(n);
      return `% OFF${n}=${p ? coord(p[0], p[1]) : "(0.0,0.0)"}`;
    }),
    `% NSEQUENCE=${nSeq}`,
    `% CALIB_TINTEG=${calibTinteg}`,
    "% CALIB_UNIT=SEQUENCE",
    `% PATTERN=${pattern}`,
    ...(otf
      ? [
          `% CALIB_NPATTERN=${nSeq}`,
          "% OBS_TYPE=SAM45_OTF",
          `% LMAIN=${lmainText(t.text("SCAN_LENGTH_OTF"))}`,
          `% TAPPROACH=${t.int("SCAN_T_APP_OTF")}`,
          `% TMAIN=${tOn}`,
          `% TTRANSIENT=${t.int("T_TRANSIT_OTF")}`,
          `% TBACK=${t.int("SCAN_T_RETURN_OTF")}`,
          `% NSCAN_CYCLE=${t.int("ROW_END_OTF")}`,
          `% NCYCLE=${nSeq}`,
        ]
      : [`% CALIB_INTERVAL=${calibInterval}`, "% OBS_TYPE=SAM45_LINE"]),
    ...arrays.map((x, i) => `% SAM45_FREQ${i + 1}=${fq(x.rf[1])}`),
    ...fill(16, (n) => `% SAM45_FREQ${n + 16}=0`),
    `# NOBS_VERSION=${opt.version}`,
    `# GENERATED_TIME_AND_DATE=${opt.generatedAt}`,
    "# MODIFIED_TIME_AND_DATE=",
    "#",
  ];

  // ---- 命令のブロック ----
  const box = (title: string) => {
    const line = "#".repeat(title.length + 4);
    return [line, `# ${title} #`, line];
  };
  const synthNames = synths.map((s) => s.name).join(" ");
  const loSwitchBlock = loSwitch
    ? [
        ...box(`Change LO Switch for ${loSwitch}`),
        "OPEN MLPPS",
        "SET MLPPS KEYWORD 'OK'",
        "SET MLPPS ER_KEYWORD 'Error'",
        `SEND MLPPS '${opt.loSwitch?.[loSwitch] ?? LO_SWITCH_PLACEHOLDER}'`,
        "WAIT MLPPS",
        "SLEEP 1",
        "CLOSE MLPPS",
      ]
    : [];
  const groupBlocks = [
    // FOREST と OTF は行の末尾に空白が残る。FOREST は RXR が入り、OTF では RXT の前に来る。
    // FOREST の OTF だけ、見出しの箱が1文字広い（どれも nobs のまま）
    ...(forest && otf ? ["#################", "## Group Tracks #", "#################"] : box("Group Tracks")),
    forest
      ? `GROUP GRPTRK ANT ${otf ? "RXR RXT" : "RXT RXR"} SAM45 ${synthNames} `
      : `GROUP GRPTRK ANT RXT SAM45 ${synthNames}${otf ? " " : ""}`,
    ...box("GROUP SYNTHE CONTROLLER"),
    `GROUP SYNTHE ${synthNames}`,
  ];
  const openBlock = (tune: boolean) => [
    ...box("OPEN LOCAL CONTROLLER"),
    "OPEN ANT",
    "OPEN RXT",
    "OPEN IFATT",
    "OPEN SYNTHE",
    tune ? "#OPEN SAM45" : "OPEN SAM45",
    "OPEN MRG",
    "OPEN MMC",
    // 1ビームでは OPEN RXR をコメントにするが、RXR への命令は残る（nobs のまま。v1 の「FOREST の違い」）
    ...(forest ? ["OPEN MULT_MMC", `${nBeam === 1 ? "#" : ""}OPEN RXR`] : []),
  ];
  const trackBlock = [
    ...box("Set Tracking Parameters"),
    `SET GRPTRK TRK_TYPE '${trk}'`,
    `SET GRPTRK SRC_NAME '${srcName}'`,
    `SET GRPTRK SRC_POS ${srcPos}`,
    `SET GRPTRK EPOCH '${epoch}'`,
    `SET GRPTRK SCAN_COOD '${onSys}'`,
    `SET ANT SCAN_COOD_OFF '${refSystem}'`,
    "SET ANT 2BEAM_MODE 0",
    `SET ANT POINTING '${pointing}'`,
    `SET ANT OTF_MODE '${otfMode}'`,
    ...box("Set MRG Parameters"),
    `SET MRG GROUP '${group}'`,
    `SET MRG PROJECT '${project}'`,
    "SET MRG BK_TYPE 'SAMZ'",
    "SET MRG SP_MODE 'OFF'",
    `SET MRG OTF_MODE '${otfMode}'`,
    "SET MRG OFF_HOLD 'ON'",
  ];
  const synthBlocks = synths.flatMap((s) => [
    // nobs の見出しは箱の幅が中身に合っていない
    "################################",
    `# Set Synthesizer ${s.name} Parameters #`,
    "################################",
    `SET ${s.name} VELO ${velo}`,
    `SET ${s.name} VDEF '${vdef}'`,
    `SET ${s.name} VREF '${vref}'`,
    `SET ${s.name} INTERVAL 600`,
    `SET ${s.name} DOPPLER_TRK 'ON'`,
    `SET ${s.name} OBS_FREQ ${fq(s.freq)}`,
    `SET ${s.name} FREQ_IF1 ${fq(s.ifFreq ?? 0)}`,
    `SET ${s.name} FREQ_SW 'OFF'`,
    `SET ${s.name} FREQ_INTVAL 0.0`,
    `SET ${s.name} RX_NAME '${s.rx.alias2}'`,
    `SET ${s.name} NMA_FLAG 0`,
    `SET ${s.name} SIDBD_TYP '${s.sb}'`,
    `SET ${s.name} SCAN_COOD_OFF '${refSystem}'`,
  ]);
  const rxt8 = <T>(f: (s: (typeof synths)[number]) => T, none: T) => fill(8, (i) => (synths[i - 1] ? f(synths[i - 1]!) : none));
  const rxtBlock = (tune: boolean) => [
    ...box("Set RXT Parameters"),
    ...(tune ? [] : [`SET RXT SETUP_FILE '${obsName}.dat'`]),
    `SET RXT VELO ${velo}`,
    `SET RXT VDEF '${vdef}'`,
    `SET RXT VREF '${vref}'`,
    `SET RXT OBS_FREQ ${freqList(rxt8((s) => s.freq, undefined), fq, () => "0.0")}`,
    `SET RXT FREQ_IF1 ${freqList(rxt8((s) => s.ifFreq, undefined), fq, () => "0.0")}`,
    `SET RXT RX_NAME '${rxt8((s) => s.rx.alias2, "").join(",")}'`,
    `SET RXT RX_NUM ${synths.length}`,
    `SET RXT USE_FLG ${tune ? "(1,1,0)" : "(0,0,0)"}`,
    "EXECUTE RXT",
  ];
  const ifBlock = [...box("Set IF Parameters"), "SET IFATT DESTINATION 'SAM45'"];
  const multOff = pyFloatStr(Number(beamAngle) + posAngle);
  const rxrBlock = forest
    ? [
        ...box("Set RXR Parameters"),
        "SET RXR INTERVAL 1",
        "SET RXR SCAN_MODE 'RASTER'",
        "SET RXR OBS_MODE 'LINE'",
        "SET RXR RX_NAME 'TMULT'",
        `SET RXR MULT_OFF ${multOff} `,
        `SET RXR SCAN_COOD_OFF '${refSystem}'`,
      ]
    : [];
  const samBlock = [
    ...box("SAM Parameters"),
    `SET SAM45 INTEG_TIME ${tOn}`,
    "SET SAM45 OBS_MODE 'NORMAL'",
    `SET SAM45 CALB_INT ${calibInterval}`,
    `SET SAM45 SEQ_PTN '${pattern}'`,
    `SET SAM45 OBS_USER '${obsUser}'`,
    `SET SAM45 OBS_FILE '${obsName}'`,
    `SET SAM45 GROUP '${group}'`,
    `SET SAM45 PROJECT '${project}'`,
    `SET SAM45 VELO ${velo}`,
    `SET SAM45 VDEF '${vdef}'`,
    `SET SAM45 VREF '${vref}'`,
    `SET SAM45 IPTIM ${otf ? t.text("DUMP_TIME_OTF") : "0.1"}`,
    // 行の末尾の空白は nobs のまま
    `SET SAM45 MAP_POS ${posAngleText} `,
    "SET SAM45 SW_MODE 'POS'",
    "SET SAM45 FREQ_SW 0",
    `SET SAM45 FREQ_INTVAL ${list(fill(32, () => 0))}`,
    `SET SAM45 MULT_MODE '${multMode}'`,
    `SET SAM45 MULT_OFF ${multOff} `,
    `SET SAM45 MULT_NUM ${list(multNum)}`,
    `SET SAM45 SIDBD_TYP '${sam.sidbd}'`,
    `SET SAM45 REF_NUM ${sam.refNum}`,
    `SET SAM45 REST_FREQ ${sam.restFreq}`,
    `SET SAM45 OBS_FREQ ${sam.obsFreq}`,
    `SET SAM45 FREQ_IF1 ${sam.freqIf1}`,
    `SET SAM45 RX_NAME '${sam.rxName}'`,
    `SET SAM45 OBS_BAND ${sam.band}`,
    `SET SAM45 ARRAY ${sam.array}`,
    `SET SAM45 OTF_MODE '${otfMode}'`,
    `SET SAM45 IFATT ${sam.ifatt}`,
    `SET SAM45 FQDAT_F0 ${sam.f0}`,
    `SET SAM45 FQDAT_FQ ${sam.fqdatFq}`,
    `SET SAM45 FQDAT_CH ${sam.fqdatCh}`,
    `SET SAM45 TRK_TYPE '${trk}'`,
    `SET SAM45 SRC_NAME '${srcName}'`,
    `SET SAM45 SRC_POS ${srcPos}`,
    `SET SAM45 EPOCH '${epoch}'`,
    `SET SAM45 SCAN_COOD '${onSys}'`,
    `SET SAM45 CH_BIND ${list([...fill(16, () => 1), ...fill(16, () => 0)])}`,
    `SET SAM45 CH_RANGE ${list([...fill(16, () => "1,4096"), ...fill(16, () => "0,0")])}`,
    "SET SAM45 QL_AUTOSTOP 'OFF'",
    "SET SAM45 QL_RMSARY 'A01'",
    "SET SAM45 QL_RMSLIMIT 0.0001",
    "SET SAM45 QL_POINTMODE 'SEQ'",
    "SET SAM45 QL_POINTNUM 1",
    "SET SAM45 BIN_NUM 1",
    `SET SAM45 SUB_ARRAY '${subarray ? "ON" : "OFF"}'`,
    "SET SAM45 MISC_FLAGS_LFS 'ON,ON'",
    "SET SAM45 MISC_FLAGS_MULT 'BEFORE,BEFORE'",
    "SET SAM45 INPUT_MODE 'XX&YY,XX&YY'",
    "SET SAM45 N_SPEC_WINDOW_SUB1 1",
    "SET SAM45 FREQ_PROF_SYNTH_SUB1 'OFF,OFF'",
    "SET SAM45 WIN_FUNC_ID_SUB1 'NONE,NONE'",
    `SET SAM45 START_CHAN_SUB1 ${w1.start}`,
    `SET SAM45 END_CHAN_SUB1 ${w1.end}`,
    `SET SAM45 CHAN_AVG_SUB1 ${w1.avg}`,
    ...(subarray
      ? [
          "SET SAM45 N_SPEC_WINDOW_SUB2 1",
          `SET SAM45 START_CHAN_SUB2 ${w2.start}`,
          `SET SAM45 END_CHAN_SUB2 ${w2.end}`,
          `SET SAM45 CHAN_AVG_SUB2 ${w2.avg}`,
        ]
      : []),
    "SET SAM45 MAKE_HFS_TABLE 'OFF,OFF'",
    "SET SAM45 MISC_FLAGS_HFS 'OFF,OFF'",
    `SET SAM45 BUT_SCALE '${subarray ? "BUT_SCALE_10_sub1.def,BUT_SCALE_10_sub2.def" : "BUT_SCALE_10.def,"}'`,
    "DECIDE MANAGER LOG_ID",
  ];

  // ---- 観測の並び ----
  // PATTERN を NSEQUENCE 回。CALIB_INTERVAL 回ごとに OFF と較正を挟み、最初に較正、最後に OFF を1つ足す
  // OTF の並びは planOtf で作る
  const seq: string[] = otfPlan ? otfPlan.seq : [];
  if (!otfPlan) {
    for (let i = 0; i < nSeq; i++) {
      if (i === 0) seq.push("calib");
      else if (i % calibInterval === 0) seq.push("offcal", "calib");
      seq.push(...pattern);
    }
    seq.push("last_off");
  }
  if (!otfPlan && seq.length > 1000) throw new ObsTableError("TC_MESSAGE", `Total Scan Number(=${seq.length}) exceeds the upper limit of 1000.`);

  // OFF は系列の数字の順に巡回して使う。nobs は較正 R でも次の OFF に進む（v1 の「移植のときに扱いを決めるもの」の 4）
  const offSeq = seq.filter((s) => /^[1-9]$/.test(s)).map((s) => offs.get(Number(s))!);
  let offIdx = 0;
  let offNow: [number, number] | undefined;
  const nextOff = () => (offNow = offSeq[offIdx++ % offSeq.length]!);
  const currentOff = () => offNow ?? nextOff();
  // SP の ON は天体の中心だけ。.obpt には、nobs のまま先頭に余分な1点が入る（v1 の 6）
  const onFirst: [number, number] = [0, 0];
  const points: [number, number][] = [onFirst];
  const nextOn = () => {
    points.push(onFirst);
    return onFirst;
  };

  const synthOn = syntheOnLine ? [`EXECUTE SYNTHE OFFSET${coord(...onFirst)} TYPE(ON)`] : [];
  const point = (title: string, type: "ON" | "OFF", p: [number, number]) =>
    forest
      ? [
          ...box(title),
          `SET SAM45 INTEG_TIME ${tOn}`,
          `EXECUTE RXR OFFSET${coord(...p)} TYPE(${type})`,
          `EXECUTE ANT OFFSET${coord(...p)} TYPE(${type})`,
          "WAIT_READY ANT",
          `EXECUTE SAM45 TYPE(${type})`,
          "WAIT SAM45",
          // ON と OFF で INTERRUPT の書き方が違う（nobs のまま）
          ...(type === "ON" ? ["INTERRUPT ANT", "INTERRUPT RXR"] : ["INTERRUPT ANT RXR"]),
        ]
      : [
          ...box(title),
          `SET SAM45 INTEG_TIME ${tOn}`,
          ...synthOn,
          `EXECUTE ANT OFFSET${coord(...p)} TYPE(${type})`,
          "WAIT_READY ANT",
          `EXECUTE SAM45 TYPE(${type})`,
          "WAIT SAM45",
          `INTERRUPT ANT ${interruptSynthe}`,
        ];
  // FOREST の較正は MULT_MMC を使い、R でも OFF を進めない（nobs のまま）
  const forestCalib = () => {
    const off = coord(...currentOff());
    return [
      ...box("CALIB (R)"),
      `SET SAM45 INTEG_TIME ${calibTinteg}`,
      "EXECUTE MULT_MMC CMD(LDM1) ",
      `EXECUTE IFATT CMD${ifattCmd}`,
      `EXECUTE RXR OFFSET${off} TYPE(R)`,
      `EXECUTE ANT OFFSET${off} TYPE(R)`,
      "WAIT_READY ANT",
      "WAIT IFATT",
      "WAIT MULT_MMC",
      "EXECUTE SAM45 TYPE(R)",
      "WAIT SAM45",
      "INTERRUPT ANT RXR",
      `EXECUTE IFATT CMD${list(fill(16, () => 0))}`,
      ...box("CALIB (SKY)"),
      "EXECUTE MULT_MMC CMD(SKYM1)",
      `EXECUTE RXR OFFSET${off} TYPE(SKY)`,
      `EXECUTE ANT OFFSET${off} TYPE(SKY)`,
      "WAIT_READY ANT",
      "WAIT MULT_MMC",
      "WAIT IFATT",
      "EXECUTE SAM45 TYPE(SKY)",
      "WAIT SAM45",
      "INTERRUPT ANT RXR",
    ];
  };
  const calib = () => (forest ? forestCalib() : [
    ...box("CALIB (R)"),
    `SET SAM45 INTEG_TIME ${calibTinteg}`,
    "EXECUTE MMC CMD(MCL)",
    `EXECUTE IFATT CMD${ifattCmd}`,
    `EXECUTE ANT OFFSET${coord(...nextOff())} TYPE(R)`,
    "WAIT_READY ANT",
    "WAIT IFATT",
    "WAIT MMC",
    "EXECUTE SAM45 TYPE(R)",
    "WAIT SAM45",
    "INTERRUPT ANT",
    `EXECUTE IFATT CMD${list(fill(16, () => 0))}`,
    ...box("CALIB (SKY)"),
    "EXECUTE MMC CMD(MOP)",
    `EXECUTE ANT OFFSET${coord(...currentOff())} TYPE(SKY)`,
    "WAIT_READY ANT",
    "WAIT MMC",
    "WAIT IFATT",
    "EXECUTE SAM45 TYPE(SKY)",
    "WAIT SAM45",
    "INTERRUPT ANT",
  ]);
  const zeroOff = coord(...offSeq[0]!);
  const body: string[] = [
    ...box("Initialize MMC Parameters"),
    `EXECUTE MMC CMD(${initMmc})`,
    "EXECUTE MMC CMD(OPN)",
    ...(forest ? ["EXECUTE MULT_MMC CMD(SKYM1)"] : []),
    "EXECUTE MMC CMD(SKY)",
    "EXECUTE MMC CMD(MOP)",
    "WAIT MMC",
    ...(forest ? ["WAIT MULT_MMC", "EXECUTE RXR ACTION(CREATE)"] : []),
    ...box("Moving the antenna to the target"),
    ...(forest ? ["EXECUTE ANT ACTION(CREATE)", `EXECUTE RXR OFFSET${zeroOff} TYPE(${otf ? "STRT" : "ZERO"})`, "WAIT_READY RXR"] : []),
    "EXECUTE SYNTHE ACTION(CREATE)",
    "EXECUTE SYNTHE OFFSET(0.000000,0.000000) TYPE(ZERO)",
    `EXECUTE ANT OFFSET${zeroOff} TYPE(ZERO)`,
    "WAIT_READY ANT",
    "WAIT RXT",
    "EXECUTE SAM45 ACTION(CREATE)",
    ...box("Preliminary setup for SAM45"),
    "EXECUTE RXT ACTION(LEVEL1ST)",
    "WAIT RXT",
    "EXECUTE SAM45 TYPE(PRE)",
    "WAIT SAM45",
    "EXECUTE RXT ACTION(LEVEL2ND)",
    "WAIT RXT",
    ...box("Zero Point"),
    forest ? "WAIT MULT_MMC" : "WAIT MMC",
    "SET SAM45 INTEG_TIME 1",
    "EXECUTE SAM45 TYPE(ZERO)",
    "WAIT SAM45",
    forest ? "INTERRUPT ANT SYNTHE RXR" : "INTERRUPT ANT SYNTHE",
    "EXECUTE MRG",
  ];
  if (otfPlan) body.push(...otfBody(otfPlan));
  else for (const s of seq) {
    if (s === "calib") body.push(...calib());
    else if (s === "*") body.push(...point("ON POINT", "ON", nextOn()));
    else if (s === "offcal" || s === "last_off") body.push(...point("OFF POINT", "OFF", currentOff()));
    else body.push(...point("OFF POINT", "OFF", nextOff()));
  }
  /**
   * OTF の観測の本体。nobs は、ひな形の中で位置を「次へ進めて返す」「いまのものを返す」を呼んだ順に
   * 進めるので、同じ順に呼ぶ（observation-script v1 の「OTF」）。数の行のコメントも nobs の数え方のまま
   */
  function otfBody(plan: OtfPlan): string[] {
    const offList = plan.seq.filter((c) => /^[1-9]$/.test(c)).map((c) => ({ id: Number(c), p: offs.get(Number(c))! }));
    const pts = plan.points;
    let scanNum = 1;
    let onNum = 1;
    let onId = 1;
    let onIdx = 0;
    let offIdx = 0;
    let offId = 0;
    let onNowP: [number, number] | undefined;
    let onPrevP: [number, number] | undefined;
    let offNowP: [number, number] | undefined;
    // nobs は、作るときに最初の点を1つ読むので、.obpt の先頭に余分な点が入る（SP と同じ）
    points.length = 0;
    points.push(pts[0]!);
    const onNext = () => {
      onPrevP = onNowP;
      const p = pts[onIdx++ % pts.length]!;
      points.push(p);
      onNowP = p;
      return coord(...p);
    };
    const onNow = () => (onNowP ? coord(...onNowP) : onNext());
    const onEnd = () => {
      scanNum++;
      onNum++;
      onId++;
      return onNext();
    };
    const onPrev = () => coord(...onPrevP!);
    const offNext = () => {
      const o = offList[offIdx++ % offList.length]!;
      offId = o.id;
      offNowP = o.p;
      return coord(...o.p);
    };
    const offNow = () => (offNowP ? coord(...offNowP) : offNext());
    const offExecute = () => {
      scanNum++;
      return offNow();
    };
    const shownOn = () => Math.min(plan.totalOn, onNum);
    const tApp = span(t.int("SCAN_T_APP_OTF"));
    const tScan = span(tOn);
    const tTran = span(t.int("T_TRANSIT_OTF"));
    const head = (title: string, id: string) => [
      ...box(title),
      "#",
      `# total scan = ${scanNum} out of ${plan.totalScan}`,
      `# ON scan =  ${shownOn()} out of ${plan.totalOn}`,
      `# scan ID = ${id}`,
      "#",
    ];
    const out: string[] = [...box("Decide Scan Start Time"), "DECIDE MANAGER END_TIME(1,1)", `EXECUTE ANT OFFSET${offNow()} TYPE(R) SPAN(-1)`];
    const calibBlock = () => {
      if (forest) {
        const lines = [...head("CALIB (R)", "RSKY"), `SET SAM45 INTEG_TIME ${calibTinteg}`, "EXECUTE MULT_MMC CMD(LDM1)", `EXECUTE IFATT CMD${ifattCmd}`];
        lines.push(`EXECUTE RXR OFFSET${offNow()} TYPE(R)`, `EXECUTE ANT OFFSET${offExecute()} TYPE(R)`);
        lines.push("WAIT_READY ANT", "WAIT IFATT", "WAIT MULT_MMC", "EXECUTE SAM45 TYPE(R)", "WAIT SAM45", "INTERRUPT ANT RXR", `EXECUTE IFATT CMD${list(fill(16, () => 0))}`);
        lines.push(...box("CALIB (SKY)"), "EXECUTE MULT_MMC CMD(SKYM1)", `EXECUTE RXR OFFSET${offNow()} TYPE(SKY)`, `EXECUTE ANT OFFSET${offNow()} TYPE(SKY)`);
        lines.push("WAIT_READY ANT", "WAIT MULT_MMC", "WAIT IFATT", "EXECUTE SAM45 TYPE(SKY)", "WAIT SAM45", "INTERRUPT ANT RXR");
        return lines;
      }
      const lines = [...head("CALIB (R)", "RSKY "), `SET SAM45 INTEG_TIME ${calibTinteg}`, "EXECUTE MMC CMD(MCL)", `EXECUTE IFATT CMD${ifattCmd}`];
      lines.push(`EXECUTE ANT OFFSET${offExecute()} TYPE(R)`);
      lines.push("WAIT_READY ANT", "WAIT IFATT", "WAIT MMC", "EXECUTE SAM45 TYPE(R)", "WAIT SAM45", "INTERRUPT ANT", `EXECUTE IFATT CMD${list(fill(16, () => 0))}`);
      lines.push(...box("CALIB (SKY)"), "EXECUTE MMC CMD(MOP)", `EXECUTE ANT OFFSET${offNow()} TYPE(SKY)`);
      lines.push("WAIT_READY ANT", "WAIT MMC", "WAIT IFATT", "EXECUTE SAM45 TYPE(SKY)", "WAIT SAM45", "INTERRUPT ANT");
      return lines;
    };
    // FOREST でも、間に挟む OFF（offcal）は FOREST でない形で、RXR の行がない（nobs のまま）
    const offOnly = (trailing: string, withRxr: boolean) => {
      const lines = [...head("OFF POINT", `OFF[${offId}]${trailing}`), `SET SAM45 INTEG_TIME ${tOff}`];
      if (withRxr) lines.push(`EXECUTE RXR OFFSET${offNow()} TYPE(OFF)`);
      lines.push(`EXECUTE ANT OFFSET${offExecute()} TYPE(OFF)`, "WAIT_READY ANT", "EXECUTE SAM45 TYPE(OFF)", "WAIT SAM45", withRxr ? "INTERRUPT ANT RXR" : "INTERRUPT ANT", "#");
      return lines;
    };
    const offBlock = () => {
      const lines = [...head("OFF POINT", `OFF[${offId}]${forest ? "" : " "}`), `SET SAM45 INTEG_TIME ${tOff}`];
      if (forest) {
        lines.push(`EXECUTE RXR OFFSET${offNow()} TYPE(OFF)`, `EXECUTE ANT OFFSET${offExecute()} TYPE(OFF)`);
        lines.push("WAIT_READY ANT", "EXECUTE SAM45 TYPE(OFF)", "WAIT SAM45", "INTERRUPT ANT RXR");
        lines.push(`EXECUTE RXR OFFSET${onNext()} TYPE(TRAN)`, `EXECUTE ANT OFFSET${onNow()} TYPE(TRAN)`);
        lines.push("WAIT_READY ANT", "DECIDE MANAGER START_TIME(1,1)", `SET SAM45 INTEG_TIME ${tOn}`, "INTERRUPT ANT RXR");
        return lines;
      }
      lines.push(`EXECUTE ANT OFFSET${offExecute()} TYPE(OFF)`, "WAIT_READY ANT", "EXECUTE SAM45 TYPE(OFF)", "WAIT SAM45", "INTERRUPT ANT");
      lines.push(`EXECUTE ANT OFFSET${onNext()} TYPE(TRAN)`, "WAIT_READY ANT", "DECIDE MANAGER START_TIME(1,1)", `SET SAM45 INTEG_TIME ${tOn}`, "INTERRUPT ANT");
      return lines;
    };
    const scanBlock = (toOff: boolean) => {
      const lines = head("SCAN", `ON[${onId}]`);
      if (forest) {
        lines.push(`EXECUTE RXR OFFSET(${onNow()},${onNext()}) TYPE(ACC) SPAN${tApp}`);
        lines.push(`EXECUTE ANT OFFSET(${onPrev()},${onNow()}) TYPE(ACC) SPAN${tApp}`);
        lines.push(`EXECUTE RXR OFFSET(${onNow()},${onEnd()}) TYPE(SCAN) SPAN${tScan}`);
        lines.push(`EXECUTE SAM45 TYPE(ON) SYNC_TIME(ANT) SPAN${tScan}`);
        lines.push(`EXECUTE ANT OFFSET(${onPrev()},${onNow()}) TYPE(SCAN) SPAN${tScan}`);
        if (toOff) {
          lines.push(`EXECUTE RXR OFFSET(${onNow()},${offNext()}) TYPE(TRAN) SPAN(0:0:1)`);
          lines.push(`EXECUTE ANT OFFSET(${onNow()},${offNow()}) TYPE(TRAN) SPAN(0:0:1)`);
        } else {
          lines.push(`EXECUTE RXR OFFSET(${onNow()},${onNext()}) TYPE(TRAN) SPAN${tTran}`);
          lines.push(`EXECUTE ANT OFFSET(${onPrev()},${onNow()}) TYPE(TRAN) SPAN${tTran}`);
        }
      } else {
        lines.push(`EXECUTE ANT OFFSET(${onNow()},${onNext()}) TYPE(ACC) SPAN${tApp}`);
        lines.push(`EXECUTE SAM45 TYPE(ON) SYNC_TIME(ANT) SPAN${tScan}`);
        lines.push(`EXECUTE ANT OFFSET(${onNow()},${onEnd()}) TYPE(SCAN) SPAN${tScan}`);
        lines.push(toOff ? `EXECUTE ANT OFFSET(${onNow()},${offNext()}) TYPE(TRAN) SPAN(0:0:1)` : `EXECUTE ANT OFFSET(${onNow()},${onNext()}) TYPE(TRAN) SPAN${tTran}`);
      }
      lines.push("WAIT SAM45");
      return lines;
    };
    for (let r = 0; r < nSeq; r++) {
      plan.seq.forEach((c, k) => {
        const next = plan.seq[k + 1];
        if (c === "calib") out.push(...calibBlock());
        else if (c === "offcal") out.push(...offOnly(" ", false));
        else if (c === "last_off") out.push(...offOnly("", forest));
        else if (c === "*") out.push(...scanBlock(next !== "*"));
        else out.push(...offBlock());
      });
      // くり返しの区切り。位置と数を初めに戻す（ON のいまの点は戻さない）
      scanNum = 1;
      onNum = 1;
      onId = 1;
      onIdx = 0;
      offIdx = 0;
      offNowP = undefined;
      out.push("# repeat");
    }
    return out;
  }
  const tuneMove = [
    ...box("Moving the antenna to the target"),
    "EXECUTE ANT ACTION(CREATE)",
    // .tune の RXR を待つ行は、nobs でコメントになっている
    ...(forest ? [`EXECUTE RXR OFFSET${zeroOff} TYPE(${otf ? "STRT" : "ZERO"})`, "#WAIT_READY RXR"] : []),
    "EXECUTE SYNTHE ACTION(CREATE)",
    "EXECUTE SYNTHE OFFSET(0.000000,0.000000) TYPE(ZERO)",
    `EXECUTE ANT OFFSET${zeroOff} TYPE(ZERO)`,
    "WAIT_READY ANT",
    "WAIT RXT",
  ];
  const devices = ["ANT", "RXT", "IFATT", "SYNTHE", "SAM45", "MRG", "MMC", ...(forest ? ["MULT_MMC", "RXR"] : [])];
  const end = [
    ...box("END"),
    "EXECUTE SAM45 ACTION(CLOSE)",
    "EXECUTE SYNTHE ACTION(CLOSE)",
    ...devices.map((d) => `WAIT ${d}`),
    ...devices.map((d) => `CLOSE ${d}`),
  ];

  const file = (lines: string[]) => `${lines.join("\n")}\n`;
  const common = (tune: boolean) => [
    ...header,
    ...loSwitchBlock,
    ...groupBlocks,
    ...openBlock(tune),
    ...trackBlock,
    ...synthBlocks,
    // FOREST の RXR のブロックは、PSW の .start では RXT の前、.tune と OTF では後
    ...(tune || otf ? [...rxtBlock(tune), ...rxrBlock] : [...rxrBlock, ...rxtBlock(tune)]),
    ...ifBlock,
    ...samBlock,
  ];
  const start = file([...common(false), ...body, ...end]);
  const tune = file([...common(true), ...tuneMove, ...end]);

  // ---- .dat ----
  const dat = file(
    fill(16, (n) => {
      const f = feOfArray(n);
      const name = f === undefined ? "" : fe[f - 1]!;
      if (name === "" || !use[n - 1]) return `${pad2(n)},${"#".padEnd(6)},,`;
      const ifName = ifs[f! - 1]!;
      const sb = ifName.split("-")[0]!;
      if (forest) {
        // スイッチは TM<ビーム><偏波><側帯>。ビームと偏波は Array の番号で決まる。2nd LO は 1 kHz に丸めた値
        const k = (n - 1) % 8;
        const beam = nBeam === 1 ? 1 : nBeam === 2 ? (k < 4 ? 1 : 3) : Math.floor(k / 2) + 1;
        const side = ({ "USB-H": "U2", "USB-L": "U1", "LSB-H": "L2", "LSB-L": "L1" } as Record<string, string>)[ifName] ?? "";
        return `${pad2(n)},${`TM${beam}${k % 2 === 0 ? "H" : "V"}${side}`.padEnd(6)},${sb},${formatFixed(arrays[n - 1]!.lodc / 1e6, 3)}`;
      }
      const ifFreq = signedIf[f! - 1] ?? 0;
      const rest = t.freqHz(`RSFREQ${pad2(n)}`);
      const tr = t.freqHz(`TRFREQ${pad2(f!)}`);
      // 2nd LO [MHz]。静止周波数から計算し、7桁に丸めない
      const lo2 = sb.includes("USB")
        ? (ifFreq + 3e9 + rest - tr) / 1e6
        : sb.includes("LSB")
          ? (Math.abs(ifFreq) + 3e9 - rest + tr) / 1e6
          : 0;
      return `${pad2(n)},${RECEIVERS[name]!.alias1.padEnd(6)},${sb},${lo2 === 0 ? "" : formatFixed(lo2, 3)}`;
    }),
  );

  // ---- .obpt ----
  const obpt = file([
    `# NOBS_VERSION=${opt.version}`,
    `# SCANTYPE=${scanType} ${forest ? 1 : 0} ${beamAngle} ${pyFloatStr(posAngle)} ${nBeam || 1}`,
    `# SOURCE_POSITION_X=${t.text("SRC_POS_X")}`,
    `# SOURCE_POSITION_Y=${t.text("SRC_POS_Y")}`,
    `# SOURCE_COORDINATE_DEFINITION=${onCoordSys.startsWith("RADEC") ? "RADEC" : onCoordSys}`,
    `# SOURCE_COORDINATE_EPOCH=${epochOf(onCoordSys)}`,
    ...points.map((p, i) => `${String(i + 1).padStart(3, "0")}   ${formatFixed(p[0] * 3600, 7)}  ${formatFixed(p[1] * 3600, 7)}`),
  ]);

  return { name: obsName, start, tune, dat, obpt };
}

