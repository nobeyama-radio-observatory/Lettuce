import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { airmass, correctTsys, findBand, type AtmosphereTable } from "./atmosphere.ts";

const table: AtmosphereTable = JSON.parse(
  readFileSync(new URL("../../data/atmosphere.json", import.meta.url), "utf8"),
);

// 期待値は式から別に計算した値（Python の math で計算）
const close = (actual: number, expected: number, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.abs(expected), `${actual} != ${expected}`);

test("エアマスは 1 / sin(仰角)", () => {
  close(airmass(90), 1);
  close(airmass(30), 2);
  close(airmass(70), 1.0641777724759123);
});

test("仰角の範囲の外は投げる", () => {
  assert.throws(() => airmass(0), RangeError);
  assert.throws(() => airmass(-5), RangeError);
  assert.throws(() => airmass(91), RangeError);
  assert.throws(() => airmass(Number.NaN), RangeError);
});

test("周波数の帯を引く。境界は後の帯", () => {
  assert.equal(findBand(table, 20)?.tauWinter, 0.07);
  assert.equal(findBand(table, 46)?.tauWinter, 0.07);
  assert.equal(findBand(table, 100)?.tauMean, 0.18);
  assert.equal(findBand(table, 112)?.tauMean, 0.31);
  assert.equal(findBand(table, 116)?.tauMean, 0.31);
  assert.equal(findBand(table, 114)?.tauMean, 0.31);
  assert.equal(findBand(table, 60), undefined);
  assert.equal(findBand(table, 120), undefined);
});

test("Tsys の補正", () => {
  close(correctTsys(table, 200, 100, 80), 218.17950843992895);
  close(correctTsys(table, 150, 30, 40), 162.66863747050047);
  close(correctTsys(table, 200, 112, 80), 216.8011353243946);
});

test("補正できない入力は投げる", () => {
  assert.throws(() => correctTsys(table, 200, 60, 80), RangeError);
  assert.throws(() => correctTsys(table, 0, 100, 80), RangeError);
  assert.throws(() => correctTsys(table, 200, 100, 0), RangeError);
});
