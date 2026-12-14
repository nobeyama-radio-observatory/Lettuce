# Lettuce

国立天文台 野辺山宇宙電波観測所の 45m 鏡の、観測の準備のツールです。観測提案のための積分時間の見積もりと仰角の図から、観測指示書の作成までを提供します。文脈基盤のハブ [nro-context](https://github.com/nobeyama-radio-observatory/nro-context) から、運用リポジトリ [nro-user-tools](https://github.com/nobeyama-radio-observatory/nro-user-tools) の台帳を通して参照されます。

**公開の住所：https://www.nro.nao.ac.jp/u/projects/45m/tools/Lettuce/**

（開発中。第 1 段の単独のページ（積分時間の見積もり（PSW、OTF）、仰角と回転角の図）を、2026-12-14 に版 v0.1.0 として公開した。同じ日に v0.1.1 で、空白で区切った座標の `.nsource` を読めるように直した。いまの見積もりの CGI と便利ツールは、まだ止めていない。第 2 段は、指示書の作成の中核を試作している（docs/obsscript.md））

## 何を作るか

いまの次のツールを置き換えます。

| いまのツール | 台帳の id（nro-user-tools） |
|---|---|
| 積分時間の見積もり（位置スイッチ、OTF） | `tool-obs-planning` |
| 便利ツール（仰角と回転角の確認、観測点の確認） | `tool-obs-planning` |
| 観測指示書の作成ソフト（nobs） | `tool-obs-script` |

方針は、45m 鏡の計算機システムの更新の検討（[nro-45m-system-renewal-2027](https://github.com/nobeyama-radio-observatory/nro-45m-system-renewal-2027)）の判断記録で決めました。

- **サーバー側のプログラムを持たない**（[0002](https://github.com/nobeyama-radio-observatory/nro-45m-system-renewal-2027/blob/main/decisions/0002-段1のツールをサーバー側のプログラムを持たないwebアプリとして先に作り直す.md)）。計算はすべて利用者のブラウザの中で行い、サーバーは決まったファイルを配るだけにします。利用者のファイル（指示書の表など）は、ブラウザで読み込み、サーバーに送りません。
- **計算の中核を共通にし、統合版と単独のページの両方を出す**（[0003](https://github.com/nobeyama-radio-observatory/nro-45m-system-renewal-2027/blob/main/decisions/0003-段1と段3のツールを計算の中核を共通にした一つの製品にまとめる.md)）。計算とテストは中核の一か所に置き、どの画面も同じ中核を使います。
- **責任者は計算機マネージャー**で、科学運用マネージャーの助言を取り入れて作ります（[0004](https://github.com/nobeyama-radio-observatory/nro-45m-system-renewal-2027/blob/main/decisions/0004-統合ツールをLettuceと名づけ計算機マネージャーを責任者とする.md)）。

## 出す順番

| 段階 | 中身 | 時期 |
|---|---|---|
| 土台 | 観測計画のデータ（天体、受信機、観測モード、マップの設定）と、受信機と大気の表のデータのファイル | 最初 |
| 第 1 段 | 単独のページ：積分時間の見積もり（位置スイッチ、OTF）、仰角と回転角の図 | 急ぐ（いまのツールが動く所内の web サーバーの廃止の期限が過ぎている） |
| 第 2 段 | 統合した指示書の作成ツール：観測点の確認と指示書の組み立てを加える。指示書の形式は [nro45-interfaces](https://github.com/nobeyama-radio-observatory/nro45-interfaces) の observation-script に従い、nobs の出力と突き合わせてテストする | 2027〜2028年度 |
| 先の候補 | 見積もりの結果を、観測提案の様式に書き出す | 科学運用が設計する観測提案の流れしだい |

指示書の組み立ては、統合版の中だけに置き、単独のページにはしません。観測制御は指示書を検査せずに実行するので、検査とテストの経路を一つに絞ります。

## 構成

| 場所 | 中身 |
|---|---|
| [src/core/](src/core) | 計算の中核（TypeScript）とそのテスト |
| [src/ui/](src/ui) | 画面の部分。フォームの読み取り（DOM を使わず、テストできる）と、ページごとのスクリプト |
| [site/](site) | ページの HTML と CSS |
| [data/](data/README.md) | 受信機の性能と大気の表のデータのファイル（出典つき） |
| [decisions/](decisions/README.md) | Lettuce の作りについての判断記録 |
| [docs/sources.md](docs/sources.md) | 計算式の出典の一覧 |
| [docs/obsscript.md](docs/obsscript.md) | 観測指示書の作成の中核（第 2 段の試作）。何ができるか、nobs に合わせたこと、確かめること |
| [test/fixtures/](test/fixtures/nobs-cases/README.md) | テストに使う nobs の入力と出力（nro45-interfaces から写したもの） |
| [docs/deploy.md](docs/deploy.md) | 公開の手順（版を出す、置く、確かめる、元に戻す） |
| [scripts/](scripts) | ビルド、置く、確かめるためのスクリプト |


## 開発

Node.js（24 以上）が要ります。開発に使う道具は TypeScript のコンパイラと Node.js の型の定義だけで、利用者に配るファイルには外部の部品を入れません（[decisions/0001](decisions/0001-計算の中核をTypeScriptで書き実行時の依存を持たない.md)）。

```
npm ci --ignore-scripts   # 道具を入れる
npm test                  # テスト
npm run typecheck         # 型の確認
npm run build             # dist/ に、配れる形（ページ、JavaScript、データ）を出す
npm run preview           # ビルドして、http://localhost:8000/ で手元に開く（この計算機の中からだけ見える）
```

## 進め方

進め方の決まりの正本は、ハブの [CONTRIBUTING.md](https://github.com/nobeyama-radio-observatory/nro-context/blob/main/CONTRIBUTING.md) です。主ブランチには直接書き込まず、プルリクエストで変更します。AI が作ったプルリクエストと issue には、ラベル `AI作成` を付けます。

## 利用許諾

- コード：BSD 3-Clause License（[LICENSE](LICENSE)）
- 文書とデータ：クリエイティブ・コモンズ 表示 4.0 国際（CC BY 4.0、[LICENSE-docs](LICENSE-docs)）
