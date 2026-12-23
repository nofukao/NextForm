#!/bin/bash
# インストーラの画面を最後までたどるテスト
#
#   ./tests/install.sh
#
# 作業ツリーの写しを一時フォルダーに作り、PHP の組み込みサーバーで開く。サイトは作らず、sudo も要らない。
#
#   1. 言語からゲストの権限まで、画面をたどって終わること (tests/install/drive.py)
#   2. 終わった直後に、クッキーの無い人にもサイトの画面が返ること。OPcache が古い index.php (インストーラ) を
#      使い続けると「クッキーを有効にして…」が返る (docs/development/design-fixes-0271.md §1)。
#      ファイルの更新を確かめない設定 (opcache.validate_timestamps=0) で開くので、消し忘れるとずっと返る
#   3. OPcache の関数が使えない設定でも、警告を画面に出さずに終わること
#
# PHP の OPcache が無ければ、2 は確かめられないので失敗にする。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
PHP_PID=""
fail=0
total=0

stop_server() {
    [[ -n "$PHP_PID" ]] || return 0
    kill "$PHP_PID" 2>/dev/null
    wait "$PHP_PID" 2>/dev/null
    PHP_PID=""
}
trap 'stop_server; rm -rf "$WORK"' EXIT

check_eq() {
    total=$((total + 1))
    if [[ "$2" == "$3" ]]; then
        printf '  ok    %s\n' "$1"
    else
        printf '  FAIL  %s\n        期待: %s\n        実測: %s\n' "$1" "$2" "$3"
        fail=$((fail + 1))
    fi
}

# storage/ と app/ を外から見えなくする (Apache では .htaccess の役目)
cat > "$WORK/router.php" <<'PHP'
<?php
if(preg_match('_^/(storage|app)(/|$)_', parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH))) {
    http_response_code(403);
    exit;
}
if(isset($_GET['opcache-status'])) {
    $status = function_exists('opcache_get_status') ? @opcache_get_status(false) : false;
    echo empty($status['opcache_enabled']) ? 'off' : 'on';
    exit;
}
/* 静的なファイルはサーバーに任せる。ほかは index.php */
if($_SERVER['SCRIPT_NAME'] !== '/index.php')
    return false;
require('index.php');
PHP

# $1 名前  $2.. PHP の設定。写しを作って開き、URL を $URL に入れる
start_site() {
    local name="$1" port
    shift
    SITE="$WORK/$name"
    mkdir "$SITE"
    : > "$WORK/$name.log"
    rsync -a --exclude '/storage/' --exclude '/theme/' --exclude '/install-info.dat' "${REPO_ROOT}/NextForm/" "$SITE/"
    port="$(python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
    URL="http://127.0.0.1:${port}"
    (cd "$SITE" && exec php -d display_errors=0 -d log_errors=1 -d "error_log=$WORK/$name.log" \
        -d opcache.enable=1 -d opcache.enable_cli=1 -d opcache.validate_timestamps=0 \
        -d opcache.file_update_protection=0 "$@" \
        -S "127.0.0.1:${port}" -t "$SITE" "$WORK/router.php") > "$WORK/$name.out" 2>&1 &
    PHP_PID=$!
    for _ in $(seq 1 50); do
        curl -s -o /dev/null "$URL/?opcache-status" && break
        sleep 0.1
    done
}

# クッキーを持たずに開いたときの画面の種類
screen() {
    local html
    html="$(curl -s "$URL/$1")"
    case "$html" in
        *'クッキーを有効にして'*) echo installer ;;
        *'theme/basic/style/main.css'*) echo site ;;
        *) echo "知らない画面 (${#html} 字)" ;;
    esac
}
warnings() { grep -cE 'PHP (Warning|Notice|Deprecated|Fatal)' "$WORK/$1.log"; }

echo "1. 画面を最後までたどる (OPcache が、ファイルの更新を確かめない設定)"
start_site plain
check_eq "OPcache が動いている" "on" "$(curl -s "$URL/?opcache-status")"
steps="$(python3 -I "${REPO_ROOT}/tests/install/drive.py" "$URL/" kanri "$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')" 2>&1)"
check_eq "言語からゲストの権限まで通って終わる" \
         "language resource storage admin-user password email guest done" "$(echo $steps)"
echo

echo "2. 終わった直後の画面"
# (組み込みサーバーは ? の無い URL で QUERY_STRING を渡さず、main.inc が警告を出すので、?Top と書く)
check_eq "トップページがサイトの画面になる (インストーラではない)" "site" "$(screen '?Top')"
check_eq "ほかのページも" "site" "$(screen '?option=allpage')"
check_eq "index.php の読み込む先が boot.inc に変わっている" "1" "$(grep -c "require_once('app/boot.inc')" "$SITE/index.php")"
check_eq "PHP の警告が無い" "0" "$(warnings plain)"
stop_server
echo

echo "3. OPcache の関数を禁じたサーバー"
start_site restricted -d opcache.restrict_api=/nonexistent
steps="$(python3 -I "${REPO_ROOT}/tests/install/drive.py" "$URL/" kanri test-password 2>&1)"
check_eq "最後まで通る" "done" "$(tail -1 <<< "$steps")"
check_eq "PHP の警告が無い" "0" "$(warnings restricted)"
stop_server
echo

echo "=========================================================="
if [[ $fail -eq 0 ]]; then
    echo "${total}/${total} 件すべて通りました。"
else
    echo "${total} 件中 ${fail} 件失敗しました。"
    exit 1
fi
