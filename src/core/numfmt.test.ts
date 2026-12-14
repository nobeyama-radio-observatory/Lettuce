import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFixed, formatFreq, formatSci, roundHalfAway, roundHalfEven } from "./numfmt.ts";

test("formatFixed は Python の {:.nf} と同じ", () => {
  assert.equal(formatFixed(322.7673333333333, 6), "322.767333");
  assert.equal(formatFixed(0.16666666666666666, 6), "0.166667");
  assert.equal(formatFixed(0, 7), "0.0000000");
  assert.equal(formatFixed(-0, 6), "-0.000000");
  assert.equal(formatFixed(22000, 1), "22000.0");
  assert.equal(formatFixed(9122, 3), "9122.000");
  assert.equal(formatFixed(245760, 0), "245760");
  // ちょうど半分は偶数の側（toFixed は大きいほうへ丸める）
  assert.equal(formatFixed(0.0078125, 6), "0.007812");
  assert.equal(formatFixed(0.0234375, 6), "0.023438");
  assert.equal(formatFixed(2.5, 0), "2");
  assert.equal(formatFixed(-1.5, 0), "-2");
  // 正確な10進で見ると半分より下（2.675 は 2.67499999…）
  assert.equal(formatFixed(2.675, 2), "2.67");
});

test("formatSci は Python の {:.nE} と同じ", () => {
  assert.equal(formatSci(43e9, 6), "4.300000E+10");
  assert.equal(formatSci(-6e9, 6), "-6.000000E+09");
  assert.equal(formatSci(0, 6), "0.000000E+00");
  assert.equal(formatSci(1e-5, 6), "1.000000E-05");
  assert.equal(formatSci(9999999.5, 6), "1.000000E+07");
  // ちょうど半分は偶数の側
  assert.equal(formatSci(43122225000, 6), "4.312222E+10");
  assert.equal(formatSci(43122235000, 6), "4.312224E+10");
});

test("formatFreq は有効数字7桁から 0 を削る（observation-script v1）", () => {
  assert.equal(formatFreq(43e9), "4.3E10");
  assert.equal(formatFreq(6e9), "6.0E9");
  assert.equal(formatFreq(-6e9), "-6.0E9");
  assert.equal(formatFreq(1.25e8), "1.25E8");
  assert.equal(formatFreq(6.25e7), "6.25E7");
  assert.equal(formatFreq(43059520000.00001), "4.305952E10");
  assert.equal(formatFreq(88631847000), "8.863185E10");
  assert.equal(formatFreq(230538000000), "2.30538E11");
  assert.equal(formatFreq(0), "0");
  // 指数が 0 のときは nobs のまま "E" だけが残る
  assert.equal(formatFreq(5), "5.0E");
});

test("丸め", () => {
  assert.equal(roundHalfAway(9121999999.9, -3), 9122000000);
  assert.equal(roundHalfAway(9122500000, -3), 9122500000);
  assert.equal(roundHalfAway(1500, -3), 2000);
  assert.equal(roundHalfAway(2500, -3), 3000);
  assert.equal(roundHalfAway(-2500, -3), -3000);
  assert.equal(roundHalfEven(2.5), 2);
  assert.equal(roundHalfEven(3.5), 4);
  assert.equal(roundHalfEven(-2.5), -2);
  assert.equal(roundHalfEven(3.4), 3);
});
