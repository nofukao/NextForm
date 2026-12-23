<?php
$PAGE_TYPES_TEXTBASE = array();
define('PAGE_WRITE_ERROR_NONE',        0);
define('PAGE_WRITE_ERROR_FAIL',        1);
define('PAGE_WRITE_ERROR_BACKUP',      2);
define('PAGE_WRITE_ERROR_IO',          3);
define('PAGE_WRITE_ERROR_CONFLICT',    4);

define('PAGE_SHORTID_KEY_BYTES', 6);
define('PAGE_SHORTID_KEY_REGEX', '[-_0-9a-zA-Z]{8}');

function page_get_pageid($pagename) {
    return ascii_encode($pagename);
}

function page_get_shortid($pagename) {
    $key = substr(md5($pagename, true), 0, PAGE_SHORTID_KEY_BYTES);
    return strtr(base64_encode($key), '/+', '-_');
}

function page_get_pagename($pageid) {
    return ascii_decode($pageid);
}

function page_get_simplename($pagename) {
    $names = explode('/', $pagename);
    return end($names);
}

function page_is_exists($pagename) {
    if(page_is_manual($pagename))
	return true;
    return storage_page_is_exists($pagename);
}

function page_is_deleted($pagename) {
    return storage_page_is_deleted($pagename);
}

function page_is_system_page($pagename) {
    return $pagename === MANUAL_PAGENAME ||
	strpos($pagename, MANUAL_PAGENAME . '/') === 0;
}

/*
 * 組み込みマニュアルのページか。
 *
 * マニュアルは storage に実体を持たない読み取り専用の仮想ページで、
 * 本文は app/ のソースから組み立てられる (manual.inc を参照)。
 *
 * 先に page_is_system_page() の前方一致で門番をする。ふつうのページは
 * この比較 1 回で抜けるので、マニュアルの一覧を引く費用はかからない。
 * page_is_exists() はリンク 1 本ごとに呼ばれるので、ここは効いてくる。
 *
 * 名前空間の中でも、マニュアルとして実在する名前だけが真になる。
 * 利用者が MANUAL_PAGENAME の下に作った普通のページは今までどおり扱う。
 */
function page_is_manual($pagename) {
    return page_is_system_page($pagename) && manual_page_is_exists($pagename);
}

/*
 * マニュアルを書き換えようとしたときの断り。
 * 書き込み・改名・施錠がここを通る。
 */
function page_reject_manual($pagename) {
    if(!page_is_manual($pagename))
	return false;
    message_error(l('This page is a built-in manual and cannot be changed.'));
    return true;
}

/*
 * 削除だけは断らない場合がある。
 *
 * 0.6.0 以前に ?option=admin_manual で焼き付けたページが storage に残って
 * いることがある。表示には組み込みの方が使われるので中身は見えないが、
 * 一覧には名前が出る。**これを消せなければ後片付けができない。**
 * (docs/upgrade-guide.md の「古いマニュアルのページを片付ける」)
 *
 * 消えるのは storage の古い写しだけで、組み込みのマニュアルは残る。
 * 写しが無いページ (= 純粋な組み込み) は今までどおり断る。
 *
 * 論理削除の済んだ写しも通す。page_delete() は head を消すだけで、版を残した
 * ディレクトリは storage に残る。ここを通さないと、一度消した写しを
 * 完全削除 (page_truncate) できず、「削除されたページ」に残り続ける。
 */
function page_reject_manual_delete($pagename) {
    if(storage_page_is_exists($pagename) || storage_page_is_deleted($pagename))
	return false;
    return page_reject_manual($pagename);
}

function page_create($pagename) {
    $page = array();
    $page['name'] = $pagename;
    $page['id'] = page_get_pageid($pagename);
    $page['meta'] = array();
    $page['is_exists'] = false;
    return $page;
}

function page_setup(&$page) {
    if(empty($page['meta']['type']))
	$page['meta']['type'] = DEFAULT_PAGE_TYPE;
}

function &page_read($pagename) {
    auth_check($pagename, 'read');
    $page = page_create($pagename);
    if(page_is_manual($pagename))
	manual_page_read($page);
    else if(storage_page_read($page))
	/* 一覧はページを読んでからリンクを作る。読んだ種別を覚えて二度読まない */
	page_get_link_type($pagename, default_value($page['meta']['type'], ''));
    page_setup($page);
    return $page;
}

function page_read_backup($pagename, $backuptime) {
    auth_check($pagename, 'read');
    $page = page_create($pagename);
    storage_page_read_backup($page, $backuptime);
    page_setup($page);
    $page['backuptime'] = $backuptime;
    return $page;
}

function page_open_contents(&$page) {
    if(page_is_manual($page['name']))
	return manual_page_open_contents($page);
    return storage_page_open_contents($page);
}

function page_get_contents(&$page) {
    $fp = page_open_contents($page);
    if($fp === false)
	return false;
    $contents = stream_get_contents($fp);
    fclose($fp);
    return $contents;
}

function page_output_contents(&$page) {
    $fp = page_open_contents($page);
    if($fp === false)
	return false;
    while(!feof($fp))
	echo(fread($fp, CONTENTS_READ_BUFFER_SIZE));
    fclose($fp);
}


function page_write(&$page, &$contents, &$ticket = '', &$error = PAGE_WRITE_ERROR_NONE) {
    if(page_reject_manual($page['name'])) {
	$error = PAGE_WRITE_ERROR_FAIL;
	return false;
    }
    if(!lock_has_permission($page) && !empty($page['meta']['lock']) && empty($page['lock_now'])) {
	message_error(l('This page was locked.'));
	return false;
    }

    if(!empty($page['insert']))
	auth_check($page['name'], 'insert');
    else
	auth_check($page['name'], 'write');
    $error = PAGE_WRITE_ERROR_NONE;

    if(!empty($page['is_exists']) && !empty($page['meta']['ticket'])) {
	if(empty($ticket) || $page['meta']['ticket'] != $ticket) {
	    message_error(l('Confliction detected.'));
	    $error = PAGE_WRITE_ERROR_CONFLICT;
	    return false;
	}
    }

    cache_delete($page['name']);
    cache_delete($page['name'], 'page_find_', true);

    $page['last_modify_user'] = default_value($page['meta']['last_modify_user'], '');
    if(($user = auth_get_user()) !== false) {
	$page['meta']['last_modify_user'] = $user['name'];
	if(empty($page['is_exists'])) {
	    $page['meta']['create_user'] = $user['name'];
	}
    } else {
	unset($page['meta']['last_modify_user']);
    }

    /*
     * 競合の判定の札。保存ごとに必ず変わるよう乱数で作る (上流は「ページ名 + 秒」の
     * md5 で、同じ秒の 2 回の保存が同じ値になり、間に編集を始めた人の古い札が通った)。
     * 形は上流と同じ 32 桁の 16 進。
     */
    $page['meta']['ticket'] = bin2hex(random_bytes(16));

    if(!isset($page['meta']['btime'])) {
	$page['meta']['btime'] = time();
    }

    if(SEARCH_ENGINE === 'builtin') {
	$old_page = $page; // avoid title overwrite
	$old_ngrams = search_page_ngram($old_page);
    }
    if(isset($page['write_tag'])) {
	/*
	 * タグ一覧 (?option=alltag) の件数はキャッシュで、書き込みのたびに
	 * 差分で直す必要がある。直していたのはタグの画面が呼ぶ
	 * tag_set_page_tags() だけだったので、それ以外の経路 (Markdown の
	 * フロントマター) からタグを付けると件数が合わなくなる。
	 * write_tag を見るこの場所に寄せて、経路によらず 1 回だけ直す。
	 */
	$old_tags = empty($page['is_exists']) ? array() : tag_get_page_tags($page);
	if($page['write_tag'] == '')
	    unset($page['meta']['tag']);
	else
	    $page['meta']['tag'] = $page['write_tag'];
	$new_tags = tag_get_page_tags($page);
    } else if(empty($page['is_exists']) && !empty($page['meta']['tag'])) {
	/*
	 * まだ無いページを、タグの付いた meta ごと書くとき (リネームは
	 * 新しい名前で書いてから元を消す)。消すほうは page_delete() で
	 * 引くので、こちらで足さないと件数が減ったままになる。
	 */
	$old_tags = array();
	$new_tags = tag_get_page_tags($page);
    }
    if(isset($page['title'])) {
	/*
	 * 空文字は「消す」。write_tag と同じ約束にしてある。
	 *
	 * 消す側がここより手前で meta['title'] を落としてしまうと、
	 * すぐ上の $old_page = $page が題名の消えた状態を写すことになり、
	 * **消した題名の ngram が索引に残る**。meta を書き換えるのは
	 * 古い ngram を数え終えたこの場所だけ、という約束を守る。
	 */
	if($page['title'] === '')
	    unset($page['meta']['title']);
	else
	    $page['meta']['title'] = $page['title'];
    }
    if(isset($page['short_title'])) {
	/*
	 * 短いタイトル (カレンダーのセルなど、場所で分かることを除いて出すところに使う)。
	 * 題名と同じ約束で、空文字は「消す」。索引には入れない。
	 */
	if($page['short_title'] === '')
	    unset($page['meta']['short_title']);
	else
	    $page['meta']['short_title'] = $page['short_title'];
    }
    if(isset($page['description'])) {
	/* 説明も題名と同じ約束で、空文字は「消す」(説明も索引に入る) */
	if($page['description'] === '')
	    unset($page['meta']['description']);
	else
	    $page['meta']['description'] = $page['description'];
    }
    if(isset($page['write_meta'])) {
	/*
	 * 種別とそれに付く meta を書き換える (「この版に戻す」と変換)。題名と同じく、
	 * 古い ngram を古い種別で数え終えたここでだけ変える。手前で meta['type'] を
	 * 変えると、古い本文を新しい種別として読んで数えるので、古い語が索引に残る。
	 * null は「消す」。
	 */
	foreach($page['write_meta'] as $name => $value) {
	    if(is_null($value))
		unset($page['meta'][$name]);
	    else
		$page['meta'][$name] = $value;
	}
    }
    $result = storage_page_write($page, $contents, $error);
    if($result) {
	/*
	 * 一覧のキャッシュは、保存のあとにもう一度消す。上で消してから保存が終わるまでの
	 * あいだに誰かが一覧を開くと、このページの無い一覧がキャッシュされ、次に書くまで残る。
	 */
	cache_delete($page['name'], 'page_find_', true);
	if(isset($old_tags))
	    tag_alltags_update($old_tags, $new_tags);
	user_history_add_page_view($page['name']);
	$npage = page_read($page['name']);
	if(SEARCH_ENGINE === 'builtin') {
	    $new_ngrams = search_page_ngram($npage);
	    search_index_update($page['name'], $old_ngrams, $new_ngrams);
	} else {
	    search_engine_index_update($npage);
	}
    }
    return $result;
}

/*
 * 種別 file の中身に付いて決まる meta (wiki_meta.inc の一覧と同じ)。
 * 種別を変えて書くとき、file の版からは取り、file でない版では落とす。
 */
$PAGE_FILE_META_NAMES = array('Content-type', 'original_filename',
			      'image_width', 'image_height', 'audio_duration',
			      'video_duration', 'video_width', 'video_height');

/*
 * 旧版 ($backuptime) の本文と種別で、今のページを書き直す (履歴の「この版に戻す」)。
 * 戻す前の版は、同じ人が続けて保存したときでも必ず履歴に残す。
 * 題名・短いタイトル・タグもその版のものにする。本文に書く場所がある種別では、
 * 戻した種別の normalize が本文から取り直す (§7「本文を正とする」。Markdown の
 * 題名とタグ、Wiki 記法の題名)。本文に書く場所が無いもの (Wiki 記法のタグ、
 * text と file の題名とタグ) は版の meta から取る。説明・ロックなどほかの meta は今のまま。
 * 種別 file の版は、中身に付く meta (Content-type・画像の寸法など) も版から取る。
 * 版を書いたときに測ったものなので、測り直さない。
 * ロック・権限・ticket は、今のページについて page_write() が確かめる。
 */
function page_restore(&$page, $backuptime, &$ticket, &$error = PAGE_WRITE_ERROR_NONE) {
    global $HANDLERS, $PAGE_FILE_META_NAMES;

    if(empty($page['is_exists'])) {
	message_error(l('Page not found.'));
	return false;
    }
    $backup_page = page_read_backup($page['name'], $backuptime);
    if(empty($backup_page['is_exists'])) {
	message_error(l('Backup not found.'));
	return false;
    }
    $type = default_value($backup_page['meta']['type'], DEFAULT_PAGE_TYPE);
    if(empty($HANDLERS[$type])) {
	message_error(lf('Versions of type $type$ cannot be restored.', array('type' => $type)));
	return false;
    }
    $fp = page_open_contents($backup_page);
    if($fp === false) {
	message_error(l('Backup not found.'));
	return false;
    }

    $write_meta = array('type' => $type);
    foreach($PAGE_FILE_META_NAMES as $name)
	$write_meta[$name] = ($type === 'file' && isset($backup_page['meta'][$name])) ?
	    $backup_page['meta'][$name] : null;

    unset($page['title'], $page['short_title'], $page['write_tag']);
    if($type === 'file') {
	$contents = $fp;
    } else {
	$contents = stream_get_contents($fp);
	fclose($fp);
	/* normalize は種別で引くので、戻す種別をそのあいだだけ当てる (meta は page_write() が書く) */
	$current_type = default_value($page['meta']['type'], DEFAULT_PAGE_TYPE);
	$page['meta']['type'] = $type;
	$normalize = handler_function($page, 'normalize');
	if($normalize !== false)
	    $contents = $normalize($page, $contents);
	$page['meta']['type'] = $current_type;
    }
    /* normalize が本文から取らなかったものは、版の meta から (page_write() が書く。空は「消す」) */
    if(!isset($page['title']))
	$page['title'] = default_value($backup_page['meta']['title'], '');
    if(!isset($page['short_title']))
	$page['short_title'] = default_value($backup_page['meta']['short_title'], '');
    if(!isset($page['write_tag']))
	$page['write_tag'] = default_value($backup_page['meta']['tag'], '');

    $page['write_meta'] = $write_meta;
    $page['backup_now'] = true;
    $result = page_write($page, $contents, $ticket, $error);
    /* 同じ $page でまた書いたときに、種別の書き換えと版の作成をもう一度走らせない */
    unset($page['write_meta'], $page['backup_now']);
    return $result;
}

function page_delete(&$page) {
    if(page_reject_manual_delete($page['name']))
	return false;
    if(!lock_has_permission($page) && !empty($page['meta']['lock'])) {
	message_error(l('This page was locked.'));
	return false;
    }
    auth_check($page['name'], 'write');
    cache_delete($page['name']);
    cache_delete($page['name'], 'page_find_', true);
    if(page_is_exists($page['name'])) {
	if(SEARCH_ENGINE === 'builtin')
	    $old_ngrams = search_page_ngram($page);
	$result = storage_page_delete($page);
	if($result) {
	    /* 保存と同じ理由で、一覧のキャッシュをもう一度消す (page_write()) */
	    cache_delete($page['name'], 'page_find_', true);
	    /* タグ一覧の件数から、消したページのタグを引く (page_write() が足した分) */
	    tag_alltags_update(tag_get_page_tags($page), array());
	    if(SEARCH_ENGINE === 'builtin')
		search_index_remove($page['name'], $old_ngrams);
	    else
		search_engine_index_delete($page);
	    /*
	     * 焼き付け済みの写しを消した場合、そのページ名は組み込みの
	     * マニュアルとして生き続ける。索引はページ名で引くので、いま
	     * 抜いた ngram は組み込みの分でもある。入れ直さないと、写しを
	     * 消しただけでマニュアルが検索に出なくなる。
	     */
	    if(page_is_manual($page['name'])) {
		$manual_page = page_read($page['name']);
		if(SEARCH_ENGINE === 'builtin')
		    search_page_index_add($manual_page);
		else
		    search_engine_index_update($manual_page);
	    }
	}
	return $result;
    }
    return false;
}

function page_truncate(&$page) {
    if(page_reject_manual_delete($page['name']))
	return false;
    auth_check($page['name'], 'admin');
    page_delete($page);
    return storage_page_truncate($page);
}

function page_lock(&$page, $username = '') {
    if(page_reject_manual($page['name']))
	return false;
    auth_check($page['name'], 'lock');

    if(isset($page['meta']['lock_user']) && $page['meta']['lock_user'] != $username) {
	message_error(l('This page was locked.'));
	return false;
    }

    $page['meta']['lock'] = true;
    $page['lock_now'] = true;
    $page['keep_mtime'] = true;

    if($username !== '')
	$page['meta']['lock_user'] = $username;
    $fp = page_open_contents($page);
    return page_write($page, $fp, $page['meta']['ticket']);
}

function page_unlock(&$page, $username = false) {
    /*
     * マニュアルは施錠されているものとして見せているので、管理者には
     * 「解錠」が出る。押されたときに page_write() まで行かせず、
     * ここで理由の分かる断りを出す。
     */
    if(page_reject_manual($page['name']))
	return false;
    if(empty($page['meta']['lock']))
	return true;
    auth_check($page['name'], 'lock');

    if(isset($page['meta']['lock_user']) &&
       (!auth_has_permission($page['name'], 'admin') && $page['meta']['lock_user'] != $username)) {
	message_error(lf('Only $user$ can unlock this page.', array('user' => $page['meta']['lock_user'])));
	return false;
    }
    unset($page['meta']['lock']);
    unset($page['meta']['lock_user']);
    $fp = page_open_contents($page);
    $page['keep_mtime'] = true;
    
    return page_write($page, $fp, $page['meta']['ticket']);
}

function page_rename($oldpagename, $newpagename, $is_rename_subpage = true) {
    if(page_reject_manual($oldpagename))
	return false;
    auth_check($oldpagename, 'write');
    auth_check($newpagename, 'write');
    return storage_page_rename($oldpagename, page_path_to_pagename($newpagename), $is_rename_subpage);
}

function page_get_type(&$page) {
    if(isset($page['meta']['type']))
	return $page['meta']['type'];
    else
	return '';
}

function page_get_mtime($pagename) {
    if(page_is_manual($pagename))
	return manual_page_get_mtime($pagename);
    return storage_page_get_mtime($pagename);
}

function page_type_is_text_base($page_type) {
    global $PAGE_TYPES_TEXTBASE;
    return in_array($page_type, $PAGE_TYPES_TEXTBASE);
}

/*
 * リンクの行き先の種別 (meta の type)。無いページは ''。
 *
 * ページへのリンク 1 本ごとに呼ばれる (dom_append_empty_page_link())。
 * 読むのはヘッダの先頭の数行だけ (storage_page_read_type()) だが、
 * 1 回のリクエストで同じページを読むのは 1 度にする。page_read() が
 * 読んだページは $type で渡されて覚えるので、一覧の画面では読み足さない。
 */
function page_get_link_type($pagename, $type = null) {
    static $types = array();
    if(!is_null($type))
	$types[$pagename] = $type;
    else if(!isset($types[$pagename]))
	$types[$pagename] = (string)storage_page_read_type($pagename);
    return $types[$pagename];
}

/*
 * 画面に出す種別の表示名。登録が無ければ種別名をそのまま返す。
 * 保存されている種別名 ('markdown') と表示 ('Markdown') を分けるためのもので、
 * 絞り込みや並べ替えに使う値には通さない。
 */
function page_type_label($page_type) {
    global $PAGE_TYPE_LABELS;
    if(isset($PAGE_TYPE_LABELS[$page_type]))
	return $PAGE_TYPE_LABELS[$page_type];
    return $page_type;
}

function page_find($base_pagename = '', $condition = array()) {
    return storage_page_find($base_pagename, $condition);
}

function page_find_deleted($base_pagename = '', $condition = array()) {
    return storage_page_find_deleted($base_pagename, $condition);
}

function page_get_backup_times(&$page) {
    /* マニュアルは実体を持たないので版も持たない */
    if(page_is_manual($page['name']))
	return array();
    return storage_page_get_backup_times($page);
}

function page_get_backup_pages(&$page) {
    $backup_times = page_get_backup_times($page);
    $backup_pages = array();
    foreach($backup_times as $backup_time) {
	$backup_pages[$backup_time] = page_read_backup($page['name'], $backup_time);
    }
    return $backup_pages;
}

function page($pagename, &$page = null, &$args = null, $is_main = false) {
    global $page_stop_processing;
    if($page_stop_processing)
	return '';
    if(empty($page))
	$page = page_read($pagename);
    $page['args'] = &$args;
    $page['is_main'] = $is_main;

    $dom = dom_create_document();
    page_handle($page, $dom);
    return dom_save_html($dom);
}

function page_args(&$page) {
    if(isset($page['is_main']) && $page['is_main'] === false) { // side page
	return args_get();
    } else {
	if(isset($page['args']))
	    return $page['args'];
	else
	    return array();
    }
}

function page_stop_processing() {
    global $page_stop_processing;
    $page_stop_processing = true;
}

function page_handle(&$page, $dom, $action = '') {
    if(isset($page['meta']['title'])) {
	$page['title_dom'] = dom_create_document();
	sentence_append($page['title_dom'], $page['meta']['title'] . ' ', $page);
	title_append_actual($page['title_dom'], dom_pagename($page['name']));
    }
    $page_dom = page_append_page_dom($page, $dom);
    handle($page, $page_dom, $action);
    if(!empty($page['meta']['ticket']))
	dom_set_attribute($page_dom, 'data-ticket', $page['meta']['ticket']);
    return dom_remove_empty($page_dom);
}

function page_path_to_pagename($path, $basename = '', $enable_default_page = true) {
    $path = preg_replace('/[\x09\x0a]/', '', $path);
    $path = trim($path);
    $path = trim($path, '/');
    if(substr($path, 0, 2) == './' || substr($path, 0, 3) === '../' ||
       $path == '.'  || $path == '..')
	$path = $basename . '/' . $path;
    $names = explode('/', $path);
    $result_names = array();
    foreach($names as $name) {
	if($name == '.' || $name == '') {
	} else if($name == '..') {
	    if(!empty($result_names))
		array_pop($result_names);
	} else {
	    $result_names[] = $name;
	}
    }
    if(empty($result_names) && $enable_default_page)
	return DEFAULT_PAGENAME;
    
    return implode('/', $result_names);
}

function page_relative_path($from, $to) {
    $from = trim($from, '/');
    $to = trim($to, '/');
    $froms = explode('/', $from);
    $tos = explode('/', $to);
    $fn = count($froms);
    $tn = count($tos);
    $path = array();
    
    for($i = 0; $i < $fn && $i < $tn && $froms[$i] === $tos[$i]; $i++);
    $same_index = $i;
    for($i = 0; $i < $fn - $same_index; $i++)
	$path[] = '..';
    if($same_index < $tn && empty($path))
	$path[] = '.';
    for($i = $same_index; $i < $tn; $i++)
	$path[] = $tos[$i];

    if(count($froms) <= 1 && count($path) >= 1 && $path[0] == '..') {
	array_shift($path);
    }

    if(empty($path))
	$path = '.';
    else
	$path = implode('/', $path);
    return $path;
}

function page_get_relations($from_pagename, $to_pagename) {
    $relations = array();
    if($from_pagename == $to_pagename)
	$relations[] = 'self';
    else if(strpos($to_pagename, $from_pagename . '/') === 0) {
	if(dirname($to_pagename) == $from_pagename)
	    $relations[] = 'child';
	$relations[] = 'offspring';
    } else if(strpos($from_pagename, $to_pagename . '/') === 0) {
	if(dirname($from_pagename) == $to_pagename)
	    $relations[] = 'parent';
	$relations[] = 'ancestor';
    }
    return $relations;
}

function page_get_section_id($pagename, $sectionname) {
    $id = substr(md5($pagename . '#' . $sectionname), 0, 8);
    $id = strtr($id[0], '0123456789', 'ghijklmnop') . substr($id, 1);
    return $id;
}

function page_append_page_dom(&$page, $dom) {
    $page_element = dom_append_child($dom, 'section', 'page section',
				     array('data-pagename' => $page['name']));
    return $page_element;
}

class PageContentStream {
    var $pagename;
    var $fp;
    /*
     * PHP がストリームを開くときにこのオブジェクトへ代入する。
     * 宣言しておかないと PHP 8.2 以降で「動的プロパティ」の非推奨が出る。
     * 画像を縮小して返すたびにログが 1 行増えていた。
     */
    var $context;

    function stream_open($path, $mode, $options, &$opened_path) {
        $url = parse_url($path);
        $this->pagename = urldecode($url["host"]);
	$page = page_read($this->pagename);
        $this->fp = page_open_contents($page);
        return $this->fp !== false;
    }

    function stream_read($count) {
	return fread($this->fp, $count);
    }

    function stream_stat() {
        return fstat($this->fp);
    }

    function stream_tell() {
        return ftell($this->fp);
    }

    function stream_eof() {
        return feof($this->fp);
    }
}
stream_wrapper_register('twpage', 'PageContentStream');


?>
