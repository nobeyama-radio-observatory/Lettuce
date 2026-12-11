// ビルドした JavaScript に、ページ（site/）とデータ（data/*.json）を足して、dist/ を配れる形にする。
// 外部の部品は使わない。
import { cpSync, mkdirSync, readdirSync } from "node:fs";

cpSync("site", "dist", { recursive: true });
mkdirSync("dist/data", { recursive: true });
for (const name of readdirSync("data")) {
  if (name.endsWith(".json")) cpSync(`data/${name}`, `dist/data/${name}`);
}
