/*
 * 狭い画面のカレンダーの一覧の見え方を、幅の違う iframe で見る (tests/calendar-list.sh)。
 * 中身は render.php が作った <言語>-<種類>.html。結果は result.php に送る。
 */
var results = [];

function check(name, ok, detail) {
    results.push({name: name, ok: !!ok, detail: ok ? '' : String(detail)});
}

function load(theme, file, width) {
    return fetch(file + '.html').then(function(r) { return r.text(); }).then(function(html) {
	return new Promise(function(resolve) {
	    var frame = document.createElement('iframe');
	    frame.style.cssText = 'height:900px;border:0;width:' + width + 'px';
	    frame.onload = function() { resolve(frame); };
	    frame.srcdoc = html.split('%THEME%').join(theme);
	    document.getElementById('work').appendChild(frame);
	});
    });
}

/* 見えているか (親が隠れていても false) */
function shown(e) {
    return !!e && e.getClientRects().length > 0;
}

function height(e) {
    return e.getBoundingClientRect().height;
}

function inspect(frame, name, isNarrow, kind) {
    var doc = frame.contentDocument;
    var win = frame.contentWindow;
    var $1 = function(s) { return doc.querySelector(s); };
    var $all = function(s) { return Array.prototype.slice.call(doc.querySelectorAll(s)); };
    var list = $1('#title .calendar_list');

    check(name + ' 一覧', shown(list) === isNarrow, '見え方が逆');
    check(name + ' 表', shown($1('#title table.calendar tbody')) === !isNarrow, '見え方が逆');
    check(name + ' 年月の見出し', shown($1('#title table.calendar caption h1')), '見えない');
    check(name + ' 順のボタン', shown($1('#title .list_order a')) === isNarrow, '見え方が逆');
    check(name + ' show=toc は表', shown($1('#toc table.calendar tbody')) && !$1('#toc .calendar_list'), '表でない');
    check(name + ' サイドは広いときだけ、表のまま',
	  shown($1('article.side table.calendar tbody')) === !isNarrow && !$1('article.side .calendar_list'), '違う');

    /* 押したときの浮き出し。show=toc は狭いときに今までどおり浮いて出る */
    if(isNarrow) {
	var cell = $1('#toc td.exists');
	cell.dispatchEvent(new win.MouseEvent('click', {bubbles: true}));
	check(name + ' show=toc は押すと浮いて出る', shown(cell.querySelector('dd.popup')), '出ない');
	cell.dispatchEvent(new win.MouseEvent('click', {bubbles: true}));
    }
    if(!isNarrow)
	return;

    var row = $1('#title .calendar_list li.exists .body');
    row.dispatchEvent(new win.MouseEvent('click', {bubbles: true}));
    check(name + ' 一覧を押しても浮いて出ない', !$1('#title dd.popup'), '出た');

    /* はみ出し。一覧の中のどれも、一覧の右端を越えない */
    var box = list.getBoundingClientRect();
    check(name + ' 一覧は画面の中', box.left >= 0 && box.right <= doc.documentElement.clientWidth + 0.5,
	  box.left + '..' + box.right + ' / ' + doc.documentElement.clientWidth);
    $all('#title .calendar_list *').forEach(function(e) {
	var r = e.getBoundingClientRect();
	if(r.right > box.right + 0.5)
	    check(name + ' 右にはみ出さない', false, e.className + ' ' + r.right + ' > ' + box.right);
    });
    $all('#title .calendar_list .date').forEach(function(e) {
	if(e.scrollWidth > e.clientWidth)
	    check(name + ' 日付の欄に収まる', false, e.textContent + ' ' + e.scrollWidth + ' > ' + e.clientWidth);
    });

    $all('#title .calendar_list ul.days > li').forEach(function(li) {
	check(name + ' 行の高さ', height(li) >= 44, height(li));
	if(li.classList.contains('exists')) {
	    var plus = li.querySelector('a.create');
	    check(name + ' 「＋」が見えて押せる大きさ', shown(plus) && height(plus) >= 24 &&
		  plus.getBoundingClientRect().width >= 24 &&
		  plus.getBoundingClientRect().bottom <= li.getBoundingClientRect().bottom + 0.5, '小さいか、はみ出している');
	}
    });
    var hasThree = false;
    $all('#title .calendar_list a.title').forEach(function(a) {
	var span = a.querySelector('span.text');
	var lines = Math.round(height(span) / parseFloat(win.getComputedStyle(span).lineHeight));
	if(lines == 3)
	    hasThree = true;
	check(name + ' 題名は 3 行まで', lines >= 1 && lines <= 3, lines + ' 行: ' + a.textContent.substr(0, 20));
	check(name + ' 題名は 40px 以上の高さで右端まで押せる', height(a) >= 40 &&
	      Math.abs(a.getBoundingClientRect().right - a.closest('.body').getBoundingClientRect().right) < 1, height(a));
    });
    if(kind != 'today')
	check(name + ' 長い題名は 3 行になる', hasThree, 'ならない');

    var color = function(s) { return win.getComputedStyle($1('#title .calendar_list ' + s)).backgroundColor; };
    if(kind == 'month') {
	check(name + ' 土日と祝日の色', color('li.week_0') === color('li.holiday') &&
	      color('li.week_0') !== color('li.week_6') && color('li.week_0') !== color('li.week_2'), '色が違う');
    }
    if(kind == 'today') {
	var style = win.getComputedStyle($1('#title .calendar_list li.today'));
	check(name + ' 今日の枠', style.borderTopWidth === '3px' && style.borderTopColor === 'rgb(255, 255, 0)',
	      style.borderTopWidth + ' ' + style.borderTopColor);
    }
    if(kind == 'week')
	check(name + ' 範囲を広げるボタン', $all('#title .calendar_list a.more').filter(shown).length == 2, '2 つない');
}

/* 広さを変えても、読み直さずに切り替わる */
function resize(frame) {
    var doc = frame.contentDocument;
    var state = function() {
	return shown(doc.querySelector('#title .calendar_list')) + '/' + shown(doc.querySelector('#title table.calendar tbody'));
    };
    var before = state();
    frame.style.width = '900px';
    var wide = state();
    frame.style.width = '360px';
    check('幅を変えると読み直さずに切り替わる', before === 'true/false' && wide === 'false/true' && state() === before,
	  before + ' → ' + wide + ' → ' + state());
}

function finish() {
    var failed = results.filter(function(r) { return !r.ok; });
    document.getElementById('summary').textContent = results.length + ' 件中 ' + failed.length + ' 件失敗';
    failed.forEach(function(r) {
	var li = document.createElement('li');
	li.textContent = r.name + ': ' + r.detail;
	document.getElementById('failures').appendChild(li);
    });
    return fetch('result.php', {method: 'POST', body: JSON.stringify({results: results})});
}

window.addEventListener('load', function() {
    var jobs = [];
    ['basic', 'plain', 'docs', 'card', 'basic-font-20'].forEach(function(theme) {
	['ja-month', 'ja-week', 'ja-today', 'en-week'].forEach(function(file) {
	    jobs.push([theme, file, 360]);
	});
    });
    [320, 767, 768, 1200].forEach(function(width) {
	jobs.push(['basic', 'ja-month', width]);
	jobs.push(['card', 'ja-week', width]);
    });
    var next = function() {
	if(jobs.length == 0)
	    return load('basic', 'ja-month', 360).then(resize);
	var job = jobs.shift();
	return load(job[0], job[1], job[2]).then(function(frame) {
	    inspect(frame, job.join(' '), job[2] <= 767, job[1].substr(3));
	    frame.parentNode.removeChild(frame);
	    return next();
	});
    };
    next().catch(function(e) { check('検査が止まった', false, e + ' ' + (e.stack || '')); }).then(finish);
});
