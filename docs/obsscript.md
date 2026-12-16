# 観測指示書の作成（第 2 段の中核の試作）

nobs を作り直すための、指示書を作る中核の試作です。画面はまだありません。

（2026-12-16 時点）

## 何ができるか

| ファイル | 中身 |
|---|---|
| [src/core/obstable.ts](../src/core/obstable.ts) | 観測テーブル（nobs の入力の表）を読む。行の文法、ファイルの組のまとめ方、選択の値の検査、型ごとの読み方、角度の3語、テーブルごとの必須の検査 |
| [src/core/obsscript.ts](../src/core/obsscript.ts) | 指示書の `.start`、`.tune`、`.dat`、`.obpt` を作る |
| [src/core/numfmt.ts](../src/core/numfmt.ts) | 数の書き方（有効数字7桁の周波数、小数の桁）。倍精度の値を正確な10進に直して丸める |

- 入力の仕様：nro45-interfaces の [observation-table v1](https://github.com/nobeyama-radio-observatory/nro45-interfaces/blob/main/observation-table/v1.md)
- 出力の仕様：nro45-interfaces の [observation-script v1](https://github.com/nobeyama-radio-observatory/nro45-interfaces/blob/main/observation-script/v1.md)
- いまの範囲：線スペクトルの SP（1点の位置スイッチ）と OTF。受信機は T70、Z45、H40、H22（2台の SG まで）と、FOREST の1ビームと4ビーム
- まだ扱わないもの：O2、CP、RA、GM、連続波、FOREST の SpW、FOREST とほかの受信機を混ぜること、サブアレイの確かめ、太陽系の天体。読むと「not supported yet」の誤りで止める

ファイルは「ファイル名 → 中身」で受け取り、DOM を使わないので、ブラウザでも Node.js のテストでも動きます。

## テスト

テストケースは [test/fixtures/nobs-cases/](../test/fixtures/nobs-cases/README.md) に写してあります（nro45-interfaces の observation-script/cases から）。

| ケース | 結果 |
|---|---|
| `psw-h40` | 4つのファイルがバイト単位で一致する |
| `psw-forest-1beam`、`psw-forest-sfjo` | FOREST の1ビームと4ビーム。4つのファイルがバイト単位で一致する |
| `otf-t70`、`otf-forest-osjo`、`otf-forest-fcal` | OTF の T70 と FOREST。4つのファイルがバイト単位で一致する |
| `error-psw-h2h4tz`、`error-otf-fcal-verbatim`、`error-psw-forest-2beam` | nobs の記録の最初の行（`Error <キー>: <文言>`）と同じ誤りで止まる |

SP で FOREST でないケースは `psw-h40` しかありません。ほかの受信機は、psw-h40 の装置の表を書き換えて、受信機ごとに変わる行を確かめています。また、cp-z45、gm-t70-lb、ra-h22h40 の入力の走査の表を SP に替えて作り、走査の種類で変わる行のほかは、ヘッダ、受信機、分光計の行と `.dat` が nobs の出力と同じになることを手元で確かめました（テストには入れていない）。

FOREST は、テストケースの入力を書き換えて、次の3つの条件でも手元で nobs を動かし、4つのファイルがバイト単位で一致することを確かめました。テストには、それぞれの要点（較正で使う OFF、`.dat` の行、`MULT_OFF`、`MULT_MODE` など）を入れています。

- 4ビームで、OFF が2種類（`1*2*`）、較正の間隔が 2
- 1ビームで、IF が `USB-H`、ビームの回転角が 90°、`SYNFENUM` に別の値を書いたもの
- `N_BEAM` を書かないもの（nobs は4ビームとして扱う。observation-table v1 の「移植のときに扱いを決めるもの」の 22 で仮説としていたことを、動かして確かめた）

OTF も同じように、次の3つの条件で4つのファイルがバイト単位で一致することを確かめ、要点をテストに入れました。テストケースはどれも方向 X、位置角 0、ブロック1つ、くり返し1回なので、そこから外れる条件を選びました。

- T70：方向 Y、位置角 30°、行 3〜10、OFF が2種類、較正の間隔 2、くり返し 2 回
- FOREST：ブロックが2つ（間隔 30″）、位置角 −12.5°、行 2〜7、`PATTERN` が `1***`
- FOREST：くり返し 2 回、OFF が2種類、方向 Y、ビームの回転角 90°

誤りの文言も、ON と OFF の座標系が違うときと、`ROW_BEGIN_OTF` が行の数より大きいときの2つで、nobs と同じであることを確かめました。

## nobs に合わせたこと

仕様の「移植のときに扱いを決めるもの」のうち、出力をそろえるために、いまは nobs に合わせています。観測の動きに関わるものは、移植の最初の版では nobs に合わせると決まりました（所長、nro-user-tools の聞き取り 2026-12-16）。

- 周波数を有効数字7桁に丸めて書く。0 の書き方が並びによって `0` と `0.0` で違う
- 行の末尾の空白（`MAP_POS 0 `、`MULT_OFF 0.0 `、T70 の `INTERRUPT ANT `）
- `.obpt` の先頭に余分な点が1つ入る
- 較正 R で OFF 点の並びが1つ進む（OFF が2種類以上のときに順番がずれる）。FOREST では最初の較正だけが進める
- 受信機を混ぜたときの優先の順が、ポインティングの基準と分光計の計算（H40 → H22 → Z45 → T70）と、ON 点の `EXECUTE SYNTHE OFFSET` をコメントにするか（T70 → H22 → Z45 → H40）とで違う。いまの組み合わせ（H22 と H40、H22 と Z45）では食い違いは出ない
- `.tune` で `#OPEN SAM45` としながら SAM45 への命令を残す
- FOREST：
  - 1ビームで `#OPEN RXR` としながら RXR への命令を残す
  - `.tune` の `WAIT_READY RXR` をコメントにする
  - ON と OFF で `INTERRUPT` の書き方が違う（ON は `INTERRUPT ANT` と `INTERRUPT RXR` の2行、OFF は `INTERRUPT ANT RXR`）
  - 行の末尾の空白（`GROUP GRPTRK … `、`EXECUTE MULT_MMC CMD(LDM1) `、`SET RXR MULT_OFF … `）
  - 4ビームでない FOREST では、書いた `SYNFENUM` を使わず、IF の並びから作り直す
  - `.dat` のスイッチの名前は、受信機ではなく Array の番号で決まる
- OTF：
  - 位置を進める順。nobs はひな形の中で「次の点へ進めて返す」と「いまの点を返す」を呼んだ順に位置を進めるので、同じ順に呼ぶ。OFF は、走査から OFF へ移る行で進み、OFF の積分では進まない
  - コメントの数（`# total scan`、`# ON scan`、`# scan ID`）の数え方。くり返しの区切り（`# repeat`）で数と位置が初めに戻る（ON のいまの点は戻らない）
  - `CALIB_INTERVAL` は行の数ではなく `PATTERN` の区切りの数で数える
  - ヘッダの `LMAIN` は、`SCAN_LENGTH_OTF` の3語を「度×10000 + 分×100 + 秒」とした数（`0 4 0` は `400.0`）
  - 位置角の書き方が場所で違う（ヘッダと `MAP_POS` は小数6桁、0 は `0.0`。`.obpt` と `MULT_OFF` は Python の `str(float)`）
  - FOREST でも、間に挟む OFF（較正の前の OFF）は FOREST でない形で、RXR の行がない
  - FOREST の `Group Tracks` の見出しの箱が1文字広く、`GROUP GRPTRK` は `ANT RXR RXT` の順
  - コメントの行の末尾の空白（FOREST でない `RSKY ` と `OFF[n] `、間に挟む OFF の `OFF[n] `）
- 入力の読み方：`KEY = v` を黙って無視する、2つ目の `=` から先を捨てる、1文字目の `#` だけがコメント、真偽は `True` と `ON` だけ、ビームの回転角は切り捨ててから照合する
- 誤りの文言（綴りの誤り `cannnot` や、nobs の内部の名前を含む `check_pre.ItemCheck.: Value must be input ().` も、そのまま）

## nobs と変えたこと

- OTF のブロックは 1 に固定し、`N_BLOCK_OTF`、`BLOCK_BEGIN_OTF`、`BLOCK_END_OTF` が 1 でなければ誤りにする（nobs は2以上でも作るが、後ろのブロックの行を使わない。聞き取り 2026-12-16 問4）
- 選択の値の誤りで、すぐに止める（nobs は残りのキーに値を当てないまま先に進み、別の誤りを出しうる）
- nobs が内部の誤りで止まるところ（SYNFENUM が空、SYNFENUM にない系の受信機、使う Array に受信機がない、分解能が空）は、キーを付けた誤りで止める
- 警告（IF の範囲など）は、まだ出さない

## 移植後に直すもの

移植の最初の版は nobs と同じにし、移植の後の改修で直すと決まったもの（所長、nro-user-tools の聞き取り 2026-12-16）。仕様では、各項目の **扱い：** に「移植後に直す」と書いてあります。

| もの | 直す形 | 問い |
|---|---|---|
| FOREST の OTF で、較正の前に挟む OFF に RXR の行がない | その OFF にも RXR の行を足す | 問6 |
| 周波数を有効数字7桁に丸める（FOREST 以外） | ほかの受信機も 0.1 Hz の単位（小数1桁）で書く。指示書の1行の長さの制限（確認中）を超えない範囲で | 問8 |
| PSW 系で、位置角が整数に丸まる | 小数の位置角を使えるようにする | 問12 |
| H22 と Z45 を混ぜたとき、ポインティングを H22 で合わせる | ビームの細い Z45 で合わせる。新しい組み合わせを足すときは、2つの優先の順をそろえる | 問11 |

オフセットの角度の検査で 80〜99 度を通さない点は、移植の最初の版は nobs と同じにし、後で直すかは決めていません（問16）。

## ブラウザでは分からない値

呼ぶ側が与えます（`ScriptOptions`）。

| 値 | nobs | Lettuce |
|---|---|---|
| `SEND MLPPS` の引数 | 受信機ごとの LO を切り替える、望遠鏡の側の計算機のプログラム。所在は公開しない | 受信機（H40、Z45）ごとに与える。既定は `'<LO_SWITCH>'` |
| `OBS_USER`、`GROUP` | nobs を動かした利用者のログイン名 | 観測者が画面で選んだ値を `obsUser`、`group` で与える |
| `OBSERVER` | 同上 | 常に `obsUser` と同じ値 |
| `# GENERATED_TIME_AND_DATE=` | 作った時刻 | `generatedAt` で与える |
| `# NOBS_VERSION=` | nobs の版 | `version` で与える |

**決まったこと**（所長、nro-user-tools の聞き取り 2026-12-14 問3）：

- **`SEND MLPPS` の引数：** 指示書を受け取る側で差し替える。Lettuce は置き換えの記号 `'<LO_SWITCH>'` を出すだけでよい。
- **`OBSERVER`、`GROUP`、`OBS_USER`：** 3つが同じ値でよい。指示書は `OBS_USER` ごとに `GROUP` のフォルダの下に置かれ、COSMOS はそこから読み出す。マージは `OBS_USER` ごとに保管する。一人の利用者が複数の観測プロジェクト（`OBS_USER`）を持つことがあるので、届けるときに、認証したアカウント名、`OBS_USER`、`GROUP` のすべてを含める。届けるしくみは、観測提案の送信と同じ論点で考える（nro-45m-system-renewal-2027 の docs/file-intake.md）。
- **`# NOBS_VERSION=`：** Lettuce の版を書いてよい。`#` の行はコメントで、COSMOS は読まない。
- **`OBS_USER` と `GROUP` を選ぶ場所：** 観測者が Lettuce の画面で選ぶ（所長、nro-user-tools の聞き取り 2026-12-15 問1）。Lettuce は名簿を持たないので、選べる値を画面に出すか、観測者が書き入れるかは、画面を作るときに決める。使ってよい組かどうかは受け取る側で確かめる。
- **`OBSERVER`：** 常に `OBS_USER` と同じ値にする（所長、同 問2）。

**まだ確かめること：**

- IF が `-H` のときの `.dat` の 2nd LO の式（nobs の2つの計算が食い違う。`.dat` のほうが誤りに見えるが保留。聞き取り 2026-12-14 問4）
- nobs の癖を直してよいか（保留。同 問4）
