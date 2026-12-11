# 計算式の出典

Lettuce が使う計算式と、その出典の一覧です。式をコードに書くときは、ここに出典を足し、コードからここを指します。

（2026-12-11 時点。公開ページから集めた。式の細部は、いまのツールのソースと突き合わせて確かめる）

## 積分時間の見積もり

出典は2つ。

- **ページ：** [Time Estimator](https://www.nro.nao.ac.jp/projects/45m/proposals/time-estimator/)（2026-12-11 に確認）
- **いまのツールのソース：** 2026-12-11 に所長から受け取った、サーバー側の Python のプログラム（PSW と OTF の計算）と、ブラウザの JavaScript（入力の確かめ）。ソースとサーバーの場所は公開しない。式と定数の要約だけをここに書く

いまのツールでは、計算はサーバー側の Python のプログラムで行い、ブラウザの JavaScript は入力の確かめだけをしている。nro-45m-system-renewal-2027 の判断記録 0002 の仮説（「いまの見積もりは、すでにブラウザの中で計算している」）は当たらなかった。

### Tsys の補正（PSW と OTF に共通）

実装：src/core/atmosphere.ts の `correctTsys`

- Tsys_obs = Tsys_input × exp[τ_Mean / cos(z) − τ_Winter / cos(20°)]。z = 90° − 天体の最も高い仰角（天頂角）
- 入力の Tsys は、冬に仰角 70°（天頂角 20°）で測った典型的な値
- 光学的厚み（data/atmosphere.json）。ソースでは帯を 20〜60、60〜112、112〜116 GHz で分け、下端を含み上端を含まない（最後の帯だけ 116 GHz を含む）。112 GHz は 112〜116 GHz の帯に入る

| 帯 | τ_Winter | τ_Mean |
|---|---|---|
| 20〜46 GHz（ソースでは 20〜60） | 0.070 | 0.10 |
| 71.5〜112 GHz（ソースでは 60〜112） | 0.090 | 0.18 |
| 112〜116 GHz | 0.220 | 0.31 |

ソースには、使われていない「期 2」の値（0.150、0.350、0.500）も残っている。

### 分解能

実装：src/core/resolution.ts

- 周波数で指定：Δf [Hz] = 指定の値 [kHz] × 10³
- 速度で指定：Δf [Hz] = |観測の周波数 [Hz] × Δv / c|、c = 2.99792458×10⁵ km/s。観測の周波数を静止周波数とみなすので、赤方偏移の大きい天体では誤差が出る（ページの注意）

### 位置スイッチ（PSW）

実装：src/core/psw.ts の `estimatePsw`

- 1つの ON 点に要るスキャンの数：N = ceil[2 Tsys_obs² / (Trms² × t_integ × Δf × n_pol)]。ON-OFF の雑音 Trms = √2 Tsys / √(Δf t N n_pol) を N について解いたもの
- 総時間（1ビーム）：ceil[(t_integ + 10) × (n_ratio + 1) × N × n_points / n_ratio] 秒。n_ratio は OFF あたりの ON の数。10 秒は1スキャンごとの付帯の時間
- 総時間（FOREST の2ビーム、ON-ON）：ceil[(t_integ + 7) × N × n_points] 秒
- ポインティングとチューニングの時間を含まない。ページは 1.3 倍して見積もるよう勧める

### OTF

実装：src/core/otf.ts の `estimateOtf`

| 量 | 式または値 |
|---|---|
| 畳み込みの関数の係数 η | Bessel*Gauss 4.3、Sinc*Gauss 1.2、Gauss 6.3、Pillbox 1.0、Spheroidal 10.2 |
| 較正の係数 f_cal | 16/15 |
| 量子化の能率 η_Q | 0.88 |
| HPBW | 1659.3 / 周波数 [GHz] 秒角 |
| スキャンの速さ | v = スキャンに沿った長さ / 1スキャンの時間。1ダンプの移動は v × ダンプ時間 |
| 行の数 | n_row = ceil(直交する長さ / スキャンの間隔 + 1) |
| ON の総時間 | t_scan × n_row / 60 分 |
| アンテナの速さ | v_ant = (v + 15) / cos(仰角) 秒角/秒。この値から、助走の時間 t_app と行の移りの時間 t_tran を表で引く（表はソースのまま src/core/otf.ts に写した）。t_tran が 99 なら観測できない |
| OFF 点への移動 | t_tranoff = ceil(4.41 × OFF 点の離れ[分角]^0.263) 秒 |
| 付帯の時間 | t_OH = 2 t_tranoff / n + t_app + (n − 1)/n × t_tran。n は OFF あたりの ON の数 |
| OFF の積分時間 | t_OFF = √[(t_scan + t_OH) × η × n × 格子 × t_scan / スキャンに沿った長さ] を四捨五入 |
| 観測の総時間 | n_row × (t_scan + t_OFF / n + t_OH) × f_cal 秒 |
| 格子ごとの ON の時間 | ビーム数 × n_pol × η × t_scan × 格子² / スキャンに沿った長さ / スキャンの間隔（2016年に改訂） |
| 格子ごとの OFF の時間 | ビーム数 × n_pol × t_OFF × 格子 / スキャンの間隔（2016年に改訂） |
| 格子ごとの雑音 | dTa* = Tsys_obs / η_Q / √Δf × √(1/t_cell,ON + 1/t_cell,OFF) |
| FOREST の重なりの範囲 | それぞれの長さ − 50 秒角（ビームの間隔） |

確かめ（観測できない入力は誤り、見直したほうがよい入力は注意）：

- 1ダンプの移動とスキャンの間隔が、HPBW の 1/2 を超えると誤り、1/3 を超えると注意
- 0.04 秒のダンプでは、スキャンに沿った長さを 1800〜3600 秒角（FOREST は 1850〜3650 秒角）に限る

ページだけにあり、ソースにない式（Lettuce にはまだ実装していない）：

- 指示書の本数 N = (Trms / dTa*)²、総時間 T_obs = f × N × 観測の総時間。f は 1.3（FOREST は 1.4）

### 入力の確かめ

ブラウザの JavaScript とサーバーの Python とで、範囲が少し違う。

| 入力 | ブラウザ | サーバー | ページの記載 |
|---|---|---|---|
| 周波数 | 20〜46 GHz、71.5〜116 GHz。FOREST は 80〜116 GHz | 116 GHz 以下で、50〜71.5 GHz を除く | 20〜46 GHz、71.5〜116 GHz |
| 最も高い仰角 | 12〜80° | 確かめていない | 11〜80° |

Lettuce では、受信機の表（data/receivers.json）の周波数帯で確かめる方向で、作るときに決める。

### テスト

src/core/psw.test.ts と otf.test.ts の期待値は、ソースの式を Python 3 で書き直して計算した値である。

**確かめること：**

- ページの OTF の繰り返しの式と f（1.3、1.4）を、Lettuce に入れるか

## 仰角と回転角、観測点の配置

出典：[便利ツール](https://www.nro.nao.ac.jp/projects/45m/observations/manuals-2/)（2026-12-11 に確認）。式は書かれていない。

- 天体の仰角と回転角（位置角）の時間変化は、天体の座標、観測所の位置、時刻から求める。ブラウザで動く公開の位置天文のライブラリを使うか、式を実装するかは、作り始めるときに決める。
- FOREST の回転の範囲は ±100°（ページの記載。2017〜2018年の期の時点）。受信機の表に移す。
- 観測点の配置は、指示書の表（Source Table、Observe Table）から求める。表の形式は [nro45-interfaces](https://github.com/nobeyama-radio-observatory/nro45-interfaces) の observation-script に従う。
