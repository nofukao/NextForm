#!/bin/bash
# アップグレード検証テスト
#
#   ./tests/upgrade.sh
#
# 環境変数:
#   SRC_SITE    複製元となる既存 toratorawiki (既定: /var/www/html/tora2)
#   TEST_SITE   検証用に作るサイト     (既定: /var/www/html/nf-upgrade-test)
#   TEST_URL    その URL               (既定: http://localhost/nf-upgrade-test)
#   KEEP=1      終了後に検証サイトを消さない (中身を見たいとき)
#
# 実在の 2015 年代インスタンス (tora2) を複製し、app/tool/upgrade を実際に
# 走らせて、
#
#   - 利用者のデータ (index.php / install-info.dat / storage/) が変わらないこと
#   - 利用者が app/ に置いたもの (プラグイン・独自テーマ) が残ること
#   - 静的 CSS が再生成されること   ← 忘れると CSS 修正が反映されない
#   - アップグレード後も HTTP 200 で PHP 警告ゼロで動くこと
#   - --dry-run が本当に何も書き換えないこと
#
# を確認する。複製元 (tora2) には一切触らない。
#
# root で実行する必要がある (apache 所有のサイトを複製・書き換えるため)。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# 向け先は tests/env.local に書く (Git には入らない)。
# 無い場合は下の既定値を使う。tests/env.local.example を参照。
[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
SRC_SITE="${SRC_SITE:-/var/www/html/tora2}"
TEST_SITE="${TEST_SITE:-/var/www/html/nf-upgrade-test}"
TEST_URL="${TEST_URL:-http://localhost/nf-upgrade-test}"
PHP_ERROR_LOG="${PHP_ERROR_LOG:-/var/log/php-fpm/www-error.log}"

# 手順書 (方法 B) の検証に使う 2 つめのサイト
SITE_B="${TEST_SITE}-manual"
URL_B="${TEST_URL}-manual"

# 工程 3 (テーマ再生成) をわざと失敗させる 3 つめのサイト
SITE_C="${TEST_SITE}-themefail"

DIST="$(mktemp -d)"
fail=0
total=0

cleanup() {
    rm -rf "$DIST"
    if [[ "${KEEP:-0}" != "1" ]]; then
        sudo rm -rf "$TEST_SITE" "${TEST_SITE}".backup-* "${TEST_SITE}".fullbackup \
                    "$SITE_B" "${SITE_B}".backup-* \
                    "$SITE_C" "${SITE_C}".backup-* 2>/dev/null
    else
        echo
        echo "KEEP=1 のため検証サイトを残しました: $TEST_SITE  $SITE_B  $SITE_C"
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

# $1 説明  $2 コマンド (成功すれば ok)
check_cmd() {
    total=$((total + 1))
    if eval "$2" > /dev/null 2>&1; then
        printf '  ok    %s\n' "$1"
    else
        printf '  FAIL  %s\n' "$1"
        fail=$((fail + 1))
    fi
}

# サイト全体の指紋。中身 + 所有者 + パーミッション + リンク先。
# シンボリックリンクも見る (-type f だけだと落ちる)。
fingerprint() {
    sudo find "$1" \( -type f -o -type l \) \
         -printf '%P %y %s %m %u:%g %l\n' 2>/dev/null | sort
}

if [[ ! -d "$SRC_SITE" ]]; then
    echo "複製元がありません: $SRC_SITE" >&2
    exit 1
fi

echo "複製元   = $SRC_SITE"
echo "検証先   = $TEST_SITE"
echo

# --- 配布物を作る -----------------------------------------------------------
# tar.gz を展開した状態を作業ツリーから再現する。生成物 (storage/ theme/
# install-info.dat) は配布物に入らないので除外する。
echo "[1] 配布物を用意"
rsync -a \
    --exclude '/storage/' \
    --exclude '/theme/' \
    --exclude '/install-info.dat' \
    "${REPO_ROOT}/NextForm/" "${DIST}/NextForm/"
if [[ ! -x "${DIST}/NextForm/app/tool/upgrade" && ! -f "${DIST}/NextForm/app/tool/upgrade" ]]; then
    echo "  app/tool/upgrade がありません" >&2
    exit 1
fi
echo "  ok"
echo

# --- 検証サイトを作る -------------------------------------------------------
echo "[2] 既存サイトを複製し、利用者の持ち物を植え込む"
sudo rm -rf "$TEST_SITE" "${TEST_SITE}".backup-*
sudo cp -a "$SRC_SITE" "$TEST_SITE"

# 利用者が app/ の中に置いたもの。アップグレードで消えてはいけない。
sudo tee "${TEST_SITE}/app/plugin/zz_upgrade_test.inc" > /dev/null <<'EOF'
<?php
// アップグレード検証用。消えてはいけない。
?>
EOF
sudo mkdir -p "${TEST_SITE}/app/theme/upgradetest"
sudo tee "${TEST_SITE}/app/theme/upgradetest/html.php" > /dev/null <<'EOF'
<?php /* アップグレード検証用の独自テーマ。消えてはいけない。 */ ?>
EOF
sudo tee "${TEST_SITE}/app/upgrade_test_note.txt" > /dev/null <<'EOF'
利用者が app/ 直下に置いた覚えのないファイル。消えてはいけない。
EOF

# 焼き付け済みのマニュアル。0.7.0 で組み込みになったので表示には使われない。
# NextFormManual 以下は自動で片付ける。ToraToraWikiManual 以下は
# MANUAL_PAGENAME の外で普通のページなので、消さずに残す。
# ディレクトリ名は bin2hex(ページ名)。
#
# meta の行は bin2hex(名前)=bin2hex(値) で保存される (storage_page_encode_meta)。
# 生の 'type=wiki' を書くと ascii_decode() の pack('H*') が警告を出す。
# 74797065=type 77696b69=wiki 6c6f636b=lock 6c6f636b5f75736572=lock_user
# 61646d696e=admin 31=1
#
# 片付ける相手は「生成されたときの印 (lock と lock_user=admin) が
# 残っているもの」だけ。
sudo mkdir -p "${TEST_SITE}/storage/page/4e657874466f726d4d616e75616c"
sudo tee "${TEST_SITE}/storage/page/4e657874466f726d4d616e75616c/head" > /dev/null <<'EOF'
74797065=77696b69
6c6f636b=31
6c6f636b5f75736572=61646d696e

焼き付け済みのマニュアル。アップグレードで片付く。
EOF
sudo mkdir -p "${TEST_SITE}/storage/page/546f7261546f726157696b694d616e75616c"
sudo tee "${TEST_SITE}/storage/page/546f7261546f726157696b694d616e75616c/head" > /dev/null <<'EOF'
74797065=77696b69

上流の名前のマニュアル。アップグレードで消えてはいけない。
EOF

# シンボリックリンク。移行してきたサイトには実際に紛れている。
# copy() はリンク先を読むため、リンク切れがあるとバックアップがそこで止まる
# (2026-08-09 に業務 wiki の移行で発生)。リンクは辿らず複製すること。
sudo ln -s '../this-does-not-exist/' "${TEST_SITE}/broken-link"
sudo ln -s 'app'                     "${TEST_SITE}/link-to-dir"
sudo ln -s 'index.php'               "${TEST_SITE}/link-to-file"
# 既定のバックアップはサイト直下を含まないので、app/ の中にも 1 本置く
sudo ln -s '../this-does-not-exist/' "${TEST_SITE}/app/broken-link-in-app"
sudo chown -Rh --reference="${TEST_SITE}/index.php" "${TEST_SITE}"
echo "  ok"
echo

BEFORE_INDEX=$(sudo md5sum "${TEST_SITE}/index.php" | cut -d' ' -f1)
BEFORE_INFO=$(sudo md5sum "${TEST_SITE}/install-info.dat" | cut -d' ' -f1)
# ここで見たいのは「利用者のものに触っていないこと」。0.7.0 から 2 つだけ
# 意図して動くので、指紋から除く。
#
#   storage/page/<NextFormManual> … 焼き付け済みのマニュアルの片付け。
#                                   専用の検査を上に置いてある
#   storage/cache/                … マニュアルのキャッシュと検索索引。
#                                   捨てても作り直される派生物
#
# storage/page/ の他のページと storage/setup/ storage/tone/ は今までどおり
# 1 バイトも変わってはいけない。
storage_fingerprint() {
    sudo find "${TEST_SITE}/storage" -type f -exec md5sum {} + \
        | sed "s|${TEST_SITE}/||" \
        | grep -v 'storage/page/4e657874466f726d4d616e75616c' \
        | grep -v 'storage/cache/' \
        | sort | md5sum
}
BEFORE_STORAGE=$(storage_fingerprint)
BEFORE_ALL=$(fingerprint "$TEST_SITE")
SITE_OWNER=$(sudo stat -c '%U:%G' "${TEST_SITE}/index.php")

# --- dry-run は何も変えない -------------------------------------------------
echo "[3] --dry-run"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --dry-run > "${DIST}/dryrun.log" 2>&1
rc=$?
sed 's/^/  | /' "${DIST}/dryrun.log"
check_eq "--dry-run が正常終了する" "0" "$rc"
check_eq "--dry-run でサイトが1バイトも変わらない" "$BEFORE_ALL" "$(fingerprint "$TEST_SITE")"
check_cmd "--dry-run でバックアップを作らない" "! ls -d ${TEST_SITE}.backup-* 2>/dev/null | grep -q ."
# 工程 3 は組み込みのマニュアルを読むので、storage/cache/ (マニュアルのキャッシュと
# 検索の索引のマニュアルの分) は作り直す ([5] の指紋もそこを除いている)。
# 「storage/ には触らない」とだけ言うと実際とずれるので、案内と手順書の表が
# 同じく「キャッシュを除く」と言っていることを見る (手順書と 1 対 1)。
check_cmd "--dry-run の「触らないもの」は storage/ のキャッシュを除くと言う" \
          "grep -q '触らないもの: .*storage/ (キャッシュを除く)' '${DIST}/dryrun.log'"
check_cmd "  手順書の「触らない」の行も同じことを言う" \
          "grep -q '^| \*\*触らない\*\* |.*\`storage/\` (キャッシュを除く)' '${REPO_ROOT}/docs/upgrade-guide.md'"
echo

# --- 本番実行 ---------------------------------------------------------------
echo "[4] アップグレード実行"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --yes > "${DIST}/upgrade.log" 2>&1
rc=$?
sed 's/^/  | /' "${DIST}/upgrade.log"
check_eq "正常終了する" "0" "$rc"
echo

# --- 利用者のデータが無傷であること -----------------------------------------
echo "[5] 利用者のデータ"
check_eq "index.php が変わらない (認証設定が消えない)" \
         "$BEFORE_INDEX" "$(sudo md5sum "${TEST_SITE}/index.php" | cut -d' ' -f1)"
check_eq "install-info.dat が変わらない" \
         "$BEFORE_INFO" "$(sudo md5sum "${TEST_SITE}/install-info.dat" | cut -d' ' -f1)"
check_cmd "焼き付け済みの NextFormManual を片付ける" \
          "! sudo test -f '${TEST_SITE}/storage/page/4e657874466f726d4d616e75616c/head'"
check_cmd "  版は残る (「削除されたページ」から戻せる)" \
          "sudo test -d '${TEST_SITE}/storage/page/4e657874466f726d4d616e75616c'"
check_cmd "ToraToraWikiManual には触らない" \
          "sudo test -f '${TEST_SITE}/storage/page/546f7261546f726157696b694d616e75616c/head'"
check_eq "storage/ が変わらない (片付けとキャッシュを除く)" \
         "$BEFORE_STORAGE" "$(storage_fingerprint)"
check_eq "サイト側のシンボリックリンクが変わらない" \
         "$(echo "$BEFORE_ALL" | grep ' l ')" \
         "$(fingerprint "$TEST_SITE" | grep ' l ')"
echo

# --- 利用者が app/ に置いたものが残ること -----------------------------------
echo "[6] 利用者が app/ に置いたもの"
check_cmd "プラグイン app/plugin/zz_upgrade_test.inc が残る" \
          "sudo test -f '${TEST_SITE}/app/plugin/zz_upgrade_test.inc'"
check_cmd "独自テーマ app/theme/upgradetest/ が残る" \
          "sudo test -f '${TEST_SITE}/app/theme/upgradetest/html.php'"
check_cmd "見覚えのないファイル app/upgrade_test_note.txt が残る" \
          "sudo test -f '${TEST_SITE}/app/upgrade_test_note.txt'"
# docs/upgrade-guide.md の「古いマニュアルのページを片付ける」と 1 対 1。
# この案内は書き換えを終えた後に出るので、--dry-run のログには載らない。
check_cmd "マニュアルが組み込みになったと知らせる" \
          "grep -q 'マニュアルが組み込みになりました' '${DIST}/upgrade.log'"
check_cmd "  片付けた件数を出す" \
          "grep -q '焼き付けてあった 1 件は削除しました' '${DIST}/upgrade.log'"
# 「削除されたページ」に戻すボタンは無い。手順書と同じく、履歴に残ると言う
check_cmd "  消す直前の内容は履歴に残ると言い、戻せるとは言わない" \
          "grep -q '削除の直前の内容は履歴に残ります' '${DIST}/upgrade.log' && ! grep -q 'から戻せます' '${DIST}/upgrade.log'"
check_cmd "  ToraToraWikiManual は残すと言う" \
          "grep -q 'ToraToraWikiManual 以下 1 件は普通のページとして残っています' '${DIST}/upgrade.log'"
check_cmd "見覚えのないファイルが実行ログで報告される" \
          "grep -q 'upgrade_test_note.txt' '${DIST}/upgrade.log'"
# ToraToraWiki に Markdown のページは無いので、行き先の変わるリンクも無い ([17])
check_cmd "ToraToraWiki からは Markdown のリンクの案内を出さない" \
          "! grep -q 'Markdown のリンクの行き先' '${DIST}/upgrade.log'"
# ToraToraWiki の &calendar も、マスに出すものの既定が変わる (0.22.0)
check_cmd "ToraToraWiki からもカレンダーの見え方の案内を出す" \
          "grep -q 'カレンダーの見え方が変わったところを確かめてください (0.22.0)' '${DIST}/upgrade.log'"
check_cmd "  戻し方 (show=toc) を出す" \
          "grep -q 'show=toc を書き足します' '${DIST}/upgrade.log'"
check_cmd "  保存し直すとタイトルが出ることを出す" \
          "grep -q '1 度保存し直すとタイトルが出ます' '${DIST}/upgrade.log'"
check_cmd "  手順書にも同じ節がある" \
          "grep -q '^### カレンダーの見え方が変わったところを確かめる ★0.22.0★$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# 狭い画面では表の代わりに縦の一覧になる (0.26.0)
check_cmd "狭い画面のカレンダーの案内を出す" \
          "grep -q '狭い画面のカレンダーを確かめてください (0.26.0)' '${DIST}/upgrade.log'"
check_cmd "  手順書にも同じ節がある" \
          "grep -q '^### 狭い画面のカレンダーを確かめる ★0.26.0★$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# 日付のページの前後の日へのリンク (0.27.0)
check_cmd "日付のページの前後のリンクの案内を出す" \
          "grep -q '日付のページの前後の日へのリンクを確かめてください (0.27.0)' '${DIST}/upgrade.log'"
check_cmd "  手順書にも同じ節がある" \
          "grep -q '^### 日付のページの前後の日へのリンクを確かめる ★0.27.0★$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# Wiki 記法の [[#見出し]] がそのページの見出しを指す (0.27.0)
check_cmd "Wiki 記法の [[#見出し]] の案内を出す" \
          "grep -q 'Wiki 記法の \[\[#見出し\]\] の行き先を確かめてください (0.27.0)' '${DIST}/upgrade.log'"
check_cmd "  手順書にも同じ節がある" \
          "grep -q '^### Wiki 記法の \`\[\[#見出し\]\]\` の行き先を確かめる ★0.27.0★$' '${REPO_ROOT}/docs/upgrade-guide.md'"
echo

# --- 新しいコードが入ったこと -----------------------------------------------
echo "[7] 新しいコード"
check_cmd "app/version.inc に NEXTFORM_VERSION がある" \
          "sudo grep -q \"NEXTFORM_VERSION\" '${TEST_SITE}/app/version.inc'"
# Markdown ページは app/vendor/ の同梱ライブラリで描画する。
# アップグレードの対象ディレクトリ (UPGRADE_TARGET_DIRS) から app が外れたり、
# 除外規則が増えたりすると、コードだけ新しくなって Markdown ページが
# 500 になる。届いていることを名指しで確かめる。
check_cmd "同梱ライブラリ app/vendor/ が届く" \
          "sudo test -f ${TEST_SITE}/app/vendor/autoload.php && \
           sudo test -f ${TEST_SITE}/app/vendor/league/commonmark/src/MarkdownConverter.php"
check_cmd "同梱ライブラリのライセンス表記も届く" \
          "sudo test -f ${TEST_SITE}/app/vendor/league/commonmark/LICENSE"
check_cmd "app/tool/upgrade 自体も配置される (次回のアップグレード用)" \
          "sudo test -f '${TEST_SITE}/app/tool/upgrade'"
check_cmd "PHP 8 で消えた関数が残っていない (get_magic_quotes_gpc)" \
          "! sudo grep -rq 'get_magic_quotes_gpc' '${TEST_SITE}/app/'"
echo

# --- 静的 CSS が再生成されたこと --------------------------------------------
# ここが最大の落とし穴。app/theme/ はソースで、theme/ が生成物。
echo "[8] 静的 CSS の再生成"
check_cmd "theme/basic/style/main.css がある" \
          "sudo test -f '${TEST_SITE}/theme/basic/style/main.css'"
check_cmd "&pre の折り返し (white-space: pre-wrap) が反映されている" \
          "sudo grep -q 'pre-wrap' '${TEST_SITE}/theme/basic/style/main.css'"
check_cmd "サイドバー無効化ルールが出ていない" \
          "! sudo grep -qE 'article\.main[^}]*width: *100%' '${TEST_SITE}/theme/basic/style/main.css'"
check_cmd "theme/.htaccess が消えていない" \
          "sudo test -f '${TEST_SITE}/theme/.htaccess'"
echo

# --- 所有者 -----------------------------------------------------------------
echo "[9] 所有者"
BAD_OWNER=$(sudo find "${TEST_SITE}/app" "${TEST_SITE}/theme" \
                 \! -user "${SITE_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq "app/ theme/ が元の所有者 (${SITE_OWNER}) のまま" "" "$BAD_OWNER"
# 工程 3 はマニュアルのキャッシュと検索の索引のマニュアルの分を storage/cache/ に
# 作り直す。root で走らせると、そこに root の持ち物が残っていた (0.7.0 から)
BAD_STORAGE=$(sudo find "${TEST_SITE}/storage" \! -user "${SITE_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq "storage/ にも元の所有者 (${SITE_OWNER}) 以外の持ち物が無い" "" "$BAD_STORAGE"
echo

# --- バックアップ -----------------------------------------------------------
echo "[10] バックアップ"
BACKUP=$(sudo ls -d "${TEST_SITE}".backup-* 2>/dev/null | head -1)
check_cmd "バックアップが作られた" "test -n '$BACKUP'"
if [[ -n "$BACKUP" ]]; then
    check_cmd "バックアップにアップグレード前の app/version.inc がある" \
              "sudo test -f '${BACKUP}/app/version.inc' && ! sudo grep -q NEXTFORM_VERSION '${BACKUP}/app/version.inc'"
    # 既定では書き換える範囲 + 設定ファイルだけ。storage/ は触らないので入れない。
    # 業務 wiki の実測で storage/ 7.4 GB に対し書き換える範囲は 2 MB だった。
    check_cmd "既定では storage/ をコピーしない" \
              "! sudo test -e '${BACKUP}/storage'"
    check_cmd "書き換える app/ resource/ が控えてある" \
              "sudo test -d '${BACKUP}/app' && sudo test -d '${BACKUP}/resource'"
    check_cmd "再生成される theme/ が控えてある" \
              "sudo test -d '${BACKUP}/theme'"
    check_cmd "触らないが失うと痛い index.php / install-info.dat も控えてある" \
              "sudo test -f '${BACKUP}/index.php' && sudo test -f '${BACKUP}/install-info.dat'"
    # シンボリックリンクは辿らずリンクのまま複製する (cp -a と同じ)。
    # 辿ると (1) リンク切れで copy() が失敗してバックアップ全体が止まり、
    # (2) 外を指すリンクだと外にある実体まで抱え込む。
    check_eq  "app/ の中の壊れたリンクがリンクのまま複製される" \
              "../this-does-not-exist/" \
              "$(sudo readlink "${BACKUP}/app/broken-link-in-app" 2>/dev/null)"
    check_cmd "app/ の中の壊れたリンクがサイト側にも残る" \
              "sudo test -L '${TEST_SITE}/app/broken-link-in-app'"
fi

# --full-backup ならサイト全体。すでに更新済みなので --force で走らせる。
FULL="${TEST_SITE}.fullbackup"
sudo rm -rf "$FULL"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" \
     --yes --force --full-backup --backup-dir "$FULL" > "${DIST}/full.log" 2>&1
check_eq  "--full-backup が正常終了する" "0" "$?"
check_cmd "--full-backup なら storage/ も入る" "sudo test -d '${FULL}/storage/page'"
check_eq  "--full-backup でも壊れたリンクで止まらない" \
          "../this-does-not-exist/" "$(sudo readlink "${FULL}/broken-link" 2>/dev/null)"
check_eq  "ディレクトリへのリンクが実体コピーになっていない" \
          "l app" "$(sudo find "${FULL}" -maxdepth 1 -name link-to-dir -printf '%y %l' 2>/dev/null)"
check_eq  "ファイルへのリンクがリンクのまま複製される" \
          "index.php" "$(sudo readlink "${FULL}/link-to-file" 2>/dev/null)"
sudo rm -rf "$FULL"
echo

# --- 実際に動くこと ---------------------------------------------------------
echo "[11] 動作確認 ($TEST_URL)"
log_before=$(sudo cat "$PHP_ERROR_LOG" | wc -l)
code=$(curl -sk -o "${DIST}/top.html" -w '%{http_code}' "${TEST_URL}/")
check_eq "トップページが HTTP 200" "200" "$code"
code=$(curl -sk -o /dev/null -w '%{http_code}' "${TEST_URL}/theme/basic/style/main.css")
check_eq "静的 CSS が HTTP 200 で配信される" "200" "$code"
code=$(curl -sk -o /dev/null -w '%{http_code}' "${TEST_URL}/?option=admin_info")
check_eq "システム情報はログインを求める (HTTP 401)" "401" "$code"
sleep 1
warnings=$(sudo tail -n "+$((log_before + 1))" "$PHP_ERROR_LOG" | grep -c . )
if [[ "$warnings" != "0" ]]; then
    echo "  --- PHP エラーログ ---"
    sudo tail -n "+$((log_before + 1))" "$PHP_ERROR_LOG" | sed 's/^/  | /' | head -20
fi
check_eq "PHP の警告が出ない" "0" "$warnings"
echo

# --- 二重適用の防止 ---------------------------------------------------------
echo "[12] 二重適用"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --yes > "${DIST}/again.log" 2>&1
rc=$?
sed 's/^/  | /' "${DIST}/again.log"
check_cmd "同じ版へのアップグレードは中止される (終了コードが 0 以外)" "test $rc -ne 0"
echo

# --- 手作業手順 (docs/upgrade-guide.md 方法 B) -------------------------------
# 手順書のコマンドをそのまま実行する。ドキュメントは放っておくと実物とずれるので、
# スクリプトと同じように検証対象にしておく。
echo "[13] 手作業手順 (docs/upgrade-guide.md 方法 B)"
sudo rm -rf "$SITE_B" "${SITE_B}".backup-*
sudo cp -a "$SRC_SITE" "$SITE_B"
sudo tee "${SITE_B}/app/plugin/zz_upgrade_test.inc" > /dev/null <<'EOF'
<?php /* 手作業検証用。消えてはいけない。 */ ?>
EOF
sudo chown -Rh --reference="${SITE_B}/index.php" "$SITE_B"
B_INDEX=$(sudo md5sum "${SITE_B}/index.php" | cut -d' ' -f1)
B_OWNER=$(sudo stat -c '%U:%G' "${SITE_B}/index.php")

{
    # 手順 1 — バックアップ (書き換える範囲と設定ファイルだけ。storage/ は含めない)
    B="${SITE_B}.backup-$(date +%Y%m%d-%H%M%S)"
    sudo mkdir "$B" || exit 1
    ( cd "$SITE_B" && sudo cp -a app resource theme license.txt index.php install-info.dat .htaccess "$B"/ ) || exit 1
    sudo test -d "$B/app" && ! sudo test -e "$B/storage" || exit 1
    # 手順 2 — 見覚えのないファイルを確認する (表示するだけ)
    ( cd "$SITE_B" && sudo LC_ALL=C diff -rq app "${DIST}/NextForm/app" | grep '^Only in app' )
    # 手順 3 — コードを置き換える
    sudo cp -a "${DIST}/NextForm/app/."      "${SITE_B}/app/"      || exit 1
    sudo cp -a "${DIST}/NextForm/resource/." "${SITE_B}/resource/" || exit 1
    sudo cp -a "${DIST}/NextForm/license.txt" "${SITE_B}/"         || exit 1
    # 手順 4 — 所有者を戻す
    ( cd "$SITE_B" && sudo chown -R "$B_OWNER" app resource license.txt ) || exit 1
    # 手順 5 — 静的なテーマを再生成する
    sudo -u "${B_OWNER%%:*}" php "${SITE_B}/app/tool/update_wiki" "${SITE_B}/index.php" || exit 1
} > "${DIST}/manual.log" 2>&1
rc=$?
sed 's/^/  | /' "${DIST}/manual.log"
check_eq "手順が最後まで通る" "0" "$rc"
check_cmd "手順 2 が利用者のプラグインを 'Only in app' として挙げる" \
          "grep -q 'zz_upgrade_test.inc' '${DIST}/manual.log'"
check_cmd "app/version.inc に NEXTFORM_VERSION がある" \
          "sudo grep -q NEXTFORM_VERSION '${SITE_B}/app/version.inc'"
check_eq "index.php が変わらない" "$B_INDEX" "$(sudo md5sum "${SITE_B}/index.php" | cut -d' ' -f1)"
check_cmd "利用者のプラグインが残る" \
          "sudo test -f '${SITE_B}/app/plugin/zz_upgrade_test.inc'"
check_cmd "手順 5 で静的 CSS が再生成される" \
          "sudo grep -q 'pre-wrap' '${SITE_B}/theme/basic/style/main.css'"
B_BAD=$(sudo find "${SITE_B}/app" "${SITE_B}/theme" \! -user "${B_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq "app/ theme/ が元の所有者 (${B_OWNER}) のまま" "" "$B_BAD"
code=$(curl -sk -o /dev/null -w '%{http_code}' "${URL_B}/")
check_eq "トップページが HTTP 200" "200" "$code"
echo

# --- PHP の版数が足りないとき -----------------------------------------------
# 2026-08-28、PHP 5.4 のサーバに 0.8.0 を当ててサイトが 500 になった。
# ツールは PHP の版数を表示するだけで検査していなかった。
#
# 古い PHP をここに用意することはできないので、逆に配布物側の下限を
# 届かない値に書き換えて、検査の経路そのものを実走する。
echo "[14] PHP の版数が足りないとき"
DIST_FUTURE="${DIST}/future"
rm -rf "$DIST_FUTURE"
mkdir -p "$DIST_FUTURE"
cp -a "${DIST}/NextForm" "${DIST_FUTURE}/NextForm"
FUTURE_VERSION_INC="${DIST_FUTURE}/NextForm/app/version.inc"
check_cmd "配布物に NEXTFORM_PHP_MIN がある" "grep -q NEXTFORM_PHP_MIN '$FUTURE_VERSION_INC'"
if grep -q NEXTFORM_PHP_MIN "$FUTURE_VERSION_INC"; then
    sed -i "s/define('NEXTFORM_PHP_MIN', *'[^']*')/define('NEXTFORM_PHP_MIN', '99.0')/" \
        "$FUTURE_VERSION_INC"
    BEFORE_PHPMIN=$(fingerprint "$TEST_SITE")
    NOBACKUP="${DIST}/backup-should-not-exist"
    sudo php "${DIST_FUTURE}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" \
         --yes --backup-dir "$NOBACKUP" > "${DIST}/phpmin.log" 2>&1
    rc=$?
    sed 's/^/  | /' "${DIST}/phpmin.log"
    check_cmd "PHP が下限に届かなければ中止する (終了コードが 0 以外)" "test $rc -ne 0"
    check_cmd "  必要な版数を出す" "grep -q '99.0' '${DIST}/phpmin.log'"
    check_cmd "  実行中の版数を出す" "grep -q '$(php -r 'echo PHP_VERSION;')' '${DIST}/phpmin.log'"
    check_eq  "  サイトを 1 バイトも変えない" "$BEFORE_PHPMIN" "$(fingerprint "$TEST_SITE")"
    check_cmd "  バックアップより前に止まる" "! sudo test -e '$NOBACKUP'"

    # --force は版数の取り違えのためのもの。PHP の下限は素通りさせない。
    # 版数を無視して進めてもサイトが壊れるだけで、やり直しも効かないため。
    sudo php "${DIST_FUTURE}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" \
         --yes --force --backup-dir "$NOBACKUP" > "${DIST}/phpmin-force.log" 2>&1
    rc=$?
    check_cmd "--force でも素通りしない" "test $rc -ne 0"
    check_eq  "  --force でもサイトを 1 バイトも変えない" \
              "$BEFORE_PHPMIN" "$(fingerprint "$TEST_SITE")"

    # --dry-run は書き換えないので通してよい、とはしない。
    # 「その配布物はこのサーバでは動かない」ことこそ下見で知りたい。
    sudo php "${DIST_FUTURE}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" \
         --dry-run > "${DIST}/phpmin-dry.log" 2>&1
    check_cmd "--dry-run でも知らせる" "test $? -ne 0"
    sudo rm -rf "$NOBACKUP"
fi
echo

# --- 実行時 (web 側) のガード -----------------------------------------------
# ツールが見られるのは CLI の PHP だけ。CLI と PHP-FPM / mod_php が
# 別の版ということがあるので、web 側にも同じ検査を置く。
# ここでも下限を届かない値に書き換えて経路を実走する。
echo "[15] 実行時のガード ($URL_B)"
B_VERSION_INC="${SITE_B}/app/version.inc"
if sudo grep -q NEXTFORM_PHP_MIN "$B_VERSION_INC" 2>/dev/null; then
    sudo cp -a "$B_VERSION_INC" "${DIST}/version.inc.orig"
    sudo sed -i "s/define('NEXTFORM_PHP_MIN', *'[^']*')/define('NEXTFORM_PHP_MIN', '99.0')/" \
         "$B_VERSION_INC"
    # opcache は既定で 2 秒ごとにしか更新時刻を見に行かない
    # (opcache.revalidate_freq)。待たずに叩くと、書き換える前の version.inc が
    # そのまま使われて素通りする。
    sleep 3
    code=$(curl -sk -o "${DIST}/phpguard.html" -w '%{http_code}' "${URL_B}/")
    check_eq  "PHP が下限に届かなければ HTTP 500" "500" "$code"
    check_cmd "  真っ白ではなく理由が出る" "grep -qi 'PHP' '${DIST}/phpguard.html'"
    check_cmd "  必要な版数が出る" "grep -q '99.0' '${DIST}/phpguard.html'"
    sudo cp -a "${DIST}/version.inc.orig" "$B_VERSION_INC"
    sleep 3
    code=$(curl -sk -o /dev/null -w '%{http_code}' "${URL_B}/")
    check_eq  "戻せば元どおり開く" "200" "$code"
else
    check_cmd "サイトの app/version.inc に NEXTFORM_PHP_MIN がある" "false"
fi
echo

# --- 工程 3 が失敗したときの後始末 ------------------------------------------
# コードを置き換えたあとにテーマ生成が失敗すると、所有者を戻さないまま
# 終了していた。配布物を展開した人の所有のまま残るので、web サーバから
# 読めない。コードが新しくなったうえに所有者も違う、という二重の壊れ方をする。
#
# theme/ をディレクトリではなく通常ファイルにしておくと、生成先の mkdir が
# root でも失敗するので、工程 3 の失敗を確実に起こせる。
echo "[16] テーマ生成に失敗したとき"
sudo rm -rf "$SITE_C" "${SITE_C}".backup-*
sudo cp -a "$SRC_SITE" "$SITE_C"
sudo chown -Rh --reference="${SITE_C}/index.php" "$SITE_C"
C_OWNER=$(sudo stat -c '%U:%G' "${SITE_C}/index.php")
sudo rm -rf "${SITE_C}/theme"
sudo tee "${SITE_C}/theme" > /dev/null <<'EOF'
ディレクトリではなく通常ファイル。テーマの生成先を作れなくする。
EOF
sudo chown -h "$C_OWNER" "${SITE_C}/theme"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${SITE_C}/index.php" --yes > "${DIST}/themefail.log" 2>&1
rc=$?
sed 's/^/  | /' "${DIST}/themefail.log"
check_cmd "テーマ生成に失敗したら終了コードが 0 以外" "test $rc -ne 0"
check_cmd "  失敗したと分かる" "grep -q 'テーマ' '${DIST}/themefail.log'"
C_BAD=$(sudo find "${SITE_C}/app" \! -user "${C_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq "  失敗しても所有者は元のまま (${C_OWNER})" "" "$C_BAD"
check_cmd "  バックアップから戻す手順を出す" \
          "grep -q 'cp -a' '${DIST}/themefail.log'"
echo

# --- 0.13.0 より前の NextForm から: Markdown のリンクの行き先 ---------------
# 0.13.0 で Markdown のリンクの行き先の決め方を変えた。直すのは利用者なので、
# ツールは調べ方を知らせるだけ。docs/upgrade-guide.md の
# 「Markdown のリンクの行き先を確かめる」と 1 対 1。
#
# 上げ終えたサイトを 0.12.0 に見せかけて、もう一度上げる。開発中は配布物も
# 同じ版数のことがあるので --force を付ける (版数のガードは [12] で見ている)。
echo "[17] 0.13.0 より前の NextForm から: Markdown のリンクの行き先"
sudo sed -i "s/define('NEXTFORM_VERSION', *'[^']*')/define('NEXTFORM_VERSION', '0.12.0')/" \
     "${TEST_SITE}/app/version.inc"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --yes --force \
     > "${DIST}/from-0.12.log" 2>&1
check_eq  "0.12.0 からのアップグレードが正常終了する" "0" "$?"
check_cmd "Markdown のリンクの行き先を確かめるよう知らせる" \
          "grep -q 'Markdown のリンクの行き先を確かめてください (0.13.0)' '${DIST}/from-0.12.log'"
check_cmd "  調べるコマンドを出す" \
          "grep -q 'php .*/app/tool/markdown_link_check .*/index.php --user 管理者名' '${DIST}/from-0.12.log'"
check_cmd "  手順書にも同じコマンドがある" \
          "grep -q '^php app/tool/markdown_link_check /path/to/wiki/index.php --user 管理者名$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# 手順書のコマンドを実走する。tora2 の複製に Markdown のページは無い。
# 道具は一覧に無い名前を断る (0.27.1) ので、管理者の名前をサイトから引く ([18] [19] でも使う)。
# app/tool/page は root では動かないので、サイトの持ち主で流す
ADMIN_USER=$(sudo -u "${SITE_OWNER%%:*}" php "${TEST_SITE}/app/tool/page" "${TEST_SITE}/index.php" users |
             jq -r '[.[] | select(.permission == "admin") | .name][0] // empty')
check_cmd "  (前提) 管理者の名前が引けた" "[[ -n '${ADMIN_USER}' ]]"
LINK_CHECK=$(sudo php "${TEST_SITE}/app/tool/markdown_link_check" "${TEST_SITE}/index.php" --user "$ADMIN_USER" 2>&1)
check_eq  "  そのコマンドが動く (直すものが無ければ終了コード 0)" "0" "$?"
check_cmd "  直すものが無いと言う" "grep -q '問題なし' <<< \"\$LINK_CHECK\""
BAD_STORAGE=$(sudo find "${TEST_SITE}/storage" \! -user "${SITE_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq  "  root で流しても storage/ に root の持ち物を残さない" "" "$BAD_STORAGE"
echo

# --- 0.14.0 より前の NextForm から: Markdown のページの見え方 ---------------
# 0.14.0 で Markdown の ![](..)・[TOC]・[PAGES]・:::details の見え方が変わった。
# 直すのは利用者なので、ツールは調べ方を知らせるだけ。docs/upgrade-guide.md の
# 「Markdown のページの見え方が変わったところを確かめる」と 1 対 1。
echo "[18] 0.14.0 より前の NextForm から: Markdown のページの見え方"
# バックアップの名前は秒までの時刻なので、[17] と同じ秒に上げると「バックアップ先が
# すでにあります」で止まる (ツールとしては正しい)。秒をまたいでから上げる
sleep 1
sudo sed -i "s/define('NEXTFORM_VERSION', *'[^']*')/define('NEXTFORM_VERSION', '0.13.0')/" \
     "${TEST_SITE}/app/version.inc"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --yes --force \
     > "${DIST}/from-0.13.log" 2>&1
rc=$?
[[ $rc -ne 0 ]] && sed 's/^/  | /' "${DIST}/from-0.13.log" | tail -30
check_eq  "0.13.0 からのアップグレードが正常終了する" "0" "$rc"
check_cmd "Markdown のページの見え方を確かめるよう知らせる" \
          "grep -q 'Markdown のページの見え方が変わったところを確かめてください (0.14.0)' '${DIST}/from-0.13.log'"
check_cmd "  調べるコマンドを出す" \
          "grep -q 'php .*/app/tool/markdown_change_check .*/index.php --user 管理者名' '${DIST}/from-0.13.log'"
check_cmd "  0.13.0 からなら、リンクの行き先 (0.13.0) は知らせない" \
          "! grep -q 'Markdown のリンクの行き先を確かめてください' '${DIST}/from-0.13.log'"
check_cmd "  0.22.0 より前からなので、カレンダーの見え方 (0.22.0) も知らせる" \
          "grep -q 'カレンダーの見え方が変わったところを確かめてください (0.22.0)' '${DIST}/from-0.13.log'"
check_cmd "  手順書にも同じコマンドがある" \
          "grep -q '^php app/tool/markdown_change_check /path/to/wiki/index.php --user 管理者名$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# 手順書のコマンドを実走する。tora2 の複製に Markdown のページは無い
CHANGE_CHECK=$(sudo php "${TEST_SITE}/app/tool/markdown_change_check" "${TEST_SITE}/index.php" --user "$ADMIN_USER" 2>&1)
check_eq  "  そのコマンドが動く (当てはまるところが無ければ終了コード 0)" "0" "$?"
check_cmd "  当てはまるところが無いと言う" "grep -q '問題なし' <<< \"\$CHANGE_CHECK\""
BAD_STORAGE=$(sudo find "${TEST_SITE}/storage" \! -user "${SITE_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq  "  root で流しても storage/ に root の持ち物を残さない" "" "$BAD_STORAGE"
echo

# --- 0.25.0 より前の NextForm から: Markdown の [[名前]] の行き先 -----------
# 0.25.0 で Markdown の [[名前]] の行き先を [説明](行き先) と同じ規則にした。
# 直すのは利用者なので、ツールは調べ方を知らせるだけ。docs/upgrade-guide.md の
# 「Markdown の [[名前]] の行き先を確かめる」と 1 対 1。
echo "[19] 0.25.0 より前の NextForm から: Markdown の [[名前]] の行き先"
sleep 1
sudo sed -i "s/define('NEXTFORM_VERSION', *'[^']*')/define('NEXTFORM_VERSION', '0.24.0')/" \
     "${TEST_SITE}/app/version.inc"
sudo php "${DIST}/NextForm/app/tool/upgrade" "${TEST_SITE}/index.php" --yes --force \
     > "${DIST}/from-0.24.log" 2>&1
rc=$?
[[ $rc -ne 0 ]] && sed 's/^/  | /' "${DIST}/from-0.24.log" | tail -30
check_eq  "0.24.0 からのアップグレードが正常終了する" "0" "$rc"
check_cmd "Markdown の [[名前]] の行き先を確かめるよう知らせる" \
          "grep -q 'Markdown の \[\[名前\]\] の行き先を確かめてください (0.25.0)' '${DIST}/from-0.24.log'"
check_cmd "  調べるコマンドを出す" \
          "grep -q 'php .*/app/tool/markdown_wikilink_check .*/index.php --user 管理者名' '${DIST}/from-0.24.log'"
check_cmd "  書き出しを強制でやり直すよう知らせる" \
          "grep -q '書き出しを強制でやり直してください' '${DIST}/from-0.24.log'"
check_cmd "  0.24.0 からなら、0.14.0・0.22.0 のことは知らせない" \
          "! grep -qE '\((0\.14\.0|0\.22\.0)\):' '${DIST}/from-0.24.log'"
check_cmd "  0.13.0 からのとき ([18]) も知らせていた" \
          "grep -q 'Markdown の \[\[名前\]\] の行き先を確かめてください (0.25.0)' '${DIST}/from-0.13.log'"
check_cmd "  ToraToraWiki からは知らせない (Markdown のページが無い)" \
          "! grep -q 'markdown_wikilink_check' '${DIST}/upgrade.log'"
check_cmd "  手順書にも同じコマンドがある" \
          "grep -q '^php app/tool/markdown_wikilink_check /path/to/wiki/index.php --user 管理者名$' '${REPO_ROOT}/docs/upgrade-guide.md'"
check_cmd "  手順書の節の見出し" \
          "grep -q '^### Markdown の \`\[\[名前\]\]\` の行き先を確かめる ★0.25.0★$' '${REPO_ROOT}/docs/upgrade-guide.md'"
# 手順書のコマンドを実走する。tora2 の複製に Markdown のページは無い
WIKILINK_CHECK=$(sudo php "${TEST_SITE}/app/tool/markdown_wikilink_check" "${TEST_SITE}/index.php" --user "$ADMIN_USER" 2>&1)
check_eq  "  そのコマンドが動く (直すものが無ければ終了コード 0)" "0" "$?"
check_cmd "  直すものが無いと言う" "grep -q '問題なし' <<< \"\$WIKILINK_CHECK\""
BAD_STORAGE=$(sudo find "${TEST_SITE}/storage" \! -user "${SITE_OWNER%%:*}" -printf '%P\n' 2>/dev/null | head -5)
check_eq  "  root で流しても storage/ に root の持ち物を残さない" "" "$BAD_STORAGE"
echo

echo "----------------------------------------"
if [[ $fail -eq 0 ]]; then
    echo "全 ${total} 項目 ok"
    exit 0
fi
echo "${total} 項目中 ${fail} 件 失敗"
exit 1
