# nobs のテストケース（写し）

nro45-interfaces の [observation-script/cases/](https://github.com/nobeyama-radio-observatory/nro45-interfaces/tree/main/observation-script/cases) から、次のケースをそのまま写したものです。写した版はコミット `f780d116f490cfb46e31659b37dfda7eeba7bc4a` です（`psw-forest-1beam`、`psw-forest-sfjo`、`otf-t70`、`otf-forest-osjo`、`otf-forest-fcal` は `7c8b3b230fde8fd139235d97db83a62c673c7429` から写した。cases の中身は2つの版で同じ）。利用許諾は写し元と同じ CC BY 4.0 です。

| ケース | 使うテスト |
|---|---|
| `psw-h40` | src/core/obsscript.test.ts（4つのファイルがバイト単位で一致すること） |
| `error-psw-h2h4tz` | src/core/obstable.test.ts（選択肢にない受信機） |
| `error-otf-fcal-verbatim` | src/core/obstable.test.ts（必須の項目が空） |
| `error-psw-forest-2beam` | src/core/obsscript.test.ts（2ビームの装置の表を SP に使う） |
| `psw-forest-1beam`、`psw-forest-sfjo` | src/core/obsscript.test.ts（FOREST の1ビームと4ビーム。4つのファイルがバイト単位で一致すること。入力を書き換えた条件も作る） |
| `otf-t70`、`otf-forest-osjo`、`otf-forest-fcal` | src/core/obsscript.test.ts（OTF の T70 と FOREST。4つのファイルがバイト単位で一致すること。入力を書き換えた条件も作る） |

- 各ケースは `input/`（nobs の入力の表）と `expected/`（nobs 2.230904_public の出力）からなります。中身を書き換えないでください。写し元が変わったら、写し直してこの表のコミットを書き換えます。
- `SEND MLPPS` の引数は、写し元で `'<LO_SWITCH>'` に置き換えてあります。本物の出力には望遠鏡の側の計算機のパスが入りますが、それは公開しません。Lettuce も、この引数を呼ぶ側から受け取り、既定では同じ `'<LO_SWITCH>'` を書きます。
- 生成の日時は `2000-01-01 00:00:00.000000`、観測者とグループは `nobs` に固定して作られています。テストでも同じ値を与えます。
