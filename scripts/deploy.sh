#!/usr/bin/env bash
# Release に置いた版を取り、チェックサムを確かめ、SFTP で web サーバーに置く（docs/deploy.md）。
#
#   scripts/deploy.sh v0.1.0
#
# 接続先は公開リポジトリに書かず、手元の設定ファイル（既定は ~/.config/lettuce/deploy.env）から読む。
set -euo pipefail

REPO="nobeyama-radio-observatory/Lettuce"
CONFIG="${LETTUCE_DEPLOY_CONFIG:-$HOME/.config/lettuce/deploy.env}"

tag="${1:-}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: $0 vX.Y.Z" >&2; exit 2; }
[[ -f "$CONFIG" ]] || { echo "設定ファイルがありません: $CONFIG（docs/deploy.md を参照）" >&2; exit 2; }
# shellcheck source=/dev/null
source "$CONFIG"
: "${LETTUCE_SFTP_HOST:?設定ファイルに LETTUCE_SFTP_HOST がありません}"
: "${LETTUCE_SFTP_USER:?設定ファイルに LETTUCE_SFTP_USER がありません}"
: "${LETTUCE_SFTP_PATH:?設定ファイルに LETTUCE_SFTP_PATH がありません}"
: "${LETTUCE_URL:?設定ファイルに LETTUCE_URL がありません}"
port="${LETTUCE_SFTP_PORT:-22}"

# mirror --delete は置き場所の中の、版にないファイルを消す。置き場所の誤りでサイトを消さないよう、
# 置き場所の最後のディレクトリが Lettuce であることを求める
[[ "$(basename "${LETTUCE_SFTP_PATH%/}")" == "Lettuce" ]] || {
  echo "LETTUCE_SFTP_PATH の最後のディレクトリは Lettuce にしてください: $LETTUCE_SFTP_PATH" >&2; exit 2; }

for cmd in gh lftp unzip shasum curl; do
  command -v "$cmd" >/dev/null || { echo "$cmd がありません（docs/deploy.md の「準備」）" >&2; exit 2; }
done

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "== $tag を取る"
gh release download "$tag" --repo "$REPO" --dir "$work" --pattern "lettuce-$tag.zip" --pattern "lettuce-$tag.zip.sha256"
(cd "$work" && shasum -a 256 -c "lettuce-$tag.zip.sha256")
mkdir "$work/site"
unzip -q "$work/lettuce-$tag.zip" -d "$work/site"
for f in index.html psw.html otf.html elpa.html style.css .htaccess version.txt data/receivers.json; do
  [[ -f "$work/site/$f" ]] || { echo "版に $f がありません。置くのをやめます" >&2; exit 1; }
done
read -r version _ < "$work/site/version.txt"
[[ "$version" == "$tag" ]] || { echo "version.txt（$version）がタグと違います" >&2; exit 1; }

mirror="mirror --reverse --delete --no-perms --no-umask --verbose"
target="sftp://$LETTUCE_SFTP_USER@$LETTUCE_SFTP_HOST:$port"

echo "== 変わるところ（まだ置いていない）"
lftp -e "set sftp:auto-confirm no; $mirror --dry-run '$work/site' '$LETTUCE_SFTP_PATH'; bye" "$target"

read -r -p "$LETTUCE_URL に $tag を置きます。よいですか [y/N] " answer
[[ "$answer" == "y" || "$answer" == "Y" ]] || { echo "やめました"; exit 1; }

echo "== 置く"
lftp -e "set sftp:auto-confirm no; $mirror '$work/site' '$LETTUCE_SFTP_PATH'; bye" "$target"

echo "== 確かめる"
"$(dirname "$0")/check-site.sh" "$LETTUCE_URL" "$tag"
