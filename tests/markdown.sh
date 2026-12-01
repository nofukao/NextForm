#!/bin/bash
# 種別 markdown のフロントマターのテスト
#
#   ./tests/markdown.sh
#
# 環境変数:
#   NF_SITE              複製元にする NextForm インスタンス (既定: /var/www/html/nextform)
#   MARKDOWN_TEST_SITE   検証用に作るサイト (既定: /var/www/html/nf-markdown-test)
#   MARKDOWN_TEST_URL    その URL           (既定: http://localhost/nf-markdown-test)
#   WIKI_ADMIN           管理者ユーザー名   (既定: admin)
#   KEEP=1               終了後に検証サイトを消さない
#
# フロントマターは「そのページの題名とタグを本文の中で決める」ための場所で、
# **書いてあれば設定し、書いていなければ消す**。ファイルだけ見ればページの
# 状態が分かるようにするため (外のエディタと往復させる前提の記法なので)。
# ここで固定するのは次の 5 つ。
#
#   1. 閉じの --- の後ろに改行が無くてもフロントマターとして読むこと
#      (読めないと水平線 + 見出しとして本文に出てしまう)
#   2. tags: がシステムのタグになること。タグ一覧の数え上げも合うこと
#   3. title: / tags: を消すと、meta の題名とタグも消えること
#   4. メタ情報画面 / タグ画面で付けた値は、本文の保存で上書きされること
#   5. 本文が空でも <section class="markdown"> が閉じること
#      (閉じないと footer が article.main の直下から外れ、枠が出なくなる)
#   6. 種別 wiki の &title{} も同じに揃うこと (消せば題名も消える)
#   7. 折りたたみ (:::details) — 開閉の書き方、入れ子、コードブロックの中の :::、
#      折りたたんだ中身が検索と目次に載ること
#   8. 部分編集の範囲 (data-twp / data-twl) — ブロックごとの切り出しが原文と
#      1 バイト単位で一致すること。**ここがずれると保存で本文が壊れる**。
#      見出しの範囲が深さどおりに入れ子になること (ダブルクリックで広げる順)
#   9. 範囲を差し替えても他が変わらないこと
#  10. 続けて保存できること (「保存して編集続行」がサーバ側で頼っている前提)
#  11. 記法の例 (:::example) — ソースと表示の対、原文をそのまま控えていること、
#      囲みの記号がソース側に混ざらないこと、例の全体が部分編集の 1 単位になること
#  12. 本文の先頭の # を題名にすること — # がその 1 つだけのときに限る。
#      title: が優先。題名にした # は本文から消す (サイドや &include では消さない)
#  13. Markdown のページへのリンクに印 (type_markdown) を付けること。wiki のページ・
#      無いページには付けない (色調で Markdown のページへのリンクの色を変えるため)
#  14. 編集画面に記法の札 (Markdown / Wiki) が出ること
#  21. フロントマターの値を引用符の 1 組で囲んだときの読み方
#  22. 見出しの節の深さの印 (data-section-level) — 本文の直下のブロックに、直前の
#      見出しの # の数を付けること (テーマがこれで字下げする)
#
# ページを作って消すので、必ず複製したサイトに対して実行する。
# 複製元には触らない。sudo が要る。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
NF_SITE="${NF_SITE:-/var/www/html/nextform}"
MARKDOWN_TEST_SITE="${MARKDOWN_TEST_SITE:-/var/www/html/nf-markdown-test}"
MARKDOWN_TEST_URL="${MARKDOWN_TEST_URL:-http://localhost/nf-markdown-test}"
WIKI_ADMIN="${WIKI_ADMIN:-admin}"

fail=0
total=0

cleanup() {
    if [[ "${KEEP:-0}" != "1" ]]; then
        sudo rm -rf "$MARKDOWN_TEST_SITE" 2>/dev/null
    else
        echo
        echo "KEEP=1 のため検証サイトを残しました: $MARKDOWN_TEST_SITE"
    fi
}
trap cleanup EXIT

# helper positions の出力から 1 件取り出す。
#   $1 出力  $2 タグ名  $3 何番目 (既定 1)  $4 列 (3=位置 4=長さ 5=切り出し。既定 5)
pos_field() {
    printf '%s\n' "$1" \
        | awk -F'\t' -v tag="$2" -v n="${3:-1}" -v f="${4:-5}" \
              '$1 == "pos" && $2 == tag { c++; if(c == n) { print $f; exit } }'
}

# helper positions の出力で、ある要素を編集している欄をダブルクリックし続けた
# ときに開く要素のタグを順に並べる。nextform.js の markdownEditWiderElement()
# と同じ規則 (いまの範囲を含み、それより長いものの中でいちばん短いもの。
# 同じ長さなら文書順で先のもの) を繰り返す。最後のページ全体は数えない。
#   $1 出力  $2 タグ名  $3 何番目 (既定 1)
widen_chain() {
    printf '%s\n' "$1" | python3 -c 'import sys
tag, n = sys.argv[1], int(sys.argv[2])
items = []
for line in sys.stdin:
    f = line.rstrip("\n").split("\t")
    if len(f) >= 4 and f[0] == "pos":
        items.append((f[1], int(f[2]), int(f[3])))
current = [x for x in items if x[0] == tag][n - 1]
chain = []
while True:
    wider = None
    for x in items:
        if x[1] <= current[1] and current[1] + current[2] <= x[1] + x[2] \
           and x[2] > current[2] and (wider is None or x[2] < wider[2]):
            wider = x
    if wider is None:
        break
    chain.append(wider[0])
    current = wider
print(" ".join(chain))' "$2" "${3:-1}"
}

# ?option=partial が返す原文を、改行を \n に直して取り出す。
# ヘルパと同じ形にして比べるため。status は見ない (書き込み権限が無くても
# source は返る。ここで確かめたいのは範囲であって権限ではない)。
partial_source() {
    curl -sk "${MARKDOWN_TEST_URL}/?$1&option=partial&ticket=$2&position=$3&length=$4" \
        | python3 -c 'import json,sys
d = json.load(sys.stdin)
sys.stdout.write(d.get("source", "").replace("\t", "\\t").replace("\r", "\\r").replace("\n", "\\n"))'
}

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
        "${MARKDOWN_TEST_SITE}/markdown-helper.php" \
        "${MARKDOWN_TEST_SITE}/index.php" "$WIKI_ADMIN" "$@" 2>/dev/null
}

value_of() {
    printf '%s\n' "$1" | sed -n "s/^$2=//p" | head -1
}

# 画面の HTML $1 の中で、$2 へのリンク (data-link-pagename) の class
link_class() {
    printf '%s' "$1" | python3 -c '
import re, sys
for tag in re.findall(r"<a\b[^>]*>", sys.stdin.read()):
    if ("data-link-pagename=\"%s\"" % sys.argv[1]) in tag:
        m = re.search(r"class=\"([^\"]*)\"", tag)
        print(m.group(1) if m else "")
        break
' "$2"
}

# 文字列が含まれるか (yes/no)。
#
# `curl | grep -q ...` と書いてはいけない。grep -q は見つけた時点で終わるので
# curl が SIGPIPE で落ち、set -o pipefail のせいでパイプライン全体が失敗と
# 扱われる。先に変数へ受けてから調べる (manual.sh と同じ)。
# summary の属性 (見出しの id) を落とす。ラベルだけを見たい検査で使う
strip_summary() {
    printf '%s' "$1" | sed -E 's/<summary[^>]*>/<summary>/g'
}

contains() {
    case "$1" in
        *"$2"*) echo yes ;;
        *)      echo no  ;;
    esac
}

# ページ本文だけを取り出す。footer がどこに付いたかを見たいので
# <article class="main"> の中をそのまま返す。
main_html() {
    curl -sk "${MARKDOWN_TEST_URL}/?$1" \
        | tr '\n' '\001' \
        | sed -e 's/.*<article class="main">//' -e 's;</article>.*;;' \
        | tr '\001' '\n'
}

if [[ ! -d "$NF_SITE" ]]; then
    echo "複製元がありません: $NF_SITE" >&2
    echo "tests/env.local の NF_SITE を設定してください。" >&2
    exit 1
fi

echo "複製元 = $NF_SITE"
echo "検証先 = $MARKDOWN_TEST_SITE"
echo "URL    = $MARKDOWN_TEST_URL"
echo

sudo rm -rf "$MARKDOWN_TEST_SITE"
sudo cp -a "$NF_SITE" "$MARKDOWN_TEST_SITE"
SITE_OWNER=$(sudo stat -c '%U' "${MARKDOWN_TEST_SITE}/index.php")

# 複製元に配置済みのコードではなく、リポジトリの作業ツリーを検証する
sudo rsync -a --delete "${REPO_ROOT}/NextForm/app/"      "${MARKDOWN_TEST_SITE}/app/"
sudo rsync -a --delete "${REPO_ROOT}/NextForm/resource/" "${MARKDOWN_TEST_SITE}/resource/"
sudo cp "${REPO_ROOT}/tests/markdown-helper.php" "${MARKDOWN_TEST_SITE}/"
sudo chown -R "$SITE_OWNER" "${MARKDOWN_TEST_SITE}/app" "${MARKDOWN_TEST_SITE}/resource" \
                            "${MARKDOWN_TEST_SITE}/markdown-helper.php"

# 置いたコードが PHP-FPM に載るのを待つ。
#
# opcache は validate_timestamps が有効でも、revalidate_freq の間は
# ファイルを stat し直さない。rsync の直後に curl すると **古いバイトコードの
# ままの画面**が返る。ヘルパは CLI なので新しいコードで動き、「保存した値は
# 正しいのに画面だけ直っていない」という分かりにくい落ち方をする。
OPCACHE_FREQ=$(php -r 'echo (int)ini_get("opcache.revalidate_freq");' 2>/dev/null)
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))

if [[ "$(curl -sk -o /dev/null -w '%{http_code}' "${MARKDOWN_TEST_URL}/")" != "200" ]]; then
    echo "検証サイトが $MARKDOWN_TEST_URL で見えません。" >&2
    echo "tests/env.local の MARKDOWN_TEST_URL を設定してください。" >&2
    exit 1
fi

helper cleanup > /dev/null

P_TAIL="MarkdownTest/Tail"
P_TAGS="MarkdownTest/Tags"
P_BLOCK="MarkdownTest/Block"
P_DROP="MarkdownTest/Drop"
P_HAND="MarkdownTest/Hand"
P_EMPTY="MarkdownTest/Empty"
P_WIKI="MarkdownTest/Wiki"
P_DETAILS="MarkdownTest/Details"
P_POS="MarkdownTest/Positions"
P_CRLF="MarkdownTest/Crlf"
P_EXAMPLE="MarkdownTest/Example"
P_TABLE="MarkdownTest/Table"
P_WIDEN="MarkdownTest/Widen"
P_HEAD="MarkdownTest/Heading"
P_LINKS="MarkdownTest/Links"
P_WIKI_LINKS="MarkdownTest/WikiLinks"
P_GAP="MarkdownTest/Gap"

echo "1. 閉じの --- の後ろに改行が無くても読むこと"
# printf の書式に改行を入れない。ここが本題で、末尾は --- で終わる。
check_eq "保存できる" "1" \
         "$(value_of "$(helper write "$P_TAIL" "$(printf -- '---\ntitle: 会議メモ\ntags: [議事録]\n---')")" written)"
check_eq "title: が題名になる" "会議メモ" "$(value_of "$(helper meta "$P_TAIL" title)" value)"
check_eq "tags: がタグになる"  "議事録"   "$(value_of "$(helper tags "$P_TAIL")" tags)"
TAIL_HTML="$(main_html "$P_TAIL")"
check_eq "  本文にフロントマターが出ない" "no"  "$(contains "$TAIL_HTML" 'title: 会議メモ')"
check_eq "  水平線として読まれていない"   "no"  "$(contains "$TAIL_HTML" '<hr')"
# 編集画面は本文を変換しないので、題名は meta['title'] からしか出せない。
# 保存のときに meta へ写せていないと、編集画面だけ題名が消える。
check_eq "  編集画面にも題名が出る" "yes" \
         "$(contains "$(main_html "${P_TAIL}&action=edit")" '会議メモ')"
echo

echo "2. tags: がシステムのタグになること"
check_eq "[a, b] 形式" "alpha beta" \
         "$(value_of "$(helper write "$P_TAGS" "$(printf -- '---\ntags: [alpha, beta]\n---\n\n本文\n')" > /dev/null; helper tags "$P_TAGS")" tags)"
check_eq "ブロック形式" "gamma delta" \
         "$(value_of "$(helper write "$P_BLOCK" "$(printf -- '---\ntags:\n  - gamma\n  - delta\n---\n\n本文\n')" > /dev/null; helper tags "$P_BLOCK")" tags)"
check_eq "タグ一覧の数え上げ (alpha)" "1" "$(value_of "$(helper alltag alpha)" count)"
check_eq "タグ一覧の数え上げ (gamma)" "1" "$(value_of "$(helper alltag gamma)" count)"
echo

echo "3. title: / tags: を消すと meta からも消えること"
helper write "$P_DROP" "$(printf -- '---\ntitle: 消える題名\ntags: [epsilon]\n---\n\n本文\n')" > /dev/null
check_eq "まず題名が付く" "消える題名" "$(value_of "$(helper meta "$P_DROP" title)" value)"
check_eq "まずタグが付く" "epsilon"    "$(value_of "$(helper tags "$P_DROP")" tags)"
helper write "$P_DROP" "$(printf -- '本文だけ\n')" > /dev/null
check_eq "title: を消すと題名も消える" "0" "$(value_of "$(helper meta "$P_DROP" title)" isset)"
check_eq "tags: を消すとタグも消える" ""  "$(value_of "$(helper tags "$P_DROP")" tags)"
check_eq "タグ一覧からも減る" "0" "$(value_of "$(helper alltag epsilon)" count)"
# 消した題名が検索インデックスに残らないこと。meta['title'] は索引の対象で、
# page_write() が古い ngram を数える前に消すと、消した題名で引けてしまう。
check_eq "消した題名が索引に残らない" "0" "$(value_of "$(helper index-stale "$P_DROP")" stale)"
echo

echo "4. 画面で付けた値より本文が強いこと"
helper write "$P_HAND" "$(printf -- '本文だけ\n')" > /dev/null
helper set-meta-title "$P_HAND" "画面で付けた題名" > /dev/null
helper set-tags "$P_HAND" zeta > /dev/null
check_eq "画面から題名を付けられる" "画面で付けた題名" "$(value_of "$(helper meta "$P_HAND" title)" value)"
check_eq "画面からタグを付けられる" "zeta" "$(value_of "$(helper tags "$P_HAND")" tags)"
helper write "$P_HAND" "$(printf -- '---\ntitle: 本文の題名\ntags: [eta]\n---\n\n本文\n')" > /dev/null
check_eq "本文の保存で題名が置き換わる" "本文の題名" "$(value_of "$(helper meta "$P_HAND" title)" value)"
check_eq "本文の保存でタグが置き換わる" "eta" "$(value_of "$(helper tags "$P_HAND")" tags)"
helper write "$P_HAND" "$(printf -- '本文だけ\n')" > /dev/null
check_eq "宣言を消すと画面の値も残らない" "0" "$(value_of "$(helper meta "$P_HAND" title)" isset)"
echo

echo "5. 本文が空でも section が閉じること"
# 本文を空白 1 つにしてある。$( ) は末尾の改行を落とすので、これが無いと
# 「閉じの --- の後ろに改行がある」場合を作れず、1. と同じ入力になってしまう。
check_eq "保存できる" "1" \
         "$(value_of "$(helper write "$P_EMPTY" "$(printf -- '---\ntitle: 空のページ\n---\n \n')")" written)"
EMPTY_HTML="$(main_html "$P_EMPTY")"
check_eq "section.markdown が閉じている" "yes" \
         "$(contains "$EMPTY_HTML" '<section class="markdown"></section>')"
check_eq "自己終了形になっていない" "no" \
         "$(contains "$EMPTY_HTML" '<section class="markdown"/>')"
# 閉じていれば footer は article.main の直下に戻る。
# 直下かどうかは「footer より前で section.page が閉じているか」で見る。
check_eq "footer の前で section.page が閉じている" "yes" \
         "$(contains "$(printf '%s' "$EMPTY_HTML" | tr -d '\n' | sed 's/<footer>.*//')" '</section></section>')"
echo

echo "6. 種別 wiki の &title{} も同じに揃うこと"
check_eq "保存できる" "1" \
         "$(value_of "$(helper write-wiki "$P_WIKI" "$(printf -- '&title{wiki の題名};\n*見出し\n本文\n')")" written)"
check_eq "&title{} が題名になる" "wiki の題名" "$(value_of "$(helper meta "$P_WIKI" title)" value)"
helper write-wiki "$P_WIKI" "$(printf -- '*見出し\n本文\n')" > /dev/null
check_eq "&title{} を消すと題名も消える" "0" "$(value_of "$(helper meta "$P_WIKI" title)" isset)"
check_eq "消した題名が索引に残らない" "0" "$(value_of "$(helper index-stale "$P_WIKI")" stale)"

# メタ情報の画面で付けた題名も、本文を保存すると置き換わる (markdown と同じ)
helper set-meta-title "$P_WIKI" "画面で付けた題名" > /dev/null
check_eq "画面から題名を付けられる" "画面で付けた題名" "$(value_of "$(helper meta "$P_WIKI" title)" value)"
helper write-wiki "$P_WIKI" "$(printf -- '*見出し\n別の本文\n')" > /dev/null
check_eq "本文を保存すると画面の値も残らない" "0" "$(value_of "$(helper meta "$P_WIKI" title)" isset)"
echo

echo "7. 折りたたみ (:::details)"
helper write "$P_DETAILS" "$(printf -- ':::details 手順\n**中身**\n:::\n')" > /dev/null
D_HTML="$(main_html "$P_DETAILS")"
# 属性の並び順に寄りかからない。部分編集の範囲 (data-twp) が details にも
# 付くので、'<details>' のような閉じ括弧まで込みの照合はここでは使えない。
check_eq "details が出る" "yes" "$(contains "$D_HTML" '<details')"
check_eq "  summary にラベルが入る" "yes" "$(contains "$(strip_summary "$D_HTML")" '<summary>手順</summary>')"
check_eq "  既定は閉じている" "no" "$(contains "$D_HTML" 'open="open"')"
check_eq "  中身は Markdown として変換される" "yes" "$(contains "$D_HTML" '<strong>中身</strong>')"

helper write "$P_DETAILS" "$(printf -- ':::details\n中身\n:::\n')" > /dev/null
check_eq "ラベルを省くと既定の語が入る" "yes" \
         "$(contains "$(strip_summary "$(main_html "$P_DETAILS")")" '<summary>詳細</summary>')"

helper write "$P_DETAILS" "$(printf -- ':::details+ 開いて出る\n中身\n:::\n')" > /dev/null
check_eq "+ で開いた状態になる" "yes" \
         "$(contains "$(main_html "$P_DETAILS")" 'open="open"')"

helper write "$P_DETAILS" "$(printf -- ':::details open 開いて出る\n中身\n:::\n')" > /dev/null
D_HTML="$(main_html "$P_DETAILS")"
check_eq "open でも開いた状態になる" "yes" "$(contains "$D_HTML" 'open="open"')"
check_eq "  open はラベルに残らない" "yes" "$(contains "$(strip_summary "$D_HTML")" '<summary>開いて出る</summary>')"

# open で始まるラベルを書きたいときの逃げ道。マニュアルにも書いてある
helper write "$P_DETAILS" "$(printf -- ':::details+ open な話\n中身\n:::\n')" > /dev/null
check_eq "+ を使えば open で始まるラベルも書ける" "yes" \
         "$(contains "$(strip_summary "$(main_html "$P_DETAILS")")" '<summary>open な話</summary>')"

helper write "$P_DETAILS" "$(printf -- ':::detailsX ラベル\n中身\n:::\n')" > /dev/null
check_eq "ラベルの前に区切りが無ければ反応しない" "no" \
         "$(contains "$(main_html "$P_DETAILS")" '<details')"

helper write "$P_DETAILS" "$(printf -- '::::details 外\n:::details 内\n中身\n:::\n::::\n')" > /dev/null
D_HTML="$(main_html "$P_DETAILS")"
check_eq "外側のコロンを増やすと入れ子になる" "2" \
         "$(printf '%s' "$D_HTML" | grep -o '<details' | wc -l)"
check_eq "  内側が外側の中に入る" "yes" \
         "$(contains "$(printf '%s' "$D_HTML" | tr -d '\n' | sed -E 's/<summary[^>]*>/<summary>/g')" '<summary>外</summary><details')"

# ここが肝。ライブラリは外側のブロックから順に tryContinue() を呼ぶので、
# 素直に書くとコードブロックの中の ::: で両方まとめて閉じる。
helper write "$P_DETAILS" "$(printf -- ':::details 例\n```\n:::\n```\n:::\n')" > /dev/null
D_HTML="$(main_html "$P_DETAILS")"
check_eq "コードブロックの中の ::: では閉じない" "1" \
         "$(printf '%s' "$D_HTML" | grep -o '<details' | wc -l)"
check_eq "  ::: はコードとして残る" "yes" "$(contains "$D_HTML" '<code>:::')"

helper write "$P_DETAILS" "$(printf -- ':::details 例\n    :::\n:::\n')" > /dev/null
check_eq "字下げした ::: では閉じない" "1" \
         "$(printf '%s' "$(main_html "$P_DETAILS")" | grep -o '<details' | wc -l)"

helper write "$P_DETAILS" "$(printf -- ':::details 閉じ忘れ\n中身\n')" > /dev/null
D_HTML="$(printf '%s' "$(main_html "$P_DETAILS")" | tr -d '\n')"
check_eq "閉じ忘れても文書の終わりで閉じる" "yes" \
         "$(contains "$(strip_summary "$D_HTML")" '<summary>閉じ忘れ</summary><p')"
check_eq "  中身が中に入ったまま閉じる" "yes" "$(contains "$D_HTML" '中身</p></details>')"

helper write "$P_DETAILS" "$(printf -- ':::note 注意\n中身\n:::\n')" > /dev/null
D_HTML="$(main_html "$P_DETAILS")"
check_eq ":::note は折りたたみにならない" "no" "$(contains "$D_HTML" '<details')"
check_eq "  そのまま文字として出る" "yes" "$(contains "$D_HTML" ':::note 注意')"

helper write "$P_DETAILS" "$(printf -- ':::details ラベル\n隠れた言葉\n:::\n')" > /dev/null
check_eq "折りたたんだ中身も検索の文字に入る" "yes" \
         "$(contains "$(helper texts "$P_DETAILS")" '隠れた言葉')"

helper write "$P_DETAILS" "$(printf -- ':::details ラベル\n# 中の見出し\n:::\n')" > /dev/null
check_eq "中の見出しは目次に出る" "yes" \
         "$(contains "$(main_html "${P_DETAILS}&option=summary")" '中の見出し')"
echo

echo "8. 部分編集の範囲 (data-twp / data-twl)"
# **この節が一番きつい検査**。範囲が 1 バイトずれると、?option=replace が
# 隣のブロックを巻き込んで保存し、ページが壊れる。だからブロックの種類ごとに
# 「その範囲を切り出したら原文のこれになる」を全部書き出して突き合わせる。
#
# フロントマターを付けてあるのは、行番号の起点がずれていないかを見るため
# (見出しは 5 行目 = 23 バイト目から始まる)。
#
# 本文はファイル経由で入れる。$( ) は末尾の改行を落とすので、引数で渡すと
# 「改行で終わる本文」を作れず、最後のブロックの範囲だけ 1 バイト短くなる。
POS_BODY='---\ntitle: 位置の検査\n---\n\n# 見出し 1\n\n段落その 1 です。\n**強調**もある。\n\n- 項目 A\n- 項目 B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用文\n\n## 見出し 2\n\n節の中身。\n\n# 見出し 3\n\n終わり。\n'
POS_FIXTURE="${MARKDOWN_TEST_SITE}/pos-fixture.txt"
printf -- "$POS_BODY" | sudo tee "$POS_FIXTURE" > /dev/null
sudo chown "$SITE_OWNER" "$POS_FIXTURE"
helper write-file "$P_POS" "$POS_FIXTURE" > /dev/null
POS="$(helper positions "$P_POS")"

check_eq "段落"           '段落その 1 です。\n**強調**もある。\n' "$(pos_field "$POS" p)"
check_eq "箇条書き全体"   '- 項目 A\n- 項目 B\n'                   "$(pos_field "$POS" ul)"
check_eq "  1 つめの項目" '- 項目 A\n'                             "$(pos_field "$POS" li 1)"
check_eq "  2 つめの項目" '- 項目 B\n'                             "$(pos_field "$POS" li 2)"
check_eq "表"             '| a | b |\n|---|---|\n| 1 | 2 |\n'      "$(pos_field "$POS" table)"
check_eq "コードブロック" '```\nコード\n```\n'                     "$(pos_field "$POS" pre)"
check_eq "引用"           '> 引用文\n'                             "$(pos_field "$POS" blockquote)"

# 見出しは「その節の終わりまで」。押した所で粒度が決まるので、見出しを押すと
# 節まるごと、段落を押すとその段落になる。次の同じ深さ以上の見出しの手前で切る。
# 深い見出し (##) は節の中なので、そこでは切らない。切るのは同じ深さ以上。
check_eq "見出し 1 (次の # の手前まで)" \
         '# 見出し 1\n\n段落その 1 です。\n**強調**もある。\n\n- 項目 A\n- 項目 B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用文\n\n## 見出し 2\n\n節の中身。\n' \
         "$(pos_field "$POS" h1 1)"
check_eq "見出し 2 (次の # の手前まで)" '## 見出し 2\n\n節の中身。\n' "$(pos_field "$POS" h2)"
check_eq "見出し 3 (文書の終わりまで)"   '# 見出し 3\n\n終わり。\n'    "$(pos_field "$POS" h1 2)"
# 節と節のあいだの空行は範囲に入れない。入れると節を保存するたびに 1 つ消える
# (二重クリックの編集は末尾の改行を 1 つだけ戻すため)
check_eq "  節の後ろの空行は入らない" "no" \
         "$(contains "$(pos_field "$POS" h2)" '節の中身。\n\n')"

# 表の行とセルには範囲を持たせない (ライブラリが行番号を持たないため)。
# 持たせないと決めたものが、うっかり付いていないことを見る。
check_eq "表の行には付かない" "" "$(pos_field "$POS" tr)"
check_eq "見出しの中の強調には付かない" "" "$(pos_field "$POS" strong)"

# ?option=partial は substr するだけだが、**画面が出した属性の値**を
# そのまま渡して同じものが返ることを、HTTP の経路でも 1 度は見ておく。
POS_TICKET="$(value_of "$(helper meta "$P_POS" ticket)" value)"
check_eq "?option=partial が同じ原文を返す" '段落その 1 です。\n**強調**もある。\n' \
         "$(partial_source "$P_POS" "$POS_TICKET" "$(pos_field "$POS" p 1 3)" "$(pos_field "$POS" p 1 4)")"

# 画面の HTML にも属性が出ていること (ヘルパだけで通って画面で出ない、を防ぐ)
check_eq "画面の HTML に属性が出る" "yes" "$(contains "$(main_html "$P_POS")" 'data-twp=')"

# 折りたたみは独自のブロックなので、描画器が属性を落としていないかを別に見る
DETAILS_FIXTURE="${MARKDOWN_TEST_SITE}/details-fixture.txt"
printf -- ':::details ラベル\n中の段落\n:::\n' | sudo tee "$DETAILS_FIXTURE" > /dev/null
sudo chown "$SITE_OWNER" "$DETAILS_FIXTURE"
helper write-file "$P_DETAILS" "$DETAILS_FIXTURE" > /dev/null
D_POS="$(helper positions "$P_DETAILS")"
check_eq "折りたたみ全体" ':::details ラベル\n中の段落\n:::\n' "$(pos_field "$D_POS" details)"
# 閉じの ::: は囲みのもの。中の段落の範囲に入っていると、その段落を
# 編集して保存したときに ::: ごと消えて折りたたみが壊れる。
check_eq "  中の段落"     '中の段落\n'                          "$(pos_field "$D_POS" p)"

# CRLF のページでも合うこと。行→バイトの表を strlen + 1 で作るので \r ごと数える。
# 本文はファイル経由で渡す。$( ) は末尾の改行を落とすので、引数で渡すと
# 「末尾が改行で終わる CRLF のページ」を作れない。
CRLF_FIXTURE="${MARKDOWN_TEST_SITE}/crlf-fixture.txt"
printf -- '# 題\r\n\r\n本文です。\r\n' | sudo tee "$CRLF_FIXTURE" > /dev/null
sudo chown "$SITE_OWNER" "$CRLF_FIXTURE"
helper write-file "$P_CRLF" "$CRLF_FIXTURE" > /dev/null
CRLF_POS="$(helper positions "$P_CRLF")"
check_eq "CRLF でも段落が合う" '本文です。\r\n' "$(pos_field "$CRLF_POS" p)"

# 表の中の [[ページ|表示名]] は、表の解析器を包み、行の中の | を逃がしてから
# 渡している (handler/markdown/table.inc)。ライブラリに渡す行を書き換えるので、
# 範囲が原文のままであること、前後の段落を巻き込まないことを見る。
#
# 段落と表のあいだには空行を置く。空行なしで段落のすぐ次の行から表を書くと、
# **同梱ライブラリ自身が**表の開始行を段落の開始行にし、段落の終わりを 0 行目に
# する (包む前から同じ)。それはこの検査の対象ではない。
TABLE_FIXTURE="${MARKDOWN_TEST_SITE}/table-fixture.txt"
printf -- '前の段落\n\n| [[P|見出し]] | b |\n|---|---|\n| [[Q|表示名]] | 2 |\n\n後の段落\n' \
    | sudo tee "$TABLE_FIXTURE" > /dev/null
sudo chown "$SITE_OWNER" "$TABLE_FIXTURE"
helper write-file "$P_TABLE" "$TABLE_FIXTURE" > /dev/null
T_POS="$(helper positions "$P_TABLE")"
check_eq "表の中の [[ページ|表示名]]" '| [[P|見出し]] | b |\n|---|---|\n| [[Q|表示名]] | 2 |\n' \
         "$(pos_field "$T_POS" table)"
check_eq "  前の段落は表に入らない" '前の段落\n' "$(pos_field "$T_POS" p 1)"
check_eq "  後の段落"               '後の段落\n' "$(pos_field "$T_POS" p 2)"

# 編集中の欄をもう一度ダブルクリックすると、範囲が外側へ一段ずつ広がる。
# Markdown の見出しは節を包む要素を持たないので、次にどれを開くかは
# nextform.js が**範囲の入れ子**で選ぶ。ここではその入れ子が見出しの深さどおりに
# なっていることを固定する (JavaScript そのものはブラウザで確かめる)。
# 項目が 1 つだけの箇条書きは、項目と同じ範囲なので飛ばす。
# # を 2 つ置いてあるのは、先頭の # が題名になって本文から消えないようにするため
# (12. を見よ)。ここで見たいのは # まで含めた入れ子。
WIDEN_FIXTURE="${MARKDOWN_TEST_SITE}/widen-fixture.txt"
printf -- '# 章\n\n前書き。\n\n## 節\n\n- 項目 A\n- 項目 B\n\n### 小節\n\n段落です。\n\n## 次の節\n\n- ひとつだけ\n\n# 次の章\n\n終わり。\n' \
    | sudo tee "$WIDEN_FIXTURE" > /dev/null
sudo chown "$SITE_OWNER" "$WIDEN_FIXTURE"
helper write-file "$P_WIDEN" "$WIDEN_FIXTURE" > /dev/null
W_POS="$(helper positions "$P_WIDEN")"
check_eq "広げる順: ### の下の段落" "h3 h2 h1" "$(widen_chain "$W_POS" p 2)"
check_eq "広げる順: 箇条書きの項目" "ul h2 h1" "$(widen_chain "$W_POS" li 1)"
check_eq "広げる順: # の直下の段落" "h1"       "$(widen_chain "$W_POS" p 1)"
check_eq "広げる順: 1 項目だけの箇条書き (同じ範囲は飛ばす)" "h2 h1" \
         "$(widen_chain "$W_POS" li 3)"

echo
echo "9. 範囲を差し替えても他が変わらないこと"
# ここが本番。JavaScript は末尾の改行を外して見せ、送るときに戻すので、
# テストも同じように末尾の改行を付けて送る。
helper write-file "$P_POS" "$POS_FIXTURE" > /dev/null
POS="$(helper positions "$P_POS")"
R="$(helper replace "$P_POS" "$(pos_field "$POS" p 1 3)" "$(pos_field "$POS" p 1 4)" $'差し替えた段落。\n')"
check_eq "保存できる" "1" "$(value_of "$R" written)"
check_eq "  段落だけが入れ替わる" \
         '---\ntitle: 位置の検査\n---\n\n# 見出し 1\n\n差し替えた段落。\n\n- 項目 A\n- 項目 B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用文\n\n## 見出し 2\n\n節の中身。\n\n# 見出し 3\n\n終わり。\n' \
         "$(value_of "$R" contents)"

# 見出しを押したときは節ごと入れ替わる
helper write-file "$P_POS" "$POS_FIXTURE" > /dev/null
POS="$(helper positions "$P_POS")"
R="$(helper replace "$P_POS" "$(pos_field "$POS" h2 1 3)" "$(pos_field "$POS" h2 1 4)" $'## 別の節\n\n別の中身。\n')"
check_eq "節ごと入れ替わる" \
         '---\ntitle: 位置の検査\n---\n\n# 見出し 1\n\n段落その 1 です。\n**強調**もある。\n\n- 項目 A\n- 項目 B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用文\n\n## 別の節\n\n別の中身。\n\n# 見出し 3\n\n終わり。\n' \
         "$(value_of "$R" contents)"

# 箇条書きの 1 項目だけを差し替えても、隣の項目を巻き込まないこと
helper write-file "$P_POS" "$POS_FIXTURE" > /dev/null
POS="$(helper positions "$P_POS")"
R="$(helper replace "$P_POS" "$(pos_field "$POS" li 1 3)" "$(pos_field "$POS" li 1 4)" $'- 項目 A を直した\n')"
check_eq "項目だけ入れ替わる" "yes" \
         "$(contains "$(value_of "$R" contents)" '- 項目 A を直した\n- 項目 B\n')"
echo


echo "10. 続けて保存できること (保存して編集続行)"
# 二重クリックの編集画面の「保存して編集続行」は、保存 → ページを読み直し →
# 同じ箇所を開き直す、という作りにしてある。サーバ側で起きるのは
# 「同じ位置への差し替えが 2 回続く」ことなので、そこを固定する。
#
# **読み直しが要る理由もここで固定する。** 差し替えるとその箇所の長さが変わるので、
# 古い長さのまま 2 回目を送ると隣のブロックを巻き込む。画面ごと取り直せば、
# 範囲もチケットも新しいものになる。
helper write-file "$P_POS" "$POS_FIXTURE" > /dev/null
POS="$(helper positions "$P_POS")"
P_AT="$(pos_field "$POS" p 1 3)"
P_LEN="$(pos_field "$POS" p 1 4)"
R="$(helper replace "$P_POS" "$P_AT" "$P_LEN" $'1 回目。\n')"
check_eq "1 回目が保存できる" "1" "$(value_of "$R" written)"

# 読み直すと、その段落の範囲は**書いた文字ちょうど**になっている。
# 開き直した編集画面がここを使う。
POS="$(helper positions "$P_POS")"
check_eq "読み直すと範囲が新しい本文に合う" '1 回目。\n' "$(pos_field "$POS" p)"
check_eq "  始まりは動いていない" "$P_AT" "$(pos_field "$POS" p 1 3)"
check_eq "  長さは変わっている" "no" "$(contains "$(pos_field "$POS" p 1 4)" "$P_LEN")"

R="$(helper replace "$P_POS" "$(pos_field "$POS" p 1 3)" "$(pos_field "$POS" p 1 4)" $'2 回目。\n')"
check_eq "続けて 2 回目が保存できる" "1" "$(value_of "$R" written)"
check_eq "  2 回目だけが残り、他は変わらない" \
         '---\ntitle: 位置の検査\n---\n\n# 見出し 1\n\n2 回目。\n\n- 項目 A\n- 項目 B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用文\n\n## 見出し 2\n\n節の中身。\n\n# 見出し 3\n\n終わり。\n' \
         "$(value_of "$R" contents)"
echo

echo "11. 記法の例 (:::example)"
# wiki 記法の &wikiexample{} に当たるもの。ソースと表示を並べて出す。
# 肝は「CommonMark が囲みの原文を残さない」こと — tryContinue() で 1 行ずつ
# 控えているので、控え損ねると「ソース」側が空になる。
#
# ソース側と表示側は、同じ原文から作られた別物なので分けて見る。
example_source() { printf '%s' "$1" | sed -n '/<dt>ソース<\/dt>/,/<dt>表示<\/dt>/p'; }
example_display() { printf '%s' "$1" | sed -n '/<dt>表示<\/dt>/,$p'; }

helper write "$P_EXAMPLE" "$(printf -- ':::example\n**強調**\n\n- 項目\n:::\n')" > /dev/null
E_HTML="$(main_html "$P_EXAMPLE")"
E_SRC="$(example_source "$E_HTML")"
E_DISP="$(example_display "$E_HTML")"
check_eq "dl.example が出る" "yes" "$(contains "$E_HTML" 'class="example"')"
check_eq "  ソースの見出しが出る" "yes" "$(contains "$E_HTML" '<dt>ソース</dt>')"
check_eq "  表示の見出しが出る"   "yes" "$(contains "$E_HTML" '<dt>表示</dt>')"
check_eq "  ソース側に原文が出る" "yes" "$(contains "$E_SRC" '**強調**')"
check_eq "  ソース側で記法が効いていない" "no"  "$(contains "$E_SRC" '<strong>')"
check_eq "  ソース側に閉じの ::: が入らない" "no" "$(contains "$E_SRC" ':::')"
check_eq "  表示側は変換されている" "yes" "$(contains "$E_DISP" '<strong>強調</strong>')"
check_eq "  表示側に箇条書きが出る" "yes" "$(contains "$E_DISP" '<li>項目</li>')"

# ここが肝。ライブラリは外側のブロックから順に tryContinue() を呼ぶので、
# 素直に書くとコードブロックの中の ::: で閉じる (:::details と同じ穴)。
helper write "$P_EXAMPLE" "$(printf -- ':::example\n```\nコード\n:::\n```\n:::\n')" > /dev/null
E_HTML="$(main_html "$P_EXAMPLE")"
check_eq "コードブロックの中の ::: では閉じない" "1" \
         "$(printf '%s' "$E_HTML" | grep -o 'class="example"' | wc -l)"
check_eq "  ::: が表示側でコードとして残る" "yes" \
         "$(contains "$(example_display "$E_HTML")" '<code>')"

helper write "$P_EXAMPLE" "$(printf -- '::::example\n:::example\n中身\n:::\n::::\n')" > /dev/null
check_eq "外側のコロンを増やすと入れ子になる" "2" \
         "$(printf '%s' "$(main_html "$P_EXAMPLE")" | grep -o 'class="example"' | wc -l)"

# 囲みの記号は原文に混ざってはいけない。getRemainder() を使う理由がこれ。
helper write "$P_EXAMPLE" "$(printf -- '> :::example\n> 引用の中。\n> :::\n')" > /dev/null
E_HTML="$(main_html "$P_EXAMPLE")"
check_eq "引用の中でも囲みになる" "yes" "$(contains "$E_HTML" 'class="example"')"
check_eq "  引用の > がソースに混ざらない" "yes" "$(contains "$E_HTML" '<pre>引用の中。</pre>')"

helper write "$P_EXAMPLE" "$(printf -- '- :::example\n  箇条書きの中。\n  :::\n')" > /dev/null
E_HTML="$(main_html "$P_EXAMPLE")"
check_eq "箇条書きの中でも囲みになる" "yes" "$(contains "$E_HTML" 'class="example"')"
check_eq "  字下げがソースに混ざらない" "yes" "$(contains "$E_HTML" '<pre>箇条書きの中。</pre>')"

helper write "$P_EXAMPLE" "$(printf -- ':::exampleX ラベル\n中身\n:::\n')" > /dev/null
check_eq "区切りが無ければ反応しない" "no" \
         "$(contains "$(main_html "$P_EXAMPLE")" 'class="example"')"

helper write "$P_EXAMPLE" "$(printf -- ':::sample\n中身\n:::\n')" > /dev/null
check_eq ":::sample は囲みにならない" "no" \
         "$(contains "$(main_html "$P_EXAMPLE")" 'class="example"')"

helper write "$P_EXAMPLE" "$(printf -- ':::example\n閉じ忘れ\n')" > /dev/null
E_HTML="$(main_html "$P_EXAMPLE")"
check_eq "閉じ忘れても文書の終わりで閉じる" "yes" "$(contains "$E_HTML" 'class="example"')"
check_eq "  中身は入ったまま" "yes" "$(contains "$E_HTML" '<pre>閉じ忘れ</pre>')"

helper write "$P_EXAMPLE" "$(printf -- ':::example\n探したい言葉\n:::\n')" > /dev/null
check_eq "例の中身も検索の文字に入る" "yes" \
         "$(contains "$(helper texts "$P_EXAMPLE")" '探したい言葉')"

# 部分編集は例の全体で 1 単位。中のブロックには範囲を振らない。
# 振ると、同じ原文がソースと表示の 2 箇所に出ているのに押せるのは片方だけ、
# という妙な形になる。
# 例のあとに段落を置く。$( ) は末尾の改行を落とすので、これが無いと
# 「閉じの ::: の次の改行まで範囲に入る」ことを確かめられない。
helper write "$P_EXAMPLE" "$(printf -- ':::example\n中の段落。\n:::\n\n外の段落。\n')" > /dev/null
E_POS="$(helper positions "$P_EXAMPLE")"
check_eq "例の全体が 1 単位になる" ':::example\n中の段落。\n:::\n' "$(pos_field "$E_POS" dl)"
check_eq "  範囲を持つ段落は例の外の 1 つだけ" "1" \
         "$(printf '%s\n' "$E_POS" | awk -F'\t' '$1 == "pos" && $2 == "p"' | wc -l)"
check_eq "  それは例の外の段落" '外の段落。' "$(pos_field "$E_POS" p)"
echo

echo "12. 本文の先頭の # を題名にすること"
# よそで書いた Markdown は title: を持たず、1 行目の # が題名を兼ねていることが
# 多い。題名にするのは、本文が # で始まり、しかも # がその 1 つだけのとき。
# # が並んでいる文書では、どれも並列の節の見出しなので題名にしない。
# 題名にした # は本文から消す (ページ見出しと二重に出さない。&title{} と同じ見え方)。
helper write "$P_HEAD" "$(printf -- '# 見出しの題名\n\n本文。\n\n## 節\n')" > /dev/null
check_eq "先頭の唯一の # が題名になる" "見出しの題名" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"
check_eq "  ページ見出しに出る" "yes" \
         "$(contains "$(main_html "$P_HEAD")" '<h1>見出しの題名 <small class="actual_title">')"
check_eq "  本文からは消える" "h2:節" \
         "$(value_of "$(helper headings "$P_HEAD" main)" headings)"
# サイドや &include には、その上にページ見出しが無い。消すと題名がどこにも出ない
check_eq "  サイドとして描くときは消さない" "h1:見出しの題名 h2:節" \
         "$(value_of "$(helper headings "$P_HEAD" side)" headings)"
H_SUMMARY="$(main_html "${P_HEAD}&option=summary" | grep -o 'class="summary">.*')"
check_eq "  目次にも出さない (本文に無い見出しを指さない)" "no" \
         "$(contains "$H_SUMMARY" '見出しの題名')"
check_eq "  目次に節は出る" "yes" "$(contains "$H_SUMMARY" '>節</a>')"

helper write "$P_HEAD" "$(printf -- '# 前の章\n\n本文。\n\n# 後の章\n\n本文。\n')" > /dev/null
check_eq "# が 2 つあれば題名にしない" "0" "$(value_of "$(helper meta "$P_HEAD" title)" isset)"
check_eq "  どちらも本文に残る" "h1:前の章 h1:後の章" \
         "$(value_of "$(helper headings "$P_HEAD" main)" headings)"

helper write "$P_HEAD" "$(printf -- '前置きの段落。\n\n# 後から来る見出し\n')" > /dev/null
check_eq "段落が先なら題名にしない" "0" "$(value_of "$(helper meta "$P_HEAD" title)" isset)"

helper write "$P_HEAD" "$(printf -- '---\ntitle: 宣言した題名\n---\n\n# 本文の見出し\n\n本文。\n')" > /dev/null
check_eq "title: があればそちらが題名" "宣言した題名" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"
check_eq "  そのとき # は本文に残る" "h1:本文の見出し" \
         "$(value_of "$(helper headings "$P_HEAD" main)" headings)"

helper write "$P_HEAD" "$(printf -- '---\ntags: [theta]\n---\n\n# タグだけの見出し\n')" > /dev/null
check_eq "tags: だけなら # が題名" "タグだけの見出し" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"

helper write "$P_HEAD" "$(printf -- '下線の題名\n===\n\n本文。\n')" > /dev/null
check_eq "下線 (===) の見出しも題名になる" "下線の題名" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"

helper write "$P_HEAD" "$(printf -- '# **強調**と`コード`\n\n本文。\n')" > /dev/null
check_eq "題名は見出しの表示の文字" "強調とコード" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"

# 折りたたみの中の # は文書の # ではない (直下の見出しだけを数える)
helper write "$P_HEAD" "$(printf -- '# 外の題名\n\n:::details 開く\n# 中の見出し\n:::\n')" > /dev/null
check_eq "折りたたみの中の # は数えない" "外の題名" \
         "$(value_of "$(helper meta "$P_HEAD" title)" value)"

helper write "$P_HEAD" "$(printf -- '本文だけ。\n')" > /dev/null
check_eq "# を消して保存すると題名も消える" "0" "$(value_of "$(helper meta "$P_HEAD" title)" isset)"
echo

echo "13. Markdown のページへのリンクに印を付けること"
# 行き先が種別 Markdown のページなら a に type_markdown を付ける。色調の
# 「Markdown のページ」用のリンクの色はこれに当たる。wiki のページと無いページには
# 付けない (wiki のリンクは今までどおりの出力のまま)。リンク元の種別には依らない。
# 同じ本文を Markdown と Wiki 記法の両方で書くので、トップの階層から (/) 書く
# (名前だけは Markdown では子、Wiki 記法ではトップの階層。/ はどちらもトップの階層)
LINKS_BODY="$(printf -- '[[/%s]] と [[/%s]] と [[/MarkdownTest/Nothing]]\n' "$P_HEAD" "$P_WIKI")"
helper write "$P_LINKS" "$LINKS_BODY" > /dev/null
L_HTML="$(main_html "$P_LINKS")"
check_eq "Markdown のページへのリンクに付く" "yes" \
         "$(contains " $(link_class "$L_HTML" "$P_HEAD") " ' type_markdown ')"
check_eq "  wiki のページへのリンクには付かない" "no" \
         "$(contains "$(link_class "$L_HTML" "$P_WIKI")" 'type_markdown')"
check_eq "  無いページへのリンクには付かない" "no" \
         "$(contains "$(link_class "$L_HTML" MarkdownTest/Nothing)" 'type_markdown')"
helper write-wiki "$P_WIKI_LINKS" "$LINKS_BODY" > /dev/null
check_eq "wiki のページからのリンクにも付く" "yes" \
         "$(contains " $(link_class "$(main_html "$P_WIKI_LINKS")" "$P_HEAD") " ' type_markdown ')"
echo

echo "14. 編集画面に記法の札が出ること"
# いま書いているのが Wiki 記法か Markdown かを、入力欄の上の札で示す。
# 色 (入力欄の左の線) に頼らないので、リンクの色を同じにしていても読める。
# 札は早見表へのリンクを兼ねる。
MD_EDIT="$(main_html "${P_LINKS}&action=edit")"
check_eq "Markdown のページの編集画面に札が出る" "yes" \
         "$(contains "$MD_EDIT" '<p class="notation"><a ')"
check_eq "  札の文字は Markdown" "yes" \
         "$(contains "$MD_EDIT" '>Markdown</a></p>')"
check_eq "  札は入力欄より前" "yes" \
         "$(printf '%s' "$MD_EDIT" | python3 -c 'import sys; h = sys.stdin.read(); print("yes" if 0 <= h.find("class=\"notation\"") < h.find("<textarea") else "no")')"
WIKI_EDIT="$(main_html "${P_WIKI_LINKS}&action=edit")"
# 「Markdown」と表記を揃えて「Wiki」とする (「Wiki記法」ではない)
check_eq "Wiki 記法のページの編集画面の札は Wiki" "yes" \
         "$(contains "$WIKI_EDIT" '>Wiki</a></p>')"
echo

echo "15. 箇条書きの空行の位置に印を付けること"
# CommonMark では項目のあいだの空行はリストを切らず、1 つでもあるとリスト全体が
# loose になる (全項目の中身が <p> で包まれる)。その形は変えずに、空行のあとに
# 始まる項目と、親の項目の中で空行のあとに始まる入れ子のリストに blank_before を
# 付ける。CSS はその上だけを空ける (tests/css-rules.sh)。Wiki 記法で空行が
# リストを切ったときと同じ見え方になる。
#
# gap_marks は本文の li / ul / ol を順に並べる。印の付いたものに * を付け、
# ul / ol は [ul] のように括る。li は中身の最初の文字で表す。
gap_marks() {
    printf '%s' "$1" | python3 -c '
import re, sys
h = sys.stdin.read()
h = h[h.find("<section class=\"markdown\">"):]
out = []
for m in re.finditer(r"<(li|ul|ol)\b([^>]*)>((?:\s|<p[^>]*>)*)([^<\s]*)", h):
    tag, attrs, _, text = m.groups()
    mark = "*" if re.search(r"class=\"[^\"]*\bblank_before\b", attrs) else ""
    out.append((text if tag == "li" else "[" + tag + "]") + mark)
print(" ".join(out))'
}
G_BODY='- aa
- bb

- cc


- dd

1. one
2. two

3. three

- 親

  - 子1
  - 子2

  - 子3
- 次の親
  - 詰めた子

- 段落1

  段落2
- 段落の次
'
helper write "$P_GAP" "$G_BODY" > /dev/null
G_HTML="$(main_html "$P_GAP")"
G_MARKS=" $(gap_marks "$G_HTML") "
check_eq "空行のあとの項目にだけ印が付く" "yes" "$(contains "$G_MARKS" ' [ul] aa bb cc* dd* ')"
check_eq "  空行が 2 つ以上でも印は 1 つ" "yes" "$(contains "$G_MARKS" ' dd* ')"
check_eq "番号つきでも同じ" "yes" "$(contains "$G_MARKS" ' [ol] one two three* ')"
check_eq "親の項目のあと、空行を挟んで始まる入れ子のリストに付く" "yes" \
         "$(contains "$G_MARKS" ' 親 [ul]* 子1 子2 子3* ')"
check_eq "  詰めて書いた入れ子と、その次の項目には付かない" "yes" \
         "$(contains "$G_MARKS" ' 次の親 [ul] 詰めた子 ')"
check_eq "項目の中の 2 段落目のあとの項目には付かない (空行は項目の中)" "yes" \
         "$(contains "$G_MARKS" ' 段落1* 段落の次 ')"
# loose の形 (<p> で包む) は CommonMark のまま。剥がさない
check_eq "loose の項目は <p> で包んだまま" "1" "$(printf '%s' "$G_HTML" | grep -c '<p[^>]*>aa</p>')"
# 部分編集の範囲は印を付けても変わらない
G_MARKED="$(printf '%s' "$G_HTML" | grep -o '<li [^>]*blank_before[^>]*>')"
check_eq "印を付けた項目 (5 つ) にも部分編集の範囲がある" "5 5" \
         "$(printf '%s\n' "$G_MARKED" | grep -c .) $(printf '%s\n' "$G_MARKED" | grep -c 'data-twp=')"
helper write "$P_GAP" "$(printf -- '- aa\n- bb\n- cc\n')" > /dev/null
check_eq "空行が無ければ印は付かない" "no" "$(contains "$(main_html "$P_GAP")" 'blank_before')"
echo

echo "16. ![](..) でページの取り込みと、大きさ・配置・キャプションの指定"
# ![説明|指定](対象 "キャプション")。指定は &include と同じ語 (Obsidian と同じ形)。
# ふつうのページが段落に 1 つだけなら取り込む。取り込んだ中身は検索の文字に入れない
E="MarkdownTest/Embed"
WORK_DIR="$(mktemp -d)"
python3 - "$WORK_DIR/embed.png" <<'PYEOF'
import struct, sys, zlib
w, h = 40, 30
raw = b''.join(b'\x00' + bytes((x * 7 + y * 3) % 256 for x in range(w * 3)) for y in range(h))
def chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
open(sys.argv[1], 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
                              + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))
PYEOF
sudo install -o "$SITE_OWNER" -m 644 "$WORK_DIR/embed.png" "${MARKDOWN_TEST_SITE}/embed.png"
rm -rf "$WORK_DIR"
helper attach "$E/pic.png" "${MARKDOWN_TEST_SITE}/embed.png" image/png > /dev/null
helper write "$E/Part" "$(printf -- '## 部品の見出し\n\n部品の本文ことばパーツ\n')" > /dev/null
helper write-wiki "$E/WikiPart" "$(printf -- '*ウィキ部品\nウィキ部品の本文ことば\n')" > /dev/null
helper write "$E/Secret" "読めない本文ことばひみつ" > /dev/null
helper write "$E/L1" "$(printf -- 'L1の本文\n\n![](../L2)\n')" > /dev/null
helper write "$E/L2" "$(printf -- 'L2の本文\n\n![](../L1)\n')" > /dev/null
helper write "$E" "$(printf -- '%s\n' \
    '取り込む側の本文' '' \
    '![|50%](./pic.png "図のキャプション")' '' \
    '![右に|right 20x](./pic.png)' '' \
    '![取り込み](./Part)' '' \
    '文の途中の ![リンクのまま](./Part) です。' '' \
    '![wiki を取り込む](./WikiPart)' '' \
    '![読めない](./Secret)' '' \
    '![無い](./Nothing)' '' \
    '![](./無い図.png)' '' \
    '![説明|2024年|ではない](./pic.png)' '' \
    '![外部|640x400](https://example.com/a.png "外の図")')" > /dev/null
helper keepout "$E/Secret" > /dev/null
E_HTML="$(main_html "$E")"
# 要素ごとに 1 行にして調べる
e_line() { printf '%s' "$E_HTML" | tr '\n' ' ' | sed 's/<figure/\n<figure/g; s/<\/figure>/<\/figure>\n/g; s/<p[ >]/\n&/g' | grep -F "$1" | head -1; }

L="$(e_line '図のキャプション')"
check_eq "キャプションは figure と figcaption で出す" "yes|yes" \
         "$(contains "$L" '<figure class="figure')|$(contains "$L" '<figcaption>図のキャプション</figcaption>')"
check_eq "  拡大率 (50%) で大きさを決める" "yes" "$(contains "$L" 'width="20" height="15"')"
check_eq "  段落 (p) の中に入れない" "no" "$(contains "$E_HTML" '<p><figure')"
L="$(e_line 'alt="右に"')"
check_eq "right で右に寄せる (gravity_right)。幅だけの指定" "yes|yes" \
         "$(contains "$L" 'gravity_right')|$(contains "$L" 'width="20"')"
check_eq "段落に 1 つだけのページは取り込む" "yes|yes" \
         "$(contains "$E_HTML" '部品の本文ことばパーツ')|$(contains "$E_HTML" "data-pagename=\"$E/Part\"")"
check_eq "  文の途中に書いたものはリンクのまま" "yes" \
         "$(contains "$(e_line '文の途中の')" "data-link-pagename=\"$E/Part\"")"
check_eq "Wiki 記法のページも取り込む" "yes" "$(contains "$E_HTML" 'ウィキ部品の本文ことば')"
check_eq "読めないページは取り込まない (リンクのまま)" "no|yes" \
         "$(contains "$E_HTML" 'ひみつ')|$(contains "$E_HTML" "data-link-pagename=\"$E/Secret\"")"
check_eq "無いページはリンク (まだ無い印)" "yes" "$(contains " $(link_class "$E_HTML" "$E/Nothing") " " not_exists ")"
check_eq "  説明が無ければ、書いた行き先をそのまま表示にする (%XX にしない)" "yes" \
         "$(contains "$E_HTML" '>./無い図.png</a>')"
check_eq "最後の | の後ろが指定として読めなければ、全体を説明にする" "yes" \
         "$(contains "$E_HTML" 'alt="説明|2024年|ではない"')"
L="$(e_line '外の図')"
check_eq "外部の画像: 数字の大きさに比率を保って収め、キャプションを付ける" "yes|yes" \
         "$(contains "$L" 'max-width: 640px; max-height: 400px;')|$(contains "$L" '<figcaption>外の図</figcaption>')"
T="$(value_of "$(helper texts "$E")" texts)"
check_eq "検索の文字に、取り込んだ中身は入れない (説明は入る)" "no|no|yes" \
         "$(contains "$T" 'ことばパーツ')|$(contains "$T" 'ウィキ部品の本文')|$(contains "$T" '取り込み')"
L1_HTML="$(main_html "$E/L1")"
check_eq "互いに取り込み合っても止まる (相手の中の自分はリンクのまま)" "1|yes" \
         "$(printf '%s' "$L1_HTML" | grep -o 'L2の本文' | wc -l)|$(contains "$L1_HTML" "data-link-pagename=\"$E/L1\"")"

# 生の HTML を許すサイトで、印を手で書いても取り込まない (印は要求ごとの乱数)
sudo cp -p "${MARKDOWN_TEST_SITE}/index.php" "${MARKDOWN_TEST_SITE}/index.php.orig"
sudo sed -i "s|^// custom settings here.*|&\ndefine('MARKDOWN_ALLOW_HTML', 'true');|" "${MARKDOWN_TEST_SITE}/index.php"
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))
helper write "$E/Forged" "$(printf -- '<p><a data-markdown-embed="e0" href="#">偽の印</a></p>\n')" > /dev/null
F_HTML="$(main_html "$E/Forged")"
check_eq "手で書いた印では取り込まない" "no|no" \
         "$(contains "$F_HTML" 'ことばパーツ')|$(contains "$F_HTML" 'data-markdown-embed')"
sudo cp -p "${MARKDOWN_TEST_SITE}/index.php.orig" "${MARKDOWN_TEST_SITE}/index.php"
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))
echo

echo "17. 折りたたみの見出しの働きと、目次 [TOC]"
# :::details の見出しにも id を振り、目次に載せる (wiki 記法の *(optional) と同じ)。
# 深さは見出しの先頭の # で書ける。書かなければ直前の見出しの 1 段下。
# [TOC] とだけ書いた段落は、ツールの「目次」と同じ形の目次になる
# 目次の形を「深さ:文字」で並べる (section.summary の ul の入れ子の深さ)
toc_outline() {
    python3 -c '
import sys
from html.parser import HTMLParser
class P(HTMLParser):
    def __init__(self):
        super().__init__(); self.depth = 0; self.inside = 0; self.items = []; self.in_a = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "section" and "summary" in (a.get("class") or "").split() and not self.inside:
            self.inside = 1
        elif self.inside:
            if tag == "section": self.inside += 1
            if tag == "ul": self.depth += 1
            if tag == "a": self.in_a = True; self.items.append([self.depth, ""])
    def handle_endtag(self, tag):
        if not self.inside: return
        if tag == "ul": self.depth -= 1
        if tag == "a": self.in_a = False
        if tag == "section":
            self.inside -= 1
            if not self.inside: raise StopIteration
    def handle_data(self, data):
        if self.inside and self.in_a: self.items[-1][1] += data
p = P()
try: p.feed(sys.stdin.read())
except StopIteration: pass
print(" ".join("%d:%s" % (d, t.strip()) for d, t in p.items))
'
}
T="MarkdownTest/Toc"
helper write "$T" "$(printf -- '%s\n' \
    '[TOC]' '' \
    '## 前置き' '' 'まえおき' '' \
    ':::details ### 畳んだ見出し' '畳んだ中身' ':::' '' \
    ':::details 深さを書かない' '中身' ':::' '' \
    '## 後書き' '' \
    '```' '[TOC]' '```')" > /dev/null
T_HTML="$(main_html "$T")"
SID="$(value_of "$(helper section-id "$T" '畳んだ見出し')" id)"
check_eq "見出しの先頭の # は、折りたたみの文字に出さない" "yes|no" \
         "$(contains "$T_HTML" '>畳んだ見出し</summary>')|$(contains "$T_HTML" '### 畳んだ見出し')"
check_eq "折りたたみの見出しに、wiki と同じ規則の id を振る" "yes" \
         "$(contains "$(printf '%s' "$T_HTML" | grep -o '<summary[^>]*>' | tr '\n' ' ')" "id=\"${SID}\"")"
check_eq "ツールの目次に載る (# の数の深さ。書かなければ直前の見出しの 1 段下)" \
         "1:前置き 2:畳んだ見出し 2:深さを書かない 1:後書き" \
         "$(curl -sk "${MARKDOWN_TEST_URL}/?${T}&option=summary" | toc_outline)"
check_eq "[TOC] の段落が、同じ形の目次になる" \
         "1:前置き 2:畳んだ見出し 2:深さを書かない 1:後書き" "$(printf '%s' "$T_HTML" | toc_outline)"
check_eq "  目次の項目は見出しの id を指す" "yes" "$(contains "$T_HTML" "#${SID}\"")"
check_eq "  コードの中の [TOC] は文字のまま (目次にしない)" "1" "$(printf '%s' "$T_HTML" | grep -o '\[TOC\]' | wc -l)"
check_eq "  検索の文字に目印の [TOC] を出さない (コードの中のものだけが残る)" "1" \
         "$(value_of "$(helper texts "$T")" texts | grep -o '\[TOC\]' | wc -l)"
WORK_TOC="$(mktemp)"
printf -- '[TOC]\n\n## 保存前の見出し\n' > "$WORK_TOC"
sudo install -o "$SITE_OWNER" -m 644 "$WORK_TOC" "${MARKDOWN_TEST_SITE}/toc-preview.md"
rm -f "$WORK_TOC"
check_eq "プレビュー (保存前の本文) の目次には、保存前の見出しが出る" "1:保存前の見出し" \
         "$(value_of "$(helper render "$T" main "${MARKDOWN_TEST_SITE}/toc-preview.md")" html | toc_outline)"
check_eq "サイドや取り込まれた先でも目次を出す (項目はページの URL + #id)" "yes|yes" \
         "$(contains "$(value_of "$(helper render "$T" side)" html | toc_outline)" '2:畳んだ見出し')|$(contains "$(value_of "$(helper render "$T" side)" html)" "#${SID}\"")"
echo

echo "18. 子ページのツリー [PAGES]"
# [PAGES …] とだけ書いた段落は、Wiki 記法の &treepages と同じツリーになる。
# 同じ親について、Wiki 記法のページに書いた &treepages と形が同じかで確かめる
# 一覧の li[data-pagename] を「入れ子の深さ:ページ名」で並べる
pages_outline() {
    python3 -c '
import sys
from html.parser import HTMLParser
class P(HTMLParser):
    def __init__(self):
        super().__init__(); self.depth = 0; self.items = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "ul": self.depth += 1
        if tag == "li" and a.get("data-pagename"): self.items.append("%d:%s" % (self.depth, a["data-pagename"]))
    def handle_endtag(self, tag):
        if tag == "ul": self.depth -= 1
p = P(); p.feed(sys.stdin.read()); print(" ".join(p.items))
'
}
TR="MarkdownTest/Tree"
helper write "$TR/A" "子A" > /dev/null
helper write "$TR/A/B" "孫B" > /dev/null
helper write "$TR/C" "子C" > /dev/null
pages_of() {
    helper write "$TR" "$(printf -- '%s\n' "$1")" > /dev/null
    value_of "$(helper render "$TR" main)" html | pages_outline
}
wiki_pages_of() {
    helper write-wiki "MarkdownTest/TreeWiki" "$1" > /dev/null
    curl -sk "${MARKDOWN_TEST_URL}/?MarkdownTest/TreeWiki" \
        | tr '\n' '\001' | sed -e 's/.*<article class="main">//' -e 's;</article>.*;;' | tr '\001' '\n' \
        | pages_outline
}
W="$(wiki_pages_of "&treepages([[$TR]]);")"
check_eq "(前提) Wiki 記法の &treepages に子と孫が出る" "yes|yes" \
         "$(contains "$W" ":$TR/A ")|$(contains "$W" ":$TR/A/B")"
check_eq "[PAGES] は、このページの子孫を &treepages と同じ形で出す" "$W" "$(pages_of '[PAGES]')"
check_eq "[PAGES children] は直下だけ (&childpages)" \
         "$(wiki_pages_of "&treepages([[$TR]], children);")" "$(pages_of '[PAGES children]')"
check_eq "[PAGES ./A] は ./A の子孫 (Markdown のリンクの規則で解決する)" \
         "$(wiki_pages_of "&treepages([[$TR/A]]);")" "$(pages_of '[PAGES ./A]')"
check_eq "[PAGES sort=mtime reverse] は &treepages と同じ並び" \
         "$(wiki_pages_of "&treepages([[$TR]], sort=mtime, reverse);")" "$(pages_of '[PAGES sort=mtime reverse]')"
check_eq "[PAGES 1] は件数を絞る" \
         "$(wiki_pages_of "&treepages([[$TR]], 1);")" "$(pages_of '[PAGES 1]')"
check_eq "[PAGES /] はサイト全体 (ほかの木のページも出る)" "yes" \
         "$(contains "$(pages_of '[PAGES /]')" ':MarkdownTest/Toc')"
helper write "$TR" '[PAGES what=ever]' > /dev/null
PH="$(value_of "$(helper render "$TR" main)" html)"
check_eq "読めない指定のときは文字のまま" "yes|" \
         "$(contains "$PH" '[PAGES what=ever]')|$(printf '%s' "$PH" | pages_outline)"
helper write "$TR" "$(printf -- '[PAGES]\n\n本文\n')" > /dev/null
check_eq "検索の文字に [PAGES] を出さない" "no|yes" \
         "$(contains "$(value_of "$(helper texts "$TR")" texts)" '[PAGES')|$(contains "$(value_of "$(helper texts "$TR")" texts)" '本文')"
echo

echo "19. 見え方が変わるところを探す道具 (app/tool/markdown_change_check)"
# 16.〜18. で見え方が変わる書き方を一覧にする。アップグレードの案内から使う
CH="MarkdownTest/Change"
helper attach "$CH/pic.png" "${MARKDOWN_TEST_SITE}/embed.png" image/png > /dev/null
helper write "$CH/Part" "部品" > /dev/null
helper write "$CH" "$(printf -- '%s\n' \
    '![取り込み](./Part)' '' \
    '![図](./pic.png "キャプション")' '' \
    '![図|300](./pic.png)' '' \
    '[TOC]' '' \
    '[PAGES]' '' \
    '[PAGES what=ever]' '' \
    ':::details 折りたたみの見出し' '中身' ':::' '' \
    '文の途中 ![リンク](./Part) です。' '' \
    '![外|left](https://example.com/a.png)' '' \
    '![説明|ふつうの説明](./pic.png)')" > /dev/null
helper write "MarkdownTest/Unchanged" "$(printf -- '# 題名\n\n![図](./x.png)\n\n[リンク](./Part)\n')" > /dev/null
change_check() {
    (cd "$MARKDOWN_TEST_SITE" && sudo -u "$SITE_OWNER" php -d memory_limit=512M \
        app/tool/markdown_change_check "${MARKDOWN_TEST_SITE}/index.php" --list 0 --user "$WIKI_ADMIN" "$@" 2>&1)
}
CC="$(change_check --base "$CH")"
check_eq "見え方が変わるところがあれば終了コード 1" "1" "$(change_check --base "$CH" > /dev/null; echo $?)"
check_eq "  段落に 1 つだけのページの取り込み (文の途中のものは出さない)" "1|yes" \
         "$(printf '%s\n' "$CC" | grep -c '!\[リンク\]\|!\[取り込み\](./Part) → ')|$(contains "$CC" "![取り込み](./Part) → $CH/Part")"
check_eq "  タイトルがキャプションになるもの" "yes" "$(contains "$CC" '![図](./pic.png "キャプション")')"
check_eq "  説明の最後の | が指定として読まれるもの (読めないものは出さない)" "yes|yes|no" \
         "$(contains "$CC" '![図|300](./pic.png)')|$(contains "$CC" '![外|left](https://example.com/a.png)')|$(contains "$CC" 'ふつうの説明')"
check_eq "  [TOC] と [PAGES] だけの段落 (読めない指定のものは出さない)" "yes|yes|no" \
         "$(contains "$CC" "$CH: [TOC]")|$(contains "$CC" "$CH: [PAGES]")|$(contains "$CC" 'what=ever')"
check_eq "  見出しを書いた :::details" "yes" "$(contains "$CC" ':::details 折りたたみの見出し')"
CC="$(change_check --base MarkdownTest/Unchanged)"
check_eq "変わるところが無ければ終了コード 0 で、問題なしと言う" "0|yes" \
         "$(change_check --base MarkdownTest/Unchanged > /dev/null; echo $?)|$(contains "$CC" '問題なし')"
helper write "MarkdownTest/OnlyDetails" "$(printf -- ':::details 見出し\n中身\n:::\n')" > /dev/null
check_eq "見出しのある :::details だけなら、出すが終了コードは 0 (直す必要は無い)" "0|yes" \
         "$(change_check --base MarkdownTest/OnlyDetails > /dev/null; echo $?)|$(contains "$(change_check --base MarkdownTest/OnlyDetails)" ':::details 見出し')"
helper write "MarkdownTest/TightList" "$(printf -- '- ![取り込み](../Change/Part)\n- [TOC]\n')" > /dev/null
check_eq "詰めた箇条書きの中のもの (表示が変わらない) は出さない" "0" \
         "$(change_check --base MarkdownTest/TightList > /dev/null; echo $?)"
echo

echo "20. 取り込み・目次・ツリーの細かい振る舞い"
helper write "$T" "$(printf -- '%s\n' '[TOC]' '' '## 前置き' '' 'まえおき' '' '[PAGES ./Toc]')" > /dev/null
Q_HTML="$(curl -sk "${MARKDOWN_TEST_URL}/?${T}&query=TOC" | tr '\n' '\001' | sed -e 's/.*<article class="main">//' -e 's;</article>.*;;' | tr '\001' '\n')"
check_eq "検索語の印が付いても [TOC] は目次になる" "1:前置き|no" \
         "$(printf '%s' "$Q_HTML" | toc_outline)|$(contains "$Q_HTML" '[<mark')"
T_HTML="$(main_html "$T")"
check_eq "本文の目次は data-pagename を持たない (部分編集でページの要素と間違えない)" "no|yes" \
         "$(contains "$(printf '%s' "$T_HTML" | grep -o '<section class="summary"[^>]*>')" 'data-pagename')|$(contains "$(printf '%s' "$T_HTML" | grep -o '<section class="summary"[^>]*>')" 'data-twp')"
# 段落ごとに 1 行にして、その文字を含む段落を出す
e_line_of() { printf '%s' "$1" | tr '\n' ' ' | sed 's/<p[ >]/\n&/g; s/<\/p>/&\n/g' | grep -F "$2" | head -1; }
helper attach "$CH/doc.pdf" "${MARKDOWN_TEST_SITE}/embed.png" application/pdf > /dev/null
helper write "$CH/Note" "$(printf -- '取り込まれる側の注[^1]。\n\n[^1]: 取り込まれる側の脚注\n')" > /dev/null
helper write "$CH/Inline" "$(printf -- '%s\n' \
    '[![バッジ](https://example.com/b.svg "ビルドの状態")](https://example.com/) と ![|right](../pic.png) の文。' '' \
    '![|right](../doc.pdf)' '' \
    '![図](../pic.png "キャプション")' '' \
    '外側の注[^1]。' '' \
    '![](../Note)' '' \
    '[^1]: 外側の脚注')" > /dev/null
I_HTML="$(main_html "$CH/Inline")"
check_eq "文中の画像はタイトルがあっても figure にしない (段落を割らない)" "no|yes" \
         "$(contains "$(e_line_of "$I_HTML" '文。')" '<figure')|$(contains "$I_HTML" 'title="ビルドの状態"')"
check_eq "指定だけを書いた PDF のリンクの文字はファイル名 (指定の語にしない)" "yes" \
         "$(contains "$I_HTML" '>doc.pdf</a>')"
check_eq "段落を図に置き換えても部分編集の範囲を引き継ぐ" "yes" \
         "$(contains "$(printf '%s' "$I_HTML" | grep -o '<figure[^>]*>' | tr '\n' ' ')" 'data-twp')"
FN=$(printf '%s' "$I_HTML" | grep -o 'id="fn[^"]*"' | sort | uniq -d | wc -l)
check_eq "取り込んだページの脚注と id がぶつからない" "0" "$FN"
check_eq "  取り込まれた側の脚注も出る" "yes|yes" \
         "$(contains "$I_HTML" '外側の脚注')|$(contains "$I_HTML" '取り込まれる側の脚注')"
helper write "MarkdownTest/TocOnly" "$(printf -- '[TOC]\n\n見出しの無い本文\n')" > /dev/null
check_eq "見出しが無いページのツールの目次に [TOC] の文字を出さない" "no|yes" \
         "$(contains "$(curl -sk "${MARKDOWN_TEST_URL}/?MarkdownTest/TocOnly&option=summary")" '[TOC]')|$(contains "$(curl -sk "${MARKDOWN_TEST_URL}/?MarkdownTest/TocOnly&option=summary")" '見出しの無い本文')"
helper write "MarkdownTest/BadPages" "$(printf -- '[PAGES what=ever]\n')" > /dev/null
check_eq "読めない [PAGES …] は、画面と同じく検索の文字にも残す" "yes" \
         "$(contains "$(value_of "$(helper texts MarkdownTest/BadPages)" texts)" 'what=ever')"
echo

echo "21. フロントマターの値の引用符"
# 値の全体を同じ引用符の 1 組で囲んだときは、その 1 組だけを外して中の逃がしを戻す (YAML と同じ)。
# 囲んでいない値は今までどおり両端の空白と引用符を落とす
fm_title() {
    helper write "MarkdownTest/Quote" "$(printf -- '---\ntitle: %s\n---\n\n本文\n' "$1")" > /dev/null
    value_of "$(helper meta "MarkdownTest/Quote" title)" value
}
check_eq "\"..\" の中の ' を残す" "'90s 特集" "$(fm_title "\"'90s 特集\"")"
check_eq "\"..\" の中の \\\" と \\\\ を戻す" 'a "b" \c' "$(fm_title '"a \"b\" \\c"')"
check_eq "'..' の中の '' を ' に戻す" "It's" "$(fm_title "'It''s'")"
# ここから下は今までと同じ読み方であること (変えていないことの確かめ)
check_eq "今までどおり: \"..\" で囲んだ # で始まる値" "#123 の修正" "$(fm_title '"#123 の修正"')"
check_eq "今までどおり: 囲んでいない値は両端の引用符を落とす" "90s 特集" "$(fm_title "'90s 特集")"
check_eq "今までどおり: ふつうの値" "会議メモ" "$(fm_title '会議メモ')"
check_eq "今までどおり: 1 組で囲んだふつうの値" "会議メモ" "$(fm_title '"会議メモ"')"
helper write "MarkdownTest/Quote" "$(printf -- '---\ntags:\n  - "a b"\n  - "'"'"'c'"'"'"\n---\n\n本文\n')" > /dev/null
check_eq "今までどおり: タグは項目ごとに引用符を落とし、空白で分ける" "a b c" \
         "$(value_of "$(helper tags "MarkdownTest/Quote")" tags)"
echo

echo "22. 見出しの節の深さの印 (data-section-level)"
# Markdown の見出しはフラットなので、テーマが節ごと字下げできるように、本文の直下の
# ブロックに「直前の見出しの # の数」を付ける (markdown_set_section_levels())。
# 見出し自身には付けない (CSS が h3〜h6 を直に指す)。中 (引用・箇条書き・折りたたみ) は
# 辿らない。外側のブロックが下がれば中も下がる。
# 本文の直下の子を「タグ.class  印  中に印があるか  文字」の行にする
section_levels() {
    printf '%s' "$1" | python3 -c '
import re, sys
from html.parser import HTMLParser
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.root = None
        self.done = False
        self.items = []
    def handle_starttag(self, tag, attrs):
        if self.done:
            return
        a = dict(attrs)
        if self.root is None:
            if tag == "section" and "markdown" in (a.get("class") or "").split():
                self.root = self.depth + 1
        elif self.depth == self.root:
            cls = (a.get("class") or "").split()
            self.items.append([tag + ("." + cls[0] if cls else ""), a.get("data-section-level", "-"), "no", ""])
        elif self.depth > self.root and "data-section-level" in a and self.items:
            self.items[-1][2] = "yes"
        if tag not in VOID:
            self.depth += 1
    def handle_endtag(self, tag):
        if self.done or tag in VOID:
            return
        self.depth -= 1
        if self.root is not None and self.depth < self.root:
            self.done = True
    def handle_data(self, data):
        if self.root is not None and not self.done and self.depth > self.root and self.items:
            self.items[-1][3] += data
p = P()
p.feed(sys.stdin.read())
for tag, level, inner, text in p.items:
    print("\t".join([tag, level, inner, re.sub(r"\s+", " ", text).strip()[:30]]))
'
}
# 文字が $1 で始まる最初の子の「タグ:印:中に印があるか」
section_level_of() {
    printf '%s\n' "$SL" | awk -F'\t' -v t="$1" 'index($4, t) == 1 { print $1 ":" $2 ":" $3; exit }'
}
S="MarkdownTest/Section"
helper write "$S/Part" "$(printf -- '## 部品の見出し\n\n部品の本文\n')" > /dev/null
helper write "$S" "$(printf -- '%s\n' \
    '最初の見出しの前の段落' '' \
    '# 一の見出し' '' '一の本文' '' \
    '## 二の見出し' '' '二の本文' '' \
    '### 三の見出し' '' '三の本文' '' \
    '- 三の箇条書き' '' \
    '> 三の引用' '>' '> ##### 引用の中の見出し' '>' '> 引用の中の段落' '' \
    '三の続き' '' \
    ':::details #### 四の折りたたみ' '折りたたみの中の段落' ':::' '' \
    ':::details 札だけの折りたたみ' '札だけの中身' ':::' '' \
    '#### 四の見出し' '' '四の本文[^1]' '' \
    '## 二に戻る' '' '二に戻った本文' '' \
    '#### 飛んだ四' '' '飛んだ四の本文' '' \
    '[TOC]' '' \
    '![取り込み](./Part)' '' \
    '[^1]: 脚注の本文')" > /dev/null
SL="$(section_levels "$(main_html "$S")")"
check_eq "最初の見出しの前のブロックには付けない" "p:-:no" "$(section_level_of '最初の見出しの前の段落')"
check_eq "見出し自身には付けない" "h1:-:no|h2:-:no|h3:-:no|h4:-:no" \
         "$(section_level_of '一の見出し')|$(section_level_of '二の見出し')|$(section_level_of '三の見出し')|$(section_level_of '四の見出し')"
check_eq "# の後ろは 1、## の後ろは 2、### の後ろは 3" "p:1:no|p:2:no|p:3:no" \
         "$(section_level_of '一の本文')|$(section_level_of '二の本文')|$(section_level_of '三の本文')"
check_eq "箇条書きと引用はまとめて 1 つ。中には付けない" "ul:3:no|blockquote:3:no" \
         "$(section_level_of '三の箇条書き')|$(section_level_of '三の引用')"
check_eq "  引用の中の見出しは節を区切らない" "p:3:no" "$(section_level_of '三の続き')"
check_eq "# を書いた折りたたみは、その段の見出しとして付ける。中には付けない" "details:4:no" \
         "$(section_level_of '四の折りたたみ')"
check_eq "  後ろのブロックの段は変えない。# を書かない折りたたみはふつうのブロック" "details:3:no" \
         "$(section_level_of '札だけの折りたたみ')"
check_eq "#### の後ろは 4" "p:4:no" "$(section_level_of '四の本文')"
check_eq "浅い見出しに戻れば戻る" "p:2:no" "$(section_level_of '二に戻った本文')"
check_eq "段を飛ばしても # の数どおり" "p:4:no" "$(section_level_of '飛んだ四の本文')"
check_eq "目次 [TOC] にも付ける" "section.summary:4" \
         "$(printf '%s\n' "$SL" | awk -F'\t' '$1 ~ /^section\.summary/ { print $1 ":" $2; exit }')"
check_eq "取り込み (div.embed) にも付ける。中は取り込んだページ自身の印" "div.embed:4:yes" \
         "$(section_level_of '部品の見出し')"
check_eq "脚注には付けない (ページ全体のもの)" "div.footnotes:-" \
         "$(printf '%s\n' "$SL" | awk -F'\t' '$1 == "div.footnotes" { print $1 ":" $2; exit }')"
# 見出しが 1 つも無いページには何も付けない
helper write "$S/Flat" "$(printf -- '段落だけ\n\n- 箇条書き\n')" > /dev/null
check_eq "見出しの無いページには付けない" "no" "$(contains "$(main_html "$S/Flat")" 'data-section-level')"
echo

helper cleanup > /dev/null

if [[ $fail -eq 0 ]]; then
    echo "全 ${total} 件 通過"
    exit 0
fi
echo "${fail} / ${total} 件 失敗"
exit 1
