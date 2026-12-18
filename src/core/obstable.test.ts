import assert from "node:assert/strict";
import { test } from "node:test";
import { ObsTableError, checkLineTables, errorLine, parseDms, parseTableText, readObsTables } from "./obstable.ts";
import { loadNobsCase } from "./test-helpers.ts";

test("行の文法（observation-table v1）", () => {
  const text = [
    "A=1",
    "# B=2",
    "  C=3",
    "D = 4",
    "E=x=y",
    "F=a#b",
    "G=    Z45H  ",
    "H= two words",
    "no equal sign",
    "I=",
    "J=5\r",
    " #K=6",
  ].join("\n");
  assert.deepEqual(parseTableText(text), [
    ["A", "1"],
    ["C", "3"],
    ["D ", "4"],
    ["E", "x"],
    ["F", "a#b"],
    ["G", "Z45H"],
    ["H", " two words"],
    ["I", ""],
    ["J", "5"],
    ["#K", "6"],
  ]);
});

test("角度の3語", () => {
  assert.ok(Math.abs(parseDms("21 31 4.16", "hour") - 322.7673333333) < 1e-9);
  assert.equal(parseDms("0 10 0", "offset"), 10 / 60);
  assert.equal(parseDms("-0 30 0", "offset"), -0.5);
  assert.equal(parseDms("11 9 13.3 extra", "deg90"), 11 + 9 / 60 + 13.3 / 3600);
  assert.equal(parseDms("120 0 0", "offset"), 120);
  // nobs と同じく 80〜99 を通さない（聞き取り 2026-12-16 問16）
  assert.equal(parseDms("79 0 0", "offset"), 79);
  assert.equal(parseDms("180 0 0", "offset"), 180);
  for (const d of ["80", "-99", "181"]) assert.throws(() => parseDms(`${d} 0 0`, "offset"), RangeError);
  assert.throws(() => parseDms("21:31:04", "hour"), RangeError);
  assert.throws(() => parseDms("24 0 0", "hour"), RangeError);
  assert.throws(() => parseDms("-1 0 0", "hour"), RangeError);
  assert.throws(() => parseDms("91 0 0", "deg90"), RangeError);
  assert.throws(() => parseDms("0 60 0", "deg90"), RangeError);
  assert.throws(() => parseDms("0 0 1e1", "deg90"), RangeError);
});

test("表の組を読み、後のキーが勝ち、空の値は当てない", () => {
  const files = {
    "o.nobserve": "OBS_TYPE=Line\nPROJECT=p\nSOURCE_TABLE=s\nREFERENCE_TABLE=r\nSCAN_TABLE=sc\nDEVICE_TABLE=d\nTRFREQ01=40\n",
    "s.nsource": "SRC_NAME=X\n",
    "r.nreference": "REF_TYPE=OFFSET\n",
    "sc.nscan": "SCAN_TYPE=SP\nBEAM_ANGLE_SP=90.7\n",
    "d.ndevice": "TRFREQ01=43\nTRFREQ02=\nFE01=H40\nV_ATT01=yes\nKEY = v\n",
  };
  const t = readObsTables(files, "o.nobserve");
  assert.equal(t.kind, "line");
  assert.deepEqual(t.files, ["o.nobserve", "s.nsource", "r.nreference", "sc.nscan", "d.ndevice"]);
  assert.equal(t.obsName, "o");
  assert.equal(t.freqHz("TRFREQ01"), 43e9);
  assert.equal(t.has("TRFREQ02"), false);
  assert.equal(t.text("BEAM_ANGLE_SP"), "90");
  assert.equal(t.bool("V_ATT01"), false);
  assert.equal(t.has("KEY"), false);
  assert.equal(t.int("N_BEAM"), 0);
});

test("ファイル名とテーブル名の誤り", () => {
  const err = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      assert.ok(e instanceof ObsTableError);
      return errorLine(e);
    }
    assert.fail("no error");
  };
  assert.equal(err(() => readObsTables({}, "x.nobserve")), "Error TC_MESSAGE: cannnot open x.nobserve");
  assert.equal(err(() => readObsTables({ "x.nobserve": "SOURCE_TABLE=\n" }, "x.nobserve")), "Error SOURCE_TABLE: Please input filename (SOURCE_TABLE)");
  assert.equal(err(() => readObsTables({ "x.nobserve": "SOURCE_TABLE=a\n" }, "x.nobserve")), "Error SOURCE_TABLE: cannnot open a.nsource");
});

test("error-psw-h2h4tz：選択肢にない受信機で止まる（nobs の文言と同じ）", () => {
  const c = loadNobsCase("error-psw-h2h4tz");
  const first = c.expected["error.txt"]!.split("\n")[0];
  assert.throws(
    () => readObsTables(c.input, "pstz.nobserve"),
    (e) => e instanceof ObsTableError && errorLine(e) === first,
  );
});

test("error-otf-fcal-verbatim：必須の DUMP_TIME_OTF が空で止まる（nobs の文言と同じ）", () => {
  const c = loadNobsCase("error-otf-fcal-verbatim");
  const first = c.expected["error.txt"]!.split("\n")[0];
  const t = readObsTables(c.input, "otfv.nobserve");
  assert.throws(
    () => checkLineTables(t),
    (e) => e instanceof ObsTableError && errorLine(e) === first,
  );
});

test("psw-h40 の表は検査を通る", () => {
  const c = loadNobsCase("psw-h40");
  const t = readObsTables(c.input, "psw1.nobserve");
  checkLineTables(t);
  assert.equal(t.text("SRC_POS_X"), "21 31 4.16");
});
