#!/bin/bash
# Markdown のリンク・画像の行き先の規則と、その変更を見つける道具のテスト
#
#   ./tests/markdown-link-path.sh
#
# 環境変数:
#   NF_SITE              複製元にする NextForm インスタンス (既定: /var/www/html/nextform)
#   LINK_PATH_TEST_SITE  検証用に作るサイト (既定: /var/www/html/nf-link-path-test)
#   LINK_PATH_TEST_URL   その URL           (既定: http://localhost/nf-link-path-test)
#   WIKI_ADMIN           管理者ユーザー名   (既定: admin)
#   PHP_ERROR_LOG        PHP のエラーログ   (既定: /var/log/php-fpm/www-error.log)
#   KEEP=1               終了後に検証サイトを消さない
#
# Markdown の [説明](行き先) と ![説明](行き先) は、Web のリンクと同じく
# 書いた文字だけで行き先が決まる。ページがあるかどうかで変わらない。
#
#   名前        そのページの子 (= 隣に置いた添付)。./名前 と同じ
#   ./名前      そのページの子
#   ../名前     兄弟
#   /名前       トップ階層。リンクでも画像でも同じ
#
# 添付した .md の中では、.md を添付したページが「そのページ」になる。
# Markdown の中の [[...]] も 0.25.0 から同じ規則 (名前 = 子。unix型)。
# Wiki 記法の [[...]] は今までどおり (名前 = トップ階層。toratorawiki型)。
# 表示名を書かない [[...]] は、先頭の / か ./ を 1 つ外して表示する。
#
# 0.12.0 までは、名前をまず子として探し、無ければトップ階層として読んでいた。
# リンクの /… はページにせず、サイトの根からの URL として残していた。
# app/tool/markdown_link_check は、その違いで行き先が変わったリンクのうち、
# 直す必要のあるものを出す。
# app/tool/markdown_wikilink_check は、0.25.0 で Markdown の [[名前]] の
# 行き先が変わったもののうち、直す必要のあるものを出す。
#
# ページと添付を作るので、必ず複製したサイトに対して実行する。
# 複製元には触らない。sudo が要る。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
NF_SITE="${NF_SITE:-/var/www/html/nextform}"
SITE="${LINK_PATH_TEST_SITE:-/var/www/html/nf-link-path-test}"
URL="${LINK_PATH_TEST_URL:-http://localhost/nf-link-path-test}"
WIKI_ADMIN="${WIKI_ADMIN:-admin}"
PHP_ERROR_LOG="${PHP_ERROR_LOG:-/var/log/php-fpm/www-error.log}"

fail=0
total=0
WORK="$(mktemp -d)"

cleanup() {
    rm -rf "$WORK"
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

helper() {
    sudo -u "$SITE_OWNER" php -d memory_limit=512M \
        "${SITE}/file-html-helper.php" "${SITE}/index.php" "$WIKI_ADMIN" "$@" 2>/dev/null
}

value_of() {
    printf '%s\n' "$1" | sed -n "s/^$2=//p" | head -1
}

contains() {
    if [[ "$1" == *"$2"* ]]; then echo yes; else echo no; fi
}

page_html() {
    curl -sk "${URL}/?$1"
}

# $1 HTML  $2 リンクの文字。その文字のリンクが指すページ名 (data-link-pagename)。
# ページを指さないリンク (URL のまま) なら「URL 行き先」を返す
link_target() {
    local a
    a="$(printf '%s' "$1" | grep -o "<a [^>]*>$2</a>" | head -1)"
    if [[ "$a" == *data-link-pagename=* ]]; then
        printf '%s' "$a" | sed -n 's/.*data-link-pagename="\([^"]*\)".*/\1/p'
    elif [[ -n "$a" ]]; then
        printf 'URL %s' "$(printf '%s' "$a" | sed -n 's/.*href="\([^"]*\)".*/\1/p')"
    fi
}

# $1 HTML  $2 リンクの文字。そのリンクの href の # より後ろ (見出しの id)
link_fragment() {
    printf '%s' "$1" | grep -o "<a [^>]*>$2</a>" | head -1 \
        | sed -n 's/.*href="[^"#]*#\([^"]*\)".*/\1/p'
}

# $1 HTML。最初の h2 の id
h2_id() {
    printf '%s' "$1" | grep -o '<h2 [^>]*>' | head -1 | sed -n 's/.* id="\([^"]*\)".*/\1/p'
}

# $1 HTML  $2 代替テキスト。その画像が埋め込んでいるページ名
image_target() {
    printf '%s' "$1" | grep -o "<img [^>]*alt=\"$2\"[^>]*>" | head -1 \
        | sed -n 's/.*data-link-pagename="\([^"]*\)".*/\1/p'
}

# 種別 file のページを作る。$1 ページ名  $2 中身のファイル  $3 Content-type
put_file() {
    local fixture="${SITE}/fixture-$RANDOM"
    sudo cp "$2" "$fixture"
    sudo chown "$SITE_OWNER" "$fixture"
    local out
    out="$(helper write-file "$1" "$fixture" "$3")"
    sudo rm -f "$fixture"
    if [[ "$(value_of "$out" written)" != "1" ]]; then
        echo "添付のページを作れませんでした: $1" >&2
        exit 1
    fi
}

put_markdown() {
    if [[ "$(value_of "$(helper write "$1" "$2")" written)" != "1" ]]; then
        echo "ページを作れませんでした: $1" >&2
        exit 1
    fi
}

# 複製元のほかのページに左右されないよう、検証用のページの下だけを見る
check_tool() {
    sudo -u "$SITE_OWNER" php "${SITE}/app/tool/markdown_link_check" \
        "${SITE}/index.php" --user "$WIKI_ADMIN" --base "$P" "$@" 2>&1
}

check_wikilink_tool() {
    sudo -u "$SITE_OWNER" php "${SITE}/app/tool/markdown_wikilink_check" \
        "${SITE}/index.php" --user "$WIKI_ADMIN" --base "$WT" "$@" 2>&1
}

# 履歴の版を作る (tests/history-restore-helper.php の backup-now)
history_helper() {
    sudo -u "$SITE_OWNER" php -d memory_limit=512M \
        "${SITE}/history-restore-helper.php" "${SITE}/index.php" "$WIKI_ADMIN" "$@" 2>/dev/null
}

put_wiki() {
    if [[ "$(value_of "$(helper write-wiki "$1" "$2")" written)" != "1" ]]; then
        echo "ページを作れませんでした: $1" >&2
        exit 1
    fi
}

set_setting() {
    if [[ "$(value_of "$(helper set-setting "$1" "$2")" saved)" != "1" ]]; then
        echo "設定を書けませんでした: $1" >&2
        exit 1
    fi
}

# storage/page の中身の指紋 (道具が書き換えないことを見る)
page_fingerprint() {
    sudo find "${SITE}/storage/page" -type f -printf '%P %s %T@\n' | sort | md5sum
}

if [[ ! -d "$NF_SITE" ]]; then
    echo "複製元がありません: $NF_SITE" >&2
    echo "tests/env.local の NF_SITE を設定してください。" >&2
    exit 1
fi

echo "複製元 = $NF_SITE"
echo "検証先 = $SITE"
echo "URL    = $URL"
echo

sudo rm -rf "$SITE"
sudo cp -a "$NF_SITE" "$SITE"
SITE_OWNER=$(sudo stat -c '%U' "${SITE}/index.php")

# 複製元に配置済みのコードではなく、リポジトリの作業ツリーを検証する
sudo rsync -a --delete "${REPO_ROOT}/NextForm/app/"      "${SITE}/app/"
sudo rsync -a --delete "${REPO_ROOT}/NextForm/resource/" "${SITE}/resource/"
sudo cp "${REPO_ROOT}/tests/file-html-helper.php" "${REPO_ROOT}/tests/history-restore-helper.php" "${SITE}/"
sudo chown -R "$SITE_OWNER" "${SITE}/app" "${SITE}/resource" "${SITE}/file-html-helper.php" \
    "${SITE}/history-restore-helper.php"

if [[ "$(curl -sk -o /dev/null -w '%{http_code}' "${URL}/")" != "200" ]]; then
    echo "検証サイトが $URL で見えません。" >&2
    echo "tests/env.local の LINK_PATH_TEST_URL を設定してください。" >&2
    exit 1
fi

log_before=$(sudo wc -l "$PHP_ERROR_LOG" 2>/dev/null | awk '{print $1}')
log_before="${log_before:-0}"

# --- 準備 ----------------------------------------------------------------------
#
#   LinkPathTest            Markdown のページ (ここに書いたリンクを見る)
#   LinkPathTest/子.png      子の添付 (画像)
#   LinkPathTest/子.pdf      子の添付
#   LinkPathTest/両方.pdf    子の添付。トップにも同じ名前がある
#   LinkPathTest/読み物.md   子の添付 (md)。中のリンクも見る
#   LinkPathTop             トップのページ
#   両方.pdf                トップの添付
#   LinkPathRel/中           入れ子の Markdown のページ (8. で作る。AI 向けの手順の書き方)
P="LinkPathTest"
T="LinkPathTop"

cp "${REPO_ROOT}/tests/golden/input/GoldenMaster/Markdown/portforward01.png" "$WORK/子.png"
printf '%%PDF-1.4\n%% 検証用\n' > "$WORK/子.pdf"
cat > "$WORK/読み物.md" <<EOF
- [md の名前]($T)
- [md の /名前](/$T)
- [md の子](子.pdf)
EOF

put_file "$P/子.png"    "$WORK/子.png"    image/png
put_file "$P/子.pdf"    "$WORK/子.pdf"    application/pdf
put_file "$P/両方.pdf"  "$WORK/子.pdf"    application/pdf
put_file "両方.pdf"     "$WORK/子.pdf"    application/pdf
put_file "$P/読み物.md" "$WORK/読み物.md" application/octet-stream
put_markdown "$T" "トップのページ"

put_markdown "$P" "$(cat <<EOF
- ![子の画像](子.png)
- [子の添付](子.pdf)
- [./ の子](./子.pdf)
- [名前だけ]($T)
- [/ の名前](/$T)
- [../ の名前](../$T)
- [まだ無い名前](まだ無いページ)
- [/ のまだ無い名前](/まだ無いトップ)
- [サイトの根](/)
- [../ だけ](../)
- ![名前だけの両方](両方.pdf)
- ![/ の両方](/両方.pdf)
- [/ の両方へのリンク](/両方.pdf)
- [[$T|wiki のリンク]]
- [? の URL](?$T)
- [外部](https://example.com/)
EOF
)"

HTML="$(page_html "$P")"

echo "1. 何も付けない名前は、そのページの子"
check_eq "画像 (子が有る)"               "$P/子.png"       "$(image_target "$HTML" '子の画像')"
check_eq "リンク (子が有る)"             "$P/子.pdf"       "$(link_target "$HTML" '子の添付')"
check_eq "トップに同じ名前があっても子"  "$P/$T"           "$(link_target "$HTML" '名前だけ')"
check_eq "まだ無いページも子を指す (押すと子として作る)" \
                                          "$P/まだ無いページ" "$(link_target "$HTML" 'まだ無い名前')"
check_eq "両方にあるときは子"            "$P/両方.pdf"     "$(link_target "$HTML" '名前だけの両方')"
check_eq "[[名前]] も子 (0.25.0 から。詳しくは 9.)" \
                                          "$P/$T"           "$(link_target "$HTML" 'wiki のリンク')"
echo

echo "2. ./ と ../ はこれまでどおり"
check_eq "./名前 は子"                   "$P/子.pdf"       "$(link_target "$HTML" './ の子')"
check_eq "../名前 は兄弟"                "$T"              "$(link_target "$HTML" '../ の名前')"
echo

echo "3. /名前 はトップ階層。リンクでも画像でも同じ"
check_eq "リンクの /名前"                "$T"              "$(link_target "$HTML" '/ の名前')"
check_eq "リンクの /まだ無い名前"        "まだ無いトップ"  "$(link_target "$HTML" '/ のまだ無い名前')"
check_eq "画像の /名前 (子にも同じ名前がある)" "両方.pdf"  "$(link_target "$HTML" '/ の両方')"
check_eq "リンクの /名前 (子にも同じ名前がある)" "両方.pdf" "$(link_target "$HTML" '/ の両方へのリンク')"
# トップページの名前はサイトの設定 (DEFAULT_PAGENAME) なので、../ と比べる
top_page="$(link_target "$HTML" '../ だけ')"
check_eq "/ だけは wiki のトップページ (../ と同じ)" "$top_page" "$(link_target "$HTML" 'サイトの根')"
check_eq "  URL のままにしない" "no" "$(contains "$top_page" 'URL ')"
echo

echo "4. 変わらないもの"
check_eq "? で始まるものは URL のまま"   "URL ?$T"         "$(link_target "$HTML" '? の URL')"
check_eq "外部は URL のまま"             "URL https://example.com/" "$(link_target "$HTML" '外部')"
echo

echo "5. 添付した .md の中では、.md を添付したページが起点"
VIEW="$(page_html "$P/読み物.md&action=view")"
check_eq "名前は、添付したページの子"    "$P/$T"           "$(link_target "$VIEW" 'md の名前')"
check_eq "/名前 はトップ階層"            "$T"              "$(link_target "$VIEW" 'md の /名前')"
check_eq "隣の添付"                      "$P/子.pdf"       "$(link_target "$VIEW" 'md の子')"
echo

echo "6. markdown_link_check — 行き先が変わって直す必要のあるリンクを出す"
before="$(page_fingerprint)"
OUT="$(check_tool --list 0)"
rc=$?
after="$(page_fingerprint)"
check_eq "見つかれば終了コード 1" "1" "$rc"
check_eq "ページ・添付は書き換えない" "$before" "$after"
# 出すもの:
#   a. これまで実在するページを指していて、いまは無いページを指す
#   b. これまでと別の実在するページを指す
#   c. これまでサイトの根からの URL で、いまは無いページを指す
check_eq "a. 名前だけ → 子に無い (これまでトップに有った)" "yes" \
         "$(contains "$OUT" "	$P: [](${T}) → $P/$T (これまで $T)")"
check_eq "a. 添付した .md の中も見る" "yes" \
         "$(contains "$OUT" "	$P/読み物.md: [](${T}) → $P/$T (これまで $T)")"
check_eq "b. 画像の /名前 → トップ (これまで子)" "yes" \
         "$(contains "$OUT" "	$P: ![](/両方.pdf) → 両方.pdf (これまで $P/両方.pdf)")"
check_eq "c. リンクの /まだ無い名前 (これまで URL)" "yes" \
         "$(contains "$OUT" "	$P: [](/まだ無いトップ) → まだ無いトップ (これまで URL /まだ無いトップ)")"
# 出さないもの
check_eq "リンクの /名前 で、いまの行き先が有るものは出さない" "no" \
         "$(contains "$OUT" "[](/$T)")"
check_eq "これまでも無く、いまも無いものは出さない" "no" \
         "$(contains "$OUT" "まだ無いページ")"
check_eq "行き先が変わらないもの (子・./・../・[[ ]]) は出さない" "no" \
         "$(contains "$OUT" "子.pdf")"
check_eq "直し方を書く" "yes" "$(contains "$OUT" "先頭に / を付ける")"
echo

echo "7. 直したあとは何も出さない"
# 出たリンクを直す: トップを指したいものは / を付け、子を指したいものはそのまま
put_markdown "$P" "$(cat <<EOF
- [名前だけ](/$T)
- [/ の両方へのリンク](/両方.pdf)
- [/ のまだ無い名前](まだ無いトップ)
EOF
)"
printf -- '- [md の名前](/%s)\n' "$T" > "$WORK/読み物.md"
put_file "$P/読み物.md" "$WORK/読み物.md" application/octet-stream
OUT="$(check_tool)"
rc=$?
check_eq "終了コード 0" "0" "$rc"
check_eq "問題なしと出す" "yes" "$(contains "$OUT" "=> 問題なし")"
check_eq "--quiet なら何も出さない" "" "$(check_tool --quiet)"
echo

echo "8. AI 向けの手順 (app/manual/AI.md §5) が勧める書き方"
# 近いページ (子孫・親・兄弟とその子孫) は相対パス、遠いページは / から。
# 入れ子のページから書いて、マニュアルの表のとおりに行き先が決まることを見る。
# markdown_link_check (--base $P) に拾われないよう、$P の外の木に置く
R="LinkPathRel"
put_markdown "$R/中" "$(cat <<EOF
- [子](./子)
- [孫](./子/孫)
- [親](..)
- [兄弟](../兄弟)
- [兄弟の子](../兄弟/子)
- [遠いページ](/$T/遠い)
EOF
)"
put_markdown "$R" "- [トップの階層の親](..)"
HTML="$(page_html "$R/中")"
check_eq "./子 は子"                     "$R/中/子"        "$(link_target "$HTML" '子')"
check_eq "./子/孫 は孫"                  "$R/中/子/孫"     "$(link_target "$HTML" '孫')"
check_eq ".. は親"                       "$R"              "$(link_target "$HTML" '親')"
check_eq "../兄弟 は兄弟"                "$R/兄弟"         "$(link_target "$HTML" '兄弟')"
check_eq "../兄弟/子 は兄弟の子"         "$R/兄弟/子"      "$(link_target "$HTML" '兄弟の子')"
check_eq "/名前/名前 はトップの階層から" "$T/遠い"         "$(link_target "$HTML" '遠いページ')"
check_eq "  サイトのトップページの名前が取れている (空どうしで比べない)" "yes" \
         "$([[ -n "$top_page" ]] && echo yes || echo no)"
check_eq "トップの階層のページの .. はサイトのトップページ (親は無い)" \
                                          "$top_page"       "$(link_target "$(page_html "$R")" 'トップの階層の親')"
echo

echo "9. Markdown の [[..]] は unix型 (名前だけは子。0.25.0 から)"
# docs/development/design-markdown-wikilink-path.md §3。入れ子のページから書いて、
# 兄弟 (../) と親 (..) も見る。$P の外の木に置く (markdown_link_check の --base の外)
W="WikiLinkTest"
B="$W/中"
put_markdown "$B/子" "子のページ"
put_markdown "$W/兄弟" "兄弟のページ"
put_markdown "WikiLinkTop" "トップの階層のページ"
put_markdown "$B" "$(cat <<EOF
## 見出し [[/WikiLinkTop]]

- [[子]]
- [[子|名前だけの表示名]]
- [[WikiLinkTop|トップと同じ名前]]
- [[子#見出し|見出しつきの子]]
- [[./子|./ の子]]
- [[../兄弟|../ の兄弟]]
- [[/WikiLinkTop|/ のトップ]]
- [[.|自分]]
- [[..|親]]
- [[/|根]]
- [[#ここの見出し|ページの中]]
- [[表示の名前]]
- [[./表示の子]]
- [[/表示のトップ]]
- [[ /空白のトップ#x ]]
- [[../表示の兄弟]]
- [[//二つ]]
- [[/]]
- [[./]]
- [[/#根の見出し]]
- [[#ここの見出し]]
- [[#見出し WikiLinkTop|新しい id]]
- [[#見出し /WikiLinkTop|古い id]]

| ページ | 説明 |
|---|---|
| [[表の子]] | 表の中 |
EOF
)"
HTML="$(page_html "$B")"
check_eq "[[名前]] は子"                 "$B/子"           "$(link_target "$HTML" '子')"
check_eq "  表示名つきでも子"            "$B/子"           "$(link_target "$HTML" '名前だけの表示名')"
check_eq "  トップの階層に同じ名前のページがあっても子" \
                                          "$B/WikiLinkTop"  "$(link_target "$HTML" 'トップと同じ名前')"
check_eq "  見出しつきでも子"            "$B/子"           "$(link_target "$HTML" '見出しつきの子')"
check_eq "  表の中でも子"                "$B/表の子"       "$(link_target "$HTML" '表の子')"
echo

echo "10. [[..]] の ./ ../ / . .. # はこれまでどおり"
check_eq "./名前 は子"                   "$B/子"           "$(link_target "$HTML" './ の子')"
check_eq "../名前 は兄弟"                "$W/兄弟"         "$(link_target "$HTML" '../ の兄弟')"
check_eq "/名前 はトップ階層"            "WikiLinkTop"     "$(link_target "$HTML" '/ のトップ')"
check_eq ". は自分"                      "$B"              "$(link_target "$HTML" '自分')"
check_eq ".. は親"                       "$W"              "$(link_target "$HTML" '親')"
check_eq "/ だけはサイトのトップページ"  "$top_page"       "$(link_target "$HTML" '根')"
check_eq "#見出し はそのページ"          "$B"              "$(link_target "$HTML" 'ページの中')"
echo

echo "11. 表示名を書かないときは、先頭の / か ./ を 1 つ外して表示する"
# 表示の文字でリンクを探す。見つかれば、その文字で表示されている
check_eq "名前だけはそのまま"            "$B/表示の名前"   "$(link_target "$HTML" '表示の名前')"
check_eq "./ を外す"                     "$B/表示の子"     "$(link_target "$HTML" '表示の子')"
check_eq "/ を外す"                      "表示のトップ"    "$(link_target "$HTML" '表示のトップ')"
check_eq "前後の空白を取ってから外す (見出しつき)" \
                                          "空白のトップ"    "$(link_target "$HTML" '空白のトップ#x')"
check_eq "../ は外さない"                "$W/表示の兄弟"   "$(link_target "$HTML" '../表示の兄弟')"
check_eq "外すのは 1 つだけ (//二つ は /二つ)" \
                                          "二つ"            "$(link_target "$HTML" '/二つ')"
check_eq "外すと名前が空になるものは書いたまま: /" \
                                          "$top_page"       "$(link_target "$HTML" '/')"
check_eq "  ./"                          "$B"              "$(link_target "$HTML" './')"
check_eq "  /#見出し (トップページの見出し)" \
                                          "$top_page"       "$(link_target "$HTML" '/#根の見出し')"
check_eq "#見出し は書いたまま"          "$B"              "$(link_target "$HTML" '#ここの見出し')"
# 見出しの id は見出しに見えている文字から作る。表示から / が外れると id も変わる
H2_ID="$(h2_id "$HTML")"
check_eq "  (前提) 見出しに id が付いている" "yes" "$([[ -n "$H2_ID" ]] && echo yes || echo no)"
check_eq "見出しの中の [[/名前]] も外し、見出しの id はその文字から作る" \
                                          "$H2_ID"          "$(link_fragment "$HTML" '新しい id')"
check_eq "  外す前の文字 (/ 付き) の id ではない" "no" \
         "$([[ "$H2_ID" == "$(link_fragment "$HTML" '古い id')" ]] && echo yes || echo no)"
echo

echo "12. 起点は描いているページ (添付した .md・取り込み・サイドページ・履歴)"
printf -- '- [[添付の子]]\n' > "$WORK/wikilink.md"
put_file "$B/読み物.md" "$WORK/wikilink.md" application/octet-stream
check_eq "添付した .md の中は、添付したページの子" "$B/添付の子" \
         "$(link_target "$(page_html "$B/読み物.md&action=view")" '添付の子')"
printf -- '- [[添付のトップ]]\n' > "$WORK/wikilink-top.md"
put_file "WikiLinkMd.md" "$WORK/wikilink-top.md" application/octet-stream
check_eq "  トップの階層に添付した .md の中は、トップの階層" "添付のトップ" \
         "$(link_target "$(page_html "WikiLinkMd.md&action=view")" '添付のトップ')"
put_markdown "$W/取り込まれる" "- [[取り込みの子]]"
put_wiki "WikiLinkInc" "&include([[$W/取り込まれる]]);"
check_eq "Wiki 記法の &include で取り込んだ Markdown は、取り込まれるページの子" \
         "$W/取り込まれる/取り込みの子" "$(link_target "$(page_html "WikiLinkInc")" '取り込みの子')"
put_markdown "$W/取り込む" "![取り込み](/$W/取り込まれる)"
check_eq "Markdown の ![説明](ページ) で取り込んだものも、取り込まれるページの子" \
         "$W/取り込まれる/取り込みの子" "$(link_target "$(page_html "$W/取り込む")" '取り込みの子')"
# サイドページは 13. の道具でも使う (道具の --base の下に置く)
WT="WikiLinkTool"
put_markdown "$WT/サイド" "$(printf -- '- [[サイドの子]]\n- [[WikiLinkTop|サイドのトップ]]\n')"
set_setting SIDE_PAGENAME "$WT/サイド"
check_eq "サイドページは、サイドページの子" "$WT/サイド/サイドの子" \
         "$(link_target "$(page_html "WikiLinkTop")" 'サイドの子')"
put_markdown "$W/履歴" "- [[履歴の子]]"
HT="$(value_of "$(history_helper backup-now "$W/履歴")" backuptime)"
put_markdown "$W/履歴" "- 新しい本文"
check_eq "  (前提) 履歴の版がある" "yes" "$([[ -n "$HT" ]] && echo yes || echo no)"
check_eq "履歴の古い版も新しい規則で読む (そのページの子)" "$W/履歴/履歴の子" \
         "$(link_target "$(page_html "$W/履歴&option=history&action=page&backuptime=$HT")" '履歴の子')"
# Wiki 記法は変えない。子に同じ名前があってもトップの階層
put_markdown "WikiLinkWiki/WikiLinkTop" "子のページ"
put_wiki "WikiLinkWiki" "[[Wiki の名前だけ>WikiLinkTop]]"
check_eq "Wiki 記法の [[名前]] はトップの階層のまま" "WikiLinkTop" \
         "$(link_target "$(page_html "WikiLinkWiki")" 'Wiki の名前だけ')"
echo

echo "13. markdown_wikilink_check — 0.25.0 で行き先が変わって直す必要のある [[..]] を出す"
# 今の行き先 (子) と、これまでの行き先 (トップ階層) で分ける
#   (a) これまでの行き先はあり、子は無い  → 出す
#   (b) 両方ある                          → 出す
#   (c) 子だけある / (d) どちらも無い     → 出さない
ESC=$'\e'
RLO=$'\xe2\x80\xae'   # U+202E (右から左に並べ替えて見せる)
put_markdown "WikiLinkBoth" "トップの階層のページ"
put_markdown "$WT/WikiLinkBoth" "子のページ"
put_markdown "$WT/WikiLinkChild" "子のページ"
put_markdown "$WT" "$(cat <<EOF
# 道具の検査

- [[WikiLinkTop]]
- [[WikiLinkBoth|両方]]
- [[WikiLinkChild]]
- [[WikiLinkNone]]
- [[/WikiLinkTop|/ 付き]]
- [[./WikiLinkChild|./ 付き]]
- \`[[WikiLinkTop|コードの中]]\`
- [[ WikiLinkTop#見出し]]
- [[WikiLinkTop|制御${ESC}c${RLO}文字]]

| ページ | ファイル | ひな形 |
|---|---|---|
| [[WikiLinkTop]] | top.html | [[WikiLinkTop\|ひな形]] |

:::details 囲みの中の表
| ページ | ファイル |
|---|---|
| [[WikiLinkTop|囲みの中]] | x |
:::

> :::details 引用の中の表
> | ページ | ファイル |
> |---|---|
> | [[WikiLinkTop|引用の中]] | x |
> :::
EOF
)"
printf -- '- [[WikiLinkTop|添付の中]]\n' > "$WORK/wikilink-tool.md"
put_file "$WT/読み物.md" "$WORK/wikilink-tool.md" application/octet-stream
put_wiki "$WT/Wiki" "[[WikiLinkTop]] [[Wiki 記法>WikiLinkTop]]"
before="$(page_fingerprint)"
OUT="$(check_wikilink_tool --list 0)"
rc=$?
after="$(page_fingerprint)"
check_eq "見つかれば終了コード 1" "1" "$rc"
check_eq "ページ・添付は書き換えない" "$before" "$after"
check_eq "(a) を数える" "yes" "$(contains "$OUT" "行き先が無いページになるものが 9 本ある")"
check_eq "(b) を数える" "yes" "$(contains "$OUT" "別の実在するページを指すものが 1 本ある")"
check_eq "(a) ページ・行・今とこれまでの行き先・直した書き方" "yes" \
         "$(contains "$OUT" "	$WT 3 行目: [[WikiLinkTop]] → $WT/WikiLinkTop (これまで WikiLinkTop)  直した書き方: [[/WikiLinkTop]]")"
check_eq "(b) 表示名つき" "yes" \
         "$(contains "$OUT" "	$WT 4 行目: [[WikiLinkBoth|両方]] → $WT/WikiLinkBoth (これまで WikiLinkBoth)  直した書き方: [[/WikiLinkBoth|両方]]")"
check_eq "  (b) は子を指すつもりのときの書き方も示す" "yes" "$(contains "$OUT" "[[./名前]]")"
check_eq "[[ の後の空白の後ろに / を足す" "yes" \
         "$(contains "$OUT" "[[ WikiLinkTop#見出し]] → $WT/WikiLinkTop (これまで WikiLinkTop)  直した書き方: [[ /WikiLinkTop#見出し]]")"
check_eq "表の 1 列目に印を付ける (書き出しの設定表かもしれない)" "yes" \
         "$(contains "$OUT" "	$WT 15 行目: [[WikiLinkTop]] → $WT/WikiLinkTop (これまで WikiLinkTop)  直した書き方: [[/WikiLinkTop]] [表の 1 列目]")"
check_eq "  3 列目にも" "yes" "$(contains "$OUT" "直した書き方: [[/WikiLinkTop|ひな形]] [表の 3 列目]")"
# 囲みの閉じの ::: で閉じた表は、ライブラリが ::: の行を表の終わりにする
check_eq "囲み (:::details) の中の表も、その行を出す" "yes" \
         "$(contains "$OUT" "	$WT 20 行目: [[WikiLinkTop|囲みの中]] →")"
check_eq "  引用の中の囲みの中の表も" "yes" \
         "$(contains "$OUT" "	$WT 26 行目: [[WikiLinkTop|引用の中]] →")"
check_eq "添付した .md の中も見る (起点は添付したページ)" "yes" \
         "$(contains "$OUT" "	$WT/読み物.md 1 行目: [[WikiLinkTop|添付の中]] → $WT/WikiLinkTop (これまで WikiLinkTop)")"
check_eq "サイドページに印を付ける" "yes" \
         "$(contains "$OUT" "	$WT/サイド 2 行目: [[WikiLinkTop|サイドのトップ]] → $WT/サイド/WikiLinkTop (これまで WikiLinkTop)  直した書き方: [[/WikiLinkTop|サイドのトップ]] [サイドページ]")"
check_eq "本文の制御文字を出さない" "no" "$(contains "$OUT" "$ESC")"
check_eq "  表示の向きを変える文字も出さない" "no" "$(contains "$OUT" "$RLO")"
check_eq "  制御文字を外して出す" "yes" "$(contains "$OUT" "[[WikiLinkTop|制御c文字]]")"
check_eq "(c) 子だけあるものは出さない" "no" "$(contains "$OUT" "WikiLinkChild")"
check_eq "(d) どちらも無いものは出さない" "no" "$(contains "$OUT" "WikiLinkNone")"
check_eq "/ や ./ の付いたものは出さない" "no" "$(contains "$OUT" "付き]]")"
check_eq "コードの中は出さない" "no" "$(contains "$OUT" "コードの中")"
check_eq "Wiki 記法のページは見ない" "no" "$(contains "$OUT" "$WT/Wiki ")"
check_eq "使い方の誤りは終了コード 2" "2" "$(check_wikilink_tool --list >/dev/null; echo $?)"
echo

echo "14. 直したあとは何も出さない"
# トップの階層を指したいものは / を、子を指したいもの ((b) のうち) は ./ を足す
put_markdown "$WT" "$(cat <<EOF
- [[/WikiLinkTop]]
- [[./WikiLinkBoth|両方]]
- [[WikiLinkChild]]
- [[ /WikiLinkTop#見出し]]

| ページ | ファイル | ひな形 |
|---|---|---|
| [[/WikiLinkTop]] | top.html | [[/WikiLinkTop\|ひな形]] |
EOF
)"
printf -- '- [[/WikiLinkTop|添付の中]]\n' > "$WORK/wikilink-tool.md"
put_file "$WT/読み物.md" "$WORK/wikilink-tool.md" application/octet-stream
put_markdown "$WT/サイド" "$(printf -- '- [[サイドの子]]\n- [[/WikiLinkTop|サイドのトップ]]\n')"
OUT="$(check_wikilink_tool)"
rc=$?
check_eq "終了コード 0" "0" "$rc"
check_eq "問題なしと出す" "yes" "$(contains "$OUT" "=> 問題なし")"
check_eq "--quiet なら何も出さない" "" "$(check_wikilink_tool --quiet)"
HTML="$(page_html "$WT")"
check_eq "直したリンクはこれまでの行き先" "WikiLinkTop" "$(link_target "$HTML" 'WikiLinkTop')"
check_eq "  表示も変わらない ([[/名前]] は 名前 と出る)" "yes" \
         "$(contains "$HTML" '>WikiLinkTop</a>')"
check_eq "  ./ を足したものは子" "$WT/WikiLinkBoth" "$(link_target "$HTML" '両方')"
echo

echo "15. PHP の警告が出ていないこと"
log_new=$(sudo tail -n +"$((log_before + 1))" "$PHP_ERROR_LOG" 2>/dev/null | grep -F "$SITE" || true)
check_eq "この検証サイトの警告が増えていない" "" "$log_new"
echo

if [[ $fail -eq 0 ]]; then
    printf '%d/%d 件すべて通りました。\n' "$total" "$total"
else
    printf '%d/%d 件が失敗しました。\n' "$fail" "$total"
fi
exit $((fail == 0 ? 0 : 1))
