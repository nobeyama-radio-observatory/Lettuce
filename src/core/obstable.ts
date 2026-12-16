/**
 * 観測テーブル（nobs の入力の表）を読む。
 *
 * 仕様は nro45-interfaces の observation-table v1。nobs と同じ表を同じように読み、同じ誤りで止まるように作る。
 * ファイルは「ファイル名 → 中身」で受け取るので、DOM を使わず、ブラウザでも Node.js のテストでも動く。
 */

/** 観測テーブルの誤り。key は nobs の記録の「Error <キー>: <文言>」のキー */
export class ObsTableError extends Error {
  readonly key: string;
  constructor(key: string, message: string) {
    super(message);
    this.name = "ObsTableError";
    this.key = key;
  }
}

/** nobs の記録と同じ形の1行 */
export function errorLine(e: ObsTableError): string {
  return `Error ${e.key}: ${e.message}`;
}

/** 必須の項目が空のときの文言。nobs の文言のまま（cases の error-otf-fcal-verbatim） */
export const MUST_BE_INPUT = "check_pre.ItemCheck.: Value must be input ().";

// ---- 行の文法 ----

/**
 * 1つのファイルの行を、書いた順の [キー, 値] にする。空の値も返す（当てるかどうかは呼ぶ側で決める）。
 * - 1文字目が # の行はコメント。行の途中の # は値に入る
 * - 行の前後の空白を除いてから、最初の = の左をキー、次の = までを値とする（2つ目の = から先は捨てる）
 * - = の前の空白はキーに残る（"KEY = v" はキー "KEY " になり、知らないキーとして無視される）
 * - 値が空白で区切って1語なら前後の空白を除き、2語以上なら = の直後からそのまま残す
 */
export function parseTableText(text: string): [string, string][] {
  const items: [string, string][] = [];
  for (const raw of text.split("\n")) {
    if (raw[0] === "#") continue;
    const parts = raw.trim().split("=");
    if (parts.length < 2) continue;
    const key = parts[0]!;
    const v = parts[1]!;
    const words = v.trim().split(/\s+/).filter((w) => w !== "");
    items.push([key, words.length >= 2 ? v : v.trim()]);
  }
  return items;
}

// ---- 選択の項目 ----

const COORD_SYSTEMS = ["RADEC_J2000", "RADEC_B1950", "LB", "HORIZONTAL"];
const BEAM_ANGLES = ["360", "270", "180", "90", "0", "-90", "-180", "-270", "-360"];
const RECEIVERS = ["", "FORESTH", "FORESTV", "T70H", "T70V", "Z45H", "Z45V", "H40", "H22R", "H22L"];
// nobs の選択肢の並び（エラーの文言に出る）。空が2つあるのも nobs のまま
const IF_CHOICES = ["USB-H", "USB-L", "LSB-H", "LSB-L", "", ""];
const RESOLUTIONS = ["", "3.81", "7.63", "15.26", "30.52", "61.04", "122.07", "244.14", "488.28"];
const LINE_SCAN_TYPES = ["SP", "O2", "OTF", "CP", "RA", "GM"];

/** 選択の項目と選択肢。数値の選択（ビームの回転角）は、整数に切り捨ててから照合する */
const CHOICES = new Map<string, { choices: string[]; numeric?: boolean }>();
function choice(keys: string[], choices: string[], numeric = false): void {
  for (const k of keys) CHOICES.set(k, numeric ? { choices, numeric } : { choices });
}
const nums = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(2, "0")}`);

choice(["OBS_TYPE"], ["Line", "Continuum"]);
choice(["SRC_TYPE"], ["EXTRASOLAR", "SOLAR"]);
choice(["VREF"], ["LSR", "HELIO"]);
choice(["VDEF"], ["RAD", "OPT"]);
choice(["SOLAR_SYSTEM_OBJECT"], ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);
choice(["COORD_SYS_SRC", "REF_COORD_SYS"], COORD_SYSTEMS);
choice(["REF_MODE"], ["P-SW", "B-SW"]);
choice(["REF_TYPE"], ["ABSOLUTE", "OFFSET"]);
choice(["SCAN_TYPE"], LINE_SCAN_TYPES);
choice(["SCAN_TYPE_CONT"], ["SPC", "OTFC", "CSC", "RAC"]);
choice(["BEAM_ANGLE_SP", "BEAM_ANGLE_OTF", "BEAM_ANGLE_CP", "BEAM_ANGLE_RA", "BEAM_ANGLE_GM"], BEAM_ANGLES, true);
choice(["BEAM_ANGLE_SP_CONT", "BEAM_ANGLE_OTF_CONT", "BEAM_ANGLE_RA_CONT"], BEAM_ANGLES, true);
choice(["CALIB_MODE_SP", "CALIB_MODE_OTF", "CALIB_MODE_CP", "CALIB_MODE_RA", "CALIB_MODE_GM"], ["RSKY", "LD1", "LDM1SKYM1"]);
choice(["CALIB_MODE_SP_CONT", "CALIB_MODE_CS_CONT", "CALIB_MODE_OTF_CONT", "CALIB_MODE_RA_CONT"], ["LD1"]);
choice(["ON_COORD_SYS_OTF", "ON_COORD_SYS_CP", "ON_COORD_SYS_RA", "ON_COORD_SYS_GM"], COORD_SYSTEMS);
choice(["ON_COORD_SYS_CS_CONT", "ON_COORD_SYS_OTF_CONT", "ON_COORD_SYS_RA_CONT"], COORD_SYSTEMS);
choice(["DIRECTION_OTF", "DIRECTION_GM", "DIRECTION_OTF_CONT"], ["X", "Y"]);
choice(["DUMP_TIME_OTF"], ["0.1", "0.04"]);
choice(["OBS_MODE_CS_CONT"], ["non-pointing", "pointing"]);
choice([...nums("FE", 8), ...nums("FE_CONT_", 4)], RECEIVERS);
choice([...nums("IF", 8), ...nums("IF_CONT_", 4)], IF_CHOICES);
choice(nums("FEID_IF", 16), ["", ...nums("FE", 8)]);
choice(["RES11KHZ", "RES12KHZ", "RES21KHZ", "RES22KHZ"], RESOLUTIONS);

/** nobs が自分で決め、書いた値を使わない項目 */
const FIXED = new Set(["NOBS_VERSION", "GROUP", "DEBUG_TABLE"]);

/** Python の tuple の書き方（エラーの文言に出る） */
function pyTuple(items: string[]): string {
  return `(${items.map((s) => `'${s}'`).join(", ")})`;
}

/** 選択の値を確かめ、当てる値を返す */
function checkChoice(key: string, value: string): string {
  const c = CHOICES.get(key);
  if (!c) return value;
  let v = value;
  if (c.numeric) {
    // 数値として読めない値は 0 になり、小数は切り捨てる（nobs のまま）
    const f = pyFloat(value);
    v = f === undefined ? "0" : String(Math.trunc(f) || 0);
  }
  if (!c.choices.includes(v)) {
    throw new ObsTableError(key, `Value Error: Key(${key})=Value(${v}) is not in Selection${pyTuple(c.choices)}.`);
  }
  return v;
}

// ---- 数の読み方 ----

function pyFloat(s: string): number | undefined {
  const t = s.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return undefined;
  return Number(t);
}

function pyInt(s: string): number | undefined {
  const t = s.trim();
  if (!/^[+-]?\d+$/.test(t)) return undefined;
  return Number(t);
}

/** 角度の読み方（observation-table v1 の「角度と時刻」） */
export type AngleForm = "hour" | "deg90" | "deg360" | "offset";

const MIN_SEC = /^[0-5]?[0-9]$/;
const SEC = /^[0-5]?[0-9](\.[0-9]*)?$/;
const FIRST_WORD: Record<AngleForm, RegExp> = {
  hour: /^\+?([01]?[0-9]|2[0-3])$/,
  deg90: /^[+-]?([0-8]?[0-9]|90)$/,
  deg360: /^\+?([0-2]?[0-9]?[0-9]|3[0-5][0-9]|360)$/,
  // ±180 のつもりだが、nobs と同じく 80〜99 を通さない（observation-table v1 の「移植のときに扱いを決めるもの」の 11）。
  // 移植の最初の版は nobs と同じにする（聞き取り 2026-12-16 問16）
  offset: /^[+-]?([01]?[0-7]?[0-9]|180)$/,
};

/**
 * 空白で区切った「D M S」を度にする。1語目が - で始まれば D − M/60 − S/3600。時の形は 15 倍する。
 * 4語目から先は無視する。範囲は語ごとにだけ確かめる（nobs と同じ）。
 *
 * elpa.ts の parseSexagesimal は「:」区切りを読み、検査も違うので、ここでは別に持つ。
 */
export function parseDms(text: string, form: AngleForm): number {
  const w = text.split(/\s+/).filter((s) => s !== "");
  const [d, m, s] = w;
  if (d === undefined || m === undefined || s === undefined || !FIRST_WORD[form].test(d) || !MIN_SEC.test(m) || !SEC.test(s)) {
    throw new RangeError(`Value ${text} is invalid format/value`);
  }
  const neg = d[0] === "-";
  const v = neg ? Number(d) - Number(m) / 60 - Number(s) / 3600 : Number(d) + Number(m) / 60 + Number(s) / 3600;
  return form === "hour" ? v * 15 : v;
}

// ---- 表の組 ----

export type ObsKind = "line" | "cont";

/** 観測テーブルの中で、ほかのテーブルの名前を指すキーと、その拡張子。読む順に並べる */
const TABLE_KEYS: Record<ObsKind, [string, string][]> = {
  line: [
    ["SOURCE_TABLE", "nsource"],
    ["REFERENCE_TABLE", "nreference"],
    ["SCAN_TABLE", "nscan"],
    ["DEVICE_TABLE", "ndevice"],
  ],
  cont: [
    ["SOURCE_TABLE", "nsource"],
    ["REFERENCE_TABLE", "nreference"],
    ["SCAN_TABLE_CONT", "cscan"],
    ["DEVICE_TABLE_CONT", "cdevice"],
  ],
};

/** 読み込んだ観測テーブルの組。すべてのファイルの行を一つの表にまとめたもの */
export class ObsTable {
  readonly kind: ObsKind;
  /** 読んだファイル名（読んだ順） */
  readonly files: string[];
  /** キーと値（値を当てた順）。空の値は入らない */
  readonly values: Map<string, string>;

  constructor(kind: ObsKind, files: string[], values: Map<string, string>) {
    this.kind = kind;
    this.files = files;
    this.values = values;
  }

  has(key: string): boolean {
    return this.values.has(key);
  }

  /** 文字列。書いていなければ空 */
  text(key: string): string {
    return this.values.get(key) ?? "";
  }

  /** 整数。空なら 0 */
  int(key: string): number {
    const v = this.text(key);
    if (v === "") return 0;
    const n = pyInt(v);
    if (n === undefined) throw new ObsTableError(key, `Value=${v} is invalid. Int value/format`);
    return n;
  }

  /** 小数。空なら 0 */
  float(key: string): number {
    const v = this.text(key);
    if (v === "") return 0;
    const n = pyFloat(v);
    if (n === undefined) throw new ObsTableError(key, `Value=${v} is invalid. Float value/format`);
    return n;
  }

  /** 周波数 [Hz]。書くのは GHz。空なら 0 */
  freqHz(key: string): number {
    return this.float(key) * 1e9;
  }

  /** 真偽。True か ON だけが真。ほかの値は黙って偽（nobs のまま） */
  bool(key: string): boolean {
    const v = this.text(key);
    return v === "True" || v === "ON";
  }

  /** 角度 [度]。空なら 0 */
  angle(key: string, form: AngleForm): number {
    const v = this.text(key);
    if (v === "") return 0;
    try {
      return parseDms(v, form);
    } catch (e) {
      if (e instanceof RangeError) throw new ObsTableError(key, e.message);
      throw e;
    }
  }

  /** 観測名（出力のファイル名） */
  get obsName(): string {
    return this.text(this.kind === "line" ? "OBS_NAME" : "OBS_NAME_CONT");
  }
}

/**
 * 観測テーブルの組を読む。files は「ファイル名 → 中身」。entry は起点のファイル名（例：psw1.nobserve）。
 * nobs と同じく、entry の最初の . より前を観測名とし、拡張子の1文字目が c なら連続波とする。
 * 開くのは <観測名>.nobserve（.cobserve）と、その中の SOURCE_TABLE などが指す <名>.<拡張子>。
 * すべての行を一つの表にまとめ、同じキーは後に読んだものが勝つ。選択の値はここで確かめる。
 */
export function readObsTables(files: Readonly<Record<string, string>>, entry: string): ObsTable {
  const base = entry.slice(entry.lastIndexOf("/") + 1);
  const name = base.split(".")[0] ?? "";
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
  const kind: ObsKind = ext[0] === "c" ? "cont" : "line";
  const values = new Map<string, string>();
  const read: string[] = [];
  if (kind === "line") values.set("OBS_NAME", name);

  const load = (file: string, key: string) => {
    const text = files[file];
    if (text === undefined) throw new ObsTableError(key, `cannnot open ${file}`);
    read.push(file);
    for (const [k, v] of parseTableText(text)) {
      if (v === "" || FIXED.has(k)) continue;
      values.set(k, checkChoice(k, v));
    }
  };

  load(`${name}.${kind === "line" ? "nobserve" : "cobserve"}`, "TC_MESSAGE");
  for (const [key, tableExt] of TABLE_KEYS[kind]) {
    const v = values.get(key);
    if (v === undefined || v === "") throw new ObsTableError(key, `Please input filename (${key})`);
    load(`${v}.${tableExt}`, key);
  }
  return new ObsTable(kind, read, values);
}

// ---- テーブルごとの検査 ----

/** スキャン型ごとの必須のキー（型の名前を末尾に付ける前の形） */
const SCAN_REQUIRED: Record<string, string[]> = {
  SP: ["T_ON", "BEAM_ANGLE", "CALIB_MODE", "CALIB_TINTEG", "CALIB_INTERVAL", "SEQ_PATTERN", "N_SEQUENCE"],
  O2: ["T_ON", "CALIB_TINTEG", "CALIB_INTERVAL", "N_SEQUENCE"],
  OTF: [
    "ON_COORD_SYS", "DX0", "DY0", "SCAN_LENGTH", "SCAN_SPACING", "DIRECTION", "T_ON", "POS_ANGLE", "N_ROW",
    "ROW_BEGIN", "ROW_END", "BEAM_ANGLE", "DUMP_TIME", "T_OFF", "SCAN_T_APP", "T_TRANSIT", "SCAN_T_RETURN",
    "BLOCK_SPACING", "N_BLOCK", "BLOCK_BEGIN", "BLOCK_END", "CALIB_MODE", "CALIB_TINTEG", "CALIB_INTERVAL",
    "SEQ_PATTERN", "N_SEQUENCE",
  ],
  CP: ["T_ON", "ON_COORD_SYS", "GRID_SPACING", "BEAM_ANGLE", "CALIB_MODE", "CALIB_TINTEG", "CALIB_INTERVAL", "N_SEQUENCE"],
  RA: ["T_ON", "ON_COORD_SYS", "BEAM_ANGLE", "CALIB_MODE", "CALIB_TINTEG", "CALIB_INTERVAL", "SEQ_PATTERN", "N_SEQUENCE"],
  GM: [
    "T_ON", "ON_COORD_SYS", "DX0", "DY0", "N_GRID_X", "N_GRID_Y", "DIRECTION", "ROW_BEGIN", "ROW_END", "POS_ANGLE",
    "BEAM_ANGLE", "CALIB_MODE", "CALIB_TINTEG", "CALIB_INTERVAL", "SEQ_PATTERN", "N_SEQUENCE",
  ],
};
/** 型の名前が付かないキー */
const UNSUFFIXED = new Set(["N_GRID_X", "N_GRID_Y"]);

function required(t: ObsTable, keys: string[]): void {
  for (const k of keys) if (!t.has(k)) throw new ObsTableError(k, MUST_BE_INPUT);
}

function checkName(t: ObsTable, key: string, re: RegExp, max: number): void {
  const v = t.text(key);
  if (!re.test(v)) throw new ObsTableError(key, "used improper char(s) or empty");
  if (v.length > max) throw new ObsTableError(key, `length must be <= ${max}`);
}

/**
 * 線スペクトルのテーブルの組を、テーブルごとに確かめる（観測 → 天体 → OFF 点 → スキャン → 装置の順）。
 * 必須の項目、名前の規則、OFF 点の対、装置の V_ の切り替え。最初の誤りで止める。
 */
export function checkLineTables(t: ObsTable): void {
  if (t.kind !== "line") throw new ObsTableError("TC_MESSAGE", "continuum tables are not supported yet");
  // 観測
  required(t, ["OBS_TYPE", "OBS_NAME", "PROJECT", "SOURCE_TABLE", "REFERENCE_TABLE", "SCAN_TABLE", "DEVICE_TABLE"]);
  checkName(t, "OBS_NAME", /^[a-z][a-z0-9_-]*$/, 7);
  for (const k of ["SOURCE_TABLE", "REFERENCE_TABLE", "SCAN_TABLE", "DEVICE_TABLE"]) checkName(t, k, /^[a-z][a-z0-9_-]*$/, 16);
  // 天体
  required(t, ["SRC_TYPE", "SRC_NAME", "VELO", "VREF", "VDEF", "SOLAR_SYSTEM_OBJECT", "COORD_SYS_SRC", "SRC_POS_X", "SRC_POS_Y"]);
  checkName(t, "SRC_NAME", /^[A-Za-z][A-Za-z0-9_+-]*$/, 15);
  t.float("VELO");
  // OFF 点
  required(t, ["REF_TYPE", "REF_COORD_SYS"]);
  let pairs = 0;
  for (let i = 1; i <= 9; i++) {
    const x = `REF_POS_X_0${i}`;
    const y = `REF_POS_Y_0${i}`;
    if (t.has(x) !== t.has(y)) throw new ObsTableError(t.has(x) ? y : x, MUST_BE_INPUT);
    if (t.has(x)) pairs++;
  }
  if (pairs === 0) throw new ObsTableError("REF_POS_X_01", "At least one Value must be input");
  // スキャン
  required(t, ["SCAN_TYPE"]);
  const type = t.text("SCAN_TYPE");
  for (const k of SCAN_REQUIRED[type] ?? []) {
    const key = UNSUFFIXED.has(k) ? k : k === "GRID_SPACING" ? "GRID_SPACING_CP" : `${k}_${type}`;
    required(t, [key]);
  }
  // 装置：V_<KEY> が真なら <KEY> を空にできない。SUBARRAY が偽なら RES12、21、22 は見ない
  const skip = t.bool("SUBARRAY") ? [] : ["RES12KHZ", "RES21KHZ", "RES22KHZ"];
  for (const [k] of t.values) {
    const target = k.slice(2);
    if (k.startsWith("V_") && t.bool(k) && !skip.includes(target) && !t.has(target)) throw new ObsTableError(target, MUST_BE_INPUT);
  }
}
