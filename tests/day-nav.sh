#!/bin/bash
# 日付のページの、前の日・親・次の日のリンクのテスト
#
#   ./tests/day-nav.sh
#
# 環境変数:
#   NF_SITE            複製元にする NextForm インスタンス (既定: /var/www/html/nextform)
#   DAY_NAV_TEST_SITE  検証用に作るサイト (既定: /var/www/html/nf-day-nav-test)
#   DAY_NAV_TEST_URL   その URL           (既定: http://localhost/nf-day-nav-test)
#   WIKI_ADMIN         管理者ユーザー名   (既定: admin)
#   PHP_ERROR_LOG      PHP のエラーログ   (既定: /var/log/php-fpm/www-error.log)
#   KEEP=1             終了後に検証サイトを消さない
#
# 設計は docs/development/design-day-nav.md。ここで固定するのは次のもの。
#   1. 本文の上と下に出ること。行き先と文字 (曜日・年・同じ日の番号・親の題名)
#   2. 無い日を飛ばし、月と年をまたぎ、同じ日のページを番号の順に通ること。端
#   3. 書く・消す・名前を変えると、隣のページを直さなくても変わること。保存の途中で
#      誰かが開いて、古い一覧がキャッシュされても残らないこと
#   4. 読めないページを飛ばし、名前を出さないこと
#   5. 出ない所 (ほかの画面・サイド・取り込み・日付でない名前)
#   6. 英語のサイト。PHP の警告が出ないこと
# 書き出しに出ないことは tests/export.sh、見え方は tests/calendar-list.sh で見る。
#
# ページを作るので、必ず複製したサイトに対して実行する。複製元には触らない。sudo が要る。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
NF_SITE="${NF_SITE:-/var/www/html/nextform}"
DAY_NAV_TEST_SITE="${DAY_NAV_TEST_SITE:-/var/www/html/nf-day-nav-test}"
DAY_NAV_TEST_URL="${DAY_NAV_TEST_URL:-http://localhost/nf-day-nav-test}"
WIKI_ADMIN="${WIKI_ADMIN:-admin}"
PHP_ERROR_LOG="${PHP_ERROR_LOG:-/var/log/php-fpm/www-error.log}"
SITE="$DAY_NAV_TEST_SITE"
URL="$DAY_NAV_TEST_URL"

fail=0
total=0

cleanup() {
    rm -f "${HELPER_ERR:-}"
    if [[ "${KEEP:-0}" != "1" ]]; then
        sudo rm -rf "$SITE" 2>/dev/null
    else
        echo
        echo "KEEP=1 のため検証サイトを残しました: $SITE"
    fi
}
trap cleanup EXIT

# $1 説明  $2 期待値  $3 実測値
check_eq() {
    total=$((total + 1))
    if [[ "$2" == "$3" ]]; then
        printf '  ok    %s\n' "$1"
    else
        printf '  FAIL  %s\n        期待: %s\n        実測: %s\n' "$1" "$2" "$3"
        fail=$((fail + 1))
    fi
}

HELPER_ERR="$(mktemp)"
helper() {
    sudo -u "$SITE_OWNER" php -d memory_limit=512M \
        "${SITE}/calendar-helper.php" "${SITE}/index.php" "$WIKI_ADMIN" "$@" 2>>"$HELPER_ERR"
}
w() { helper write "$@" > /dev/null; }

# 画面 $1 (? の後ろ) のリンクのまとめ。無ければ none、上下で違えば differ。
#   <前の文字>><行き先> | <親の文字>><行き先> | <次の文字>><行き先>
# 行き先は親 $D/ を除いた残り。出さないものは -。上は本文の section より前、下は後ろに 1 つずつ
nav() {
    curl -sk "${URL}/?$1" | python3 -c '
import html, re, sys
from urllib.parse import unquote
s = sys.stdin.read()
base = sys.argv[1]
navs = [(m.start(), m.group(0)) for m in re.finditer(r"<nav [^>]*class=\"day_nav.*?</nav>", s, re.S)]
if not navs:
    print("none"); sys.exit()
body = s.find("<section data-pagename=")
end = s.find("<footer>", body)
side = s.find("<article class=\"side\">")
if len(navs) != 2 or not (navs[0][0] < body < navs[1][0] < end) or navs[0][1] != navs[1][1]:
    print("differ"); sys.exit()
out = []
for name in ("prev", "parent", "next"):
    m = re.search(r"<a ([^>]*\bclass=\"%s\"[^>]*)>(.*?)</a>" % name, navs[0][1], re.S)
    if not m:
        out.append("-"); continue
    href = unquote(html.unescape(re.search(r"href=\"([^\"]*)\"", m.group(1)).group(1))).split("?", 1)[1]
    text = html.unescape(re.sub(r"<[^>]*>", "", m.group(2)))
    out.append(text + ">" + href.replace(base + "/", "", 1).replace(base + "&", "&", 1))
print(" | ".join(out))
' "${2:-$D}"
}

contains() {
    case "$1" in
        *"$2"*) echo yes ;;
        *)      echo no  ;;
    esac
}

if [[ ! -d "$NF_SITE" ]]; then
    echo "複製元がありません: $NF_SITE" >&2
    exit 1
fi
echo "複製元 = $NF_SITE"
echo "検証先 = $SITE"
echo "URL    = $URL"
echo

sudo rm -rf "$SITE"
sudo cp -a "$NF_SITE" "$SITE"
SITE_OWNER=$(sudo stat -c '%U' "${SITE}/index.php")
sudo rsync -a --delete "${REPO_ROOT}/NextForm/app/"      "${SITE}/app/"
sudo rsync -a --delete "${REPO_ROOT}/NextForm/resource/" "${SITE}/resource/"
sudo cp "${REPO_ROOT}/tests/calendar-helper.php" "${SITE}/"
sudo chown -R "$SITE_OWNER" "${SITE}/app" "${SITE}/resource" "${SITE}/calendar-helper.php"
# ページを探した結果を、速さによらずいつもキャッシュする (大きいサイトと同じ動き)
sudo sed -i "0,/^<?php/s##<?php\ndefine('PAGE_FIND_CREATE_CACHE_TIME', -1);#" "${SITE}/index.php"

OPCACHE_FREQ=$(php -r 'echo (int)ini_get("opcache.revalidate_freq");' 2>/dev/null)
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))
if [[ "$(curl -sk -o /dev/null -w '%{http_code}' "${URL}/")" != "200" ]]; then
    echo "検証サイトが $URL で見えません。" >&2
    echo "tests/env.local の DAY_NAV_TEST_URL を設定してください。" >&2
    exit 1
fi
log_before=$(sudo wc -l "$PHP_ERROR_LOG" 2>/dev/null | awk '{print $1}')
log_before="${log_before:-0}"

P="DayNavTest"
D="$P/Diary"
w "$D" wiki "$(printf -- '&title{架空の<日記> & "記録"}\n&calendar;\n')"
w "$D/2025-12-30"    text     "本文"
w "$D/2026-01-05"    markdown "本文"
w "$D/2026-01-31"    wiki     "本文"
w "$D/2026-02-01"    markdown "本文"
w "$D/2026-02-01_10" markdown "本文"
w "$D/2026-02-01_2"  markdown "本文"
w "$D/2026-02-08"    markdown "本文"
# 添付のページ (種別 file)
w "$P/File/2026-03-01" file "本文"
w "$P/File/2026-03-02" file "本文"
# 拾わない名前
for n in 2026-02-02_1 2026-02-02_02 2026-02-31 2026-13-01 2026-02-03x 2026-02-03/sub memo; do
    w "$D/$n" markdown "本文"
done
T='架空の<日記> & "記録"'

echo "1. 行き先と文字 (無い日を飛ばす・月と年をまたぐ・番号の順・端)"
check_eq "いちばん古いページに「前」が無い。年が違う日には年が付く (テキスト)" \
         "- | $T>&calendar=2025-12-30 | 2026/1/5（月） ›>2026-01-05" "$(nav "$D/2025-12-30")"
check_eq "年をまたぐ (Markdown)" \
         "‹ 2025/12/30（火）>2025-12-30 | $T>&calendar=2026-01-05 | 1/31（土） ›>2026-01-31" "$(nav "$D/2026-01-05")"
check_eq "月をまたぐ (Wiki)" \
         "‹ 1/5（月）>2026-01-05 | $T>&calendar=2026-01-31 | 2/1（日） ›>2026-02-01" "$(nav "$D/2026-01-31")"
check_eq "同じ日の 2 つ目へ" \
         "‹ 1/31（土）>2026-01-31 | $T>&calendar=2026-02-01 | 2/1（日）_2 ›>2026-02-01_2" "$(nav "$D/2026-02-01")"
check_eq "_2 の次は _10 (数の順)" \
         "‹ 2/1（日）>2026-02-01 | $T>&calendar=2026-02-01 | 2/1（日）_10 ›>2026-02-01_10" "$(nav "$D/2026-02-01_2")"
check_eq "_10 の次は、拾わない名前を飛ばして 2/8" \
         "‹ 2/1（日）_2>2026-02-01_2 | $T>&calendar=2026-02-01 | 2/8（日） ›>2026-02-08" "$(nav "$D/2026-02-01_10")"
check_eq "いちばん新しいページに「次」が無い" \
         "‹ 2/1（日）_10>2026-02-01_10 | $T>&calendar=2026-02-08 | ->" "$(nav "$D/2026-02-08")>"
check_eq "添付のページにも出る" "- | - | 3/2（月） ›>2026-03-02" "$(nav "$P/File/2026-03-01" "$P/File")"
check_eq "親へ戻ると、カレンダーがその月で開く" "yes" \
         "$(contains "$(curl -sk "${URL}/?$D&calendar=2026-02-01")" '<h1>2026年2月</h1>')"
PAGE="$(curl -sk "${URL}/?$D/2026-02-01")"
check_eq "親のリンクは nofollow で、編集や書き出しの対象の印は付かない" "yes|0" \
         "$(printf '%s' "$PAGE" | grep -o '<a [^>]*class="parent"[^>]*>' | head -1 | grep -q 'rel="nofollow"' && echo yes || echo no)|$(printf '%s' "$PAGE" | grep -o '<nav [^>]*class="day_nav.*</nav>' | grep -c 'data-')"
check_eq "読み上げの文字" "yes|yes" \
         "$(contains "$PAGE" 'aria-label="前: 1/31（土）"')|$(contains "$PAGE" 'aria-label="次: 2/1（日） 2 番目"')"
echo

echo "2. ページの増減がすぐ反映される (一覧はいつもキャッシュされる設定)"
w "$D/2026-02-10" markdown "本文"
check_eq "新しい日を書くと、前の日に「次」が出る" "2/10（火） ›>2026-02-10" "$(nav "$D/2026-02-08" | sed 's/.* | //')"
helper rename "$D/2026-02-10" "$D/2026-02-11" > /dev/null
check_eq "名前を変えると、新しい名前になる" "2/11（水） ›>2026-02-11" "$(nav "$D/2026-02-08" | sed 's/.* | //')"
helper delete "$D/2026-02-11" > /dev/null
check_eq "消すと、出なくなる" "-" "$(nav "$D/2026-02-08" | sed 's/.* | //')"
# 一覧のキャッシュは権限ごとに分かれているので、保存した人 (ヘルパ) の一覧で見る
check_eq "保存の途中で誰かが開いても、書いた日が一覧に出る" "written=1|yes|2/12（木） ›>2026-02-12" \
         "$(helper write-while-open "$D/2026-02-12")|$(contains "$(helper days "$D")" 2026-02-12)|$(nav "$D/2026-02-08" | sed 's/.* | //')"
check_eq "削除の途中で誰かが開いても、消した日が一覧のキャッシュに残らない" "deleted=1|no|-" \
         "$(helper delete-while-open "$D/2026-02-12")|$(contains "$(helper days "$D")" 2026-02-12)|$(nav "$D/2026-02-08" | sed 's/.* | //')"
check_eq "開いたページが一覧のキャッシュに無くても、前と次が正しい (前提: 一覧に無い)" \
         "written=1|2/8（日） ›>2026-02-08|2/1（日）_10>2026-02-01_10|2/8（日） ›>2026-02-08" \
         "$(helper write-behind "$D/2026-02-05")|$(nav "$D/2026-02-01_10" | sed 's/.* | //')|$(nav "$D/2026-02-05" | sed 's/^‹ //; s/ | .* | /|/')"
helper delete "$D/2026-02-05" > /dev/null
echo

echo "3. 読めないページ (未ログインの人に)"
helper guest "$D/2026-01-31=keepout" "$D/2026-02-01=keepout" "$P/Closed=keepout" "$P/Alone/2026-03-02=keepout" "*=read" > /dev/null
w "$P/Closed" markdown "$(printf -- '---\ntitle: 見せない題名\n---\n\n本文\n')"
w "$P/Closed/2026-03-01" markdown "本文"
w "$P/Closed/2026-03-02" markdown "本文"
w "$P/None/2026-03-01" markdown "本文"
w "$P/None/2026-03-02" markdown "本文"
w "$P/Alone" markdown "本文"
w "$P/Alone/2026-03-01" markdown "本文"
w "$P/Alone/2026-03-02" markdown "本文"
check_eq "読めない日を飛ばす" "2/1（日）_2 ›>2026-02-01_2" "$(nav "$D/2026-01-05" | sed 's/.* | //')"
PAGE="$(curl -sk "${URL}/?$D/2026-01-05")"
check_eq "  読めない日の名前が HTML のどこにも出ない" "no|no|no" \
         "$(contains "$PAGE" '1/31')|$(contains "$PAGE" '2026-01-31')|$(contains "$PAGE" '2026-02-01"')"
check_eq "読めない親は出さない (前後は出す)" "- | - | 3/2（月） ›>2026-03-02" "$(nav "$P/Closed/2026-03-01" "$P/Closed")"
check_eq "無い親も出さない" "- | - | 3/2（月） ›>2026-03-02" "$(nav "$P/None/2026-03-01" "$P/None")"
check_eq "ほかの日が読めないページだけなら、何も出さない" "none" "$(nav "$P/Alone/2026-03-01")"
helper guest "*=read" > /dev/null
check_eq "  読めるようになれば出る。題名の無い親は、ページの名前の最後の部分" \
         "- | Alone>&calendar=2026-03-01 | 3/2（月） ›>2026-03-02" "$(nav "$P/Alone/2026-03-01" "$P/Alone")"
echo

echo "4. 出ない所"
w "$P/Lines" wiki "$(printf -- '&title{架空の\n日記}\n')"
w "$P/Lines/2026-03-01" markdown "本文"
w "$P/Lines/2026-03-02" markdown "本文"
check_eq "親の題名の改行は空白にする (1 行に収める)" "- | 架空の 日記>&calendar=2026-03-01 | 3/2（月） ›>2026-03-02" \
         "$(nav "$P/Lines/2026-03-01" "$P/Lines")"
w "$P/One/2026-03-01" markdown "本文"
w "2026-03-01" markdown "本文"
w "2026-03-02" markdown "本文"
check_eq "日付のページが 1 つだけ" "none" "$(nav "$P/One/2026-03-01")"
check_eq "いちばん上の階層の日付" "none" "$(nav 2026-03-01)"
for n in "" /memo /2026-02-31 /2026-13-01 /2026-02-02_1 /2026-02-03/sub /2026-02-09; do
    check_eq "日付のページでない名前・無いページ (Diary$n)" "none" "$(nav "$D$n")"
done
helper guest "*=write" > /dev/null
check_eq "書ける人にも、ふつうの画面には出る" "- | Alone>&calendar=2026-03-01 | 3/2（月） ›>2026-03-02" \
         "$(nav "$P/Alone/2026-03-01" "$P/Alone")"
for a in action=edit action=source option=history option=attach option=summary option=rename option=meta option=subpage; do
    check_eq "ほかの画面 ($a)" "none" "$(nav "$D/2026-02-01&$a")"
done
check_eq "プレビュー (前提: 書いた文字が出ている)" "yes|no" \
         "$(PAGE="$(curl -sk -X POST -H "Origin: $(printf '%s' "$URL" | grep -o '^[a-z]*://[^/]*')" \
              -d action=write -d preview=1 \
              --data-urlencode "contents=プレビューの本文" "${URL}/?$D/2026-02-01")"
            printf '%s|%s' "$(contains "$PAGE" '>プレビューの本文</p>')" "$(contains "$PAGE" 'class="day_nav')")"
w "$P/Inc" wiki "$(printf -- '&include([[%s/2026-02-01]]);\n' "$D")"
w "$P/Embed" markdown "$(printf -- '![](/%s/2026-02-01)\n' "$D")"
for n in Inc Embed; do
    check_eq "取り込んだとき ($n。前提: 取り込んだ本文が出ている)" "yes|none" \
             "$(contains "$(curl -sk "${URL}/?$P/$n" | tr -d '\n')" "data-pagename=\"$D/2026-02-01\"")|$(nav "$P/$n")"
done
sudo sed -i "0,/^<?php/s##<?php\ndefine('SIDE_PAGENAME', '$D/2026-02-01');#" "${SITE}/index.php"
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))
check_eq "サイドのページにしたとき (前提: サイドに出ている)" "yes|none" \
         "$(contains "$(curl -sk "${URL}/?$P/Inc" | sed -n '/<article class="side">/,$p')" "data-pagename=\"$D/2026-02-01\"")|$(nav "$P/Inc")"
echo

echo "5. 英語のサイト"
sudo sed -i -e "/define('LANG'/d" -e "0,/^<?php/s##<?php\ndefine('LANG', 'en');#" "${SITE}/index.php"
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))
check_eq "曜日と括弧" "‹ 1/31 (Sat)>2026-01-31 | $T>&calendar=2026-02-01 | 2/1 (Sun)_2 ›>2026-02-01_2" "$(nav "$D/2026-02-01")"
check_eq "読み上げの文字" "yes" "$(contains "$(curl -sk "${URL}/?$D/2026-02-01")" 'aria-label="Next: 2/1 (Sun), page 2"')"
echo

echo "6. PHP の警告が出ていないこと"
log_new=$(sudo tail -n +"$((log_before + 1))" "$PHP_ERROR_LOG" 2>/dev/null | grep -F "$SITE" || true)
check_eq "検証サイトの警告が増えていない" "" "$log_new"
check_eq "ヘルパの標準エラーが空" "" "$(cat "$HELPER_ERR")"
echo

if [[ $fail -eq 0 ]]; then
    printf '%d/%d 件すべて通りました。\n' "$total" "$total"
else
    printf '%d/%d 件が失敗しました。\n' "$fail" "$total"
fi
exit $((fail == 0 ? 0 : 1))
