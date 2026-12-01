<?php
/*
 * Markdown の [[ページ名]] 記法。
 *
 * 書き方は Obsidian や MediaWiki に合わせて **対象が先、表示名が後**:
 *
 *   [[ページ名]]              そのまま表示してリンクする
 *   [[ページ名|表示名]]        表示名でリンクする
 *   [[../隣のページ]]          相対指定
 *   [[ページ名#見出し]]        ページ内の見出しへ
 *
 * wiki 記法の [[表示>ページ]] とは順が逆だが、Markdown を書く人が持って
 * くる習慣に合わせるほうが実利がある。
 *
 * **行き先は Markdown の [..](..) と同じ規則 (unix型。0.25.0 から)**:
 *
 *   [[名前]] [[./名前]]       そのページの子
 *   [[../名前]]               兄弟
 *   [[/名前]]                 トップ階層
 *
 * Wiki 記法の [[名前]] はトップ階層 (toratorawiki型) で、ここは揃えない。
 * 0.24.0 までは Markdown の中でも Wiki 記法と同じ規則だったので、名前だけの
 * [[..]] は行き先が変わった。直す必要のあるものは app/tool/markdown_wikilink_check
 * が出す (docs/development/design-markdown-wikilink-path.md)。
 *
 * 表示名を書かないときは、書いた文字から先頭の / か ./ を 1 つ外して表示する
 * ([[/料理]] は「料理」)。名前だけの [[料理]] を [[/料理]] と直しても見た目が
 * 変わらないようにするため。../ は外さない (兄弟か子かが表示から読めなくなる)。
 *
 * **リンクの HTML は dom_append_page_link() に作らせる。**
 * 存在しないページの印 (a.not_exists)、未読、自分自身、親子関係の class、
 * data-link-pagename は、サイドの一覧や既存の CSS が使っている。
 * ここで属性を組み立て直すと、必ずどれかを取りこぼす。
 *
 * **このファイルは vendor/autoload.php を読んだあとに require すること。**
 */

class MarkdownWikiLink extends League\CommonMark\Node\Inline\AbstractInline {
    private $target;

    public function __construct(string $target) {
	parent::__construct();
	$this->target = $target;
    }

    public function getTarget(): string {
	return $this->target;
    }
}

class MarkdownWikiLinkParser implements League\CommonMark\Parser\Inline\InlineParserInterface {
    /* 改行と入れ子は許さない。[[ の直後から ]] まで。表 (table.inc) も同じものを見る */
    const PATTERN = '\[\[([^\[\]\r\n]+)\]\]';

    public function getMatchDefinition(): League\CommonMark\Parser\Inline\InlineParserMatch {
	return League\CommonMark\Parser\Inline\InlineParserMatch::regex(self::PATTERN);
    }

    public function parse(League\CommonMark\Parser\InlineParserContext $inlineContext): bool {
	$inlineContext->getCursor()->advanceBy($inlineContext->getFullMatchLength());
	$matches = $inlineContext->getSubMatches();
	$inlineContext->getContainer()->appendChild(new MarkdownWikiLink((string)$matches[0]));
	return true;
    }
}

class MarkdownWikiLinkRenderer implements League\CommonMark\Renderer\NodeRendererInterface {
    public function render(League\CommonMark\Node\Node $node,
			   League\CommonMark\Renderer\ChildNodeRendererInterface $childRenderer) {
	if(!($node instanceof MarkdownWikiLink))
	    return '';
	return markdown_wikilink_html($node->getTarget());
    }
}

/*
 * [[...]] の中身を、行き先 (target)・見出し (section)・表示名 (label) に分ける。
 * 確認の道具 (app/tool/markdown_wikilink_check) も同じ分け方で読む。
 *
 * target は # より前 (前後の空白を取ってから切る)。空ならそのページ自身。
 * label は | の後ろ。書いていなければ、書いた文字から先頭の / か ./ を
 * 1 つ外したもの (外すと # より前が空になるもの、[[/]] [[./]] [[/#見出し]] は
 * 書いたまま)。
 */
function markdown_wikilink_split($raw) {
    $label = '';
    $target = $raw;
    $has_pipe = false;
    if(($position = strpos($raw, '|')) !== false) {
	$target = substr($raw, 0, $position);
	$label = trim(substr($raw, $position + 1));
	$has_pipe = true;
    }
    $target = trim($target);
    $written = $target;

    $sectionname = '';
    if(($position = strpos($target, '#')) !== false) {
	$sectionname = substr($target, $position + 1);
	$target = substr($target, 0, $position);
    }

    if($label === '') {
	$prefix = '';
	if(substr($written, 0, 1) === '/')
	    $prefix = '/';
	else if(substr($written, 0, 2) === './')
	    $prefix = './';
	$stripped = substr($written, strlen($prefix));
	$hash = strpos($stripped, '#');
	$stripped_target = ($hash === false) ? $stripped : substr($stripped, 0, $hash);
	if($prefix !== '' && trim($stripped_target) !== '')
	    $label = $stripped;
	else if(!$has_pipe && strpos($written, '#') !== false)
	    /* 見出しつきは原文のまま (前後の空白も) 出す。0.24.0 までと同じ */
	    $label = $raw;
	else
	    $label = $written;
    }
    return array('target' => $target, 'section' => $sectionname, 'label' => $label);
}

/*
 * [[...]] の中身をページ名と表示名に分け、リンクの HTML を返す。
 * 行き先は [..](..) と同じ markdown_resolve_pagename() (image.inc) で決め、
 * 見出しの id は wiki 記法 (wiki_link) と同じ関数で作る。
 */
function markdown_wikilink_html($raw) {
    global $MARKDOWN_CURRENT_PAGENAME;

    $split = markdown_wikilink_split($raw);
    $target = $split['target'];
    $sectionname = $split['section'];

    $base = isset($MARKDOWN_CURRENT_PAGENAME) ? $MARKDOWN_CURRENT_PAGENAME : '';
    /* [[#見出し]] のようにページ名が空なら、そのページ自身を指す */
    $pagename = ($target === '') ? $base : markdown_resolve_pagename($target);

    $id = ($sectionname === '') ? '' : page_get_section_id($pagename, $sectionname);

    $document = dom_create_document();
    dom_append_page_link($document, $split['label'], $pagename, $id);
    return dom_save_html($document);
}
?>
