/**
 * 大気による Tsys の補正。
 *
 * 式と値の出典は docs/sources.md の「積分時間の見積もり」。
 * この中核は、ブラウザでもテストでも動くよう、Node.js の API と DOM を使わない。
 */

/** 周波数帯ごとの光学的厚み。 */
export interface AtmosphereBand {
  /** 帯の下端 [GHz]（含む） */
  minGHz: number;
  /** 帯の上端 [GHz]（含む） */
  maxGHz: number;
  /** 冬の光学的厚み（入力の Tsys を測った条件） */
  tauWinter: number;
  /** 観測の期の平均の光学的厚み */
  tauMean: number;
}

/** 大気の表（data/atmosphere.json）。 */
export interface AtmosphereTable {
  source: { url: string; checked: string; season: string; note?: string };
  /** 入力の Tsys を測った仰角 [度] */
  referenceElevationDeg: number;
  bands: AtmosphereBand[];
}

/**
 * 仰角から大気の量（エアマス）を求める。平行平板の近似で 1 / sin(仰角)。
 *
 * 出典のページの sec(EL_max)、sec(20°) は天頂角の sec で、1 / sin(仰角) と同じ値である。
 * いまのツールの Python のプログラムも、天頂角 z = 90° − 仰角 の 1 / cos(z) で計算している。
 */
export function airmass(elevationDeg: number): number {
  if (!Number.isFinite(elevationDeg) || elevationDeg <= 0 || elevationDeg > 90) {
    throw new RangeError(`仰角は 0 度より大きく 90 度以下: ${elevationDeg}`);
  }
  return 1 / Math.sin((elevationDeg * Math.PI) / 180);
}

/**
 * 周波数の入る帯を返す。帯は下端を含み上端を含まない。境界の値（112 GHz など）は後の帯に入る。
 * どの帯の下端にも入らない上端の値（46 GHz、116 GHz）は、その帯に入る。
 * いまのツールの Python のプログラムと同じ扱い（docs/sources.md）。
 * どの帯にも入らなければ undefined。
 */
export function findBand(table: AtmosphereTable, frequencyGHz: number): AtmosphereBand | undefined {
  return (
    table.bands.find((b) => frequencyGHz >= b.minGHz && frequencyGHz < b.maxGHz) ??
    table.bands.find((b) => frequencyGHz === b.maxGHz)
  );
}

/**
 * 入力の Tsys を、観測の期の平均の大気と、天体の最も高い仰角の条件に補正する。
 *
 * Tsys_obs = Tsys_input × exp[τ_Mean × X(EL_max) − τ_Winter × X(EL_ref)]
 * X はエアマス、EL_ref は入力の Tsys を測った仰角（70 度）。
 */
export function correctTsys(
  table: AtmosphereTable,
  tsysInputK: number,
  frequencyGHz: number,
  maxElevationDeg: number,
): number {
  if (!Number.isFinite(tsysInputK) || tsysInputK <= 0) {
    throw new RangeError(`Tsys は正の値: ${tsysInputK}`);
  }
  const band = findBand(table, frequencyGHz);
  if (band === undefined) {
    throw new RangeError(`大気の表にない周波数: ${frequencyGHz} GHz`);
  }
  const exponent =
    band.tauMean * airmass(maxElevationDeg) - band.tauWinter * airmass(table.referenceElevationDeg);
  return tsysInputK * Math.exp(exponent);
}
