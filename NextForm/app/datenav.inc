<?php
/*
 * 日付のページ (親/YYYY-MM-DD と 親/YYYY-MM-DD_N) を開いたときに、本文の上と下に出す
 * 前の日・親・次の日へのリンク (docs/development/design-day-nav.md)。
 *
 * main() が本文の外側に足す。ふつうに開いた本文だけが main() のその場所を通るので、
 * 編集や履歴の画面・サイド・取り込み・静的な書き出しには出ない。書き出しに出しては
 * いけない: 書き出しは本文のリンクをたどるので、1 日分を書き出しただけで全部の日が出る。
 */

/* 名前が日付のページで、日付が実在すれば datepage_parse() の値。そうでなければ false */
function datenav_parse($pagename) {
    $parsed = datepage_parse($pagename);
    if($parsed === false)
	return false;
    list($year, $month, $day) = explode('-', $parsed['date']);
    if(!checkdate((int)$month, (int)$day, (int)$year))
	return false;
    return $parsed;
}

function datenav_compare($a, $b) {
    if($a['date'] !== $b['date'])
	return strcmp($a['date'], $b['date']);
    return $a['number'] - $b['number'];
}

/*
 * 前と次のページ。array('prev' => .., 'next' => ..) で、無い側は null。
 * 探す条件はカレンダーと同じものを使う (同じキャッシュを使い回せる)。page_find() は名前だけを
 * 見るので、近いほうから順に、実在して読めるかを確かめる。今のページと大小を比べ、一覧の中の
 * 位置は探さない (一覧のキャッシュが古く、今のページが載っていないことがある)。
 */
function datenav_find($pagename) {
    $current = datenav_parse($pagename);
    $sides = array('prev' => array(), 'next' => array());
    foreach(page_find(dirname($pagename), wiki_operator_calendar_day_pages_condition(dirname($pagename))) as $found) {
	$parsed = datenav_parse($found['name']);
	if($parsed === false)
	    continue;
	$parsed['name'] = $found['name'];
	$order = datenav_compare($parsed, $current);
	if($order != 0)
	    $sides[$order < 0 ? 'prev' : 'next'][] = $parsed;
    }

    $result = array();
    foreach($sides as $side => $pages) {
	usort($pages, 'datenav_compare');
	if($side === 'prev')
	    $pages = array_reverse($pages);
	$result[$side] = null;
	foreach($pages as $page) {
	    if(auth_has_permission($page['name'], 'read') && page_is_exists($page['name'])) {
		$result[$side] = $page;
		break;
	    }
	}
    }
    return $result;
}

/* 前・次のリンク。年は、今のページと違うときだけ付ける */
function datenav_append_day($nav, $side, $page, $has_year) {
    global $WIKI_CALENDAR_WEEK_NAME;
    list($year, $month, $day) = explode('-', $page['date']);
    $time = mktime(12, 0, 0, (int)$month, (int)$day, (int)$year);
    $date = nf_date($has_year ? '%Y/%-m/%-d' : '%-m/%-d', $time);
    $week = lf(' ($week$)', array('week' => l($WIKI_CALENDAR_WEEK_NAME[(int)nf_date('%w', $time)])));

    $label = l($side === 'prev' ? 'Prev' : 'Next') . ': ' . $date . $week;
    if($page['number'] > 1)
	$label .= lf(', page $number$', array('number' => $page['number']));

    $a = dom_append_link($nav, url_make($page['name']), $side === 'prev' ? '‹ ' : '', $side);
    dom_set_attribute($a, 'rel', $side);
    dom_set_attribute($a, 'aria-label', $label);
    dom_append_text($a, $date);
    dom_append_text(dom_append_child($a, 'span', 'week'), $week);
    if($page['number'] > 1)
	dom_append_text($a, '_' . $page['number']);
    if($side === 'next')
	dom_append_text($a, ' ›');
}

/* 日付のページでないか、前も次も無ければ ''。読めないページだけがあるときも '' (あることを見せない) */
function datenav_html($pagename) {
    $current = datenav_parse($pagename);
    if($current === false)
	return '';
    $sides = datenav_find($pagename);
    if(is_null($sides['prev']) && is_null($sides['next']))
	return '';

    $dom = dom_create_document();
    $nav = dom_append_child($dom, 'nav', 'day_nav', array('aria-label' => l('Previous and next days')));
    $has_year = array();
    foreach($sides as $side => $page)
	$has_year[$side] = !is_null($page) && substr($page['date'], 0, 4) !== substr($current['date'], 0, 4);
    /* 年の付いた数。狭い画面で曜日を隠す幅を CSS が決めるのに使う */
    if(array_sum($has_year) > 0)
	dom_append_class($nav, 'years_' . array_sum($has_year));

    if(!is_null($sides['prev']))
	datenav_append_day($nav, 'prev', $sides['prev'], $has_year['prev']);

    $parent = dirname($pagename);
    if(auth_has_permission($parent, 'read') && page_is_exists($parent)) {
	$parent_page = page_read($parent);
	/* 題名は改行を含むことがある。1 行に収めるため空白にする (?? は不正な UTF-8 の備え) */
	$title = default_value($parent_page['meta']['title'], '');
	$title = trim(preg_replace('/\s+/u', ' ', $title) ?? $title);
	if($title === '')
	    $title = page_get_simplename($parent);
	/* 親のカレンダーをその日の月で開く。月を移るリンクと同じく、検索エンジンにはたどらせない */
	$a = dom_append_link($nav, url_make($parent, array('calendar' => $current['date'])), '', 'parent');
	dom_set_attribute($a, 'rel', 'nofollow');
	dom_set_attribute($a, 'title', $title);
	dom_append_text(dom_append_child($a, 'span'), $title);
    }

    if(!is_null($sides['next']))
	datenav_append_day($nav, 'next', $sides['next'], $has_year['next']);
    return dom_save_html($dom);
}
?>
