<?php
/*
 * ページ種別 markdown。
 *
 * 変換は app/vendor/ に同梱した league/commonmark に任せる。
 * **ライブラリを知っているのは markdown_converter() と markdown_append_html()
 * だけ**にしてある。差し替えたくなったとき、あるいは同梱をやめたくなったときに
 * 触る場所を 2 つに閉じ込めておくため。
 *
 * 生 HTML は既定でエスケープする (MARKDOWN_ALLOW_HTML)。Markdown の標準は
 * 素通しだが、wiki 記法は素通ししないので、既定を合わせておかないと
 * 「書き込みを公開しているサイトでは Markdown ページだけ XSS の入口になる」
 * という状態になる。CSRF 対策と同じで、既定を安全側に倒す。
 */
$HANDLERS['markdown'] = array(
    'show' => 'markdown_show',
    'source' => 'markdown_source',
    'summary' => 'markdown_summary',
    'edit' => 'markdown_edit',
    'write' => 'markdown_write',
    'texts' => 'markdown_texts',
    'normalize' => 'markdown_normalize',
    );
$PAGE_TYPES_TEXTBASE[] = 'markdown';
$PAGE_TYPES_PREVIEWABLE[] = 'markdown';
$PAGE_TYPE_LABELS['markdown'] = 'Markdown';
$PAGE_TYPE_CHEAT_SHEETS['markdown'] = array('page' => '/Markdown/CheatSheet',
					    'label' => 'Markdown Cheat Sheet');
$PAGE_TYPE_NOTATIONS['markdown'] = 'Markdown';

define('MARKDOWN_VENDOR_AUTOLOAD', APP_DIR_PATH . '/vendor/autoload.php');

/*
 * 変換器を 1 リクエストに 1 つだけ作る。
 * Environment の組み立ては拡張の数だけコストがかかるので使い回す。
 */
function markdown_converter() {
    static $converter = null;
    if($converter !== null)
	return $converter;

    if(!is_file(MARKDOWN_VENDOR_AUTOLOAD))
	return false;
    require_once(MARKDOWN_VENDOR_AUTOLOAD);
    if(!class_exists('League\CommonMark\MarkdownConverter'))
	return false;
    // 同梱ライブラリのインターフェイスを実装するので、autoload のあとに読む
    require_once(APP_DIR_PATH . '/handler/markdown/front_matter.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/wikilink.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/image.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/link.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/table.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/details.inc');
    require_once(APP_DIR_PATH . '/handler/markdown/example.inc');

    $config = array(
	/*
	 * escape は生 HTML を文字として出す。strip は捨てる。
	 * allow_unsafe_links を false にすると javascript: などが落ちる。
	 */
	'html_input' => (defined('MARKDOWN_ALLOW_HTML') && MARKDOWN_ALLOW_HTML === 'true')
	    ? 'allow' : 'escape',
	'allow_unsafe_links' => false,
	);

    $environment = new League\CommonMark\Environment\Environment($config);
    $environment->addExtension(new League\CommonMark\Extension\CommonMark\CommonMarkCoreExtension());
    // 表・打ち消し線・タスクリスト・自動リンク
    $environment->addExtension(new League\CommonMark\Extension\GithubFlavoredMarkdownExtension());
    // 脚注は GFM の一式には入っていないので別に足す
    $environment->addExtension(new League\CommonMark\Extension\Footnote\FootnoteExtension());
    $environment->addExtension(
	new League\CommonMark\Extension\FrontMatter\FrontMatterExtension(new MarkdownFrontMatterParser()));

    /*
     * [[ページ名]]。標準のリンク記法 ([...](...)) より先に見せたいので
     * 優先度を上げて登録する。
     */
    $environment->addInlineParser(new MarkdownWikiLinkParser(), 100);
    $environment->addRenderer('MarkdownWikiLink', new MarkdownWikiLinkRenderer());

    /*
     * 表の中の [[ページ名|表示名]] の | で、セルが割れないようにする (table.inc)。
     * GFM の表 (優先度 0) より先に見せ、表はすべてこちらの包みを通す。
     */
    $environment->addBlockStartParser(new MarkdownTableStartParser(), 10);

    /* :::details の折りたたみ。CommonMark に折りたたみは無いので独自に足す */
    $environment->addBlockStartParser(new MarkdownDetailsStartParser());
    $environment->addRenderer('MarkdownDetails', new MarkdownDetailsRenderer());

    /* :::example の記法例。wiki 記法の &wikiexample{} に当たる */
    $environment->addBlockStartParser(new MarkdownExampleStartParser());
    $environment->addRenderer('MarkdownExample', new MarkdownExampleRenderer());

    /* 部分編集の範囲 (data-twp / data-twl)。markdown_set_block_positions() を見よ */
    $environment->addEventListener(League\CommonMark\Event\DocumentParsedEvent::class,
				   'markdown_set_block_positions');

    /* 箇条書きで空行のあとに始まるもの (blank_before)。markdown_mark_list_blank_lines() を見よ */
    $environment->addEventListener(League\CommonMark\Event\DocumentParsedEvent::class,
				   'markdown_mark_list_blank_lines');

    /* ![説明](子ページ) を添付の埋め込みにする。標準の描画より先に見せる */
    $environment->addRenderer(League\CommonMark\Extension\CommonMark\Node\Inline\Image::class,
			      new MarkdownImageRenderer(), 10);

    /* [表示名](子ページ) を添付やページへのリンクにする。外部などは標準の描画に回す */
    $environment->addRenderer(League\CommonMark\Extension\CommonMark\Node\Inline\Link::class,
			      new MarkdownLinkRenderer(), 10);

    $converter = new League\CommonMark\MarkdownConverter($environment);
    return $converter;
}

/*
 * Markdown を HTML にして $dom にぶら下げる。
 *
 * ライブラリが返すのは HTML の文字列なので、いったん DOMDocument に読み直して
 * から取り込む。この wiki の出力は DOM を組み立てて saveXML() で書き出す作りで、
 * 文字列を混ぜる口が無いため。読み直しには、壊れた HTML をそのまま外に出さない
 * という効き目もある。
 */
function markdown_append_html($dom, $html) {
    $document = new DOMDocument('1.0', 'UTF-8');
    /*
     * loadHTML() は charset の指定が無いと ISO-8859-1 とみなして日本語を壊すので、
     * meta を付けた最小の HTML として読ませ、body の中身だけを取り込む。
     * (mb_convert_encoding の HTML-ENTITIES は PHP 8.2 で非推奨になったため使わない。
     *  LIBXML_HTML_NOIMPLIED は根の要素が 1 つでないと残りを捨てるので使わない。)
     */
    $wrapped = '<html><head>'
	. '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">'
	. '</head><body>' . $html . '</body></html>';

    $previous = libxml_use_internal_errors(true);
    $result = $document->loadHTML($wrapped, LIBXML_NONET);
    libxml_clear_errors();
    libxml_use_internal_errors($previous);
    if(!$result)
	return false;

    $body = $document->getElementsByTagName('body')->item(0);
    if(is_null($body))
	return false;
    dom_append_dom_children($dom, $body);
    return true;
}

/*
 * 本文を変換して $dom に入れる。ここが唯一の変換の入口。
 * ライブラリが無い (app/vendor/ が欠けている) ときは、原文をそのまま見せる。
 * 読めなくなるより、変換されないほうがましなため。
 */
/*
 * 変換して HTML の文字列を返す。false は「ライブラリが無い」。
 *
 * $front_matter には先頭のメタ情報が key => value の配列で入る (無ければ空)。
 * ここで受け取れるようにしてあるのは、ライブラリの型を知る場所を増やさないため。
 *
 * [[ページ名]] の相対指定を解決するために、変換中はどのページを描いているかを
 * 大域に置く。変換器はリクエストごとに 1 つを使い回し、1 回のリクエストで
 * 本文とサイドページの両方を描くことがあるので、前の値に必ず戻す。
 */
function markdown_render_html(&$page, $contents, &$front_matter = null, $is_positioned = false) {
    global $MARKDOWN_CURRENT_PAGENAME;
    global $MARKDOWN_LINE_OFFSETS, $MARKDOWN_CONTENTS_LENGTH;

    $front_matter = array();
    $converter = markdown_converter();
    if($converter === false)
	return false;

    /*
     * 末尾に改行が無いとフロントマターとして読まれない。同梱ライブラリの
     * 正規表現 (FrontMatterParser::REGEX_FRONT_MATTER) が、閉じの --- の
     * **後ろの改行まで**を必要とするため。本文がフロントマターだけのページを
     * 書くと、題名も付かず、水平線 + 見出しとして本文に出てしまっていた。
     * 保存する本文には手を入れず、変換に渡すものだけを整える。
     */
    $padded = $contents;
    if($padded !== '' && substr($padded, -1) !== "\n")
	$padded .= "\n";

    $previous = isset($MARKDOWN_CURRENT_PAGENAME) ? $MARKDOWN_CURRENT_PAGENAME : '';
    $previous_offsets = isset($MARKDOWN_LINE_OFFSETS) ? $MARKDOWN_LINE_OFFSETS : null;
    $previous_length = isset($MARKDOWN_CONTENTS_LENGTH) ? $MARKDOWN_CONTENTS_LENGTH : 0;
    /*
     * 相対の指定を解決する起点。ふつうはそのページ自身。添付した md を描くときは
     * md を添付したページ (file_markdown_view)。
     */
    $MARKDOWN_CURRENT_PAGENAME = isset($page['markdown_base_pagename'])
	? $page['markdown_base_pagename'] : $page['name'];
    /*
     * 行→バイトの表は**変換に渡す文字列**から作る (末尾の改行を足した後)。
     * ライブラリが返す行番号はそちらを指すため。長さのほうは**保存されている
     * 本文**の長さで抑える。足した改行は storage に無いので、最後のブロックの
     * 範囲がその 1 バイトぶんはみ出す。
     */
    $MARKDOWN_LINE_OFFSETS = $is_positioned ? markdown_line_offsets($padded) : null;
    $MARKDOWN_CONTENTS_LENGTH = strlen($contents);
    try {
	$rendered = $converter->convert($padded);
    } finally {
	$MARKDOWN_CURRENT_PAGENAME = $previous;
	$MARKDOWN_LINE_OFFSETS = $previous_offsets;
	$MARKDOWN_CONTENTS_LENGTH = $previous_length;
    }

    if($rendered instanceof League\CommonMark\Extension\FrontMatter\FrontMatterProviderInterface) {
	$data = $rendered->getFrontMatter();
	if(is_array($data))
	    $front_matter = $data;
    }
    return (string)$rendered;
}

/*
 * フロントマターの title / tags をページの meta に写す。
 *
 * $is_write が真のとき (= 保存の経路) は、**書いていない項目を消す**。
 * フロントマターは「そのページの題名とタグを本文の中で決める」場所なので、
 * 宣言を消したのに値が残ると、ファイルを見てもページの状態が分からなくなる。
 * 外のエディタと往復させる前提の記法なので、ファイルのほうを正とする。
 * 代償として、メタ情報の画面やタグの画面で付けた値は、次に本文を保存した
 * ときに消える。
 *
 * 表示の経路 (markdown_convert) では消さない。storage には残っているのに
 * 画面にだけ出ない、という食い違いを作らないため。
 *
 * wiki 記法の &title{} は「消しても meta に残る」ままにしてある。
 * あちらは本文の中に埋める記法で、題名を宣言する場所が本文の外に無い。
 */
function markdown_apply_front_matter(&$page, $front_matter, $is_write = false,
				     $heading_title = '') {
    if(!is_array($front_matter))
	$front_matter = array();
    markdown_set_title($page, $front_matter, $is_write, $heading_title);
    markdown_set_short_title($page, $front_matter, $is_write);
    markdown_set_tags($page, $front_matter, $is_write);
}

/*
 * 題名。wiki 記法の &title{} と同じ経路に載せる。$page['title'] に入れておくと
 * page_write() が meta['title'] に保存し (page.inc)、page_handle() が
 * 次からその題名でページを開く。title_dom はいま描いている画面の題名で、
 * 保存前のプレビューでも新しい題名が出るようにするために立てる。
 *
 * フロントマターの title: が無ければ、本文の先頭の # ($heading_title。
 * markdown_title_heading() を見よ) を使う。
 */
function markdown_set_title(&$page, $front_matter, $is_clearable = false,
			    $heading_title = '') {
    $title = markdown_front_matter_title($front_matter);
    if($title === '')
	$title = $heading_title;

    if($title === '') {
	if($is_clearable) {
	    /*
	     * 空文字が「消す」の合図 (page_write)。ここで meta を直に
	     * 落としてはいけない。page_write が古い ngram を数える前に
	     * 題名が消え、消した題名の ngram が索引に残る。
	     */
	    $page['title'] = '';
	    unset($page['title_dom']);
	}
	return;
    }

    $page['title'] = $title;
    $page['title_dom'] = dom_create_document();
    sentence_append($page['title_dom'], $title . ' ', $page);
    title_append_actual($page['title_dom'], dom_pagename($page['name']));
}

function markdown_front_matter_title($front_matter) {
    return markdown_front_matter_string($front_matter, 'title');
}

/*
 * 短いタイトル (short_title:)。カレンダーのセルなど、場所で分かること (日付など) を
 * 除いて出すところに使う。題名を title: で書いても、本文の先頭の # で書いても、
 * これとは別に読む。page_write() が meta['short_title'] に書く (空文字は「消す」)。
 *
 * 表示の経路では、書いてあるときだけ立てる。メタ情報の画面は、立っているかで
 * 「本文が決めている」かを見る (meta_write)。
 */
function markdown_set_short_title(&$page, $front_matter, $is_clearable = false) {
    $short_title = markdown_front_matter_short_title($front_matter);
    if($short_title !== '')
	$page['short_title'] = $short_title;
    else if($is_clearable)
	$page['short_title'] = '';
}

function markdown_front_matter_short_title($front_matter) {
    return markdown_front_matter_string($front_matter, 'short_title');
}

/* フロントマターの 1 行の文字。並び (配列) で書かれた値は使わない */
function markdown_front_matter_string($front_matter, $key) {
    if(is_array($front_matter) && isset($front_matter[$key]) &&
       !is_array($front_matter[$key]))
	return trim((string)$front_matter[$key]);
    return '';
}

/*
 * 題名にする見出し。フロントマターに title: が無く、本文が # で始まり、
 * しかも # がその 1 つだけのとき、その h1 を返す。当たらなければ null。
 *
 * よそで書いた Markdown は title: を持たず、1 行目の # が題名を兼ねて
 * いることが多い (markdownlint の MD025 / MD041 も「# は文書に 1 つで、
 * それが題名」とする)。# が並んでいる文書では、どれも並列の節の見出しなので、
 * 最初の 1 つだけを題名に格上げしない。
 *
 * $root は変換後の HTML を入れた要素で、**直下だけ**を見る。
 * 折りたたみ・引用・箇条書きの中の # は文書の # ではない。
 * 下線 (===) で書いた見出しも h1 なので同じに扱う。
 */
function markdown_title_heading($root, $front_matter) {
    if(markdown_front_matter_title($front_matter) !== '')
	return null;

    $first = null;
    $count = 0;
    foreach($root->childNodes as $child) {
	if(!($child instanceof DOMElement))
	    continue;
	if(is_null($first))
	    $first = $child;
	if(strtolower($child->nodeName) === 'h1')
	    $count++;
    }
    if(is_null($first) || strtolower($first->nodeName) !== 'h1' || $count != 1)
	return null;
    if(markdown_heading_text($first) === '')
	return null;
    return $first;
}

/*
 * 見出しの表示の文字。**強調** やリンクは見えるとおりの文字になる。
 * 下線の見出しは複数行に書けるので、改行を含む空白は 1 つに詰める。
 */
function markdown_heading_text($heading) {
    if(is_null($heading))
	return '';
    return trim(preg_replace('/\s+/u', ' ', dom_text($heading)));
}

/*
 * タグ。$page['write_tag'] は page_write() がタグを書き換えるための口で、
 * タグの画面 (tag_set_page_tags) が使っているものと同じ。空文字を入れると
 * meta のタグが消える。
 */
function markdown_set_tags(&$page, $front_matter, $is_clearable = false) {
    if(!isset($front_matter['tags'])) {
	if($is_clearable)
	    $page['write_tag'] = '';
	return;
    }
    $page['write_tag'] = list_to_string(markdown_parse_tags($front_matter['tags']));
}

/*
 * フロントマターのタグを配列にする。次の 4 つを同じに扱う。
 *
 *   tags: [alpha, beta]     tags: alpha, beta     tags: alpha beta
 *   tags:
 *     - alpha
 *     - beta
 *
 * タグの保存形式は半角スペース区切りの 1 行なので、**タグ自体に空白は
 * 入れられない**。「文中 タグ」と書くと 2 個になる。
 */
function markdown_parse_tags($value) {
    if(is_array($value))
	$parts = $value;			/* ブロック形式 */
    else
	$parts = explode(',', trim(trim((string)$value), '[]'));

    $tags = array();
    foreach($parts as $part)
	/* 空白での分割と全角スペースの正規化は string_to_list に任せる */
	foreach(string_to_list(trim((string)$part, " \t\"'")) as $tag)
	    $tags[$tag] = true;
    return array_keys($tags);
}

/*
 * 部分編集の範囲 (data-twp / data-twl)。
 *
 * 種別 wiki は変換の途中で dom_set_position() が全ノードに「原文の何バイト目
 * から何バイト」を書き込んでおり、resource/script/nextform.js がその属性を
 * 持つ要素に二重クリックを仕掛けている。属性が無いと wikiPosition が null に
 * なり、いつもページ全体の編集画面へ飛ぶ。種別 Markdown で部分編集が効かなかった
 * のは**この属性が無かったからだけ**で、?option=partial と ?option=replace は
 * 元から種別を見ていない (page_type_is_text_base() を通る)。
 *
 * 同梱ライブラリはブロック要素に限って行番号を持っている
 * (AbstractBlock::getStartLine() / getEndLine())。行→バイトの表を作れば
 * そのまま data-twp / data-twl になる。**インライン要素は位置を持たない**ので、
 * 最小の粒度は段落になる。
 *
 * **範囲が 1 バイトずれると、保存でページが壊れる。** ブロックの種類ごとに
 * 「切り出しが原文と一致するか」を tests/markdown.sh の 8. で見ている。
 */

/*
 * 行番号 → その行の先頭のバイト位置。1 行目が 1。
 * 最終行の次 (行数 + 1) まで作るので、範囲の終わりも表から引ける。
 * 改行そのものを 1 バイトとして数えるだけなので、CRLF でも合う (\r は
 * その行の文字として strlen に入る)。
 */
function markdown_line_offsets($contents) {
    $offsets = array();
    $line = 1;
    $position = 0;
    foreach(explode("\n", $contents) as $text) {
	$offsets[$line++] = $position;
	$position += strlen($text) + 1;
    }
    $offsets[$line] = $position;
    return $offsets;
}

/*
 * ブロックの行範囲を [位置, 長さ] に直す。取れなければ false。
 *
 * 終わりは「次の行の先頭」なので、そのブロックの最後の改行までが入る。
 * 二重クリックの編集は末尾の改行を外して見せ、送るときに戻す作りなので
 * (nextform.js の endsLf)、wiki 側と同じこの数え方に揃える。
 */
function markdown_block_range($block, &$offsets, $limit) {
    if(!($block instanceof League\CommonMark\Node\Block\AbstractBlock))
	return false;

    $start = $block->getStartLine();
    $end = $block->getEndLine();
    if(is_null($start) || is_null($end))
	return false;
    if(!isset($offsets[$start]) || !isset($offsets[$end + 1]))
	return false;

    $position = $offsets[$start];
    $to = min($offsets[$end + 1], $limit);
    if($to <= $position)
	return false;
    return array($position, $to - $position);
}

/*
 * 文書の直下にある見出しは、**その節の終わりまで**を範囲にする。
 * 見出しを押せば節まるごと、段落を押せばその段落。押す場所で粒度が決まる。
 *
 * 種別 wiki も同じ見え方になっている。あちらは section.section が節を包んで
 * いて、見出し自体は観測の対象から外してある (nextform.js の
 * 'section.section > h1')。Markdown の見出しはフラットで節を包めないので、
 * 範囲のほうを節の終わりまで伸ばす。
 *
 * 入れ子の中 (:::details や引用の中) の見出しは伸ばさない。囲みの外まで
 * 範囲が届くと、押した所と書き換わる所が食い違う。
 */
function markdown_heading_range($heading, &$offsets, $limit) {
    $range = markdown_block_range($heading, $offsets, $limit);
    if($range === false)
	return false;
    if(!($heading->parent() instanceof League\CommonMark\Node\Block\Document))
	return $range;

    /*
     * 節が終わるのは「次の同じ深さ以上の見出し」の手前。深い見出し
     * (# の次の ##) は節の中なので、そこでは切らない。種別 wiki の
     * section.section が入れ子になっているのと同じ勘定にしてある。
     *
     * 終わりは**次の見出しの行の手前**ではなく、**節の最後のブロックの
     * 終わり**にする。あいだの空行を範囲に入れると、節を編集して保存する
     * たびに次の見出しとの空行が 1 つずつ消える (二重クリックの編集は
     * 末尾の改行を 1 つだけ戻す作りなので)。
     */
    $to = $range[0] + $range[1];
    for($next = $heading->next(); !is_null($next); $next = $next->next()) {
	if($next instanceof League\CommonMark\Extension\CommonMark\Node\Block\Heading &&
	   $next->getLevel() <= $heading->getLevel())
	    break;
	if(markdown_is_footnote_block($next))
	    continue;
	$next_range = markdown_block_range($next, $offsets, $limit);
	if($next_range !== false)
	    $to = max($to, $next_range[0] + $next_range[1]);
    }

    if($to <= $range[0])
	return $range;
    return array($range[0], $to - $range[0]);
}

/*
 * 箇条書きで、原文の空行のあとに始まるものに blank_before を付ける
 * (DocumentParsedEvent)。.markdown.css がその上だけを空ける。
 *
 * CommonMark では項目のあいだの空行はリストを切らない。1 つでもあるとリスト全体が
 * loose になり、全項目の中身が <p> で包まれる。.markdown.css はその余白を
 * 打ち消して項目を詰めて見せているが、それだけだと空行を入れた所も詰まる。
 * Wiki 記法では空行でリストが分かれ、その間だけが空く。同じ見え方にするため、
 * 空行の位置を HTML に残す。loose の形 (<p>) には手を付けない。
 *
 * 付けるのは次の 2 つ。
 *   項目            前の項目の終わりとこの項目の始まりの間に空行がある
 *   入れ子のリスト  親の項目の中で、前のブロックとの間に空行がある
 * 項目の中の段落のあいだの空行は項目の中のことなので付けない (段落の余白のまま)。
 *
 * 行番号はライブラリが持っている (getStartLine / getEndLine)。終わりの行は
 * 後ろの空行を含まず、フロントマターがあっても本文の行番号のままなので、
 * 「前の終わり + 1 < この始まり」で空行があったと分かる。空行が 2 つ以上でも
 * 印は 1 つ。部分編集の範囲 (markdown_set_block_positions) と違い、どこに
 * 描くときも付ける (サイド・&include・添付した md も同じ見え方にする)。
 */
function markdown_mark_list_blank_lines(League\CommonMark\Event\DocumentParsedEvent $event) {
    $walker = $event->getDocument()->walker();
    while($walker_event = $walker->next()) {
	$node = $walker_event->getNode();
	if(!$walker_event->isEntering())
	    continue;
	if(!($node instanceof League\CommonMark\Extension\CommonMark\Node\Block\ListItem) &&
	   !($node instanceof League\CommonMark\Extension\CommonMark\Node\Block\ListBlock &&
	     $node->parent() instanceof League\CommonMark\Extension\CommonMark\Node\Block\ListItem))
	    continue;
	$previous = $node->previous();
	if(!($previous instanceof League\CommonMark\Node\Block\AbstractBlock))
	    continue;
	$previous_end = $previous->getEndLine();
	$start = $node->getStartLine();
	if(is_null($previous_end) || is_null($start) || $start <= $previous_end + 1)
	    continue;
	$class = trim($node->data->get('attributes/class', '') . ' blank_before');
	$node->data->set('attributes/class', $class);
    }
}

/*
 * 変換後の木のブロックに範囲を書き込む (DocumentParsedEvent)。
 * 描画器は $node->data->get('attributes') を属性として出すので、
 * ここで入れておけば標準の描画器がそのまま書き出す。
 *
 * **脚注には付けない。** FootnoteContainer は最初の定義から最後の定義までを
 * 自分の行範囲として持つ。定義が本文のあちこちに散っていると、その間にある
 * 関係のない段落まで範囲に入り、脚注の一覧を押しただけで本文が消える。
 */
function markdown_is_footnote_block($node) {
    return ($node instanceof League\CommonMark\Extension\Footnote\Node\Footnote ||
	    $node instanceof League\CommonMark\Extension\Footnote\Node\FootnoteContainer);
}

function markdown_set_block_positions(League\CommonMark\Event\DocumentParsedEvent $event) {
    global $MARKDOWN_LINE_OFFSETS, $MARKDOWN_CONTENTS_LENGTH;
    if(empty($MARKDOWN_LINE_OFFSETS))
	return;
    markdown_set_block_positions_children($event->getDocument(),
					  $MARKDOWN_LINE_OFFSETS, $MARKDOWN_CONTENTS_LENGTH);
}

/*
 * $limit は「ここから先は自分のものではない」というバイト位置。
 * 子の範囲は親の範囲を超えない。囲みの中の最後のブロックが囲みの閉じまで
 * 食い込むのを、ここで止める。
 */
function markdown_set_block_positions_children($node, &$offsets, $limit) {
    foreach($node->children() as $child) {
	if(!($child instanceof League\CommonMark\Node\Block\AbstractBlock))
	    continue;
	if(markdown_is_footnote_block($child))
	    continue;

	if($child instanceof League\CommonMark\Extension\CommonMark\Node\Block\Heading)
	    $range = markdown_heading_range($child, $offsets, $limit);
	else
	    $range = markdown_block_range($child, $offsets, $limit);

	if($range !== false) {
	    /*
	     * **文字列で入れる。** 属性の値は最後に Xml::escape() を通るが、
	     * あれは string しか受けない (strict_types)。整数のまま入れると
	     * 描画の時点で TypeError になり、ページ全体が 500 になる。
	     */
	    $child->data->set('attributes/data-twp', (string)$range[0]);
	    $child->data->set('attributes/data-twl', (string)$range[1]);
	}

	$child_limit = ($range === false) ? $limit : $range[0] + $range[1];
	/*
	 * 折りたたみの閉じの ::: の行は囲みのもの。中の最後のブロックの
	 * 範囲をその行の手前で止める (MarkdownDetails::isFenceClosed())。
	 * 止めないと、中の段落を編集して保存したときに ::: ごと消え、
	 * 折りたたみが壊れる。
	 */
	if($child instanceof MarkdownDetails && $child->isFenceClosed()) {
	    $fence_line = $child->getEndLine();
	    if(!is_null($fence_line) && isset($offsets[$fence_line]))
		$child_limit = min($child_limit, $offsets[$fence_line]);
	}
	/*
	 * 記法の例 (:::example) の中へは降りない。**例の全体で 1 単位**にする。
	 * 中のブロックに範囲を振ると、同じ原文が「ソース」と「表示」の 2 箇所に
	 * 出ているのに押せるのは片方だけ、という妙な形になる。
	 */
	if($child instanceof MarkdownExample)
	    continue;

	markdown_set_block_positions_children($child, $offsets, $child_limit);
    }
}

/*
 * コードブロックの範囲を <code> から <pre> へ移す。
 *
 * FencedCodeRenderer は属性を <code> のほうに付ける (<pre> は素で出す)。
 * 当たり先が中の <code> だと、コードの余白を押しても編集が始まらない。
 * 見た目の枠は <pre> なので、そちらに移す。
 */
function markdown_move_code_positions($dom) {
    $codes = array();
    foreach($dom->getElementsByTagName('code') as $code)
	$codes[] = $code;

    foreach($codes as $code) {
	if(!$code->hasAttribute('data-twp'))
	    continue;
	$pre = $code->parentNode;
	if(!($pre instanceof DOMElement) || strtolower($pre->nodeName) !== 'pre')
	    continue;
	if(!$pre->hasAttribute('data-twp')) {
	    dom_set_attribute($pre, 'data-twp', $code->getAttribute('data-twp'));
	    dom_set_attribute($pre, 'data-twl', $code->getAttribute('data-twl'));
	}
	$code->removeAttribute('data-twp');
	$code->removeAttribute('data-twl');
    }
}

/*
 * 図 (```mermaid のコードブロック) があれば、ブラウザで描くためのものを
 * <head> に足す。描くのは resource/script/diagram.js で、本文はコードブロック
 * のまま出す (JavaScript が無効でも、読み込めなくても、コードとして読める)。
 *
 * 図の無いページには何も足さない (読み込むものを増やさない)。
 * サイト設定 MARKDOWN_DIAGRAM が true でなければ足さない。Mermaid に勧告が出て、
 * NextForm の新しい版を待つあいだ止められるように。
 *
 * <meta> で渡すもの:
 *   content  同梱した Mermaid の URL。ファイルが変わったときだけ変わる
 *            (head_tags_asset_url()。上げても古い Mermaid がキャッシュに残らない)
 *   data-*   画面の文言。diagram.js は nextform.js の l() を呼ばない (diagram.js の冒頭)
 *
 * 表示・プレビュー・取り込み (![](ページ)、&include)・添付した md の表示は、
 * どれも markdown_convert() を通るので同じ扱いになる。言語名の大文字小文字は
 * 区別しない (```Mermaid も図にする。GitHub と同じ)。
 */
function markdown_diagram_setup($dom) {
    global $head_tags_added;
    /*
     * 足すのは 1 ページに 1 回。head_tags_init() が控えを作り直すので、
     * 1 つの処理で多くのページを描く道具でも、ページごとに数え直される
     */
    if(!empty($head_tags_added['resource/script/diagram.js']))
	return;
    if(defined('MARKDOWN_DIAGRAM') && MARKDOWN_DIAGRAM !== 'true')
	return;

    $has_diagram = false;
    foreach($dom->getElementsByTagName('code') as $code) {
	$pre = $code->parentNode;
	if(!($pre instanceof DOMElement) || strtolower($pre->nodeName) !== 'pre')
	    continue;
	if(preg_match('/(^|\s)language-mermaid(\s|$)/i', $code->getAttribute('class'))) {
	    $has_diagram = true;
	    break;
	}
    }
    if(!$has_diagram)
	return;

    head_tags_add_meta(array(
			   'name' => 'nextform-mermaid',
			   'content' => head_tags_asset_url('resource/script/mermaid/mermaid.min.js'),
			   'data-error' => l('Could not draw the diagram:'),
			   'data-unsupported' => l('This browser cannot draw diagrams. Showing the code instead.'),
			   'data-too-large' => l('The diagram is too large (up to 50,000 characters).')
			   ));
    head_tags_add_javascript('resource/script/diagram.js');
}

/*
 * $is_positioned が false なら、ブロックに原文の位置 (data-twp) を付けない。
 * 位置が無ければ部分編集の欄が出ない。添付した md を読むだけの画面が使う。
 */
function markdown_convert(&$page, $dom, $contents = null, $is_positioned = true) {
    if(is_null($contents))
	$contents = page_get_contents($page);

    $front_matter = array();
    $html = markdown_render_html($page, $contents, $front_matter, $is_positioned);
    if($html === false) {
	message_error(l('Markdown library is missing. Showing the source instead.'));
	markdown_source_append($page, $dom, $contents);
	return false;
    }
    $section = dom_append_child($dom, 'section', 'markdown');
    if(!markdown_append_html($section, $html)) {
	markdown_apply_front_matter($page, $front_matter);
	return false;
    }

    /*
     * 題名にした # は本文から消す。ページ見出しに同じ文字が出るので、
     * 残すと二重になる (wiki 記法の &title{} と同じ見え方)。
     * 消すのは本文として描くとき (is_main) だけ。サイドや &include には
     * その上にページ見出しが無く、消すと題名がどこにも出ない。
     * 見出しの id やページ内リンクの解決より前に外す。
     */
    $title_heading = markdown_title_heading($section, $front_matter);
    markdown_apply_front_matter($page, $front_matter, false,
				markdown_heading_text($title_heading));
    if(!is_null($title_heading) && !empty($page['is_main']))
	$title_heading->parentNode->removeChild($title_heading);

    markdown_move_code_positions($section);
    markdown_diagram_setup($section);
    /*
     * [TOC] と [PAGES] は検索語の印より先に置き換える。印 (mark) が付くと、
     * 目印が「文字だけの段落」でなくなる。
     */
    markdown_replace_toc($page, $section);
    markdown_replace_pages($page, $section);
    markdown_append_sentence($page, $section);
    $ids = markdown_set_heading_ids($page, $section);
    markdown_resolve_section_links($section, $ids);
    markdown_unwrap_figures($section);
    /* 取り込みは一番最後。上の後処理が取り込んだ中身に及ばないように */
    markdown_expand_embeds($page, $section);
    /*
     * 節の深さの印は直下のブロックにしか付けないので、取り込みの後でも取り込んだ
     * 中身には及ばない (付くのは包み div.embed 自身)。最後に付ければ、目次・ツリー・
     * 取り込みで置き換わった要素にも、写す手間なしで付く。
     */
    markdown_set_section_levels($section);
    return true;
}

/*
 * 本文の直下のブロックに、そのブロックが入っている節の深さ (直前の見出しの # の数) を
 * data-section-level として付ける。テーマはこれで節ごと字下げする
 * (theme/common/style/.heading.css。wiki 記法は節が入れ子なので印は要らない)。
 *
 * Markdown の見出しはフラットで、節がどこで終わるかは CSS では決められない。
 * 印は設定 (THEME_HEADING_INDENT) によらず常に付け、下げるかどうかは CSS が決める。
 *
 *   - 見出し自身には付けない (CSS が h3〜h6 を要素名で指す)
 *   - 最初の見出しより前のブロックには付けない
 *   - 中 (引用・箇条書き・折りたたみ) は辿らない。外側が下がれば中も下がる。
 *     引用などの中に書いた見出しは、節の区切りにしない
 *   - 札に # を書いた折りたたみ (:::details ### 見出し) は、その段の見出しとして
 *     自分にだけその段を付ける。中身は折りたたみに閉じているので、後ろは変えない
 *   - 脚注 (div.footnotes) には付けない。最後の節ではなくページ全体のもの
 */
function markdown_set_section_levels($dom) {
    $level = 0;
    foreach($dom->childNodes as $child) {
	if(!($child instanceof DOMElement))
	    continue;
	if(preg_match('/^h([1-6])$/', $child->nodeName, $matches)) {
	    $level = (int)$matches[1];
	    continue;
	}
	if($child->nodeName === 'div' && dom_has_class($child, 'footnotes'))
	    continue;
	$own = $level;
	if($child->nodeName === 'details') {
	    foreach($child->childNodes as $summary) {
		if($summary instanceof DOMElement && $summary->nodeName === 'summary') {
		    $heading_level = (int)$summary->getAttribute('data-heading-level');
		    if($heading_level >= 1)
			$own = $heading_level;
		    break;
		}
	    }
	}
	if($own >= 1)
	    dom_set_attribute($child, 'data-section-level', (string)$own);
    }
}

/*
 * 中身が目印だけの段落 ([TOC] / [PAGES …]) を拾う。返すのは [要素, 目印の名前, 引数] の並び。
 * 目印は文字だけの段落に限る ([TOC]: URL のように参照の定義を書いたものはリンクに
 * なるので当たらない)。コードの中は段落ではないので当たらない。
 */
function markdown_marker_paragraphs($dom) {
    $markers = array();
    foreach($dom->getElementsByTagName('p') as $p) {
	foreach($p->childNodes as $child)
	    if(!($child instanceof DOMText))
		continue 2;
	$text = trim($p->textContent);
	if(strcasecmp($text, '[TOC]') == 0)
	    $markers[] = array('element' => $p, 'name' => 'toc', 'args' => '');
	else if(preg_match('/^\[PAGES(?:[ \t]+([^\]]*))?\]$/i', $text, $matches))
	    $markers[] = array('element' => $p, 'name' => 'pages', 'args' => isset($matches[1]) ? $matches[1] : '');
    }
    return $markers;
}

/*
 * [TOC] とだけ書いた段落を、ツールの「目次」と同じ形の目次にする (wiki 記法の &index)。
 * 見出しは描いている途中の DOM から拾う (保存前のプレビューでも、いまの見出しが出る)。
 * サイドや取り込まれた先でも出す。項目はページの URL + #id なので、そこから押しても飛べる。
 * 部分編集の範囲は目印の行のものを引き継ぐ ([TOC] の行をダブルクリックで直せる)。
 */
function markdown_replace_toc(&$page, $dom) {
    $markers = array();
    foreach(markdown_marker_paragraphs($dom) as $marker)
	if($marker['name'] === 'toc')
	    $markers[] = $marker;
    if(empty($markers))
	return;

    $headings = array();
    markdown_headings($dom, $headings);
    foreach($markers as $marker) {
	$p = $marker['element'];
	if(empty($headings)) {
	    $p->parentNode->removeChild($p);
	    continue;
	}
	/*
	 * data-pagename は付けない。部分編集 (nextform.js) は data-pagename を持つ要素を
	 * ページとみなしてチケットを読むので、付けるとこの目次を直せなくなる。
	 */
	$document = dom_create_document();
	$summary = dom_append_child($document, 'section', 'summary');
	markdown_append_summary_list($page, $summary, $headings);
	foreach(array('data-twp', 'data-twl') as $name)
	    if($p->hasAttribute($name))
		dom_set_attribute($summary, $name, $p->getAttribute($name));
	$p->parentNode->replaceChild(dom_owner($p)->importNode($summary, true), $p);
    }
}

/*
 * [PAGES …] とだけ書いた段落を、子ページのツリーにする (wiki 記法の &treepages)。
 * 一覧は &pages と同じ部品 (page_find() と pagelist_append() の show=tree) で作る。
 * 読めない指定があれば文字のまま残す。子ページが無ければ段落ごと消す (&pages と同じ)。
 * 一覧はページの増減で変わるので、書き出しの差分のために depend_pages_unknown を立てる。
 */
function markdown_replace_pages(&$page, $dom) {
    foreach(markdown_marker_paragraphs($dom) as $marker) {
	if($marker['name'] !== 'pages')
	    continue;
	$query = markdown_pages_parse_args($page, $marker['args']);
	if($query === false)
	    continue;
	$page['depend_pages_unknown'] = true;

	$p = $marker['element'];
	$pages = page_find($query['pagename'], $query['find_condition']);
	$document = dom_create_document();
	$section = pagelist_append($document, $pages, $query['list_options'], page_args($page));
	if(empty($section)) {
	    $p->parentNode->removeChild($p);
	    continue;
	}
	dom_remove_empty($section);
	foreach(array('data-twp', 'data-twl') as $name)
	    if($p->hasAttribute($name))
		dom_set_attribute($section, $name, $p->getAttribute($name));
	$owner = dom_owner($p);
	$nodes = array();
	foreach($document->childNodes as $child)
	    $nodes[] = $child;
	foreach($nodes as $child)
	    $p->parentNode->insertBefore($owner->importNode($child, true), $p);
	$p->parentNode->removeChild($p);
    }
}

/*
 * [PAGES …] の指定を読む。&treepages と同じ語を空白で区切って並べる。
 *   対象のページ   Markdown のリンクと同じ規則 (名前だけ・./ は子、../ は兄弟、
 *                  /名前 はトップ階層)。/ だけならサイト全体。省けばこのページ。
 *                  空白は %20 と書く
 *   sort=mtime|btime|size、reverse、withsystem、children (直下だけ)、件数
 * 読めない語があれば false。
 */
function markdown_pages_parse_args(&$page, $args) {
    $find_condition = array('is_pagename_only' => true, 'is_ignore_system_page' => true);
    $list_options = array('show' => 'tree', 'showhidden' => true, 'context' => array('page' => &$page));
    $path = null;
    foreach(preg_split('/[ \t]+/', trim($args), -1, PREG_SPLIT_NO_EMPTY) as $token) {
	if(preg_match('/^sort=(mtime|btime|size)$/', $token, $matches))
	    $find_condition['sort'] = $matches[1];
	else if($token === 'reverse')
	    $find_condition['reverse'] = true;
	else if($token === 'withsystem')
	    $find_condition['is_ignore_system_page'] = false;
	else if($token === 'children')
	    $find_condition['is_children_only'] = true;
	else if(preg_match('/^[1-9][0-9]*$/', $token))
	    $list_options['limit'] = (int)$token;
	else if(strpos($token, '=') !== false)
	    return false;	/* 知らない「名前=値」(&pages の tag= や fields= など) は書けない */
	else if(is_null($path))
	    $path = rawurldecode($token);
	else
	    return false;
    }

    $base = isset($page['markdown_base_pagename']) ? $page['markdown_base_pagename'] : $page['name'];
    if(is_null($path))
	$pagename = $base;
    else if($path === '/')
	$pagename = '';
    else {
	if(substr($path, 0, 1) !== '/' && strpos($path, './') !== 0 && strpos($path, '../') !== 0)
	    $path = './' . $path;
	$pagename = page_path_to_pagename($path, $base, false);
    }
    $list_options['base_pagename'] = $pagename;
    return array('pagename' => $pagename, 'find_condition' => $find_condition, 'list_options' => $list_options);
}

/*
 * 段落にそれ 1 つだけの図 (キャプションや left / right の付いた ![](..)) は、
 * 段落 (p) から出す。figure は p の中に置けない。
 */
function markdown_unwrap_figures($dom) {
    $figures = array();
    foreach($dom->getElementsByTagName('figure') as $figure)
	$figures[] = $figure;
    foreach($figures as $figure) {
	$p = $figure->parentNode;
	if(!($p instanceof DOMElement) || strtolower($p->nodeName) !== 'p' ||
	   !markdown_is_only_child($p, $figure))
	    continue;
	markdown_copy_positions($p, $figure);
	$p->parentNode->replaceChild($figure, $p);
    }
}

/* 部分編集の範囲 (data-twp / data-twl) を引き継ぐ。段落を別の要素に置き換えるとき */
function markdown_copy_positions($from, $to) {
    foreach(array('data-twp', 'data-twl') as $name)
	if($from->hasAttribute($name))
	    dom_set_attribute($to, $name, $from->getAttribute($name));
}

/* $element の中身が $child だけか (前後の空白の文字は数えない) */
function markdown_is_only_child($element, $child) {
    foreach($element->childNodes as $node) {
	if($node === $child)
	    continue;
	if($node instanceof DOMText && trim($node->nodeValue) === '')
	    continue;
	return false;
    }
    return true;
}

/*
 * ![](ページ) の取り込みを展開する。描画では今と同じリンクに印だけを付けてある
 * (markdown_embed_register())。印の付いたリンクの段落を、そのページの描画に置き換える。
 *
 * 権限・存在・ループはここで確かめる (wiki 記法の &include と同じ順と判定)。
 * 取り込めないものは、印を外してリンクのまま残す。印は 1 度使ったら表から消す。
 * 取り込んだ中身は検索の文字に入らない (markdown_texts() はここを通らない)。
 */
function markdown_expand_embeds(&$page, $dom) {
    global $MARKDOWN_EMBEDS;

    $marked = array();
    $xpath = new DOMXPath(dom_owner($dom));
    foreach($xpath->query('.//*[@data-markdown-embed]', $dom) as $element)
	$marked[] = $element;
    foreach($marked as $a) {
	$token = $a->getAttribute('data-markdown-embed');
	$a->removeAttribute('data-markdown-embed');
	if(!isset($MARKDOWN_EMBEDS[$token]))
	    continue;
	$embed = $MARKDOWN_EMBEDS[$token];
	unset($MARKDOWN_EMBEDS[$token]);

	$p = $a->parentNode;
	if(!($p instanceof DOMElement) || strtolower($p->nodeName) !== 'p' || !markdown_is_only_child($p, $a))
	    continue;
	$pagename = $embed['pagename'];
	if(!page_is_exists($pagename) || !auth_has_permission($pagename, 'read'))
	    continue;
	$chain = default_value($page['include_pages'], array());
	$chain[] = $page['name'];
	if(in_array($pagename, $chain, true))
	    continue;
	$target = page_read($pagename);
	if(page_get_type($target) === 'file')
	    continue;
	$target['include_pages'] = $chain;
	$page['depend_pages'][$pagename] = true;

	/*
	 * 取り込んだ中身は包みに入れ、段落の部分編集の範囲を包みに引き継ぐ (見出しの節を
	 * 編集するとき、範囲の無い要素で欄の覆いが止まらないように)。
	 */
	$document = dom_create_document();
	$wrapper = dom_append_child($document, 'div', 'embed');
	$container = markdown_image_open_figure($wrapper, $embed['params'], $embed['caption']);
	page_handle($target, $container);
	markdown_image_close_figure($container, $embed['caption']);
	markdown_prefix_footnote_ids($wrapper, $token);

	$owner = dom_owner($p);
	$imported = $owner->importNode($wrapper, true);
	markdown_copy_positions($p, $imported);
	$p->parentNode->replaceChild($imported, $p);
    }
}

/*
 * 取り込んだ Markdown のページの脚注の id (fn:1 / fnref:1) に、取り込みごとの接頭辞を
 * 付ける。付けないと外側のページの脚注と同じ id になり、外側の [1] を押すと
 * 取り込んだ側の脚注に飛ぶ。
 */
function markdown_prefix_footnote_ids($dom, $prefix) {
    $xpath = new DOMXPath(dom_owner($dom));
    foreach($xpath->query('.//*[@id]', $dom) as $element) {
	$id = $element->getAttribute('id');
	if(preg_match('/^fn(ref)?[:-]/', $id))
	    $element->setAttribute('id', $prefix . '-' . $id);
    }
    foreach($xpath->query('.//a[@href]', $dom) as $a) {
	$href = $a->getAttribute('href');
	if(preg_match('/^#(fn(ref)?[:-].*)$/', $href, $matches))
	    $a->setAttribute('href', '#' . $prefix . '-' . $matches[1]);
    }
}

/*
 * 変換後の DOM の文字に sentence の後処理を掛ける。
 *
 * wiki 記法は文字を組み立てながら sentence_append() に通すので、検索から
 * ページを開いたときに語が印 (mark) で示される。Markdown はライブラリが
 * 作った HTML を DOM ごと取り込むため、その経路を通らず、印が付かなかった。
 *
 * **ページ名の自動リンク (pagename) は掛けない。** Markdown を書く人は
 * [[...]] で明示的にリンクする習慣を持っており、素の語が勝手にリンクになるのは
 * 驚きになる。種別 text (text_show) と &pre が同じ理由で excludes している。
 *
 * pre / code の中と、リンクの中には掛けない。前者は原文をそのまま見せる場所で、
 * 後者は表示名を組み替えたくないため。
 */
function markdown_append_sentence(&$page, $dom) {
    if(!isset($page['sentence']))
	return;

    $texts = array();
    markdown_collect_texts($dom, $texts);
    foreach($texts as $text_node) {
	$parent = $text_node->parentNode;
	if(!($parent instanceof DOMElement))
	    continue;

	$converted = dom_create_document();
	sentence_append($converted, $text_node->nodeValue, $page,
			array('excludes' => array('pagename')));
	/* 何も当たらなければ文字 1 つが返る。触らずに残す */
	if($converted->childNodes->length == 1 &&
	   $converted->firstChild instanceof DOMText)
	    continue;

	$owner = dom_owner($text_node);
	foreach($converted->childNodes as $child)
	    $parent->insertBefore($owner->importNode($child, true), $text_node);
	$parent->removeChild($text_node);
    }
}

/*
 * 後処理を掛ける文字を集める。あとで木を組み替えるので、先に集めきる。
 */
function markdown_collect_texts($dom, &$texts) {
    static $skips = array('pre' => true, 'code' => true, 'a' => true);
    foreach($dom->childNodes as $child) {
	if($child instanceof DOMText) {
	    if(trim($child->nodeValue) !== '')
		$texts[] = $child;
	    continue;
	}
	if(!($child instanceof DOMElement))
	    continue;
	if(isset($skips[strtolower($child->nodeName)]))
	    continue;
	markdown_collect_texts($child, $texts);
    }
}

function markdown_show(&$page, $dom) {
    markdown_convert($page, $dom);
}

/*
 * 変換後の DOM から見出しを拾う。返すのは [レベル, 文字, 要素] の並び。
 * Markdown の見出しは h1〜h6 で、入れ子ではなく深さが数字で表される。
 *
 * 折りたたみ (:::details) の見出しも拾う (wiki 記法の *(optional) と同じく、
 * id を振って目次に載せる)。深さは data-heading-level (見出しの先頭の # の数)。
 * 書いていなければ直前の見出し (h1〜h6) の 1 段下。$last_level はその直前の深さ。
 */
function markdown_headings($dom, &$headings, &$last_level = 0) {
    foreach($dom->childNodes as $child) {
	if(!($child instanceof DOMElement))
	    continue;
	if(preg_match('/^h([1-6])$/', $child->nodeName, $matches)) {
	    $text = trim($child->textContent);
	    if($text !== '')
		$headings[] = array('level' => (int)$matches[1],
				    'text' => $text,
				    'element' => $child);
	    $last_level = (int)$matches[1];
	} else if($child->nodeName === 'summary' && $child->hasAttribute('data-heading-level')) {
	    $text = trim($child->textContent);
	    $level = (int)$child->getAttribute('data-heading-level');
	    if($level < 1)
		$level = min(6, $last_level + 1);
	    if($text !== '')
		$headings[] = array('level' => $level, 'text' => $text, 'element' => $child);
	}
	markdown_headings($child, $headings, $last_level);
    }
}

/*
 * 見出しに id を振る。
 *
 * id の作り方は wiki 記法と同じ page_get_section_id()。同じにしておくと、
 * [[ページ名#見出し]] が種別をまたいで同じアンカーを指す。
 * 同じ文字の見出しが 2 つあるときは先に出たほうだけに振る (wiki と同じ)。
 * サイドページに振らないのも wiki と同じで、本文と id がぶつかるため。
 *
 * 振った id を「見出しの文字 => id」で返す (markdown_resolve_section_links() が使う)。
 */
function markdown_set_heading_ids(&$page, $dom) {
    if(empty($page['is_main']))
	return array();
    $headings = array();
    markdown_headings($dom, $headings);
    $ids = array();
    $used = array();
    foreach($headings as $heading) {
	$id = page_get_section_id($page['name'], $heading['text']);
	if(isset($used[$id]))
	    continue;
	$used[$id] = true;
	$ids[$heading['text']] = $id;
	dom_set_attribute($heading['element'], 'id', $id);
    }
    return $ids;
}

/*
 * GitHub が見出しに付けるアンカーの形。小文字にし、文字・数字・_・- ・空白
 * 以外を落とし、空白を - にする。VS Code や GitHub で書いた目次はこの形で
 * 見出しを指している ([概要](#getting-started) など)。
 */
function markdown_heading_slug($text) {
    $slug = mb_strtolower($text, 'UTF-8');
    $slug = preg_replace('/[^\p{L}\p{M}\p{N}\p{Pc} -]/u', '', $slug);
    return str_replace(' ', '-', $slug);
}

/*
 * ページの中の見出しを指すリンク ([表示名](#見出し)) を、見出しの id に向け直す。
 *
 * 見出しの id は page_get_section_id() のハッシュ (hf1b905e など) なので、
 * #見出し と書いたままでは届かない。見出しの文字と一致するものを先に、
 * 無ければ GitHub の形 (markdown_heading_slug()) で一致するものを探す。
 *
 * **どれにも当たらなければ触らない。** 脚注 (#fn:1) や、id を直に書いた
 * リンク (#hf1b905e) はそのまま届く。脚注は class で先に外しておく
 * (脚注の記号と同じ文字の見出しがあっても向け直さないため)。
 */
function markdown_resolve_section_links($dom, $ids) {
    if(empty($ids))
	return;
    $slugs = array();
    foreach($ids as $text => $id) {
	$slug = markdown_heading_slug((string)$text);
	if(!isset($slugs[$slug]))
	    $slugs[$slug] = $id;
    }

    foreach($dom->getElementsByTagName('a') as $a) {
	$href = $a->getAttribute('href');
	if($href === '' || $href[0] !== '#')
	    continue;
	if(preg_match('/\bfootnote-(ref|backref)\b/', $a->getAttribute('class')))
	    continue;
	$fragment = rawurldecode(substr($href, 1));
	if(isset($ids[$fragment]))
	    dom_set_attribute($a, 'href', '#' . $ids[$fragment]);
	else if(isset($slugs[$fragment]))
	    dom_set_attribute($a, 'href', '#' . $slugs[$fragment]);
    }
}

function markdown_source_append(&$page, $dom, $contents) {
    $pre = dom_append_child($dom, 'pre', 'text');
    dom_append_text($pre, $contents);
}

function markdown_source(&$page, $dom) {
    title_set_pagename('Source of $pagename$', $page['name']);
    markdown_source_append($page, $dom, page_get_contents($page));
}

function markdown_edit(&$page, $dom) {
    text_edit($page, $dom, 'markdown');
}

function markdown_write(&$page, $dom) {
    $contents = default_value($page['args']['contents'], '');
    $contents = markdown_normalize($page, $contents);
    $page['args']['contents'] = $contents;

    if(!empty($page['args']['preview'])) {
	markdown_convert($page, $dom, $contents);
	text_edit($page, $dom, 'markdown', $contents, default_value($page['args']['ticket'], ''));
    } else {
	text_write($page, $dom, 'markdown');
    }
}

/*
 * 検索インデックス (2-gram) に渡す本文。
 * 変換してから文字だけを取り出す。記号を正規表現で落とす方式にしないのは、
 * 表や脚注の中身まで漏れなく拾うため。wiki 側の wiki_texts() と同じ流儀。
 */
function markdown_texts(&$page) {
    $html = markdown_render_html($page, page_get_contents($page));
    if($html === false)
	return array('body' => explode("\n", page_get_contents($page)));

    $search_dom = dom_create_document();
    markdown_append_html($search_dom, $html);
    /* [TOC] などの目印は本文の文字ではない (読めない [PAGES …] は画面と同じく文字のまま) */
    foreach(markdown_marker_paragraphs($search_dom) as $marker)
	if($marker['name'] !== 'pages' || markdown_pages_parse_args($page, $marker['args']) !== false)
	    $marker['element']->parentNode->removeChild($marker['element']);
    $texts_info = array('body' => array());
    dom_texts($search_dom, $texts_info['body']);
    return $texts_info;
}

/*
 * 目次 (?option=summary)。見出しを拾って入れ子の一覧にする。
 *
 * 出す形は wiki 記法の目次と同じ section.summary + ul で、
 * 項目は dom_append_page_link() が作る。見出しの id も同じ規則なので、
 * 目次から飛べるし、他のページから [[ページ名#見出し]] でも同じ場所に届く。
 */
function markdown_summary(&$page, $dom) {
    $front_matter = array();
    $html = markdown_render_html($page, page_get_contents($page), $front_matter);
    if($html === false)
	return;

    $converted = dom_create_document();
    if(!markdown_append_html($converted, $html))
	return;

    /* 題名にした # は本文に無い (markdown_convert)。無い見出しを指さない */
    $title_heading = markdown_title_heading($converted, $front_matter);
    if(!is_null($title_heading))
	$title_heading->parentNode->removeChild($title_heading);

    $headings = array();
    markdown_headings($converted, $headings);
    /* [TOC] などの目印は書き出しの文字にしない */
    foreach(markdown_marker_paragraphs($converted) as $marker)
	$marker['element']->parentNode->removeChild($marker['element']);

    $summary = dom_append_child($dom, 'section', 'summary',
				array('data-pagename' => $page['name']));
    if(empty($headings)) {
	/* 見出しが 1 つも無いページでは、書き出しを見せる (wiki と同じ考え) */
	$texts = array();
	dom_texts($converted, $texts);
	if(!empty($texts))
	    dom_append_text($summary, $texts[0]);
	return;
    }

    markdown_append_summary_list($page, $summary, $headings);
}

/*
 * 見出しの深さで ul を入れ子にした目次を $summary に足す。
 * ツールの「目次」(markdown_summary()) と本文の [TOC] (markdown_replace_toc()) が使う。
 *
 * Markdown の見出しは深さが数字なので、h1 の次に h3 が来ることもある。
 * 飛んでいても 1 段だけ深くし、浅くなったらその深さまで戻る。
 * 「同じ深さの見出しが入れ子にならない」ことが肝心で、そこを間違えると
 * 目次が本文と違う形に見える。
 *
 * 項目は「ページの URL + #id」(dom_append_page_link())。id は振る側と同じ
 * page_get_section_id() で作るので、サイドや取り込まれた先から押しても飛べる。
 */
function markdown_append_summary_list(&$page, $summary, &$headings) {
    $ids = array();
    $stack = array();	/* 各段の ul と、その段で最後に足した li */
    $root = dom_append_child($summary, 'ul');
    foreach($headings as $heading) {
	$id = page_get_section_id($page['name'], $heading['text']);
	if(isset($ids[$id]))
	    $id = '';		/* 同じ文字の見出しには id が振られていない */
	else
	    $ids[$id] = true;

	while(!empty($stack) && $stack[count($stack) - 1]['level'] > $heading['level'])
	    array_pop($stack);

	if(empty($stack)) {
	    $stack[] = array('level' => $heading['level'], 'ul' => $root, 'last_li' => null);
	} else if($stack[count($stack) - 1]['level'] < $heading['level']) {
	    $parent = &$stack[count($stack) - 1];
	    /* 親の項目がまだ無い深さ (h2 から始まる文書など) では同じ ul に置く */
	    $ul = is_null($parent['last_li']) ? $parent['ul'] : dom_append_child($parent['last_li'], 'ul');
	    unset($parent);
	    $stack[] = array('level' => $heading['level'], 'ul' => $ul, 'last_li' => null);
	}

	$top = count($stack) - 1;
	$li = dom_append_child($stack[$top]['ul'], 'li');
	$stack[$top]['last_li'] = $li;
	dom_append_page_link($li, $heading['text'], $page['name'], $id);
    }
}

/*
 * 保存前の整形。本文には手を入れない。
 *
 * wiki 記法の normalize は表の桁揃えなどを行うが、Markdown の原文は
 * 利用者が書いたとおりに残すべきで、整形すると別のツール (Obsidian など) と
 * 往復したときに差分が出る。この関数が無いと insert / replace / listedit /
 * templateedit の 4 画面が Markdown ページで動かないので、素通しで用意する。
 *
 * 本文は返すだけだが、**フロントマターの title・short_title・tags はここで拾う**。
 * wiki 記法の &title{} も wiki_normalize() の中の変換で拾われており、
 * 保存の経路 (write / insert / replace / listedit / templateedit) が
 * どれでも題名が付くのはそのため。同じ場所に置いて経路を揃える。
 * ここは保存の経路なので、書いていない項目は消す (markdown_apply_front_matter)。
 */
function markdown_normalize(&$page, $text) {
    $front_matter = array();
    $html = markdown_render_html($page, $text, $front_matter);

    /* 本文の先頭の # も題名になる (markdown_title_heading) */
    $heading_title = '';
    if($html !== false) {
	$converted = dom_create_document();
	if(markdown_append_html($converted, $html))
	    $heading_title = markdown_heading_text(
		markdown_title_heading($converted, $front_matter));
    }
    markdown_apply_front_matter($page, $front_matter, true, $heading_title);
    return $text;
}
?>
