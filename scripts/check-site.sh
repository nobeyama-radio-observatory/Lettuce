#!/usr/bin/env bash
# 公開したページを確かめる：各ページが開くこと、安全の見出しが付くこと、置いた版であること。
#
#   scripts/check-site.sh https://www.nro.nao.ac.jp/u/projects/45m/tools/Lettuce/ [v0.1.0]
set -euo pipefail

url="${1:?usage: $0 URL [vX.Y.Z]}"
url="${url%/}/"
tag="${2:-}"
fail=0

for page in "" index.html psw.html otf.html elpa.html style.css ui/elpa-page.js data/receivers.json; do
  headers="$(curl -sS -o /dev/null -D - "$url$page" | tr -d '\r')"
  status="$(printf '%s' "$headers" | head -n1 | awk '{print $2}')"
  csp="$(printf '%s' "$headers" | grep -i '^content-security-policy:' || true)"
  if [[ "$status" != "200" ]]; then
    echo "NG  $status  $url$page"; fail=1
  elif [[ -z "$csp" ]]; then
    echo "NG  見出し Content-Security-Policy がない  $url$page"; fail=1
  else
    echo "OK  $url$page"
  fi
done

for hidden in .htaccess ui/; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "$url$hidden")"
  if [[ "$status" == "200" ]]; then echo "NG  見えてはいけないものが見える  $url$hidden"; fail=1; else echo "OK  $status  $url$hidden"; fi
done

if [[ -n "$tag" ]]; then
  served="$(curl -sS "${url}version.txt" | awk '{print $1}')"
  if [[ "$served" == "$tag" ]]; then echo "OK  版 $served"; else echo "NG  版が $served（$tag のはず）"; fail=1; fi
fi

exit "$fail"
