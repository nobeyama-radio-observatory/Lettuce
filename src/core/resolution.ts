/** 速度の分解能を周波数の分解能に直すための光速 [km/s] */
export const SPEED_OF_LIGHT_KMS = 2.99792458e5;

/** 分解能の指定。周波数 [kHz] か速度 [km/s] のどちらか。 */
export type Resolution =
  | { kind: "frequency"; kHz: number }
  | { kind: "velocity"; kms: number };

/**
 * 分解能を周波数の幅 [Hz] で返す。速度は、観測の周波数を静止周波数として直す
 * （赤方偏移の大きい天体では誤差が出る。Time Estimator のページの注意）。
 */
export function resolutionHz(resolution: Resolution, frequencyGHz: number): number {
  const hz =
    resolution.kind === "frequency"
      ? resolution.kHz * 1e3
      : Math.abs((frequencyGHz * 1e9 * resolution.kms) / SPEED_OF_LIGHT_KMS);
  if (!Number.isFinite(hz) || hz <= 0) {
    throw new RangeError(`分解能は正の値: ${JSON.stringify(resolution)}`);
  }
  return hz;
}
