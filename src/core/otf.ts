/**
 * OTF 観測の時間と雑音の見積もり。
 *
 * 式と定数はいまのツール（Time Estimator の OTF）の Python のプログラムから移した（docs/sources.md）。
 */
import { correctTsys, type AtmosphereTable } from "./atmosphere.ts";
import { resolutionHz, type Resolution } from "./resolution.ts";

/** 畳み込みの関数と、その係数 η */
export const CONVOLUTION_ETA = {
  "Bessel*Gauss": 4.3,
  "Sinc*Gauss": 1.2,
  Gauss: 6.3,
  Pillbox: 1.0,
  Spheroidal: 10.2,
} as const;
export type Convolution = keyof typeof CONVOLUTION_ETA;

/** 較正の係数 */
const F_CAL = 16 / 15;
/** 量子化の能率 */
const ETA_Q = 0.88;
/** FOREST のビームの間隔 [秒角] */
const FOREST_BEAM_SEPARATION_ARCSEC = 50;
/** HPBW [秒角] ≒ HPBW_COEFFICIENT / 周波数 [GHz] */
const HPBW_COEFFICIENT = 1659.3;

/**
 * アンテナの速さ [秒角/秒] ごとの、助走の時間 tapp と、行の移りの時間 ttran [秒]。
 * ttran が 99 の行は、仰角の高いところで速すぎて観測できない。
 */
const VANT = [20, 30, 40, 60, 80, 100, 120, 140, 160, 180, 200, 250, 280, 300, 310, 350, 380, 420, 450, 460, 480, 530, 600, 670, 750, 820, 890, 960];
const TAPP = [4, 4, 5, 5, 6, 6, 7, 7, 7, 7, 9, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 11, 11, 13, 14];
const TTRAN = [4, 4, 5, 5, 6, 6, 6, 8, 8, 8, 8, 8, 8, 8, 8, 10, 12, 12, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
const TTRAN_TOO_FAST = 99;

export interface OtfInput {
  receiver: "single" | "forest";
  polarizations: 1 | 2;
  frequencyGHz: number;
  maxElevationDeg: number;
  /** スキャンに沿ったマップの長さ [秒角] */
  lengthAlongArcsec: number;
  /** スキャンに直交するマップの長さ [秒角] */
  lengthAcrossArcsec: number;
  /** 1スキャンの時間 [秒] */
  scanSec: number;
  /** ダンプ時間 [秒] */
  dumpSec: 0.1 | 0.04;
  /** OFF あたりの ON（スキャン）の数 */
  onsPerOff: number;
  /** スキャンの間隔 [秒角] */
  separationArcsec: number;
  /** マップの格子 [秒角] */
  gridArcsec: number;
  /** マップの中心からの OFF 点の離れ [分角] */
  offSeparationArcmin: number;
  tsysK: number;
  convolution: Convolution;
  resolution: Resolution;
}

export interface OtfResult {
  hpbwArcsec: number;
  /** スキャンの速さ [秒角/秒] */
  scanSpeedArcsecPerSec: number;
  /** 1ダンプあたりの移動 [秒角] */
  scanStepArcsec: number;
  /** FOREST の、4ビームが重なる範囲 [秒角]（スキャン方向、直交方向） */
  overlapArcsec?: [number, number];
  rows: number;
  /** ON の総時間 [分] */
  onTotalMin: number;
  tappSec: number;
  ttranSec: number;
  ttranOffSec: number;
  overheadSec: number;
  /** OFF の積分時間 [秒]（丸める前と後） */
  offSecRaw: number;
  offSec: number;
  /** 観測の総時間 [分] */
  obsTotalMin: number;
  /** ON の時間の割合 */
  onFraction: number;
  /** 格子ごとの ON と OFF の積分時間 [秒] */
  cellOnSec: number;
  cellOffSec: number;
  tsysObsK: number;
  /** 1回の観測（指示書1本）あたりの、格子ごとの雑音 [K]（Ta*） */
  noisePerCellK: number;
  /** 注意（観測はできるが、見直したほうがよい） */
  warnings: string[];
}

/** 観測できない入力。message は利用者に見せる */
export class OtfInputError extends Error {
  override name = "OtfInputError";
}

function positive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} は正の値: ${value}`);
}

export function estimateOtf(atmosphere: AtmosphereTable, input: OtfInput): OtfResult {
  positive("スキャンに沿った長さ", input.lengthAlongArcsec);
  positive("スキャンに直交する長さ", input.lengthAcrossArcsec);
  positive("1スキャンの時間", input.scanSec);
  positive("スキャンの間隔", input.separationArcsec);
  positive("マップの格子", input.gridArcsec);
  positive("OFF 点の離れ", input.offSeparationArcmin);
  if (!Number.isInteger(input.onsPerOff) || input.onsPerOff <= 0) {
    throw new RangeError(`OFF あたりの ON の数は正の整数: ${input.onsPerOff}`);
  }
  const warnings: string[] = [];
  const beams = input.receiver === "forest" ? 4 : 1;
  const eta = CONVOLUTION_ETA[input.convolution];
  const dfHz = resolutionHz(input.resolution, input.frequencyGHz);

  // 0.04 秒のダンプでは、スキャンに沿った長さに範囲がある
  if (input.dumpSec === 0.04) {
    const [lo, hi] = input.receiver === "forest" ? [1850, 3650] : [1800, 3600];
    if (input.lengthAlongArcsec < lo || input.lengthAlongArcsec > hi) {
      throw new OtfInputError(`0.04 秒のダンプでは、スキャンに沿った長さは ${lo}〜${hi} 秒角`);
    }
  }

  const overlapArcsec: [number, number] | undefined =
    input.receiver === "forest"
      ? [
          input.lengthAlongArcsec - FOREST_BEAM_SEPARATION_ARCSEC,
          input.lengthAcrossArcsec - FOREST_BEAM_SEPARATION_ARCSEC,
        ]
      : undefined;

  const scanSpeedArcsecPerSec = input.lengthAlongArcsec / input.scanSec;
  const scanStepArcsec = scanSpeedArcsecPerSec * input.dumpSec;
  const hpbwArcsec = HPBW_COEFFICIENT / input.frequencyGHz;

  if (scanStepArcsec > hpbwArcsec / 2) {
    throw new OtfInputError(`1ダンプの移動（${scanStepArcsec} 秒角）が HPBW の 1/2 を超える（HPBW ≒ ${hpbwArcsec.toFixed(1)} 秒角）`);
  } else if (scanStepArcsec > hpbwArcsec / 3) {
    warnings.push(`1ダンプの移動（${scanStepArcsec} 秒角）が HPBW の 1/3 を超える（HPBW ≒ ${hpbwArcsec.toFixed(1)} 秒角）`);
  }
  if (input.separationArcsec > hpbwArcsec / 2) {
    throw new OtfInputError(`スキャンの間隔（${input.separationArcsec} 秒角）が HPBW の 1/2 を超える（HPBW ≒ ${hpbwArcsec.toFixed(1)} 秒角）`);
  } else if (input.separationArcsec > hpbwArcsec / 3) {
    warnings.push(`スキャンの間隔（${input.separationArcsec} 秒角）が HPBW の 1/3 を超える（HPBW ≒ ${hpbwArcsec.toFixed(1)} 秒角）`);
  }

  const rows = Math.ceil(input.lengthAcrossArcsec / input.separationArcsec + 1);
  const onTotalMin = (input.scanSec * rows) / 60;

  // アンテナの速さから、助走と行の移りの時間を表で引く
  const elRad = (input.maxElevationDeg * Math.PI) / 180;
  const vant = (scanSpeedArcsecPerSec + 15) / Math.cos(elRad);
  let tappSec = 4;
  let ttranSec = 4;
  for (let i = 0; i < VANT.length - 1; i++) {
    if (vant > VANT[i]!) {
      tappSec = TAPP[i + 1]!;
      ttranSec = TTRAN[i + 1]!;
    }
  }
  if (ttranSec === TTRAN_TOO_FAST) {
    throw new OtfInputError("仰角の高いところで、スキャンの速さが限度を超える。スキャンに沿った長さか、1スキャンの時間を見直す");
  }

  const n = input.onsPerOff;
  const ttranOffSec = Math.ceil(4.41 * input.offSeparationArcmin ** 0.263);
  const overheadSec = (2 * ttranOffSec) / n + tappSec + ((n - 1) / n) * ttranSec;

  const offSecRaw = Math.sqrt(
    ((input.scanSec + overheadSec) * eta * n * input.gridArcsec * input.scanSec) / input.lengthAlongArcsec,
  );
  const offSec = Math.trunc(offSecRaw + 0.5);
  const obsTotalSec = rows * (input.scanSec + offSec / n + overheadSec) * F_CAL;

  const cellOnSec =
    (beams * input.polarizations * eta * input.scanSec * input.gridArcsec * input.gridArcsec) /
    input.lengthAlongArcsec /
    input.separationArcsec;
  const cellOffSec = (beams * input.polarizations * offSec * input.gridArcsec) / input.separationArcsec;

  const tsysObsK = correctTsys(atmosphere, input.tsysK, input.frequencyGHz, input.maxElevationDeg);
  const noisePerCellK = (tsysObsK / ETA_Q / Math.sqrt(dfHz)) * Math.sqrt(1 / cellOnSec + 1 / cellOffSec);

  return {
    hpbwArcsec,
    scanSpeedArcsecPerSec,
    scanStepArcsec,
    ...(overlapArcsec ? { overlapArcsec } : {}),
    rows,
    onTotalMin,
    tappSec,
    ttranSec,
    ttranOffSec,
    overheadSec,
    offSecRaw,
    offSec,
    obsTotalMin: obsTotalSec / 60,
    onFraction: onTotalMin / (obsTotalSec / 60),
    cellOnSec,
    cellOffSec,
    tsysObsK,
    noisePerCellK,
    warnings,
  };
}
