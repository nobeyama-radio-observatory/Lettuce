import assert from "node:assert/strict";
import { test } from "node:test";
import { FormError } from "./form.ts";
import { MAX_SOURCES, nsourceToLine, parseSourceLines, readElpaForm } from "./sources-input.ts";

test("天体の一覧を読む", () => {
  const s = parseSourceLines("# comment\nOriKL J2000 05:35:14.5 -05:22:30\n\n  GC gal 0 0  \nB b1950 05:32:49 -05:25\n");
  assert.equal(s.length, 3);
  assert.deepEqual(s[0], { name: "OriKL", system: "J2000", x: 5 + 35 / 60 + 14.5 / 3600, y: -(5 + 22 / 60 + 30 / 3600) });
  assert.equal(s[1]!.system, "GAL");
  assert.equal(s[2]!.system, "B1950");
});

test("天体の一覧の誤りは、行の番号を付けて FormError", () => {
  assert.throws(() => parseSourceLines("a J2000 05:00:00"), /line 1/);
  assert.throws(() => parseSourceLines("\na FK5 5 0"), /line 2.*J2000, B1950 or GAL/);
  assert.throws(() => parseSourceLines("a J2000 25 0"), /right ascension/);
  assert.throws(() => parseSourceLines("a J2000 5:61 0"), FormError);
  assert.throws(() => parseSourceLines("  \n# only comment"), /at least one/);
  const many = Array.from({ length: MAX_SOURCES + 1 }, (_, i) => `s${i} J2000 ${i} 0`).join("\n");
  assert.throws(() => parseSourceLines(many), /up to/);
});

test("指示書の天体の表（.nsource）を一覧の1行に直す", () => {
  const text = "SRC_NAME = Ori KL\nCOORD_SYS_SRC = RADEC_J2000\nSRC_POS_X = 05:35:14.5\nSRC_POS_Y = -05:22:30\nOTHER = 1\n";
  const line = nsourceToLine(text, "orikl.nsource");
  assert.equal(line, "Ori_KL RADEC_J2000 05:35:14.5 -05:22:30");
  assert.equal(parseSourceLines(line)[0]!.system, "J2000");
  assert.equal(parseSourceLines(nsourceToLine(text.replace("RADEC_J2000", "LB"), "x"))[0]!.system, "GAL");
});

test("nobs の書き方（空白区切りの 時 分 秒）の座標を読む", () => {
  const text = "SRC_NAME=W51d\nCOORD_SYS_SRC=RADEC_J2000\nSRC_POS_X=19 23 39.9\nSRC_POS_Y=-14 31 8.0\n";
  const line = nsourceToLine(text, "w51.nsource");
  assert.equal(line, "W51d RADEC_J2000 19:23:39.9 -14:31:8.0");
  const s = parseSourceLines(line)[0]!;
  assert.ok(Math.abs(s.x - (19 + 23 / 60 + 39.9 / 3600)) < 1e-12);
  assert.ok(Math.abs(s.y + (14 + 31 / 60 + 8 / 3600)) < 1e-12);
});

test("指示書の天体の表に足りないキーがあれば FormError", () => {
  assert.throws(() => nsourceToLine("SRC_NAME = a\nCOORD_SYS_SRC = LB\nSRC_POS_X = 1\n", "a.nsource"), /a\.nsource: SRC_POS_Y/);
  assert.throws(() => nsourceToLine("SRC_NAME = a\nCOORD_SYS_SRC = AZEL\nSRC_POS_X = 1\nSRC_POS_Y = 1\n", "a.nsource"), /not supported/);
});

test("ページのフォームを読む", () => {
  const r = readElpaForm({ sources: "a J2000 1 2", offset: "-30" });
  assert.equal(r.offsetDeg, -30);
  assert.throws(() => readElpaForm({ sources: "a J2000 1 2", offset: "400" }), FormError);
});
