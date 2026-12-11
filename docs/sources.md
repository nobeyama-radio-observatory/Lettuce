# 計算式の出典

Lettuce が使う計算式と、その出典の一覧です。式をコードに書くときは、ここに出典を足し、コードからここを指します。

（2026-12-11 時点。公開ページから集めた。式の細部は、いまのツールのソースと突き合わせて確かめる）

## 積分時間の見積もり

出典：[Time Estimator](https://www.nro.nao.ac.jp/projects/45m/proposals/time-estimator/)（2026-12-11 に確認）

| 何を | 式または値 | 備考 |
|---|---|---|
| Tsys の補正 | Tsys_obs = Tsys_input × exp[τ_Mean × sec(EL_max) − τ_Winter × sec(20°)] | 入力の Tsys は、冬に仰角 70° で測った典型的な値。計算には補正後の値だけを使う。実装：src/core/atmosphere.ts の `correctTsys` |
| 光学的厚み（data/atmosphere.json） | 20〜46 GHz：τ_Winter 0.070、τ_Mean 0.100。71.5〜112 GHz：0.090、0.180。112〜116 GHz：0.220、0.310 | 「2020年の期（12月〜4月）」の値。46〜71.5 GHz は受信機がない |
| OTF の繰り返しの数 | N = (Trms / dTa*_sm)² | Trms は目標の雑音、dTa*_sm は1回あたりの格子ごとの雑音 |
| OTF の総時間 | T_obs = f × N × ttot(OBS) | 付帯の時間の係数 f は 1.3（FOREST は 1.4） |
| 位置スイッチの総時間 | 付帯の時間（ポインティング、チューニング）を含まない。1.3 倍して見積もる | ページに式そのものは書かれていない |

**確かめること：**

- 位置スイッチの時間と、OTF の格子ごとの雑音（dTa*_sm）を求める式は、ページに書かれていない。いまのツールのソースか、担当に確かめる。
- 入力の範囲（周波数 20〜46 GHz と 71.5〜116 GHz、仰角 11〜80°、スキャンの時間 10〜30 秒など）は、データのファイルの「観測の制約」に移す。
- Tsys の補正の式の sec の意味。ページは「sec(EL_max)」と「sec(20°)」と書く。入力の Tsys を測った仰角が 70° なので、sec(20°) は天頂角 20° の sec、つまり 1 / sin(70°) にあたる。そこで sec(EL_max) も天頂角の sec（1 / sin(EL_max)）と読み、src/core/atmosphere.ts の `airmass` で実装した。いまのツールのソースか担当に確かめる。
- 周波数の帯の境界（112 GHz）が、どちらの帯に入るか。ページには書かれていない。いまは先の帯（71.5〜112 GHz）に入れた。

## 仰角と回転角、観測点の配置

出典：[便利ツール](https://www.nro.nao.ac.jp/projects/45m/observations/manuals-2/)（2026-12-11 に確認）。式は書かれていない。

- 天体の仰角と回転角（位置角）の時間変化は、天体の座標、観測所の位置、時刻から求める。ブラウザで動く公開の位置天文のライブラリを使うか、式を実装するかは、作り始めるときに決める。
- FOREST の回転の範囲は ±100°（ページの記載。2017〜2018年の期の時点）。受信機の表に移す。
- 観測点の配置は、指示書の表（Source Table、Observe Table）から求める。表の形式は [nro45-interfaces](https://github.com/nobeyama-radio-observatory/nro45-interfaces) の observation-script に従う。
