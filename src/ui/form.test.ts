import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FormError, readNumber, readOtfForm, readPswForm, type FormValues } from "./form.ts";
import type { ReceiverTable } from "../core/receivers.ts";
import { loadAtmosphere } from "../core/test-helpers.ts";

const atm = loadAtmosphere();
const rx: ReceiverTable = JSON.parse(readFileSync(new URL("../../data/receivers.json", import.meta.url), "utf8"));

const psw: FormValues = {
  mode: "single", pol: "2", tsys: "200", trms: "0.02", points: "1", integ: "20", nrat: "1",
  maxel: "60", freq: "110", restype: "frequency", freqres: "1000", velores: "",
};

test("数の欄を読む", () => {
  assert.equal(readNumber({ a: " 1.5 " }, "a", "A"), 1.5);
  assert.equal(readNumber({ a: "2e3" }, "a", "A"), 2000);
  for (const bad of ["", "abc", "1,5", "0x10", "Infinity", "1.2.3"]) {
    assert.throws(() => readNumber({ a: bad }, "a", "A"), FormError, bad);
  }
  assert.throws(() => readNumber({ a: "0" }, "a", "A", { min: 0, exclusiveMin: true }), FormError);
  assert.throws(() => readNumber({ a: "1.5" }, "a", "A", { integer: true }), FormError);
  assert.throws(() => readNumber({ a: "81" }, "a", "A", { max: 80 }), FormError);
});

test("PSW のフォームを読む", () => {
  const input = readPswForm(psw, atm, rx);
  assert.equal(input.mode, "single");
  assert.equal(input.polarizations, 2);
  assert.equal(input.onsPerOff, 1);
  assert.deepEqual(input.resolution, { kind: "frequency", kHz: 1000 });
});

test("2ビームでは OFF あたりの ON の数を読まない。周波数は FOREST の範囲", () => {
  const { nrat: _omit, ...v } = psw;
  const input = readPswForm({ ...v, mode: "twoBeam" }, atm, rx);
  assert.equal(input.onsPerOff, undefined);
  assert.throws(() => readPswForm({ ...v, mode: "twoBeam", freq: "75" }, atm, rx), FormError);
});

test("周波数と仰角の範囲", () => {
  assert.throws(() => readPswForm({ ...psw, freq: "60" }, atm, rx), FormError);
  assert.throws(() => readPswForm({ ...psw, freq: "117" }, atm, rx), FormError);
  assert.throws(() => readPswForm({ ...psw, maxel: "11" }, atm, rx), FormError);
  assert.throws(() => readPswForm({ ...psw, maxel: "85" }, atm, rx), FormError);
});

test("選択肢にない値は FormError", () => {
  assert.throws(() => readPswForm({ ...psw, pol: "3" }, atm, rx), FormError);
  assert.throws(() => readPswForm({ ...psw, mode: "<script>" }, atm, rx), FormError);
});

test("OTF のフォームを読む", () => {
  const input = readOtfForm(
    {
      receiver: "forest", pol: "2", tsys: "150", freq: "100", maxel: "70", restype: "velocity", freqres: "",
      velores: "0.5", len1: "1200", len2: "900", tscan: "20", tdump: "0.1", nscan: "2", sep: "5.5",
      grid: "5.5", offsep: "30", conv: "Bessel*Gauss",
    },
    atm,
    rx,
  );
  assert.equal(input.receiver, "forest");
  assert.equal(input.dumpSec, 0.1);
  assert.deepEqual(input.resolution, { kind: "velocity", kms: 0.5 });
  assert.equal(input.convolution, "Bessel*Gauss");
});
