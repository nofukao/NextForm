/*
 * 編集欄のオートインデントの検査を回す (tests/editor.sh が開く検査ページから読む)。
 *
 * cases.js の表の各行について、nextform.js の判定の関数を直接呼び、返った置き換えを
 * 前の本文に当てて期待と比べる。REPLAY_THROUGH_HANDLER が true なら、同じ行を本物の
 * <textarea> に keydown を送っても通す。E2E_CASES はキーの入口だけの検査。
 * 結果は result.php に送り、合否は tests/editor.sh が判定する。
 */

var REPLAY_THROUGH_HANDLER = false;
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
