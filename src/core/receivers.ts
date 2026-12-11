/**
 * 受信機の表（data/receivers.json）。
 *
 * 値は公開資料に文字で書かれているものだけで、書かれていない値は null。
 * 計算で null の値が要るときは、呼ぶ側が利用者に入力を求める。
 */

export type Offered = "提供" | "リスクシェアで提供" | "所内のみ" | "提供停止";

export interface Receiver {
  /** nro-45m-receivers の台帳の id */
  id: string;
  name: string;
  offered: Offered;
  /** RF の範囲 [GHz] */
  rfGHz: [number, number] | null;
  beams: number | null;
  beamSeparationArcsec: number | null;
  polarizations: string[] | null;
  sideband: string | null;
  /** IF の範囲 [GHz] */
  ifGHz: [number, number] | null;
  /** 典型的な Tsys [K] */
  tsysTypicalK: number | null;
  hpbwArcsec: number | null;
  /** 回転の範囲 [度] */
  rotationRangeDeg: [number, number] | null;
  /** 項目の名前（読点でつないでよい）から出典への対応 */
  sources: Record<string, string>;
  note?: string;
}

export interface ReceiverTable {
  source: { checked: string; note?: string };
  receivers: Receiver[];
}

const FIELDS = [
  "offered",
  "rfGHz",
  "beams",
  "beamSeparationArcsec",
  "polarizations",
  "sideband",
  "ifGHz",
  "tsysTypicalK",
  "hpbwArcsec",
  "rotationRangeDeg",
] as const;

/** 値が入っているのに出典のない項目の名前を返す。表が正しければ空。 */
export function fieldsWithoutSource(receiver: Receiver): string[] {
  const covered = new Set(
    Object.keys(receiver.sources).flatMap((key) => key.split("、").map((s) => s.trim())),
  );
  return FIELDS.filter((f) => receiver[f] !== null && !covered.has(f));
}

/** 周波数 [GHz] を受けられる受信機を返す。RF の範囲が分からない受信機は含めない。 */
export function receiversCovering(table: ReceiverTable, frequencyGHz: number): Receiver[] {
  return table.receivers.filter(
    (r) => r.rfGHz !== null && frequencyGHz >= r.rfGHz[0] && frequencyGHz <= r.rfGHz[1],
  );
}
