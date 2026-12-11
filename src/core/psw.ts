/**
 * 位置スイッチ（PSW）の観測時間の見積もり。
 *
 * 式はいまのツール（Time Estimator の PSW）の Python のプログラムから移した（docs/sources.md）。
 */
import { correctTsys, type AtmosphereTable } from "./atmosphere.ts";
import { resolutionHz, type Resolution } from "./resolution.ts";

export interface PswInput {
  /** single：1ビームの ON-OFF。twoBeam：FOREST の2ビームで ON と OFF を入れ替える（ON-ON） */
  mode: "single" | "twoBeam";
  /** 偏波の数（1 か 2） */
  polarizations: 1 | 2;
  /** 入力の Tsys [K]（冬に仰角 70 度で測った典型的な値） */
  tsysK: number;
  /** 目標の雑音 [K]（Ta*、1σ） */
  trmsK: number;
  /** 異なる ON 点の数 */
  onPoints: number;
  /** 1スキャンの積分時間 [秒] */
  integrationSec: number;
  /** OFF あたりの ON の数。single のときだけ使う */
  onsPerOff?: number;
  /** 天体の最も高い仰角 [度] */
  maxElevationDeg: number;
  frequencyGHz: number;
  resolution: Resolution;
}

export interface PswResult {
  /** 補正後の Tsys [K] */
  tsysObsK: number;
  /** 1つの ON 点に要るスキャンの数 */
  scansPerPoint: number;
  /** 総時間 [秒]。ポインティングとチューニングの時間を含まない */
  totalSec: number;
}

/** 1スキャンに付く付帯の時間 [秒]（single：ON と OFF の切り替え、twoBeam：ビームの切り替え） */
const OVERHEAD_SEC = { single: 10, twoBeam: 7 } as const;

function positive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} は正の値: ${value}`);
}

function positiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) throw new RangeError(`${name} は正の整数: ${value}`);
}

export function estimatePsw(atmosphere: AtmosphereTable, input: PswInput): PswResult {
  positive("目標の雑音", input.trmsK);
  positive("積分時間", input.integrationSec);
  positiveInteger("ON 点の数", input.onPoints);

  const tsysObsK = correctTsys(atmosphere, input.tsysK, input.frequencyGHz, input.maxElevationDeg);
  const dfHz = resolutionHz(input.resolution, input.frequencyGHz);

  // ON-OFF の雑音：Trms = sqrt(2) Tsys / sqrt(Δf t N n_pol) を N について解き、切り上げる
  const scansPerPoint = Math.ceil(
    (2 * tsysObsK * tsysObsK) /
      (input.trmsK * input.trmsK * input.integrationSec * dfHz * input.polarizations),
  );

  let totalSec: number;
  if (input.mode === "single") {
    const n = input.onsPerOff;
    if (n === undefined) throw new RangeError("single では OFF あたりの ON の数が要る");
    positiveInteger("OFF あたりの ON の数", n);
    totalSec = Math.ceil(
      ((input.integrationSec + OVERHEAD_SEC.single) * (n + 1) * scansPerPoint * input.onPoints) / n,
    );
  } else {
    totalSec = Math.ceil((input.integrationSec + OVERHEAD_SEC.twoBeam) * scansPerPoint * input.onPoints);
  }
  return { tsysObsK, scansPerPoint, totalSec };
}
