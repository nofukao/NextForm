/*
 * 編集欄のオートインデントの検査を回す (tests/editor.sh が開く検査ページから読む)。
 *
 * cases.js の表の各行について、nextform.js の判定の関数を直接呼び、返った置き換えを
 * 前の本文に当てて期待と比べる。REPLAY_THROUGH_HANDLER が true なら、同じ行を本物の
 * <textarea> に keydown を送っても通す。E2E_CASES はキーの入口だけの検査。
 * 結果は result.php に送り、合否は tests/editor.sh が判定する。
 */

var REPLAY_THROUGH_HANDLER = true;
var E2E_CASES = [];

var EDITOR_CARET = '‸';      /* ‸ */
var EDITOR_SEL_START = '⟦';  /* ⟦ */
var EDITOR_SEL_END = '⟧';    /* ⟧ */

/* 印の付いた文字列を {text, start, end} にする。印が無ければ末尾にカーソル */
function editorParse(marked) {
    var text = '';
    var start = -1;
    var end = -1;
    for(var i = 0; i < marked.length; i++) {
	var c = marked.charAt(i);
	if(c === EDITOR_CARET) {
	    start = end = text.length;
	} else if(c === EDITOR_SEL_START) {
	    start = text.length;
	} else if(c === EDITOR_SEL_END) {
	    end = text.length;
	} else {
	    text += c;
	}
    }
    if(start < 0)
	start = end = text.length;
    return {text: text, start: start, end: end};
}

/* {text, start, end} を印の付いた文字列に戻す (失敗の説明用) */
function editorFormat(state) {
    var t = state.text;
    if(state.start === state.end)
	return t.slice(0, state.start) + EDITOR_CARET + t.slice(state.start);
    return t.slice(0, state.start) + EDITOR_SEL_START + t.slice(state.start, state.end) +
	EDITOR_SEL_END + t.slice(state.end);
}

function editorSame(a, b) {
    return a.text === b.text && a.start === b.start && a.end === b.end;
}

/* 判定の関数が返した置き換えを当てる */
function editorApply(state, edit) {
    return {
	text: state.text.slice(0, edit.from) + edit.text + state.text.slice(edit.to),
	start: edit.selectionStart,
	end: edit.selectionEnd
    };
}

function editorIsSwallow(edit) {
    return edit !== null && typeof edit === 'object' && edit.from === edit.to && edit.text === '';
}

/* 表の 1 行を、判定の関数を直接呼んで確かめる */
function editorRunPure(c) {
    var key = c[2];
    var before = editorParse(c[3]);
    var expect = c[4];
    var options = c[5] || {};
    var edit;
    var began = performance.now();
    if(key === 'Enter') {
	if(typeof window.autoIndentNewline !== 'function')
	    return {ok: false, detail: 'autoIndentNewline が無い'};
	edit = window.autoIndentNewline(before.text, before.start, before.end, c[1]);
    } else if(key === 'S-Enter') {
	if(typeof window.autoIndentSoftBreak !== 'function')
	    return {ok: false, detail: 'autoIndentSoftBreak が無い'};
	edit = window.autoIndentSoftBreak(before.text, before.start, before.end, c[1]);
    } else if(key === 'Tab' || key === 'S-Tab') {
	if(typeof window.autoIndentShift !== 'function')
	    return {ok: false, detail: 'autoIndentShift が無い'};
	edit = window.autoIndentShift(before.text, before.start, before.end, c[1], key === 'Tab' ? 1 : -1);
    } else {
	return {ok: false, detail: '知らないキー ' + key};
    }
    var elapsed = performance.now() - began;
    if(edit === undefined)
	return {ok: false, detail: 'undefined を返した (null か置き換えを返す)'};

    var result;
    if(expect === 'pass') {
	if(edit !== null)
	    return {ok: false, detail: '横取りした: ' + JSON.stringify(editorFormat(editorApply(before, edit)))};
    } else if(expect === 'swallow') {
	if(!editorIsSwallow(edit))
	    return {ok: false, detail: '飲み込むだけのはず: ' + JSON.stringify(edit)};
	result = editorApply(before, edit);
	if(!editorSame(result, before))
	    return {ok: false, detail: '本文か選択が変わった: ' + JSON.stringify(editorFormat(result))};
    } else {
	if(edit === null)
	    return {ok: false, detail: '横取りしなかった (null)'};
	result = editorApply(before, edit);
	var want = editorParse(expect);
	if(!editorSame(result, want))
	    return {ok: false, detail: '期待 ' + JSON.stringify(editorFormat(want)) +
		    ' / 結果 ' + JSON.stringify(editorFormat(result))};
    }
    if(options.maxMs && elapsed > options.maxMs)
	return {ok: false, detail: Math.round(elapsed) + 'ms かかった (上限 ' + options.maxMs + 'ms)'};
    return {ok: true, detail: ''};
}

/* ---- 本物の <textarea> で通す検査 ---- */

/* フォーム (クラス formClass) に入った <textarea> を作る */
function editorMakeTextarea(formClass) {
    var form = document.createElement('form');
    form.className = formClass;
    var textarea = document.createElement('textarea');
    form.appendChild(textarea);
    document.getElementById('work').appendChild(form);
    return textarea;
}

function editorRemove(textarea) {
    var form = textarea.parentNode;
    form.parentNode.removeChild(form);
}

function editorSetState(textarea, state) {
    textarea.value = state.text;
    textarea.focus();
    textarea.setSelectionRange(state.start, state.end);
}

function editorState(textarea) {
    return {text: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd};
}

/*
 * keydown を送り、defaultPrevented を返す。key は 'Enter' | 'Tab' | 'S-Tab' | 'Escape' | 'Shift' | 1 文字。
 * keyCode は初期化の辞書では付けられないので defineProperty で付ける。
 */
var EDITOR_KEY_CODES = {Enter: 13, Tab: 9, Escape: 27, Shift: 16};

function editorKey(textarea, key, options, type) {
    options = options || {};
    var name = key === 'S-Tab' ? 'Tab' : (key === 'S-Enter' ? 'Enter' : key);
    var event = new KeyboardEvent(type || 'keydown', {
	key: name, bubbles: true, cancelable: true,
	shiftKey: key === 'S-Tab' || key === 'S-Enter' || !!options.shiftKey, ctrlKey: !!options.ctrlKey,
	altKey: !!options.altKey, metaKey: !!options.metaKey, isComposing: !!options.isComposing});
    var keyCode = options.keyCode !== undefined ? options.keyCode :
	(EDITOR_KEY_CODES[name] !== undefined ? EDITOR_KEY_CODES[name] : name.toUpperCase().charCodeAt(0));
    Object.defineProperty(event, 'keyCode', {get: function() { return keyCode; }});
    textarea.dispatchEvent(event);
    return event.defaultPrevented;
}

/* 表の 1 行を、本物の欄に keydown を送って確かめる */
function editorRunHandler(c) {
    var textarea = editorMakeTextarea('text_edit type_' + c[1]);
    try {
	textarea.autoIndentSetup();
	var before = editorParse(c[3]);
	editorSetState(textarea, before);
	var prevented = editorKey(textarea, c[2]);
	var result = editorState(textarea);
	var expect = c[4];
	if(expect === 'pass' || expect === 'swallow') {
	    if(prevented !== (expect === 'swallow'))
		return {ok: false, detail: 'defaultPrevented が ' + prevented};
	    if(!editorSame(result, before))
		return {ok: false, detail: '本文か選択が変わった: ' + JSON.stringify(editorFormat(result))};
	    return {ok: true};
	}
	var want = editorParse(expect);
	if(!prevented)
	    return {ok: false, detail: 'defaultPrevented が false'};
	if(!editorSame(result, want))
	    return {ok: false, detail: '期待 ' + JSON.stringify(editorFormat(want)) +
		    ' / 結果 ' + JSON.stringify(editorFormat(result))};
	return {ok: true};
    } finally {
	editorRemove(textarea);
    }
}

/*
 * キーの入口だけの検査を 1 件足す。
 *   formClass  フォームのクラス
 *   before     本文と選択 (印の付いた文字列)
 *   key        'Enter' | 'Tab' | 'S-Tab'、options は修飾キーなど
 *   prepare    keydown を送る前に呼ぶ (textarea を受け取る)。省略可
 *   expect     {prevented: 真偽 (省略可), after: 印の付いた文字列 (省略可)}
 */
function editorE2E(name, formClass, before, key, options, prepare, expect) {
    E2E_CASES.push({name: name, run: function() {
	var textarea = editorMakeTextarea(formClass);
	try {
	    if(prepare && prepare.before)
		prepare.before(textarea);
	    textarea.autoIndentSetup();
	    if(prepare && prepare.after)
		prepare.after(textarea);
	    var state = editorParse(before);
	    editorSetState(textarea, state);
	    var prevented = editorKey(textarea, key, options);
	    var result = editorState(textarea);
	    if(expect.prevented !== undefined && prevented !== expect.prevented)
		return {ok: false, detail: 'defaultPrevented が ' + prevented};
	    var want = expect.after !== undefined ? editorParse(expect.after) : state;
	    if(!editorSame(result, want))
		return {ok: false, detail: '期待 ' + JSON.stringify(editorFormat(want)) +
			' / 結果 ' + JSON.stringify(editorFormat(result))};
	    if(expect.check)
		return expect.check(textarea);
	    return {ok: true};
	} finally {
	    if(prepare && prepare.cleanup)
		prepare.cleanup(textarea);
	    editorRemove(textarea);
	}
    }});
}

var EDITOR_MD = 'text_edit type_markdown';
var EDITOR_WIKI = 'text_edit type_wiki';

editorE2E('e2e-enter', EDITOR_MD, '- a‸', 'Enter', {}, null, {prevented: true, after: '- a\n- ‸'});
editorE2E('e2e-pass', EDITOR_MD, 'abc‸', 'Enter', {}, null, {prevented: false});
editorE2E('e2e-composing', EDITOR_MD, '- a‸', 'Enter', {isComposing: true}, null, {prevented: false});
editorE2E('e2e-keycode-229', EDITOR_MD, '- a‸', 'Enter', {keyCode: 229}, null, {prevented: false});
editorE2E('e2e-tab-composing', EDITOR_MD, '- a\n- b‸', 'Tab', {isComposing: true}, null, {prevented: false});
editorE2E('e2e-shift-enter', EDITOR_MD, '- a‸', 'Enter', {shiftKey: true}, null, {prevented: true, after: '- a\n  ‸'});
editorE2E('e2e-shift-enter-wiki', EDITOR_WIKI, '-a‸', 'Enter', {shiftKey: true}, null, {prevented: false});
editorE2E('e2e-ctrl-enter', EDITOR_MD, '- a‸', 'Enter', {ctrlKey: true}, null, {prevented: false});
editorE2E('e2e-alt-enter', EDITOR_MD, '- a‸', 'Enter', {altKey: true}, null, {prevented: false});
editorE2E('e2e-meta-enter', EDITOR_MD, '- a‸', 'Enter', {metaKey: true}, null, {prevented: false});
editorE2E('e2e-ctrl-tab', EDITOR_MD, '- a\n- b‸', 'Tab', {ctrlKey: true}, null, {prevented: false});
editorE2E('e2e-prevented-before', EDITOR_MD, '- a‸', 'Enter', {}, {
    before: function(textarea) {
	textarea.addEventListener('keydown', function(event) { event.preventDefault(); });
    }}, {});
editorE2E('e2e-type-text', 'text_edit type_text', '- a‸', 'Enter', {}, null, {prevented: false});
editorE2E('e2e-no-type', 'text_edit', '- a‸', 'Enter', {}, null, {prevented: false});
editorE2E('e2e-late-class', 'text_edit', '-a‸', 'Enter', {}, {
    after: function(textarea) { textarea.parentNode.className += ' type_wiki'; }
}, {prevented: true, after: '-a\n-‸'});
['TD', 'TH', 'DT', 'DD', 'SPAN'].forEach(function(tag) {
    editorE2E('e2e-edit-element-' + tag.toLowerCase(), EDITOR_MD, '- a‸', 'Enter', {}, {
	before: function(textarea) { textarea.parentNode.editElement = document.createElement(tag); }
    }, {prevented: false});
});
editorE2E('e2e-edit-element-li', EDITOR_MD, '- a‸', 'Enter', {}, {
    before: function(textarea) { textarea.parentNode.editElement = document.createElement('LI'); }
}, {prevented: true, after: '- a\n- ‸'});
editorE2E('e2e-config-off', EDITOR_MD, '- a‸', 'Enter', {}, {
    before: function() { document.cookie = 'nextform_config-autoIndentEnable=false'; },
    cleanup: function() {
	document.cookie = 'nextform_config-autoIndentEnable=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    }}, {prevented: false});
editorE2E('e2e-swallow', EDITOR_MD, '- a‸', 'Tab', {}, null, {prevented: true});
editorE2E('e2e-input-event', EDITOR_MD, '- a‸', 'Enter', {}, {
    before: function(textarea) {
	textarea.inputCount = 0;
	textarea.addEventListener('input', function() { textarea.inputCount++; });
    }}, {prevented: true, after: '- a\n- ‸', check: function(textarea) {
	return {ok: textarea.inputCount > 0, detail: 'input イベントが ' + textarea.inputCount + ' 回'};
    }});
editorE2E('e2e-undo', EDITOR_MD, '- a‸', 'Enter', {}, null, {prevented: true, after: '- a\n- ‸', check: function(textarea) {
    document.execCommand('undo');
    return {ok: textarea.value === '- a', detail: 'Ctrl+Z のあと ' + JSON.stringify(textarea.value)};
}});
editorE2E('e2e-setup-twice', EDITOR_MD, '- a‸', 'Enter', {}, {
    after: function(textarea) { textarea.autoIndentSetup(); }
}, {prevented: true, after: '- a\n- ‸'});

/* 補完の窓が、行頭の候補 - に反応できる最小の情報 (?option=helper の代わり) */
var EDITOR_HELPER_INFO = {pagenames: [], manual_url_base: '', completion: {candidates: {
    '-': {type: 'linehead', examples: ['-項目'], description: '', manual_path: ''}}}};

function editorCompletionVisible() {
    return !!wikiHelperCompletionWindow && wikiHelperCompletionWindow.visible();
}

/* 対照: 自動で入れた印が無ければ、行頭の - に補完の窓が出る (検査の仕掛けが効いていること) */
E2E_CASES.push({name: 'e2e-completion-control', run: function() {
    var textarea = editorMakeTextarea(EDITOR_WIKI);
    try {
	textarea.wikiHelperCompletionSetup();
	wikiHelperInfo = EDITOR_HELPER_INFO;
	editorSetState(textarea, editorParse('-a\n-‸'));
	editorKey(textarea, 'Enter', {}, 'keyup');
	return {ok: editorCompletionVisible(), detail: '補完の窓が出なかった (仕掛けが効いていない)'};
    } finally {
	wikiHelperCompletionWindowClose();
	editorRemove(textarea);
    }
}});
editorE2E('e2e-completion', EDITOR_WIKI, '-a‸', 'Enter', {}, {
    before: function(textarea) { textarea.wikiHelperCompletionSetup(); },
    after: function() { wikiHelperInfo = EDITOR_HELPER_INFO; },
    cleanup: function() { if(wikiHelperCompletionWindow) wikiHelperCompletionWindowClose(); }
}, {prevented: true, after: '-a\n-‸', check: function(textarea) {
    editorKey(textarea, 'Enter', {}, 'keyup');
    return {ok: !editorCompletionVisible(), detail: '自動で入れた - に補完の窓が出た'};
}});

/* 開いていた補完の窓は、自動で書き換えたあとの keyup で閉じる (古い候補を ↓ で選ばないように) */
E2E_CASES.push({name: 'e2e-completion-stale', run: function() {
    var textarea = editorMakeTextarea(EDITOR_WIKI);
    try {
	textarea.wikiHelperCompletionSetup();
	textarea.autoIndentSetup();
	wikiHelperInfo = EDITOR_HELPER_INFO;
	editorSetState(textarea, editorParse('-x\n-‸'));
	editorKey(textarea, 'Enter', {}, 'keyup');
	if(!editorCompletionVisible())
	    return {ok: false, detail: '前提: 補完の窓が出なかった'};
	var prevented = editorKey(textarea, 'Enter');
	if(!prevented || textarea.value !== '-x\n')
	    return {ok: false, detail: 'Enter で記号が消えなかった: ' + JSON.stringify(textarea.value)};
	editorKey(textarea, 'Enter', {}, 'keyup');
	return {ok: !editorCompletionVisible(), detail: '自動で書き換えたあとも補完の窓が残った'};
    } finally {
	wikiHelperCompletionWindowClose();
	editorRemove(textarea);
    }
}});

/* ---- Tab の役割の見直し (spec §11) ---- */

/* 表の 1 行 (TR) を開いた部分編集の欄でも、セルを移る */
editorE2E('e2e-edit-element-tr', EDITOR_WIKI, '|a‸|b|', 'Tab', {}, {
    before: function(textarea) { textarea.parentNode.editElement = document.createElement('TR'); }
}, {prevented: true, after: '|a|⟦b⟧|'});

/* 個人設定の文言 */
E2E_CASES.push({name: 'e2e-config-label', run: function() {
    var description = config['autoIndentEnable']['description'];
    return {ok: description === 'Assist formatting with Enter and Tab' &&
	    LANGUAGE['ja'][description] === 'EnterとTabで書式を補助する',
	    detail: JSON.stringify(description)};
}});

/*
 * キーを順に送り、最後のキーの defaultPrevented と、そのあとの本文を確かめる。
 * keys は [キー, options] の並び (キーが 'click' ならクリックを送る)。
 */
function editorSequence(name, formClass, before, keys, expect, prepare) {
    E2E_CASES.push({name: name, run: function() {
	var textarea = editorMakeTextarea(formClass);
	try {
	    if(prepare && prepare.before)
		prepare.before(textarea);
	    textarea.autoIndentSetup();
	    editorSetState(textarea, editorParse(before));
	    if(prepare && prepare.after)
		prepare.after(textarea);
	    var prevented = null;
	    for(var i = 0; i < keys.length; i++) {
		if(keys[i][0] === 'click')
		    textarea.dispatchEvent(new MouseEvent('click', {bubbles: true}));
		else
		    prevented = editorKey(textarea, keys[i][0], keys[i][1] || {}, keys[i][2]);
	    }
	    if(prevented !== expect.prevented)
		return {ok: false, detail: '最後のキーの defaultPrevented が ' + prevented};
	    if(textarea.value !== editorParse(expect.after).text)
		return {ok: false, detail: '本文 ' + JSON.stringify(textarea.value)};
	    return {ok: true};
	} finally {
	    if(prepare && prepare.cleanup)
		prepare.cleanup(textarea);
	    editorRemove(textarea);
	}
    }});
}

/* Esc を押してから Tab で欄の外へ (Tab を横取りしない) */
editorSequence('e2e-esc-tab', EDITOR_MD, '- a\n- b‸', [['Escape'], ['Tab']],
	       {prevented: false, after: '- a\n- b'});
editorSequence('e2e-esc-stab', EDITOR_MD, '- a\n  - b‸', [['Escape'], ['Shift', {shiftKey: true}], ['S-Tab']],
	       {prevented: false, after: '- a\n  - b'});
/* Esc とのあいだにほかのキーやクリックを挟んだら、Tab はふつうに働く */
editorSequence('e2e-esc-other-tab', EDITOR_MD, '- a\n- b‸', [['Escape'], ['a'], ['Tab']],
	       {prevented: true, after: '- a\n  - b'});
editorSequence('e2e-esc-click-tab', EDITOR_MD, '- a\n- b‸', [['Escape'], ['click'], ['Tab']],
	       {prevented: true, after: '- a\n  - b'});
/* 変換を取り消す Esc では外へ出る準備をしない */
editorSequence('e2e-esc-composing', EDITOR_MD, '- a\n- b‸', [['Escape', {isComposing: true}], ['Tab']],
	       {prevented: true, after: '- a\n  - b'});
/* 補完の窓を閉じた Esc でも外へ出る準備をしない */
editorSequence('e2e-esc-completion', EDITOR_WIKI, '-x\n-‸', [['Enter', {}, 'keyup'], ['Escape'], ['Tab']],
	       {prevented: true, after: '-x\n--'}, {
		   before: function(textarea) { textarea.wikiHelperCompletionSetup(); },
		   after: function() { wikiHelperInfo = EDITOR_HELPER_INFO; },
		   cleanup: function() { wikiHelperCompletionWindowClose(); }
	       });

/* 部分編集の欄 (editingForm) を作る。originalValue は欄を開いたときの本文 */
function editorPartialForm(original, value) {
    var textarea = editorMakeTextarea(EDITOR_MD);
    var form = textarea.parentNode;
    form.textarea = textarea;
    textarea.autoIndentSetup();
    textarea.originalValue = original;
    textarea.value = value;
    editingForm = form;
    return form;
}

function editorPartialCleanup(form) {
    if(form.parentNode)
	form.parentNode.removeChild(form);
    editingForm = null;
}

var EDITOR_ESC = {keyCode: 27, key: 'Escape', defaultPrevented: false, isComposing: false};

/* 書きかけがあれば、1 回目の Esc では閉じず、2 回目で閉じる */
E2E_CASES.push({name: 'e2e-esc-partial-changed', run: function() {
    var form = editorPartialForm('a', 'ab');
    try {
	wikiEditEscape(EDITOR_ESC);
	var open = editingForm === form && !!form.parentNode;
	wikiEditEscape(EDITOR_ESC);
	var closed = editingForm === null && !form.parentNode;
	return {ok: open && closed, detail: '1 回目のあと開いている ' + open + ' / 2 回目で閉じた ' + closed};
    } finally {
	editorPartialCleanup(form);
    }
}});
/* 書きかけが無ければ、今までどおり 1 回で閉じる */
E2E_CASES.push({name: 'e2e-esc-partial-unchanged', run: function() {
    var form = editorPartialForm('a', 'a');
    try {
	wikiEditEscape(EDITOR_ESC);
	return {ok: editingForm === null && !form.parentNode, detail: '1 回で閉じなかった'};
    } finally {
	editorPartialCleanup(form);
    }
}});
/* 1 回目の Esc のあとに文字を打ったら、次の Esc はまた 1 回目として扱う */
E2E_CASES.push({name: 'e2e-esc-partial-typing', run: function() {
    var form = editorPartialForm('a', 'ab');
    try {
	wikiEditEscape(EDITOR_ESC);
	editorKey(form.textarea, 'a');
	wikiEditEscape(EDITOR_ESC);
	var open = editingForm === form && !!form.parentNode;
	wikiEditEscape(EDITOR_ESC);
	var closed = editingForm === null;
	return {ok: open && closed, detail: '打ったあとの Esc で開いている ' + open + ' / 次で閉じた ' + closed};
    } finally {
	editorPartialCleanup(form);
    }
}});
/* 書きかけがあっても、Esc → Tab なら欄は閉じずに外へ移る (確認の窓も出ない) */
E2E_CASES.push({name: 'e2e-esc-partial-tab', run: function() {
    var form = editorPartialForm('- a', '- a\n- b');
    try {
	form.textarea.focus();
	form.textarea.setSelectionRange(7, 7);
	editorKey(form.textarea, 'Escape');
	var prevented = editorKey(form.textarea, 'Tab');
	var open = editingForm === form && !!form.parentNode;
	return {ok: open && !prevented, detail: '開いている ' + open + ' / Tab の defaultPrevented ' + prevented};
    } finally {
	editorPartialCleanup(form);
    }
}});

/* 1 回目の Esc のあとにクリック・欄から離れる・キーを使わない書き換え (右クリックの貼り付けなど) があれば、次の Esc はまた 1 回目 */
['click', 'blur', 'input'].forEach(function(type) {
    E2E_CASES.push({name: 'e2e-esc-partial-' + type, run: function() {
	var form = editorPartialForm('a', 'ab');
	try {
	    wikiEditEscape(EDITOR_ESC);
	    form.textarea.dispatchEvent(type === 'click' ? new MouseEvent('click', {bubbles: true}) :
					(type === 'blur' ? new FocusEvent('blur') : new Event('input', {bubbles: true})));
	    wikiEditEscape(EDITOR_ESC);
	    var open = editingForm === form && !!form.parentNode;
	    return {ok: open, detail: type + ' のあとの Esc で閉じた'};
	} finally {
	    editorPartialCleanup(form);
	}
    }});
});

/* 最初の 1 回だけ、欄にフォーカスしたときに Tab の使い方の案内を出す */
E2E_CASES.push({name: 'e2e-tab-hint', run: function() {
    document.cookie = 'nextform_tab_info=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    lastMessage = null;
    var textarea = editorMakeTextarea(EDITOR_MD);
    try {
	textarea.autoIndentSetup();
	var list = document.querySelector('ul.messages');
	var before = list.children.length;
	textarea.dispatchEvent(new FocusEvent('focus'));
	var once = list.children.length;
	lastMessage = null;
	textarea.dispatchEvent(new FocusEvent('focus'));
	var twice = list.children.length;
	return {ok: once === before + 1 && twice === once,
		detail: '案内の数 ' + before + ' → ' + once + ' → ' + twice};
    } finally {
	editorRemove(textarea);
    }
}});

function editorRunAll() {
    var results = [];
    var add = function(name, run) {
	var r;
	try {
	    r = run();
	} catch(e) {
	    r = {ok: false, detail: '例外: ' + e};
	}
	results.push({name: name, ok: !!r.ok, detail: r.detail || ''});
    };

    for(var i = 0; i < CASES.length; i++) {
	(function(c) {
	    add(c[0], function() { return editorRunPure(c); });
	    if(REPLAY_THROUGH_HANDLER)
		add(c[0] + ' (欄)', function() { return editorRunHandler(c); });
	})(CASES[i]);
    }
    for(var j = 0; j < E2E_CASES.length; j++) {
	(function(e) {
	    add(e.name, e.run);
	})(E2E_CASES[j]);
    }
    add('page-errors', function() {
	return {ok: EDITOR_PAGE_ERRORS.length === 0, detail: EDITOR_PAGE_ERRORS.join(' / ')};
    });
    return results;
}

function editorReport(results) {
    var failed = 0;
    var list = document.getElementById('failures');
    for(var i = 0; i < results.length; i++) {
	if(results[i].ok)
	    continue;
	failed++;
	var li = document.createElement('li');
	li.appendChild(document.createTextNode(results[i].name + ': ' + results[i].detail));
	list.appendChild(li);
    }
    document.getElementById('summary').textContent =
	results.length + ' 件中 ' + failed + ' 件失敗';
    fetch('result.php', {
	method: 'POST',
	body: JSON.stringify({total: results.length, failed: failed, results: results})
    });
}

window.addEventListener('load', function() {
    /* nextform.js の dom:loaded と load の処理が終わってから回す */
    setTimeout(function() {
	var results;
	try {
	    results = editorRunAll();
	} catch(e) {
	    results = [{name: 'runner', ok: false, detail: '例外: ' + e}];
	}
	editorReport(results);
    }, 0);
});
