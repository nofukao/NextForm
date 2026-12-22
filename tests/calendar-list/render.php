<?php
/*
 * 狭い画面のカレンダーの一覧の検査ページの中身を描く (tests/calendar-list.sh から呼ぶ)。
 *
 *   php render.php <一時フォルダーに写したサイト> <ja|en> <出力先>
 *
 * 日のページをその写しに書き、&calendar を描いて <言語>-<種類>.html に書き出す。
 * CSS の場所は %THEME% にしておき、runner.js がテーマの名前に置き換える。
 * ページを書くので、必ず写したサイトに対して実行すること。題名はすべて架空のもの。
 */
$argv = $_SERVER['argv'];
if(count($argv) < 4) {
    fprintf(STDERR, "Usage: %s <site_root> <lang> <out_dir>\n", $argv[0]);
    exit(1);
}
list(, $site_root, $lang, $out_dir) = $argv;
$out_dir = realpath($out_dir);

if(!chdir($site_root)) {
    fprintf(STDERR, "chdir failed: %s\n", $site_root);
    exit(1);
}
define('LANG', $lang);
define('THEME', 'basic');
define('DEFAULT_TIMEZONE', 'Asia/Tokyo');
define('APP_DIR_PATH', realpath($site_root) . '/app');
require_once('./app/main.inc');
$GLOBALS['AUTH_GET_USER_CACHE'] = array('name' => 'tester', 'method' => 'digest');
$GLOBALS['AUTH_PERMISSIONS'] = array('tester' => array('*' => 'admin'));
head_tags_init();

$long = '架空サイトA, 架空基盤B, Sample-tool / 架空サイトAの復旧と設定の見直し, 架空基盤BのバックアップをSample Storageへ移行, 道具Cを1.2.3に更新, 見本Dの調査';
$pages = array(
    'D/2026-08-03' => "&title{短い題名}\n本文\n",
    'D/2026-08-03_2' => "&title{同じ日の二つ目}\n本文\n",
    'D/2026-08-04' => "&title{" . $long . "}\n本文\n",
    'D/2026-08-05' => "&title{" . $long . $long . "}\n本文\n",
    'D/2026-08-06' => "&title{" . str_repeat('unbroken_sample_name_', 12) . "}\n本文\n",
    'D/2026-08-07' => str_repeat("*架空の見出しの文字\n本文\n", 30),
    'D/2026-08-08' => "&title{土曜の題名}\n本文\n",
    'D/2026-08-09' => "&title{日曜の題名}\n本文\n",
    'D/' . datepage_format(time()) => "&title{今日の題名}\n本文\n",
    );
foreach($pages as $name => $contents) {
    $page = page_create($name);
    storage_page_read($page);
    $page['meta']['type'] = 'wiki';
    page_setup($page);
    $normalize = handler_function($page, 'normalize');
    $contents = $normalize($page, $contents);
    $page['meta']['type'] = 'wiki';
    $ticket = default_value($page['meta']['ticket'], '');
    if(!page_write($page, $contents, $ticket)) {
	fprintf(STDERR, "page_write failed: %s\n", $name);
	exit(1);
    }
}

function render($contents, $args, $is_main) {
    $page = page_create('Cal');
    $page['meta']['type'] = 'wiki';
    $page['is_main'] = $is_main;
    $page['args'] = $args;
    $_GET = $args;
    $dom = dom_create_document();
    wiki_convert($page, $dom, $contents);
    return dom_save_html($dom);
}

$target = "{\n* 8 10 * * 架空の祝日 holiday\n* 8 11 * * " . str_repeat('とても長い架空の予定の名前', 6) . "\n}";
$kinds = array(
    'month' => array("&calendar([[D]])$target;\n", array('calendar' => '2026-08')),
    'week' => array("&calendar([[D]],weeks,behind=1,ahead=1)$target;\n", array('calendar' => '2026-08-05')),
    'today' => array("&calendar([[D]])$target;\n", array()),
    );
foreach($kinds as $kind => $setting) {
    list($contents, $args) = $setting;
    $title = render($contents, $args, true);
    $toc = render("&calendar([[D]],show=toc);\n", $args, true);
    $side = render("&calendar([[D]]);\n", $args, false);
    $html = <<<HTML
<!DOCTYPE html>
<html lang="$lang"><head><meta charset="utf-8">
<link rel="stylesheet" type="text/css" href="%THEME%/main.css" media="all" />
<script src="prototype.js"></script>
<script src="nextform.js"></script>
</head><body>
<ul class="messages"></ul>
<article class="side"><section class="page wiki" data-pagename="Side">$side</section></article>
<article class="main"><section class="page wiki" data-pagename="Cal">
<div id="title">$title</div>
<div id="toc">$toc</div>
</section></article>
</body></html>
HTML;
    file_put_contents("$out_dir/$lang-$kind.html", $html);
}
exit(0);
?>
