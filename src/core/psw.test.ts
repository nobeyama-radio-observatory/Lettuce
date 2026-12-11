import { test } from "node:test";
import assert from "node:assert/strict";
import { estimatePsw, type PswInput } from "./psw.ts";
import { close, loadAtmosphere } from "./test-helpers.ts";

const atm = loadAtmosphere();

// 期待値は、いまのツールの Python のプログラムの式を Python 3 で書き直して計算した値
test("1ビーム、周波数の分解能", () => {
  const r = estimatePsw(atm, {
    mode: "single", polarizations: 2, tsysK: 200, trmsK: 0.02, onPoints: 1, integrationSec: 20,
    onsPerOff: 1, maxElevationDeg: 60, frequencyGHz: 110, resolution: { kind: "frequency", kHz: 1000 },
  });
  close(r.tsysObsK, 223.71825364404012);
  assert.equal(r.scansPerPoint, 7);
  assert.equal(r.totalSec, 420);
});

test("1ビーム、速度の分解能、複数の点", () => {
  const r = estimatePsw(atm, {
    mode: "single", polarizations: 1, tsysK: 150, trmsK: 0.05, onPoints: 3, integrationSec: 20,
    onsPerOff: 2, maxElevationDeg: 45, frequencyGHz: 36, resolution: { kind: "velocity", kms: 0.1 },
  });
  close(r.tsysObsK, 160.38292004621633);
  assert.equal(r.scansPerPoint, 86);
  assert.equal(r.totalSec, 11610);
});

test("2ビーム（ON-ON）", () => {
  const r = estimatePsw(atm, {
    mode: "twoBeam", polarizations: 2, tsysK: 180, trmsK: 0.03, onPoints: 2, integrationSec: 20,
    maxElevationDeg: 70, frequencyGHz: 100, resolution: { kind: "frequency", kHz: 500 },
  });
  close(r.tsysObsK, 198.09225378941338);
  assert.equal(r.scansPerPoint, 5);
  assert.equal(r.totalSec, 270);
});

test("入力の誤りは投げる", () => {
  const base: PswInput = {
    mode: "single", polarizations: 2, tsysK: 200, trmsK: 0.02, onPoints: 1, integrationSec: 20,
    onsPerOff: 1, maxElevationDeg: 60, frequencyGHz: 110, resolution: { kind: "frequency", kHz: 1000 },
  };
  assert.throws(() => estimatePsw(atm, { ...base, trmsK: 0 }), RangeError);
  assert.throws(() => estimatePsw(atm, { ...base, onPoints: 1.5 }), RangeError);
  const { onsPerOff: _omit, ...noRatio } = base;
  assert.throws(() => estimatePsw(atm, noRatio), RangeError);
  assert.throws(() => estimatePsw(atm, { ...base, resolution: { kind: "frequency", kHz: 0 } }), RangeError);
});
