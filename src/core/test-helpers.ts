import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { AtmosphereTable } from "./atmosphere.ts";

/** 相対誤差 tol 以内で等しいことを確かめる */
export function close(actual: number, expected: number, tol = 1e-12): void {
  assert.ok(
    Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)),
    `${actual} != ${expected}`,
  );
}

export function loadAtmosphere(): AtmosphereTable {
  return JSON.parse(readFileSync(new URL("../../data/atmosphere.json", import.meta.url), "utf8"));
}

/** test/fixtures/nobs-cases/<name>/ の入力（ファイル名 → 中身）と期待する出力 */
export function loadNobsCase(name: string): { input: Record<string, string>; expected: Record<string, string> } {
  const dir = new URL(`../../test/fixtures/nobs-cases/${name}/`, import.meta.url);
  const read = (sub: string) =>
    Object.fromEntries(readdirSync(new URL(`${sub}/`, dir)).map((f) => [f, readFileSync(new URL(`${sub}/${f}`, dir), "utf8")]));
  return { input: read("input"), expected: read("expected") };
}
