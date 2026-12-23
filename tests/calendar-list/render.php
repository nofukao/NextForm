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
foreach($pages as $name => $contents)
    write_page($name, $contents);

function write_page($name, $contents) {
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

/*
 * 広い画面の表が、画面の幅に収まるか (design-calendar-table-fit.md)。長い英単語の並ぶ題名と、
 * 区切りの無い長い言葉。題名はすべて架空のもの。
 */
$unbroken = str_repeat('longsampleword_', 8);
$words = array('sample-site(bak)', 'sampleTravel', 'Sample-sites', 'summarizer', 'sampledata(net)', 'v1.23.4', '架空の設定の見直し');
$fits = array('words' => '', 'unbroken' => ' ' . $unbroken);
foreach($fits as $kind => $suffix) {
    for($day = 1; $day <= 31; $day++) {
	$title = implode(', ', array_slice(array_merge($words, $words), $day % 7, 5));
	write_page(sprintf('F/%s/2026-08-%02d', $kind, $day), "&title{" . $title . ($day == 5 ? $suffix : '') . "}\n本文\n");
    }
    $calendar = render("&calendar([[F/$kind]]);\n", array('calendar' => '2026-08'), true);
    $nested = render("*見出し\n**見出し\n***見出し\n&calendar([[F/$kind]]);\n", array('calendar' => '2026-08'), true);
    $week = render("&calendar([[F/$kind]],weeks,behind=1,ahead=1);\n", array('calendar' => '2026-08-05'), true);
    file_put_contents("$out_dir/$lang-fit-$kind.html", fit_html($lang, <<<HTML
<div class="fit">$calendar</div>
<div class="fit">$week</div>
<div class="fit">$nested</div>
HTML
	, 'wiki'));
}

/*
 * 本文の長い言葉と、Markdown の表。収まる表 (short)・長いコード (code)・長い言葉 (word) を、
 * 字下げの無い所と、一番深い見出しの下に置く。
 *
 * 埋め込んだページ (markdown_embed の div.embed) も 2 つ置く。Wiki のページのカレンダーと、幅を % で
 * 決めた表は、表のまま。Markdown のページの表は、同じように中で送る。
 */
$table = function($name, $cell) {
    return "| 時刻 | 名前 | 内容 |\n|---|---|---|\n| 09:30 | $name | 架空の作業 |\n| 10:00–11:00 | 見本 | $cell |\n\n";
};
$tables = $table('short', '短い') . $table('code', "前 `$unbroken` 後") . $table('word', "前 $unbroken 後");
write_page('P', "本文\n");
$page = page_create('P');
$page['meta']['type'] = 'markdown';
$page['is_main'] = true;
$dom = dom_create_document();
markdown_convert($page, $dom, "## 節 $unbroken\n\n段落 $unbroken\n\n- 項目 $unbroken\n\n$tables###### 深い節\n\n$tables- 項目\n\n" .
		 preg_replace('/^(?=.)/m', '  ', $table('list', $unbroken)));
$embed = function($name, $body) {
    return '<div class="embed"><section class="page section" data-pagename="' . $name . '">' . $body . '</section></div>';
};
$ratio = "|見出し|内容|hw80%w20%\n|a|b|w80%w20%\n";
$inner = dom_create_document();
markdown_convert($page, $inner, $table('word', "前 $unbroken 後"));
$embeds = $embed('W', render("&calendar([[F/words]]);\n\n$ratio\n*節\n$ratio", array('calendar' => '2026-08'), true)) .
    $embed('M', dom_save_html($inner));
$markdown = preg_replace('_</section>\s*$_', $embeds . '</section>', dom_save_html($dom));
file_put_contents("$out_dir/$lang-prose.html", fit_html($lang, $markdown, 'section', "題名 $unbroken"));

function fit_html($lang, $body, $class, $title = '架空の題名') {
    return <<<HTML
<!DOCTYPE html>
<html lang="$lang"><head><meta charset="utf-8">
<link rel="stylesheet" type="text/css" href="%THEME%/main.css" media="all" />
</head><body>
<article class="side"><section class="page section" data-pagename="Side">サイド</section></article>
<article class="main"><h1>$title</h1>
<section class="page $class" data-pagename="P">
$body
</section></article>
</body></html>
HTML;
}

/*
 * 日付のページの前後のリンク (datenav.inc)。種類ごとに、開くページと、ある日のページと、親の題名。
 *   mid 間の日 / long 親の題名が長い / first いちばん古い日 (題名が長い) / year 片側に年
 *   years 両側に年と番号
 */
$long_title = 'とても長い題名の架空の日記のページ その二 と三';
$navs = array(
    'mid' => array('2026-12-21', array('2026-12-20', '2026-12-22'), '架空の日記'),
    'long' => array('2026-12-21', array('2026-12-20', '2026-12-22'), $long_title),
    'first' => array('2026-12-21', array('2026-12-22'), $long_title),
    'last' => array('2026-12-21', array('2026-12-20'), $long_title),
    'number' => array('2026-12-19_3', array('2026-12-19_2', '2026-12-20'), $long_title),
    'year' => array('2026-12-31', array('2026-12-30', '2027-12-31'), $long_title),
    'years' => array('2026-12-21', array('2025-12-31_10', '2027-12-22_12'), $long_title),
    );
foreach($navs as $kind => $setting) {
    list($current, $others, $title) = $setting;
    $parent = 'N/' . $kind;
    $pages = array($parent => "&title{" . $title . "}\n本文\n", "$parent/$current" => "本文\n");
    foreach($others as $name)
	$pages["$parent/$name"] = "本文\n";
    foreach($pages as $name => $contents)
	write_page($name, $contents);
    $nav = datenav_html("$parent/$current");
    $html = <<<HTML
<!DOCTYPE html>
<html lang="$lang"><head><meta charset="utf-8">
<link rel="stylesheet" type="text/css" href="%THEME%/main.css" media="all" />
</head><body>
<article class="side"><section class="page section" data-pagename="Side">サイド</section></article>
<article class="main"><h1>架空の題名</h1>
<ul class="messages"></ul>
$nav<section class="page section" data-pagename="$parent/$current"><section class="markdown">
<p>本文の文字。</p><img alt="" style="float:right;width:100px;height:200px;background:#999"></section></section>$nav
<footer>フッター</footer></article>
</body></html>
HTML;
    file_put_contents("$out_dir/$lang-nav-$kind.html", $html);
}
exit(0);
?>
