<?php
/*
 * tests/rename.sh からサイトの中で実行される検証ヘルパ。
 *
 *   php rename-helper.php <index.php> <管理者ユーザー名> <検査名> [引数..]
 *
 * 検査名:
 *   make <名前> <種別> [種類] [添付したときの名前]
 *                      ページを書く。種別が file なら Content-type と original_filename も記録する
 *   content-type <名前>  記録してある種類 (type=...。ページが無ければ type=なし)
 *   guest-write        ログインしていない利用者に書く権限を与える (HTTP で資格情報を使わないため)
 *
 * 結果は `key=value` の行で出す。判定は呼び出し側の shell が行う。
 * 権限とページを書き換えるので、必ず複製したサイトに対して実行すること。
 */
$argv = $_SERVER['argv'];
if(count($argv) < 4) {
    fprintf(STDERR, "Usage: php rename-helper.php <index.php> <admin> <check> [args..]\n");
    exit(2);
}
$index_path = $argv[1];
$admin      = $argv[2];
$check      = $argv[3];
$rest       = array_slice($argv, 4);
require_once(dirname(realpath($index_path)) . '/app/tool/common');
eval_index_php($index_path);
define('APP_DIR_PATH', getcwd() . '/app');
require_once(APP_DIR_PATH . '/main.inc');

$GLOBALS['AUTH_GET_USER_CACHE'] = array('name' => $admin, 'method' => 'digest');
head_tags_init();

switch($check) {

case 'make':
    $page = page_create($rest[0]);
    $page['meta']['type'] = $rest[1];
    if(!empty($rest[2]))
	$page['meta']['Content-type'] = $rest[2];
    if(!empty($rest[3]))
	$page['meta']['original_filename'] = $rest[3];
    /* 短すぎると exif_imagetype() が読めずに Notice を出す */
    $contents = "添付の中身の代わりの本文です。\n";
    $ticket = '';
    printf("written=%d\n", page_write($page, $contents, $ticket) ? 1 : 0);
    break;

case 'content-type':
    if(page_is_exists($rest[0])) {
	$page = page_read($rest[0]);
	printf("type=%s\n", default_value($page['meta']['Content-type'], ''));
    } else {
	printf("type=なし\n");
    }
    break;

case 'guest-write':
    global $AUTH_PERMISSIONS;
    $AUTH_PERMISSIONS[AUTH_GUEST_USERNAME] = 'write';
    printf("saved=%d\n", auth_save_permissions() ? 1 : 0);
    break;

default:
    fprintf(STDERR, "unknown check: %s\n", $check);
    exit(2);
}
?>
