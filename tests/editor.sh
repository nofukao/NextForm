#!/bin/bash
# 編集欄のオートインデントのテスト (resource/script/nextform.js の autoIndent*)
#
#   ./tests/editor.sh             Firefox をヘッドレスで動かして検査する
#   BROWSER=1 ./tests/editor.sh   検査ページの URL を出す。手元のブラウザで開き、
#                                 終わったら Enter を押す (届いた結果を判定する)
#
# 終了コード: 0 合格 / 1 失敗 / 3 飛ばした (Firefox が無い)。
# 飛ばしたときは合格ではない。リリースの前の一巡では、Firefox のある所で流し直す。
#
# 環境変数:
#   EDITOR_TEST_TIMEOUT   結果を待つ秒数 (既定: 60)
#
# 検査ページ (tests/editor/) は prototype.js と nextform.js を読み、tests/editor/cases.js の
# 表を回して、結果を result.php に送る。合否はこのスクリプトが判定する。
# 振る舞いの正本は docs/development/design-editor-autoindent.md §4・§11・§12。
#
# サイトは作らない。NextForm の .htaccess は index.php 以外を通さないので、検査ページを
# サイトに置けない。一時フォルダーに作業ツリーのスクリプトを写し、php -S で配る。
# ページも設定も作らないので sudo は要らない。
#
# Firefox は使い捨てのプロファイルと --no-remote で起こし、止めるのは自分が起こした
# プロセスグループだけにする (/usr/bin/firefox は包みのスクリプトで、そのままでは
# 開いている窓に URL を渡すことがある)。pkill firefox は使わない。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMEOUT="${EDITOR_TEST_TIMEOUT:-60}"

WORK="$(mktemp -d)"
PHP_PID=""
FIREFOX_PGID=""

cleanup() {
    if [[ -n "$FIREFOX_PGID" ]]; then
        kill -- "-${FIREFOX_PGID}" 2>/dev/null
        for _ in $(seq 1 30); do
            kill -0 -- "-${FIREFOX_PGID}" 2>/dev/null || break
            sleep 0.1
        done
        kill -KILL -- "-${FIREFOX_PGID}" 2>/dev/null
    fi
    if [[ -n "$PHP_PID" ]]; then
        kill "$PHP_PID" 2>/dev/null
        wait "$PHP_PID" 2>/dev/null
    fi
    rm -rf "$WORK"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

mkdir -p "$WORK/www" "$WORK/profile"
cp "${REPO_ROOT}"/tests/editor/* "$WORK/www/"
cp "${REPO_ROOT}/NextForm/resource/script/prototype.js" \
   "${REPO_ROOT}/NextForm/resource/script/nextform.js" "$WORK/www/"

PORT="$(python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
URL="http://127.0.0.1:${PORT}/index.html"
php -S "127.0.0.1:${PORT}" -t "$WORK/www" > "$WORK/php.log" 2>&1 &
PHP_PID=$!
for _ in $(seq 1 50); do
    curl -s -o /dev/null "$URL" && break
    sleep 0.1
done
curl -s -o /dev/null "$URL" || { echo "php -S が立ち上がりませんでした" >&2; cat "$WORK/php.log" >&2; exit 1; }

if [[ "${BROWSER:-0}" == "1" ]]; then
    echo "検査ページ: $URL"
    read -r -p "ブラウザで開いて、結果が出たら Enter を押してください: " _
else
    if ! command -v firefox > /dev/null; then
        echo "Firefox が無いので飛ばしました (合格ではありません)"
        exit 3
    fi
    # スクリプトの中の & はジョブ制御が無いのでプロセスグループの頭にならず、
    # setsid は fork せずに新しいグループを作る。PID がそのままグループの番号になる
    setsid firefox --headless --no-remote --profile "$WORK/profile" "$URL" > "$WORK/firefox.log" 2>&1 &
    FIREFOX_PGID=$!
    for _ in $(seq 1 $((TIMEOUT * 10))); do
        [[ -s "$WORK/result.json" ]] && break
        sleep 0.1
    done
fi

if [[ ! -s "$WORK/result.json" ]]; then
    echo "検査ページの結果が届きませんでした (${TIMEOUT} 秒)" >&2
    [[ -f "$WORK/firefox.log" ]] && tail -20 "$WORK/firefox.log" >&2
    exit 1
fi

python3 -I - "$WORK/result.json" <<'PY'
import json, sys

with open(sys.argv[1], encoding="utf-8") as f:
    data = json.load(f)
results = data.get("results", [])
failed = [r for r in results if not r.get("ok")]
for r in failed:
    print("  NG %s: %s" % (r.get("name"), r.get("detail")))
print("%d 件中 %d 件失敗" % (len(results), len(failed)))
sys.exit(0 if results and not failed else 1)
PY
