#!/bin/bash
# 確認の道具で --user を付け忘れたとき・打ち間違えたときのテスト
#
#   ./tests/tool-user.sh
#
# 作業ツリーの写しを一時フォルダーに作り、コマンドだけで見る。サイトは作らず、sudo も要らない。
#
# ゲストが読めないページのあるサイトで、管理者を差し込む 6 本の道具が
#
#   1. --user が無い・権限の足りない人: 理由を標準エラーに出し、終了コード 2 (使い方の誤り)。
#      標準出力には何も出さない (直す前は、ログインの画面の HTML を出して終了コード 1 で、
#      「直すものがある」と見分けられなかった)
#   2. 一覧に無い名前: そう書いて、終了コード 2
#   3. 管理者: 今までどおり動く
#   4. ゲストが全ページを読めるサイトでは、--user が無くても動く
#
# ことを固定する。設計は docs/development/design-fixes-0271.md §2。
# markdown_link_check と markdown_change_check の出力に、本文の制御文字が混ざらないことも見る。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fail=0
total=0

check_eq() {
    total=$((total + 1))
    if [[ "$2" == "$3" ]]; then
        printf '  ok    %s\n' "$1"
    else
        printf '  FAIL  %s\n        期待: %s\n        実測: %s\n' "$1" "$2" "$3"
        fail=$((fail + 1))
    fi
}

SITE="$WORK/site"
mkdir "$SITE"
rsync -a --exclude '/storage/' --exclude '/theme/' --exclude '/install-info.dat' "${REPO_ROOT}/NextForm/" "$SITE/"
mkdir -p "$SITE/storage/setup"
sed -i 's/install\.inc/boot.inc/' "$SITE/index.php"

# ゲストの権限を $1 にする。kanri は管理者、dareka は Secret/ を読めない人
cat > "$WORK/permission.php" <<'PHP'
<?php
require_once($argv[1] . '/app/tool/common');
eval_index_php($argv[1] . '/index.php');
define('APP_DIR_PATH', getcwd() . '/app');
require_once(APP_DIR_PATH . '/main.inc');
$AUTH_PERMISSIONS = array(AUTH_GUEST_USERNAME => $argv[2], 'kanri' => 'admin', 'dareka' => 'keepout');
exit(auth_save_permissions() ? 0 : 1);
PHP
# 添付した .md。画面からの保存では落ちる制御文字が、添付では残る
cat > "$WORK/attach.php" <<'PHP'
<?php
require_once($argv[1] . '/app/tool/common');
eval_index_php($argv[1] . '/index.php');
define('APP_DIR_PATH', getcwd() . '/app');
require_once(APP_DIR_PATH . '/main.inc');
$GLOBALS['AUTH_GET_USER_CACHE'] = array('name' => 'kanri', 'method' => 'digest');
head_tags_init();
$page = page_create($argv[2]);
$page['meta']['type'] = 'file';
$page['meta']['Content-type'] = 'text/markdown';
$contents = stream_get_contents(STDIN);
$ticket = '';
echo page_write($page, $contents, $ticket) ? 'true' : 'false';
PHP
permission() { php "$WORK/permission.php" "$SITE" "$1"; }

write() {
    printf '%s' "$3" | php "$SITE/app/tool/page" "$SITE/index.php" write "$1" --user kanri --type "$2" |
        jq -r .written
}

# $1 道具 (と、その引数)。$2.. --user など。終了コードを $rc、出力を $WORK/out と $WORK/err に入れる
run() {
    local tool="$1"
    shift
    local -a args=()
    case "$tool" in
        search_index_check) args=(--deep) ;;
        repair) tool=search_index_check; args=(--repair ToolUser/Wiki) ;;
        wiki_to_markdown) args=(ToolUser/Wiki) ;;
    esac
    php "$SITE/app/tool/$tool" "$SITE/index.php" "${args[@]}" "$@" > "$WORK/out" 2> "$WORK/err"
    rc=$?
}
has() { grep -q -- "$2" "$1" && echo yes || echo no; }
# 終了コード、標準出力の大きさ、標準エラーの行数
result() { echo "$rc|$(stat -c %s "$WORK/out")|$(wc -l < "$WORK/err")"; }

permission keepout || { echo "権限を設定できませんでした。" >&2; exit 1; }
esc=$'\033'
rlo=$'\u202e'
made="$(write ToolUser/Wiki wiki $'*見出し\n[[ToolUser/Md]]\n') $(write ToolUser/Md markdown $'本文\n') $(write Other markdown $'本文\n')"
made="$made $(printf '%s\n\n' "![説明${rlo}文](/Other \"題${esc}[31m名\")" "[説${esc}[31m明](Other)" |
    php "$WORK/attach.php" "$SITE" Change/memo.md)"
made="$made $(write Change/Other markdown $'子の本文\n')"
made="$made $(write ToolUser/Md/Link markdown $'[説明](Other)\n')"
check_eq "ページを作った" "true true true true true true" "$made"
echo

TOOLS="markdown_link_check markdown_change_check markdown_wikilink_check search_index_check repair wiki_syntax_survey wiki_to_markdown"

echo "1. --user が無い"
for tool in $TOOLS; do
    run $tool
    check_eq "$tool: 終了コード 2、理由だけを標準エラーに出す" "2|0|2|yes|no" \
             "$(result)|$(has "$WORK/err" '--user')|$(has "$WORK/err" '<html')"
done
run markdown_link_check --user dareka
check_eq "権限の足りない人: その人では読めないと書く" "2|0|2|yes" "$(result)|$(has "$WORK/err" 'dareka')"
echo

echo "2. 一覧に無い名前"
for tool in $TOOLS; do
    run $tool --user kanrii
    check_eq "$tool: 終了コード 2、その利用者はいないと書く" "2|0|2|yes" \
             "$(result)|$(has "$WORK/err" 'その利用者はいません: kanrii')"
done
echo

echo "3. 管理者"
expected() { case "$1" in markdown_change_check|markdown_link_check) echo 1 ;; *) echo 0 ;; esac; }
for tool in $TOOLS; do
    run $tool --user kanri
    check_eq "$tool: 今までどおり動く" "$(expected $tool)|yes|0" \
             "$rc|$([[ -s "$WORK/out" ]] && echo yes || echo no)|$(wc -l < "$WORK/err")"
done
run markdown_change_check --user kanri
check_eq "見え方が変わるところを出す" "yes" "$(has "$WORK/out" 'Change/memo.md: !')"
check_eq "本文の制御文字と、表示の向きを変える文字を外す" "no no" \
         "$(has "$WORK/out" "$esc") $(has "$WORK/out" "$rlo")"
# 行き先は % で書けるので、画面からの保存でも仕込める
write Change/Link markdown $'[b](/none%1B%5B31m)\n' > /dev/null
run markdown_link_check --user kanri
check_eq "リンクの検査の出力も" "yes no" "$(has "$WORK/out" 'Change/Link: ') $(has "$WORK/out" "$esc")"
echo

echo "4. ゲストが全ページを読めるサイト"
permission read
for tool in $TOOLS; do
    run $tool
    check_eq "$tool: --user が無くても動く" "$(expected $tool)|yes|0" \
             "$rc|$([[ -s "$WORK/out" ]] && echo yes || echo no)|$(wc -l < "$WORK/err")"
done
echo

echo "=========================================================="
if [[ $fail -eq 0 ]]; then
    echo "${total}/${total} 件すべて通りました。"
else
    echo "${total} 件中 ${fail} 件失敗しました。"
    exit 1
fi
