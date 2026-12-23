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
    check(name + ' show=toc も同じに切り替わる', shown($1('#toc .calendar_list')) === isNarrow &&
	  shown($1('#toc table.calendar tbody')) === !isNarrow, '見え方が逆');
    check(name + ' サイドは広いときだけ、表のまま',
	  shown($1('article.side table.calendar tbody')) === !isNarrow && !$1('article.side .calendar_list'), '違う');

    if(!isNarrow) {
	checkScroll(doc, name);
	return;
    }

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

/* 途中で折れた短い言葉 (空白と - で区切った英数字と記号の並びで、12 字まで。前後の記号も数える) */
function brokenWords(doc, element) {
    var walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    var broken = [];
    for(var node = walker.nextNode(); node; node = walker.nextNode()) {
	var regex = /[!-,.-~]+/g, match;
	while((match = regex.exec(node.nodeValue))) {
	    if(match[0].length > 12)
		continue;
	    var range = doc.createRange();
	    range.setStart(node, match.index);
	    range.setEnd(node, match.index + match[0].length);
	    var tops = Array.prototype.filter.call(range.getClientRects(), function(r) { return r.width > 0.5; })
		.map(function(r) { return Math.round(r.top); });
	    if(tops.some(function(top) { return Math.abs(top - tops[0]) > 4; }))
		broken.push(match[0]);
	}
    }
    return broken;
}

/* ページが横に動かないか */
function checkScroll(doc, name) {
    check(name + ' ページが横に動かない', doc.documentElement.scrollWidth <= doc.documentElement.clientWidth,
	  doc.documentElement.scrollWidth + ' > ' + doc.documentElement.clientWidth);
}

/* 広い画面の表が画面に収まるか (月・週・深い見出しの下) */
function inspectFit(frame, name, theme, width) {
    var doc = frame.contentDocument;
    var section = doc.querySelector('article.main > section.page').getBoundingClientRect();
    checkScroll(doc, name);
    Array.prototype.forEach.call(doc.querySelectorAll('.fit table.calendar'), function(table, i) {
	var where = name + ' ' + ['月', '週', '深い所の月'][i];
	var rect = table.getBoundingClientRect();
	check(where + ' 表が出ている', shown(table.querySelector('tbody')), '見えない');
	/* docs は、広い画面では本文の幅 (46em) より広く取り、右の空きを使う */
	if(theme != 'docs' || width < 1200)
	    check(where + ' 表が本文の幅に収まる', rect.right <= section.right + 0.5, rect.right + ' > ' + section.right);
	else if(i == 0)
	    check(where + ' docs の広い画面では本文より広い', rect.right > section.right + 50, rect.right + ' / ' + section.right);
	var widths = Array.prototype.map.call(table.querySelectorAll('tbody tr:nth-child(2) td'), function(td) {
	    return td.getBoundingClientRect().width;
	});
	/* 日付 (2026-08-01) は折らないので、狭いと、その列が少し広くなる */
	if(theme != 'basic-font-20')
	    check(where + ' 長い言葉のある列だけが広がらない', widths.length == 7 && Math.max.apply(null, widths) - Math.min.apply(null, widths) < 16, widths);
	if(i == 0 && theme != 'basic-font-20' && width >= 900)
	    check(where + ' 短い言葉は途中で折れない', brokenWords(doc, table.querySelector('tbody')).length == 0,
		  brokenWords(doc, table.querySelector('tbody')).slice(0, 5));
    });
}

/* 本文の長い言葉と、Markdown の表 */
function inspectProse(frame, name, width) {
    var doc = frame.contentDocument;
    var win = frame.contentWindow;
    var section = doc.querySelector('article.main > section.page').getBoundingClientRect();
    checkScroll(doc, name);
    var tables = Array.prototype.filter.call(doc.querySelectorAll('section.markdown table'), function(table) {
	return !table.closest('.embed');
    });
    check(name + ' 表が 7 つ', tables.length == 7, tables.length);
    tables.forEach(function(table, i) {
	var kind = i == 6 ? 'list' : ['short', 'code', 'word'][i % 3];
	var isLong = kind != 'short';
	/* 320px で一番深い見出しの下は、短い表でも収まらないことがある (余白の広いテーマ) */
	var isFree = width == 320 && i >= 3 && kind == 'short';
	var where = name + ' ' + (i == 6 ? '箇条書きの中' : i < 3 ? '浅い所' : '深い所') + 'の表 ' + kind;
	var rect = table.getBoundingClientRect();
	var cells = table.querySelectorAll('th, td');
	var first = cells[0].getBoundingClientRect(), last = cells[cells.length - 1].getBoundingClientRect();
	check(where + ' 本文の幅に収まる', rect.right <= section.right + 0.5, rect.right + ' > ' + section.right);
	/* 1920px では長い言葉も収まることがある (テーマによる) */
	if(!isFree && (!isLong || width <= 1200))
	    check(where + ' 長い言葉のときだけ、表の中で横に送れる', (table.scrollWidth > table.clientWidth + 1) === isLong,
		  table.scrollWidth + ' / ' + table.clientWidth);
	check(where + ' 縦には送らない', table.scrollHeight <= table.clientHeight + 1, table.scrollHeight + ' / ' + table.clientHeight);
	check(where + ' 外枠が二重にならない', Math.abs(first.left - rect.left) <= 1 && Math.abs(first.top - rect.top) <= 1 &&
	      (isLong || isFree || Math.abs(last.right - rect.right) <= 1),
	      [first.left - rect.left, first.top - rect.top, last.right - rect.right].join(' '));
	check(where + ' 角の線が欠けない', win.getComputedStyle(table).borderTopLeftRadius == '0px', win.getComputedStyle(table).borderTopLeftRadius);
	check(where + ' 時刻は途中で折れない', brokenWords(doc, table.querySelector('tbody tr td')).length == 0, '折れた');
    });
    /* 埋め込んだページ。Wiki の表は、幅の指定 (%) が効くように、表のままにする */
    var display = function(selector) {
	return Array.prototype.map.call(doc.querySelectorAll(selector), function(table) {
	    return win.getComputedStyle(table).display;
	}).join(' ');
    };
    var wiki = display('.embed > [data-pagename="W"] table'), markdown = display('.embed > [data-pagename="M"] table');
    check(name + ' 埋め込んだ Wiki のカレンダーと表は、表のまま', wiki == 'table table table', wiki);
    check(name + ' 埋め込んだ Markdown の表は、中で横に送る', markdown == 'block', markdown);
}

/* 日付のページの前後のリンク (上と下の 2 つ) */
function inspectNav(frame, name, kind) {
    var doc = frame.contentDocument;
    var navs = doc.querySelectorAll('nav.day_nav');
    var page = doc.querySelector('article.main > section.page').getBoundingClientRect();
    var rect = function(nav, s) {
	var e = nav.querySelector(s);
	return e && e.getBoundingClientRect();
    };
    check(name + ' 上下に 2 つ', navs.length == 2, navs.length);
    check(name + ' 横にはみ出さない', doc.documentElement.scrollWidth <= doc.documentElement.clientWidth,
	  doc.documentElement.scrollWidth + ' > ' + doc.documentElement.clientWidth);
    Array.prototype.forEach.call(navs, function(nav, i) {
	var where = name + (i ? ' 下' : ' 上');
	var box = nav.getBoundingClientRect();
	var prev = rect(nav, 'a.prev'), parent = rect(nav, 'a.parent'), next = rect(nav, 'a.next');
	var links = [prev, parent, next].filter(function(r) { return r; });
	links.forEach(function(r) {
	    check(where + ' 1 行で 44px 以上', r.height >= 44 && r.height < 56 && Math.abs(r.top - links[0].top) < 1,
		  r.height + ' / ' + r.top);
	    check(where + ' 押せる幅', r.width >= 24, r.width);
	    check(where + ' 枠の中', r.left >= box.left - 0.5 && r.right <= box.right + 0.5, r.left + '..' + r.right);
	});
	for(var j = 1; j < links.length; j++)
	    check(where + ' 重ならない', links[j].left >= links[j - 1].right + 4, links[j - 1].right + ' / ' + links[j].left);
	check(where + ' 前は左端・次は右端', (!prev || Math.abs(prev.left - box.left) < 1) &&
	      (!next || Math.abs(next.right - box.right) < 1), box.left + '..' + box.right);
	check(where + ' 本文と幅がそろう', Math.abs(box.left - page.left) < 1 && Math.abs(box.right - page.right) < 1,
	      box.left + '..' + box.right + ' / ' + page.left + '..' + page.right);
	/* 片側が無い日に、いつもの日付 (今ある側と同じ幅) の位置へ親が来ない */
	if(kind == 'first')
	    check(where + ' 「前」のあった所に親が来ない', parent.left >= box.left + next.width - 1,
		  parent.left + ' < ' + (box.left + next.width));
	if(kind == 'last')
	    check(where + ' 「次」のあった所に親が来ない', parent.right <= box.right - prev.width + 1,
		  parent.right + ' > ' + (box.right - prev.width));
	if(kind == 'mid')
	    check(where + ' 親は真ん中', Math.abs((parent.left + parent.right - box.left - box.right) / 2) < 12,
		  parent.left + '..' + parent.right);
    });
    var image = doc.querySelector('article.main img').getBoundingClientRect();
    check(name + ' 回り込みの画像の横に入らない', navs[1].getBoundingClientRect().top >= image.bottom - 0.5,
	  navs[1].getBoundingClientRect().top + ' < ' + image.bottom);
    if(kind == 'mid')
	check(name + ' 曜日が見える', shown(navs[0].querySelector('span.week')), '見えない');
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
    ['mid', 'long', 'first', 'last', 'number', 'year', 'years'].forEach(function(kind) {
	['basic', 'plain', 'docs', 'card'].forEach(function(theme) {
	    [360, 1200].forEach(function(width) { jobs.push([theme, 'ja-nav-' + kind, width]); });
	});
	jobs.push(['basic', 'ja-nav-' + kind, 320]);
	jobs.push(['basic', 'en-nav-' + kind, 360]);
	/* 文字を 20px にした狭い画面では曜日を隠す。両側に年と 2 桁の番号までは収めない */
	if(kind != 'mid' && kind != 'years')
	    jobs.push(['basic-font-20', 'ja-nav-' + kind, 375]);
    });
    var fitWidths = [768, 800, 900, 1024, 1199, 1200, 1440, 1920];
    ['basic', 'plain', 'docs', 'card', 'basic-font-20'].forEach(function(theme) {
	jobs.push([theme, 'ja-fit-words', fitWidths]);
	jobs.push([theme, 'ja-fit-unbroken', fitWidths]);
	jobs.push([theme, 'ja-prose', [320, 375, 767, 768, 1200, 1920]]);
    });
    var next = function() {
	if(jobs.length == 0)
	    return load('basic', 'ja-month', 360).then(resize);
	var job = jobs.shift();
	/* 幅の並びは、読み直さずに 1 つずつ変えて見る */
	if(job[2] instanceof Array) {
	    return load(job[0], job[1], job[2][0]).then(function(frame) {
		job[2].forEach(function(width) {
		    var name = job[0] + ' ' + job[1] + ' ' + width;
		    frame.style.width = width + 'px';
		    if(job[1] == 'ja-prose')
			inspectProse(frame, name, width);
		    else
			inspectFit(frame, name, job[0], width);
		});
		frame.parentNode.removeChild(frame);
		return next();
	    });
	}
	return load(job[0], job[1], job[2]).then(function(frame) {
	    var nav = job[1].match(/-nav-(.*)$/);
	    if(nav)
		inspectNav(frame, job.join(' '), nav[1]);
	    else
		inspect(frame, job.join(' '), job[2] <= 767, job[1].substr(3));
	    frame.parentNode.removeChild(frame);
	    return next();
	});
    };
    next().catch(function(e) { check('検査が止まった', false, e + ' ' + (e.stack || '')); }).then(finish);
});
