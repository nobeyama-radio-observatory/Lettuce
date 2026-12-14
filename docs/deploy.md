# 公開の手順

Lettuce は、観測所の web サイトのレンタルサーバーに置きます（[decisions/0002](../decisions/0002-観測所のwebサイトのレンタルサーバーに手元から置く.md)）。

- 公開の住所：https://www.nro.nao.ac.jp/u/projects/45m/tools/Lettuce/
- 版は GitHub で作り、置くのは担当の手元の計算機から行います。GitHub には、サーバーへ書き込むための認証の情報を置きません。
- サーバーの名前、利用者の名前、置き場所のパスは、このリポジトリに書きません。担当の手元の設定ファイルに置きます。

## 準備（担当の手元で一度だけ）

macOS の例です。

1. 道具を入れる：`brew install gh lftp`（`curl`、`unzip`、`shasum` は macOS に入っています）
2. `gh auth login` で GitHub に入る
3. 設定ファイル `~/.config/lettuce/deploy.env` を作り、読めるのを自分だけにする（`chmod 600`）

   ```sh
   LETTUCE_SFTP_HOST=（レンタルサーバーの SFTP のホスト名）
   LETTUCE_SFTP_USER=（SFTP の利用者の名前）
   LETTUCE_SFTP_PATH=（公開の住所に当たるディレクトリ。最後は Lettuce）
   # LETTUCE_SFTP_PORT=22
   LETTUCE_URL=https://www.nro.nao.ac.jp/u/projects/45m/tools/Lettuce/
   ```

4. 一度 `sftp 利用者@ホスト` で入り、サーバーの鍵を受け入れる（`deploy.sh` は、知らない鍵のサーバーにはつながない）
5. できれば、パスワードではなく SSH の鍵で入れるようにする。パスワードのままなら、`deploy.sh` の途中で2回聞かれます

`LETTUCE_SFTP_PATH` の最後のディレクトリが `Lettuce` でないと、`deploy.sh` は止まります。置くときに版にないファイルを消すので、置き場所を誤って観測所の web サイトを消さないためです。

## 版を出す

1. main に取り込んだ状態で、タグを打つ

   ```sh
   git switch main && git pull
   git tag v0.1.0
   git push origin v0.1.0
   ```

2. GitHub の Actions の release が終わると、Release に `lettuce-v0.1.0.zip` と、そのチェックサムが置かれる。テスト、型の確認、ビルドのどれかが通らなければ、版は出ない

版の番号は、ページや計算が変わるときに上げます（`v0.1.0` → `v0.2.0`）。表の値の直しなど小さな変更は、最後の数を上げます（`v0.1.1`）。

## 置く

```sh
scripts/deploy.sh v0.1.0
```

`deploy.sh` は次を順に行います。

1. Release から版を取り、チェックサムを確かめる
2. 版に欠けたファイルがないこと、版の番号（`version.txt`）がタグと同じことを確かめる
3. 変わるところ（足す、置き換える、消すファイル）を、置かずに見せる
4. 確かめてから、SFTP で置く（`lftp` の `mirror --reverse --delete`）
5. `scripts/check-site.sh` で、公開したページを確かめる

## 確かめる

```sh
scripts/check-site.sh https://www.nro.nao.ac.jp/u/projects/45m/tools/Lettuce/ v0.1.0
```

- 各ページ、スタイル、スクリプト、データが開く（200）
- 応答に Content-Security-Policy の見出しが付く（.htaccess が効いている）
- `.htaccess` とディレクトリの一覧が見えない
- 置かれている版がタグと同じ

NG が出たら、前の版を置き直してから調べます。

## 元に戻す

前の版を置き直します。

```sh
scripts/deploy.sh v0.0.9
```

## うまくいかないとき

- **ページが 500 になる：** レンタルサーバーが .htaccess の一部（`Options -Indexes` など）を許していない。前の版を置き直し、許されない行を site/.htaccess から外して版を出し直す
- **見出しが付かない：** サーバーで mod_headers が使えない。ページの meta 要素の設定は効いているので、すぐの害はない。レンタルサーバーの設定を確かめる
