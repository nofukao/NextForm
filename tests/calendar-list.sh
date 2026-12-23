#!/bin/bash
# カレンダーの一覧と表、長い言葉、前後の日へのリンクの見え方のテスト
#
#   ./tests/calendar-list.sh             Firefox をヘッドレスで動かして検査する
#
# 終了コード: 0 合格 / 1 失敗 / 3 飛ばした (Firefox が無い)。
# 飛ばしたときは合格ではない。リリースの前の一巡では、Firefox のある所で流し直す。
#
# 環境変数:
#   CALENDAR_LIST_TIMEOUT   結果を待つ秒数 (既定: 90)
#
# 作業ツリーのコードで &calendar を描き、全テーマの CSS と合わせて、いろいろな幅の iframe で
# 見る (tests/calendar-list/)。確かめるのは次のもの。
#   - 767px までは一覧、768px からは表。show=toc も同じ。サイドは表のまま
#   - 横にはみ出さない。題名は 3 行まで。「＋」はいつも見える。行と押せる所の大きさ
#   - 一覧で押したとき、中身が浮いて出ない
#   - 768px からの表が、長い英単語や区切りの無い言葉でも本文の幅に収まること。Markdown の広い表は表の中だけを
#     横に送ること、文章の長い言葉は折ること (design-calendar-table-fit.md)
#   - 日付のページの前後のリンク (design-day-nav.md) が、1 行で、44px 以上の高さで、はみ出さず、
#     本文と幅がそろうこと。端の日に、親のリンクが「前」「次」のあった所へ来ないこと
# 何を書き出すか (出す日・順・権限) は tests/calendar.sh と tests/day-nav.sh で見る。
#
# サイトは作らない (sudo は要らない)。描くのも CSS を作るのも、一時フォルダーに写した
# 作業ツリーの中で行い、php -S で配る。一時フォルダーは終わるときに消す。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMEOUT="${CALENDAR_LIST_TIMEOUT:-90}"
. "${REPO_ROOT}/tests/theme-lib.sh"

if ! command -v firefox > /dev/null; then
    echo "Firefox が無いので飛ばしました (合格ではありません)"
    exit 3
fi

WORK="$(mktemp -d)"
export TMPDIR="$WORK"    # サイトの写しも同じ場所に作り、まとめて消す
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
cp "${REPO_ROOT}"/tests/calendar-list/{index.html,runner.js} "${REPO_ROOT}/tests/editor/result.php" "$WORK/www/"
cp "${REPO_ROOT}/NextForm/resource/script/prototype.js" \
   "${REPO_ROOT}/NextForm/resource/script/nextform.js" "$WORK/www/"

SITE="$(theme_lib_make_site "${REPO_ROOT}/NextForm")"
for theme in $(theme_lib_themes); do
    theme_lib_generate "$SITE" "$theme" default "$WORK/www/$theme" || exit 1
done
theme_lib_generate "$SITE" basic font-20 "$WORK/www/basic-font-20" || exit 1

for lang in ja en; do
    if ! php "${REPO_ROOT}/tests/calendar-list/render.php" "$SITE" "$lang" "$WORK/www" > "$WORK/render.log" 2>&1 \
       || [[ -s "$WORK/render.log" ]]; then
        echo "カレンダーを描けませんでした ($lang)" >&2
        cat "$WORK/render.log" >&2
        exit 1
    fi
done

PORT="$(python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
URL="http://127.0.0.1:${PORT}/index.html"
php -S "127.0.0.1:${PORT}" -t "$WORK/www" > "$WORK/php.log" 2>&1 &
PHP_PID=$!
for _ in $(seq 1 50); do
    curl -s -o /dev/null "$URL" && break
    sleep 0.1
done

# プロセスグループを分けて起こし、止めるのは自分が起こしたものだけにする (editor.sh と同じ)
setsid firefox --headless --no-remote --profile "$WORK/profile" "$URL" > "$WORK/firefox.log" 2>&1 &
FIREFOX_PGID=$!
for _ in $(seq 1 $((TIMEOUT * 10))); do
    [[ -s "$WORK/result.json" ]] && break
    sleep 0.1
done
if [[ ! -s "$WORK/result.json" ]]; then
    echo "検査ページの結果が届きませんでした (${TIMEOUT} 秒)" >&2
    tail -20 "$WORK/firefox.log" >&2
    exit 1
fi

python3 -I - "$WORK/result.json" <<'PY'
import json, sys

with open(sys.argv[1], encoding="utf-8") as f:
    results = json.load(f).get("results", [])
failed = [r for r in results if not r.get("ok")]
for r in failed[:40]:
    print("  NG %s: %s" % (r.get("name"), r.get("detail")))
print("%d 件中 %d 件失敗" % (len(results), len(failed)))
sys.exit(0 if results and not failed else 1)
PY
