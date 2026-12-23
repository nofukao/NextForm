<?php
/*
 * tests/calendar.sh と tests/day-nav.sh からサイトの中で実行される検証ヘルパ。
 *
 *   php calendar-helper.php <index.php> <管理者ユーザー名> <検査名> [引数..]
 *
 * 検査名:
 *   write <名前> <種別> <本文>    normalize を通して保存する (written=1/0)
 *   delete <名前>                 ページを消す (deleted=1/0)
 *   rename <名前> <新しい名前>    名前を変える (renamed=1/0)
 *   write-while-open <名前>       新しいページを保存する (written=)・消す (deleted=)。その途中で、
 *   delete-while-open <名前>      ほかの人が日付のページを開いて一覧を探したことにする
 *   write-behind <名前>           一覧のキャッシュを消さずに新しいページを保存する (written=)
 *   days <親>                     page_find() の返す日付のページ (days=<空白区切り>)
 *   render <名前> [calendar の値] [引数=値..]
 *                                 管理者 (書ける人) としてページの本文を描いた HTML
 *   side <名前> [calendar の値]   サイドのページとして描いた HTML
 *   views <名前>                  種別 wiki のページを描き、そのあいだに「読んだ」と
 *                                 記録されたページ (views=<空白区切り>)
 *   guest <型>=<権限>..           ログインしていない利用者の権限を、ページ名の型 (fnmatch) ごとに
 *                                 決める。先に書いたものが勝つ。権限は read・write・keepout などの
 *                                 名前か、writeonly (読めないが書ける)。saved=1/0
 *
 * 結果は `key=value` の行で出す。判定は呼び出し側の shell が行う。
 * ページを書くので、必ず複製したサイトに対して実行すること。
 */

$argv = $_SERVER['argv'];
if(count($argv) < 4) {
    fprintf(STDERR, "Usage: php calendar-helper.php <index.php> <admin> <check> [args..]\n");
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

/* 編集画面の保存と同じ順 (種別を決めてから normalize → page_write) */
function test_write($pagename, $type, $contents) {
    $page = page_create($pagename);
    storage_page_read($page);
    $page['meta']['type'] = $type;
    page_setup($page);

    $normalize = handler_function($page, 'normalize');
    if($normalize !== false)
	$contents = $normalize($page, $contents);

    $page['meta']['type'] = $type;
    $ticket = default_value($page['meta']['ticket'], '');
    return page_write($page, $contents, $ticket);
}

/*
 * 保存・削除の途中に、日付のページを探す page_find() (別の人が開いたのと同じ) をはさむ。
 * 削除は、古い索引を作るために本文を読むところ。新しいページの保存は、本文を書くところ
 * (本文をストリームで渡し、読まれたときに探す)。
 */
function test_find_days($parent) {
    return page_find($parent, wiki_operator_calendar_day_pages_condition($parent));
}
function test_find_texts(&$page) {
    global $test_find_texts;
    test_find_days(dirname($page['name']));
    $f = $test_find_texts;
    return $f($page);
}
class TestFindStream {
    var $context;
    var $text;
    static $parent;
    function stream_open($path, $mode, $options, &$opened_path) {
	$this->text = "本文\n";
	return true;
    }
    function stream_read($count) {
	test_find_days(self::$parent);
	$text = $this->text;
	$this->text = '';
	return $text;
    }
    function stream_eof() {
	return $this->text === '';
    }
    function stream_stat() {
	return array();
    }
}

switch($check) {

case 'rename':
    printf("renamed=%d\n", page_rename($rest[0], $rest[1]) ? 1 : 0);
    break;

case 'write-while-open':
    stream_wrapper_register('testfind', 'TestFindStream');
    TestFindStream::$parent = dirname($rest[0]);
    $page = page_create($rest[0]);
    $page['meta']['type'] = 'text';
    $fp = fopen('testfind://body', 'rb');
    printf("written=%d\n", page_write($page, $fp) ? 1 : 0);
    break;

case 'delete-while-open':
    $page = page_read($rest[0]);
    $test_find_texts = $HANDLERS[$page['meta']['type']]['texts'];
    $HANDLERS[$page['meta']['type']]['texts'] = 'test_find_texts';
    printf("deleted=%d\n", page_delete($page) ? 1 : 0);
    break;

case 'write-behind':
    $page = page_create($rest[0]);
    $page['meta']['type'] = 'text';
    $contents = "本文\n";
    $error = null;
    printf("written=%d\n", storage_page_write($page, $contents, $error) ? 1 : 0);
    break;

case 'days':
    $names = array();
    foreach(test_find_days($rest[0]) as $found)
	$names[] = page_get_simplename($found['name']);
    printf("days=%s\n", implode(' ', $names));
    break;

case 'write':
    printf("written=%d\n", test_write($rest[0], $rest[1], $rest[2]) ? 1 : 0);
    break;

case 'delete':
    $page = page_read($rest[0]);
    printf("deleted=%d\n", page_delete($page) ? 1 : 0);
    break;

case 'render':
case 'side':
    $page = page_read($rest[0]);
    $page['is_main'] = ($check === 'render');
    $page['args'] = array();
    if(isset($rest[1]))
	$page['args']['calendar'] = $rest[1];
    foreach(array_slice($rest, 2) as $arg) {
	list($name, $value) = explode('=', $arg, 2);
	$page['args'][$name] = $value;
    }
    /* サイドのページは URL の引数を見る (page_args) */
    if($check === 'side')
	$_GET = $page['args'];
    $dom = dom_create_document();
    wiki_convert($page, $dom);
    echo(dom_save_html($dom));
    echo("\n");
    break;

case 'views':
    global $USER_HISTORY_PAGE_VIEW;
    $USER_HISTORY_PAGE_VIEW = array('pages' => array());
    $page = page_read($rest[0]);
    $page['is_main'] = true;
    $page['args'] = array('calendar' => '2026-08');
    wiki_convert($page, dom_create_document());
    printf("views=%s\n", implode(' ', array_keys($USER_HISTORY_PAGE_VIEW['pages'])));
    break;

case 'guest':
    /* ページごとの権限は先に書いたものから当てはめられるので、'*' は最後に書く */
    global $AUTH_PERMISSIONS;
    $permission = array();
    foreach($rest as $rule) {
	list($pattern, $preset) = explode('=', $rule, 2);
	if($preset === 'writeonly')
	    $preset = array('read' => false, 'insert' => true, 'write' => true,
			    'lock' => false, 'export' => false, 'admin' => false);
	$permission[$pattern] = $preset;
    }
    $AUTH_PERMISSIONS[AUTH_GUEST_USERNAME] = $permission;
    printf("saved=%d\n", auth_save_permissions() ? 1 : 0);
    break;

default:
    fprintf(STDERR, "unknown check: %s\n", $check);
    exit(2);
}
?>
