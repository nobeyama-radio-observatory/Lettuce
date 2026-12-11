import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fieldsWithoutSource, receiversCovering, type ReceiverTable } from "./receivers.ts";

const table: ReceiverTable = JSON.parse(
  readFileSync(new URL("../../data/receivers.json", import.meta.url), "utf8"),
);

test("値の入った項目には、すべて出典がある", () => {
  for (const r of table.receivers) {
    assert.deepEqual(fieldsWithoutSource(r), [], `${r.id} に出典のない値がある`);
  }
});

test("id は重ならない", () => {
  const ids = table.receivers.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("範囲は下端が上端以下", () => {
  for (const r of table.receivers) {
    for (const range of [r.rfGHz, r.ifGHz, r.rotationRangeDeg]) {
      if (range !== null) assert.ok(range[0] <= range[1], `${r.id}: ${range}`);
    }
  }
});

test("周波数から受信機を引く", () => {
  const names = (f: number) => receiversCovering(table, f).map((r) => r.name);
  assert.deepEqual(names(22), ["H22"]);
  assert.deepEqual(names(43), ["H40", "Z45"]);
  assert.deepEqual(names(100), ["FOREST"]);
  assert.deepEqual(names(60), []);
});

test("出典のない値を見つける", () => {
  const r = { ...table.receivers[0]!, sources: {} };
  assert.ok(fieldsWithoutSource(r).includes("rfGHz"));
});
