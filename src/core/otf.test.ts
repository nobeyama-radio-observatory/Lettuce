import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateOtf, OtfInputError, type OtfInput } from "./otf.ts";
import { close, loadAtmosphere } from "./test-helpers.ts";

const atm = loadAtmosphere();

const single: OtfInput = {
  receiver: "single", polarizations: 2, frequencyGHz: 110, maxElevationDeg: 60,
  lengthAlongArcsec: 600, lengthAcrossArcsec: 600, scanSec: 20, dumpSec: 0.1, onsPerOff: 1,
  separationArcsec: 5, gridArcsec: 7.5, offSeparationArcmin: 10, tsysK: 200,
  convolution: "Spheroidal", resolution: { kind: "frequency", kHz: 100 },
};

// 期待値は、いまのツールの Python のプログラムの式を Python 3 で書き直して計算した値
test("1ビーム", () => {
  const r = estimateOtf(atm, single);
  close(r.hpbwArcsec, 15.084545454545454);
  close(r.scanStepArcsec, 3);
  assert.equal(r.rows, 121);
  close(r.onTotalMin, 40.333333333333336);
  assert.equal(r.tappSec, 6);
  assert.equal(r.ttranSec, 6);
  assert.equal(r.ttranOffSec, 9);
  close(r.overheadSec, 24);
  close(r.offSecRaw, 10.592450141492288);
  assert.equal(r.offSec, 11);
  close(r.obsTotalMin, 118.31111111111112);
  close(r.onFraction, 0.34090909090909094);
  close(r.cellOnSec, 7.65);
  close(r.cellOffSec, 33);
  close(r.tsysObsK, 223.71825364404012);
  close(r.noisePerCellK, 0.3225977513547699);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.overlapArcsec, undefined);
});

test("FOREST、速度の分解能、1ダンプの移動の注意", () => {
  const r = estimateOtf(atm, {
    receiver: "forest", polarizations: 2, frequencyGHz: 100, maxElevationDeg: 70,
    lengthAlongArcsec: 1200, lengthAcrossArcsec: 900, scanSec: 20, dumpSec: 0.1, onsPerOff: 2,
    separationArcsec: 5.5, gridArcsec: 5.5, offSeparationArcmin: 30, tsysK: 150,
    convolution: "Bessel*Gauss", resolution: { kind: "velocity", kms: 0.5 },
  });
  close(r.hpbwArcsec, 16.593);
  assert.equal(r.rows, 165);
  assert.equal(r.tappSec, 9);
  assert.equal(r.ttranSec, 8);
  assert.equal(r.ttranOffSec, 11);
  close(r.overheadSec, 24);
  assert.equal(r.offSec, 6);
  close(r.obsTotalMin, 137.86666666666667);
  close(r.cellOnSec, 3.1533333333333333);
  close(r.cellOffSec, 48);
  close(r.tsysObsK, 165.07687815784448);
  close(r.noisePerCellK, 0.26703017128786644);
  assert.deepEqual(r.overlapArcsec, [1150, 850]);
  assert.equal(r.warnings.length, 1);
});

test("観測できない入力は OtfInputError", () => {
  // スキャンの間隔が HPBW の 1/2 を超える
  assert.throws(() => estimateOtf(atm, { ...single, separationArcsec: 10 }), OtfInputError);
  // 1ダンプの移動が HPBW の 1/2 を超える
  assert.throws(() => estimateOtf(atm, { ...single, lengthAlongArcsec: 3000, scanSec: 10 }), OtfInputError);
  // 0.04 秒のダンプでスキャンに沿った長さが範囲の外
  assert.throws(() => estimateOtf(atm, { ...single, dumpSec: 0.04 }), OtfInputError);
  // 仰角の高いところで速すぎる
  assert.throws(
    () => estimateOtf(atm, { ...single, frequencyGHz: 22, lengthAlongArcsec: 3600, scanSec: 10, maxElevationDeg: 80, separationArcsec: 20 }),
    OtfInputError,
  );
});

test("入力の誤りは RangeError", () => {
  assert.throws(() => estimateOtf(atm, { ...single, scanSec: 0 }), RangeError);
  assert.throws(() => estimateOtf(atm, { ...single, onsPerOff: 0 }), RangeError);
});
