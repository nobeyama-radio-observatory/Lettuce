/**
 * 仰角と回転角のページの入力を読む。天体の一覧（1行に1天体）と、指示書の天体の表（.nsource）。
 *
 * DOM を使わないので、Node.js のテストでも確かめられる。
 */
import { checkSource, parseSexagesimal, type CoordSystem, type Source } from "../core/elpa.ts";
import { FormError, readNumber, type FormValues } from "./form.ts";

/** 一度に描く天体の数の上限（色の順で見分けられる数） */
export const MAX_SOURCES = 8;

const SYSTEMS: Record<string, CoordSystem> = {
  J2000: "J2000",
  B1950: "B1950",
  GAL: "GAL",
  // 指示書の天体の表（.nsource）の COORD_SYS_SRC の書き方
  RADEC_J2000: "J2000",
  RADEC_B1950: "B1950",
  LB: "GAL",
};

/**
 * 天体の一覧を読む。1行に「名前 座標系 x y」。座標系は J2000、B1950、GAL。
 * x は赤経 [時] か銀経 [度]、y は赤緯か銀緯 [度] で、60進（05:35:14.5）か10進で書く。
 * 空の行と # で始まる行は読まない。
 */
export function parseSourceLines(text: string): Source[] {
  const sources: Source[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    const where = `Sources, line ${i + 1}`;
    const parts = line.split(/\s+/);
    if (parts.length !== 4) throw new FormError(`${where}: write "name system x y" (e.g. "OriKL J2000 05:35:14.5 -05:22:30").`);
    const [name, sys, xs, ys] = parts as [string, string, string, string];
    const system = SYSTEMS[sys.toUpperCase()];
    if (!system) throw new FormError(`${where}: the system must be J2000, B1950 or GAL.`);
    let src: Source;
    try {
      src = { name, system, x: parseSexagesimal(xs), y: parseSexagesimal(ys) };
      checkSource(src);
    } catch (e) {
      if (e instanceof RangeError) throw new FormError(`${where}: ${e.message}.`);
      throw e;
    }
    sources.push(src);
  });
  if (sources.length === 0) throw new FormError("Sources: enter at least one source.");
  if (sources.length > MAX_SOURCES) throw new FormError(`Sources: up to ${MAX_SOURCES} sources at a time.`);
  return sources;
}

/**
 * 指示書の天体の表（.nsource、1行に「キー = 値」）を、天体の一覧の1行に直す。
 * 使うキーは SRC_NAME、COORD_SYS_SRC、SRC_POS_X、SRC_POS_Y（いまの便利ツールと同じ）。
 * 座標は、nobs の書き方（空白区切りの「時（度） 分 秒」）と、「:」区切りと、10進のどれでもよい。
 */
export function nsourceToLine(text: string, fileName: string): string {
  const items = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const eq = raw.indexOf("=");
    if (eq < 0) continue;
    items.set(raw.slice(0, eq).trim(), raw.slice(eq + 1).trim());
  }
  const get = (key: string) => {
    const v = items.get(key);
    if (v === undefined || v === "") throw new FormError(`${fileName}: ${key} is missing.`);
    return v;
  };
  const sys = get("COORD_SYS_SRC");
  if (!(sys.toUpperCase() in SYSTEMS)) throw new FormError(`${fileName}: COORD_SYS_SRC=${sys} is not supported.`);
  const name = get("SRC_NAME").replace(/\s+/g, "_");
  // nobs は座標を空白で区切った「時（度） 分 秒」で書く（例：19 23 39.9）。一覧の1行では「:」区切りに直す
  const pos = (key: string) => get(key).trim().split(/\s+/).join(":");
  return `${name} ${sys} ${pos("SRC_POS_X")} ${pos("SRC_POS_Y")}`;
}

export interface ElpaFormInput {
  sources: Source[];
  /** 回転角の初めの角 [度] */
  offsetDeg: number;
}

export function readElpaForm(values: FormValues): ElpaFormInput {
  return {
    sources: parseSourceLines(values["sources"] ?? ""),
    offsetDeg: readNumber(values, "offset", "Initial angle", { min: -360, max: 360 }),
  };
}
