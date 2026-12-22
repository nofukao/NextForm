<?php
$TOOLS['page']['rename'] = array(
    'order' => 80,
    'show' => 'rename_tool'
    );

function rename_tool(&$page, $dom) {
    $pagename = empty($page) ? '' : $page['name'];
    tools_add_link(
	$dom,
	array('name' => l('Rename'),
	      'disable' => empty($page),
	      'uri' => url_make($pagename, array('option' => 'rename'))));
}

$OPTIONS['rename'] = array(
    'show' => 'rename_show',
    'write' => 'rename_write',
    );

function rename_show(&$args, $dom) {
    $page = &main_page();
    $has_permission = auth_warn($page['name'], 'write') && lock_warn($page);
    title_set_pagename('Rename $pagename$', $page['name']);

    $form = dom_append_page_form($page, $dom,
				 array('option' => 'rename',
				       'action' => 'write',
				     ));

    $ul = dom_append_child($form, 'ul', 'form');
    $li = dom_append_child($ul, 'li');
    $label = dom_append_child($li, 'label', 'rename');
    dom_append_text($label, l('Page name'));

    $text = dom_append_child($label, 'input', '', array('type' => 'text', 'name' => 'newpage'));
    dom_set_attribute($text, 'value', $page['name']);

    $submit = dom_append_child($li, 'input', '', array('type' => 'submit', 'value' => l('Run')));
    if(!$has_permission)
	dom_set_attribute($submit, 'disabled', 'disabled');

    $subpages = page_find($page['name'], array('is_pagename_only' => true));
    if(!empty($subpages)) {
	$li = dom_append_child($ul, 'li');
	$label = dom_append_child($li, 'label', 'rename_subpages');
    
	$check = dom_append_child($label, 'input', '',
				  array(
				      'type' => 'checkbox',
				      'name' => 'rename_subpages',
				      'value' => 'on',
				      'checked' => 'checked',
				      ));
	dom_append_text($label, l('Rename follow subpages'));

	pagelist_append($li, $subpages, array('fields' => '[[pagename]]'));
    }
    return false;
}

function rename_write(&$args, $dom) {
    $page = &target_page($args);
    title_set_pagename('Rename $pagename$', $page['name']);
    if(page_rename($page['name'], $args['newpage'], !empty($args['rename_subpages'])))
	rename_notice_extension($page, page_path_to_pagename($args['newpage']));
    return false;
}

/*
 * 添付の拡張子が変わったら、中身と種類は変わらないことを知らせる。$page は元のページ。
 * page_rename() は書き込みや削除に失敗しても true を返すので、名前が移ったかを見る。
 * 子ページの拡張子は変わらない (名前の前のほうだけが変わる) ので、見なくてよい。
 * 設計は docs/development/design-rename-extension-notice.md。
 */
function rename_notice_extension(&$page, $newpagename) {
    if(page_get_type($page) !== 'file' ||
       page_is_exists($page['name']) || !page_is_exists($newpagename))
	return;
    $old = file_get_extension($page['name']);
    $new = file_get_extension($newpagename);
    $content_type = default_value($page['meta']['Content-type'], '');
    if(!rename_is_extension_mismatch($page, $newpagename, $old, $new, $content_type))
	return;
    message_notice(
	lf('The extension has changed from $old$ to $new$, but the contents of the file and its type$type$ are the same as before. ' .
	   'To make it another format, attach the converted file. ' .
	   'If only the recorded type is wrong, correct it with "Change Content-type" on the edit screen.',
	   array('old' => $old === '' ? l('(none)') : '.' . $old,
		 'new' => $new === '' ? l('(none)') : '.' . $new,
		 'type' => $content_type === '' ? '' : '(' . $content_type . ')')));
}

/* 拡張子が変わり、新しい拡張子が中身に合うとは言えないか */
function rename_is_extension_mismatch(&$page, $newpagename, $old, $new, $content_type) {
    $format = file_extension_format($new);
    if($format === file_extension_format($old))
	return false;
    if($new === '')
	return true;

    /* 種類に合う拡張子 (image/jpeg の .jpg など) */
    if($format === file_content_type_format($content_type))
	return false;

    /* 添付したときの拡張子。画像の種類は中身から決まるので、画像は種類のほうだけを信じる */
    if(strpos(strtolower(trim($content_type)), 'image/') !== 0 &&
       $format === file_extension_format(file_get_extension(default_value($page['meta']['original_filename'], ''))))
	return false;

    /* 名前を変えるだけで Markdown として描画される */
    if($format === 'md') {
	$new_page = $page;
	$new_page['name'] = $newpagename;
	return !file_is_markdown($new_page);
    }
    return true;
}
?>
