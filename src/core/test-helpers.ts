import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
