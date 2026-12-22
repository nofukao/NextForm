#!/bin/bash
# 添付をリネームして拡張子が変わるときの知らせのテスト
#
#   ./tests/rename.sh
#
# 環境変数:
#   NF_SITE           複製元にする NextForm インスタンス (既定: /var/www/html/nextform)
#   RENAME_TEST_SITE  検証用に作るサイト (既定: /var/www/html/nf-rename-test)
#   RENAME_TEST_URL   その URL           (既定: http://localhost/nf-rename-test)
#   WIKI_ADMIN        管理者ユーザー名   (既定: admin)
#   KEEP=1            終了後に検証サイトを消さない
#
# 添付の中身と種類はリネームしても変わらない。拡張子が変わったときに、画面でそれを知らせる
# (docs/development/design-rename-extension-notice.md)。ここで固定するのは次の 3 つ。
#   1. 知らせが出る場合と、その文。リネーム自体は今までどおり行い、種類も変えないこと
#   2. 出さない場合 (書き方だけの違い、中身に合う名前に戻す、Markdown になる、添付でない)
#   3. 失敗したリネームでは出さないこと。種類の文字がタグとして働かないこと
#
# 権限を書き換えるので、必ず複製したサイトに対して実行する。
# 複製元には触らない。root で実行する必要がある。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
NF_SITE="${NF_SITE:-/var/www/html/nextform}"
SITE="${RENAME_TEST_SITE:-/var/www/html/nf-rename-test}"
URL="${RENAME_TEST_URL:-http://localhost/nf-rename-test}"
WIKI_ADMIN="${WIKI_ADMIN:-admin}"
PHP_ERROR_LOG="${PHP_ERROR_LOG:-/var/log/php-fpm/www-error.log}"
ORIGIN="$(printf '%s' "$URL" | sed -E 's;^(https?://[^/]+).*;\1;')"

fail=0
total=0

cleanup() {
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
    sudo -u "$SITE_OWNER" php "${SITE}/rename-helper.php" "${SITE}/index.php" "$WIKI_ADMIN" "$@"
}

# 画面と同じ POST でリネームし、出た知らせを 1 行に 1 つずつ「class: 文字」で出す
# $1 元の名前  $2 新しい名前
rename_page() {
    curl -sk -X POST -H "Origin: ${ORIGIN}" \
         --data-urlencode "pagename=$1" --data-urlencode "newpage=$2" \
         --data 'option=rename&action=write&rename_subpages=on' "${URL}/?$1" | python3 -I -c '
import html, re, sys
m = re.search(r"<ul class=\"messages\">(.*?)</ul>", sys.stdin.read(), re.S)
for c, t in re.findall(r"<li class=\"(\w+)\">(.*?)</li>", m.group(1) if m else "", re.S):
    print(c + ": " + (t if "--raw" in sys.argv else html.unescape(re.sub(r"<[^>]*>", "", t))))
' ${3:-}
}

# 出た知らせのまとめ。done=リネームした数|notice=「.a から .b」(無ければ空)
result_of() {
    printf 'done=%s|%s' "$(printf '%s\n' "$1" | grep -c 'にリネームしました')" \
           "$(printf '%s\n' "$1" | sed -n 's/^notice: 拡張子が \(.*\) に変わりましたが.*/\1/p')"
}

# $1 説明  $2 種類  $3 添付したときの名前  $4 元の名前  $5 新しい名前  $6 期待する「a から b」
n=0
check_rename() {
    n=$((n + 1))
    helper make "RenameTest/$n/$4" file "$2" "$3" > /dev/null
    check_eq "$1" "done=1|$6" "$(result_of "$(rename_page "RenameTest/$n/$4" "RenameTest/$n/$5")")"
}

if [[ ! -d "$NF_SITE" ]]; then
    echo "複製元がありません: $NF_SITE" >&2
    exit 1
fi

echo "複製元 = $NF_SITE"
echo "検証先 = $SITE"
echo

sudo rm -rf "$SITE"
sudo cp -a "$NF_SITE" "$SITE"
SITE_OWNER=$(sudo stat -c '%U' "${SITE}/index.php")

# 複製元に配置済みのコードではなく、リポジトリの作業ツリーを検証する
sudo rsync -a --delete "${REPO_ROOT}/NextForm/app/"      "${SITE}/app/"
sudo rsync -a --delete "${REPO_ROOT}/NextForm/resource/" "${SITE}/resource/"
sudo cp "${REPO_ROOT}/tests/rename-helper.php" "${SITE}/"
sudo chown -R "$SITE_OWNER" "${SITE}/app" "${SITE}/resource" "${SITE}/rename-helper.php"

# 置いたコードが PHP-FPM に載るのを待つ (tests/markdown.sh と同じ理由)
OPCACHE_FREQ=$(php -r 'echo (int)ini_get("opcache.revalidate_freq");' 2>/dev/null)
sleep $(( ${OPCACHE_FREQ:-2} + 1 ))

if [[ "$(curl -sk -o /dev/null -w '%{http_code}' "${URL}/")" != "200" ]]; then
    echo "検証サイトが $URL で見えません。tests/env.local の RENAME_TEST_URL を設定してください。" >&2
    exit 1
fi
log_before=$(sudo wc -l "$PHP_ERROR_LOG" 2>/dev/null | awk '{print $1}')
log_before="${log_before:-0}"
helper guest-write > /dev/null

echo "1. 知らせが出る"
helper make RenameTest/a.pdf file application/pdf a.pdf > /dev/null
M="$(rename_page RenameTest/a.pdf RenameTest/a.png)"
check_eq ".pdf → .png: リネームしたうえで、中身と種類が元のままだと知らせる" \
"notice: RenameTest/a.pdf から RenameTest/a.png にリネームしました．
notice: 拡張子が .pdf から .png に変わりましたが，ファイルの中身と種類(application/pdf)は元のままです．別の形式にするには，変換したファイルを添付し直してください．種類の記録だけが違うときは，編集画面の「Content-typeを変更」で直せます．" "$M"
check_eq "  新しい名前だけがあり、種類は変わらない" "type=なし|type=application/pdf" \
         "$(helper content-type RenameTest/a.pdf)|$(helper content-type RenameTest/a.png)"
check_rename "拡張子を無くす" application/pdf b.pdf b.pdf b ".pdf から (なし)"
check_rename "拡張子を付ける" application/octet-stream c c c.png "(なし) から .png"
check_rename "種類が Markdown の .md → .png" text/markdown d.md d.md d.png ".md から .png"
check_rename "中身が JPEG の .jpg → .png (.png の名前で添付したもの)" image/jpeg e.png e.jpg e.png ".jpg から .png"
check_rename "前後に / を付けた名前" application/pdf f.pdf f.pdf "f.png/" ".pdf から .png"
helper make RenameTest/none.pdf file "" "" > /dev/null
check_eq "種類の記録が無ければ、かっこを書かない" "1" \
         "$(rename_page RenameTest/none.pdf RenameTest/none.png | grep -c 'ファイルの中身と種類は元のままです')"
echo

echo "2. 知らせない"
check_rename "大文字小文字だけの違い" image/jpeg a.JPG a.JPG a.jpg ""
check_rename ".jpg → .jpeg" image/jpeg a.jpg a.jpg a.jpeg ""
check_rename ".htm → .html" text/html a.htm a.htm a.html ""
check_rename "添付したときの拡張子に戻す" application/octet-stream a.docx a.png a.docx ""
check_rename "種類に合う拡張子にする (中身が JPEG の .png → .jpg)" image/jpeg a.png a.png a.jpg ""
check_rename "種類に合う拡張子にする (; や x- が付いた種類)" "image/x-png; a=b" a a a.png ""
check_rename ".txt → .md" text/plain a.txt a.txt a.md ""
check_rename "同じ拡張子で名前だけ" application/pdf a.pdf a.pdf b.pdf ""
check_rename "フォルダーだけ" application/pdf a.pdf a.pdf sub/a.pdf ""
check_rename "数字だけの「拡張子」" application/octet-stream v1.2 v1.2 v1.3 ""
for type in wiki markdown; do
    helper make "RenameTest/$type/v.pdf" $type > /dev/null
    check_eq "種別 $type のページ" "done=1|" "$(result_of "$(rename_page "RenameTest/$type/v.pdf" "RenameTest/$type/v.png")")"
done
helper make RenameTest/Parent.a wiki > /dev/null
helper make RenameTest/Parent.a/x.pdf file application/pdf x.pdf > /dev/null
check_eq "添付を持つ親のリネーム (添付も付いていく)" "done=2|" \
         "$(result_of "$(rename_page RenameTest/Parent.a RenameTest/Parent.b)")"
echo

echo "3. 失敗とエスケープ"
helper make RenameTest/g.pdf file application/pdf g.pdf > /dev/null
helper make RenameTest/g.png file image/png g.png > /dev/null
M="$(rename_page RenameTest/g.pdf RenameTest/g.png)"
check_eq "行き先が既にあるときは、中止して知らせない" "done=0||1" "$(result_of "$M")|$(printf '%s\n' "$M" | grep -c '中止しました')"
helper make RenameTest/h.pdf file '<b>x</b>/y' h.pdf > /dev/null
check_eq "種類の < は文字のまま出る" "1" \
         "$(rename_page RenameTest/h.pdf RenameTest/h.png --raw | grep -c '種類(&lt;b&gt;x&lt;/b&gt;/y)')"
echo

echo "4. PHP の警告"
log_after=$(sudo wc -l "$PHP_ERROR_LOG" 2>/dev/null | awk '{print $1}')
check_eq "PHP-FPM のログに新しい警告が出ない" "" \
         "$(sudo tail -n +"$((log_before + 1))" "$PHP_ERROR_LOG" 2>/dev/null | grep -v '^$' | head -5)"
echo

if [[ $fail -eq 0 ]]; then
    echo "全 ${total} 件 通過"
    exit 0
else
    echo "${fail} / ${total} 件 失敗"
    exit 1
fi
