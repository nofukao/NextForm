var COOKIE_NAME_PREFIX = 'nextform';
var LANG = 'en';

var viewport;
var mainPagename = null;
var messagesElement = null;
var messagesElementOffsetTop;
var lastMessage = null;
var editingForm = null;
var editingFormIsLoading = false;
var editingFormIsChange = false;

var anchorLastUpdateUrl = false;

var redirectTimer = null;

var wikiHelperInfo = null;
var wikiHelperCompletionWindow = null;
var wikiHelperCompletionSelectIndex = -1;
var wikiHelperCompletionIsForce = false;
var wikiHelperCompletionEnableTemporary = false;

var userAgent = window.navigator.userAgent.toLowerCase();
var isIOSDevice = userAgent.indexOf('ipad') != -1 || userAgent.indexOf('iphone') != -1;
var isMobileDevice = isIOSDevice || userAgent.indexOf('android') != -1;

var config = {
    'completionEnable': {
	'type': 'boolean',
	'default': 'true',
	'description': 'Enable wiki notation completion'
    },
    'autoIndentEnable': {
	'type': 'boolean',
	'default': 'true',
	'description': 'Assist formatting with Enter and Tab'
    },
    'editDobuleClick': {
	'type': 'boolean',
	'default': 'true',
	'description': 'Edit by double click'
    },
    'editAltClick': {
	'type': 'boolean',
	'default': 'true',
	'description': 'Edit by Alt+click'
    },
    'editControlClick': {
	'type': 'boolean',
	'default': 'false',
	'description': 'Edit by Control+click'
    }
};

function main() {
    var mainSections = $$('.main [data-pagename]');
    if(mainSections.length > 0)
	mainPagename = mainSections[0].getAttribute('data-pagename');
    if(!mainPagename) {
	location.href.match(/\?([^&]*)/);
	var firstField = RegExp.$1;
	if(firstField.indexOf('=') == -1)
	    mainPagename = decodeURI(firstField);
    }
    
    viewport = document.viewport.getDimensions();
    if(typeof viewport.width == 'undefined') {
	if(window.innerWidth) {
	    viewport.width = window.innerWidth;
	    viewport.height = window.innerHeight;
	} else {
	    viewport = null;
	}
    }

    var html = $$('html[lang]');
    if(html.length == 1)
	LANG = html[0].getAttribute('lang');

    configSetup();
    messagesSetup();
    optionalSetup();
    scrollSetup();
    summarySetup();
    wikiEditSetup();
    wikiHelperSetup();
    tagEditSetup();
    urlCopySetup();
    revertWarningSetup();
    postEncodingSetup();
    listAddSetup();
    templateInputSetup();
    formsHelperSetup();
    calendarHelperSetup();
    tableSortSetup();
    checkboxLabelSetup();
    attachDownloadSetup();
    anchorSetup();
    anchorUpdate();
    searchSetup();
    logoutSetup();
    redirectSetup();

    if(typeof prettyPrint == 'function')
	prettyPrint();
}

Element.prototype.observeEditAction = function(f) {
    var element = this;
    var editDobuleClick = configGet('editDobuleClick') == 'true';

    if(editDobuleClick) {
	if(typeof this.ontouchstart != 'undefined') {
	    this.observe('touchstart', function(event) {
		if(event.touches.length < 2) {
		    var isMatch = false;

		    if(element.doubleClickPosition) {
			var dx = (element.doubleClickPosition.pageX - event.touches[0].pageX);
			var dy = (element.doubleClickPosition.pageY - event.touches[0].pageY);
			var distance = dx * dx + dy * dy;
			var thr;
			if(viewport)
			    thr = viewport.width * 0.05;
			else
			    thr = 30;
			if(distance < thr * thr) {
			    isMatch = true;
			}
		    }
		    if(isMatch) {
			event.stop();
			//console.log('dbl!' + ((new Date)/1000));
			if(element.timer)
			    clearTimeout(element.timer);
			f(event);
			element.doubleClickPosition = false;
		    } else {
			//element.doubleClickPosition = event.touches[0];
			setTimeout(function() {
			    element.doubleClickPosition = event.touches[0];
			}, 10);
			setTimeout(function() {
			    element.doubleClickPosition = false;
			}, 200);
		    }
		} else {
		    element.doubleClickPosition = false;
		}
		return false;
	    });
	}
	this.observe('dblclick', function(event){
	    if(element.timer)
		clearTimeout(element.timer);
	    f(event);
	});
    }

    if(configGet('editAltClick') == 'true') {
	this.observe('click', function(event){
	    if(event.altKey)
		f(event);
	});
    }

    if(configGet('editControlClick') == 'true') {
	this.observe('click', function(event){
	    if(event.ctrlKey)
		f(event);
	});
    }
}

function messagesSetup() {
    var messagesElements = $$('ul.messages');
    if(messagesElements.length <= 0)
	return;
    messagesElement = messagesElements[0];
    $A(messagesElement.childNodes).each(messagesAddCloseButton);

    messagesElement.adjust = function() {
	if(messagesElement.getHeight() > messagesElement.parentNode.getHeight() * 0.8) {
	    messagesElement.style.top = '0px';
	} else {
	    messagesElement.style.top =
		Math.max(0, document.body.cumulativeScrollOffset().top - messagesElementOffsetTop) + 'px';
	}
    };

    if(messagesElement.hasChildNodes())
	messagesAdjustStart();
}

function messagesAdjustStart() {
    messagesElement.adjust();
    Element.observe(window, 'scroll', function(event) {
	messagesElement.adjust();
    });
}

function messagesPositionUpdate() {
    messagesElementOffsetTop = messagesElement.cumulativeOffset().top;
}

function messagesAddCloseButton(element) {
    var close = document.createElement('button');
    close.setAttribute('type', 'button');
    close.innerHTML = '&times;';
    element.insertBefore(close, element.firstChild);
    close.observe('click', function(event) { 
	element.hide();
	lastMessage = null;
    });
}

function messagesAdd(level, msg) {
    if(!messagesElement)
	return;
    if(lastMessage == msg)
	return;
    if(!messagesElement.hasChildNodes())
	messagesAdjustStart();
    var li = document.createElement('li');
    li.addClassName(level);
    li.innerHTML = msg;
    messagesAddCloseButton(li);
    messagesElement.appendChild(li);
    lastMessage = msg;
}

function scrollSetup() {
    var scrollPage = decodeURIComponent(cookieGet('scrollpage'));
    var scrollLeft = cookieGet('scrollleft');
    var scrollTop = cookieGet('scrolltop');
    if(scrollLeft || scrollTop) {
	if(scrollPage == mainPagename)
	    $(window).scroll(scrollLeft, scrollTop);
	cookieSet('scrollpage', '');
	cookieSet('scrollleft', '');
	cookieSet('scrolltop', '');
    }

    $$('section.page form').each(function(form) {
	form.observe('submit', function(event) {
	    scrollSet();
	});
    });

    $$('table.calendar a, div.calendar_list a.button').each(function(element) {
	element.observe('click', function(event) {
	    scrollSet();
	});
    });
}
    
function scrollSet() {
    var offset = document.body.cumulativeScrollOffset();
    cookieSet('scrollpage', encodeURIComponent(mainPagename));
    cookieSet('scrollleft', offset.left);
    cookieSet('scrolltop', offset.top);
}

/*
 * 「保存して編集続行」で開き直す箇所の受け渡し。
 *
 * 保存すると、その箇所の**長さ**が変わる (data-twl)。古い範囲のまま
 * 編集を続けると隣のブロックを巻き込むので、いったんページごと読み直して
 * から同じ箇所を開き直す。受け渡しは cookie で、スクロール位置を戻す
 * scrollSet() / scrollSetup() と同じ流儀。
 *
 * 覚えるのは**始まりの位置**とタグ名。長さは保存で変わるので使えない。
 * 始まりのほうは、その箇所より前を書き換えない限り動かない。
 */
function partialEditResumeSet(resume) {
    cookieSet('partial_edit_resume',
	      encodeURIComponent([resume.page, resume.pagename,
				  resume.position, resume.tag].join("\t")));
}

function partialEditResume() {
    var value = cookieGet('partial_edit_resume');
    if(!value)
	return;
    cookieSet('partial_edit_resume', '');

    var parts = decodeURIComponent(value).split("\t");
    if(parts.length != 4 || parts[0] != mainPagename)
	return;
    var pagename = parts[1];
    var position = parts[2];
    var tag = parts[3];

    /*
     * 同じ始まりを持つ要素は複数あり得る (引用とその中の段落など)。
     * タグまで合うものを優先し、無ければ最初に見つかったものを開く。
     * どちらにしても中身はサーバから取り直すので、開いた箇所と
     * テキストエリアの中身が食い違うことはない。
     */
    var found = null;
    var exact = null;
    $$('[data-twp][data-twl]').each(function(element) {
	if(element.getAttribute('data-twp') != position)
	    return;
	var owner = element.hasAttribute('data-pagename') ?
	    element : element.up('[data-pagename]');
	if(!owner || owner.getAttribute('data-pagename') != pagename)
	    return;
	if(found == null)
	    found = element;
	if(exact == null && element.tagName == tag)
	    exact = element;
    });

    var target = exact ? exact : found;
    if(target)
	target.wikiEditStartHandler({'stop': function() {}});
}

function wikiEditSetup() {
    $$('section.page').each(function(element) {
	var isWikiPage = element.down('[data-twp]');
	if(isWikiPage) {
	    element.setAttribute('data-twp', 0);
	    element.setAttribute('data-twl', -1);
	}
	element.wikiEditObserve();
    });

    var pageSectionElement = $$('.main > section.page')[0];
    if(pageSectionElement) {
	$$('.main > h1').each(function(element) {
	    element.observeEditAction(pageSectionElement.wikiEditStartHandler.bind(pageSectionElement));
	});
    }
    
    $$('[data-twp][data-twl]').each(function(element) {
	if(element.match('section.list li, tr') || element.match('section.section > h1'))
	    return;
	element.wikiEditObserve();
    });

    $$('table').each(function(element) {
	if(!element.down('td[rowspan], td[colspan]')) {
	    element.select('tr[data-twp][data-twl]').each(function(element) {
		element.wikiEditObserve();
	    });
	}
    });

    $$('[data-ref-pagename]').each(function(element) {
	element.wikiRefPageObserve();
    });

    $(document).observe('keydown', wikiEditEscape);

    if(location.href.match(/action=edit\b/) && !cookieGet('partial_edit_info')) {
	/*
	 * 見るのは data-type (保存されている種別名)。dd の文字は表示名で、
	 * 種別 markdown は「Markdown」と出る。文字で分岐すると表示名を
	 * 変えたときに壊れる。
	 */
	var typeElement = $$('dl.page_info dd.type')[0];
	var pageType = typeElement ? typeElement.getAttribute('data-type') : null;
	if(pageType == 'wiki' || pageType == 'markdown') {
	    messagesAdd('info', l('You can edit this page by double-clicking, too.'));
	    cookieSetLong('partial_edit_info');
	}
    }

    /* 「保存して編集続行」で保存した直後なら、同じ箇所を開き直す */
    partialEditResume();
}

Element.prototype.wikiEditObserve = function() {
    this.observeEditAction(this.wikiEditStartHandler.bind(this));
}

Element.prototype.wikiEditStartHandler = function(event, isForceText) {
    if(editingFormIsLoading) {
	event.stop();
	return false;
    }
    if(editingFormIsChange) {
	event.stop();
	messagesAdd('error', l('You are editing other part of this page.'));
	return false;
    }
    if(editingForm && this.hasAttribute('data-save')) {
	return false;
    }
    if(this.avoidEdit) {
	return true;
    }
    var wider = markdownEditWiderElement(event);
    if(wider && wider != this)
	return wider.wikiEditStartHandler(event, isForceText);
    event.stop();
    editingFormIsLoading = true;

    var pageElement;
    if(this.hasAttribute('data-pagename'))
	pageElement = this;
    else
	pageElement = this.up('[data-pagename]');
    this.wikiPagename = pageElement.getAttribute('data-pagename');
    this.wikiTicket = pageElement.getAttribute('data-ticket');
    this.wikiPosition = this.getAttribute('data-twp');
    this.wikiLength = this.getAttribute('data-twl');
    this.wikiOptions = this.getAttribute('data-options');

    if(this.wikiPosition == null || !this.wikiPosition == null) {
	var url = '?' + urlPathEncode(this.wikiPagename) + '&' + 
	    $H({'action': 'edit'}).toQueryString();
	editingFormIsLoading = false;
	location.href = url;
	return false;
    }

    var isIncludePartialEdit = this.select('form.text_edit.partial').length != 0;
    wikiEditReset();
    if(this.match('section.list') && !isForceText && !isIncludePartialEdit) {
	this.wikiEditMakeList();
    } else if(this.wikiOptions != null){
	this.wikiEditMakeSelector();
    } else {
	this.wikiEditMakeTextarea();
    }

    return false;
}

/*
 * 自分の範囲に入っている後ろの兄弟。
 *
 * 種別 Markdown の見出しは「その節の終わりまで」を範囲に持つが、見出しは
 * h1..h6 のフラットで節を包んでいない。隠さずに編集を始めると、節ぜんぶを
 * 入れたテキストエリアの下に、同じ中身がそのまま出たままになる。
 *
 * 種別 wiki では何も返さない。あちらは section.section が節を包んでいて、
 * 兄弟どうしの範囲は重ならないため。
 */
Element.prototype.wikiEditCoveredElements = function() {
    var elements = [];
    var position = parseInt(this.getAttribute('data-twp'));
    var length = parseInt(this.getAttribute('data-twl'));
    if(isNaN(position) || isNaN(length) || length < 0)
	return elements;

    for(var element = this.next(); element; element = element.next()) {
	var next = parseInt(element.getAttribute('data-twp'));
	if(isNaN(next) || next >= position + length)
	    break;
	elements.push(element);
    }
    return elements;
}

/*
 * 種別 Markdown で、編集中の欄をもう一度ダブルクリックしたときに開く要素。
 *
 * 種別 wiki は section.section が節を入れ子に包んでいるので、欄の中の
 * ダブルクリックが親の要素へ伝わるだけで「内容 → 節 → 上の節 → 全体」と
 * 一段ずつ広がる。Markdown の見出しは節を包まず section.markdown の中に
 * 平たく並ぶので、そのままでは欄の親の section.page (ページ全体) まで
 * 一気に飛ぶ。
 *
 * そこで次の範囲は DOM ではなく**範囲の入れ子**で選ぶ。見出しは「その節の
 * 終わりまで」を範囲に持つ (markdown.inc の markdown_heading_range())。
 * いまの範囲を含み、それより長いものの中でいちばん短いものが次の一段。
 * 同じ長さなら文書順で先 (外側) のもの。いまと同じ範囲の要素は選ばない
 * (項目が 1 つだけの箇条書きで、見た目の変わらない一段を踏ませない)。
 * 無ければページ全体。
 *
 * 欄の外のダブルクリック (別の箇所の編集を始める) と種別 wiki では null を
 * 返し、今まで通り DOM を伝わってきた要素が開く。
 */
function markdownEditWiderElement(event) {
    if(!editingForm || !editingForm.editElement || !event || !event.target)
	return null;
    if(!editingForm.contains(event.target))
	return null;
    var markdown = editingForm.up('section.markdown');
    if(!markdown)
	return null;

    var edited = editingForm.editElement;
    var position = parseInt(edited.getAttribute('data-twp'));
    var length = parseInt(edited.getAttribute('data-twl'));
    if(isNaN(position) || isNaN(length) || length < 0)
	return null;

    var wider = null;
    var widerLength = 0;
    /*
     * 取り込んだページ (![](ページ)) の要素は、範囲の数え方がそのページの本文なので
     * 選ばない。いま編集しているページの要素だけを見る。
     */
    var owner = markdown.up('[data-pagename]');
    markdown.select('[data-twp][data-twl]').each(function(element) {
	if(element.up('[data-pagename]') !== owner)
	    return;
	var p = parseInt(element.getAttribute('data-twp'));
	var l = parseInt(element.getAttribute('data-twl'));
	if(isNaN(p) || isNaN(l) || l <= length)
	    return;
	if(p > position || p + l < position + length)
	    return;
	if(wider == null || l < widerLength) {
	    wider = element;
	    widerLength = l;
	}
    });
    if(wider)
	return wider;

    var page = markdown.up('[data-pagename]');
    return (page && page.hasAttribute('data-twp')) ? page : null;
}

/*
 * 部分編集の欄にも、いま書いているのが Wiki 記法か Markdown かの札を出し、
 * 種別のクラスを付ける (Markdown なら入力欄の左に線が付く)。全体の編集画面は
 * text.inc の text_edit_append_notation() が出す。
 *
 * 種別は欄を開いた要素で決める。section.markdown の中なら Markdown
 * (Markdown のページを &include した wiki のページでも、中は Markdown)。
 * ページ全体 (section.page) を開いたときは、直下が section.markdown かを見る。
 * こちらは早見表の場所を知らないので、札は文字だけにする。
 */
function wikiEditAppendNotation(form, element) {
    /*
     * 欄を開いた要素のページで決める。Markdown のページに取り込んだ wiki のページの
     * 要素は、外側の section.markdown の中にあっても Wiki 記法。
     */
    var page = element.hasAttribute('data-pagename') ? element : element.up('[data-pagename]');
    var markdown = element.match('section.markdown') ? element : element.up('section.markdown');
    var isMarkdown = (markdown != null && markdown.up('[data-pagename]') === page) ||
	element.childElements().any(function(child) {
	    return child.match('section.markdown');
	});
    form.addClassName(isMarkdown ? 'type_markdown' : 'type_wiki');

    var p = $(document.createElement('p'));
    p.addClassName('notation');
    var span = document.createElement('span');
    span.appendChild(document.createTextNode(isMarkdown ? 'Markdown' : 'Wiki'));
    p.appendChild(span);
    form.insertBefore(p, form.textarea);
}

Element.prototype.wikiEditMakeTextarea = function(request) {
    var hiddens = {
	'page': mainPagename,
	'pagename': this.wikiPagename,
	'option': 'replace',
	'action': 'write',
	'redirect': location.href,
	'ticket': this.wikiTicket,
	'position': this.wikiPosition,
	'length': this.wikiLength};

    var isContainer = ['TD', 'TH', 'TR', 'DT', 'DD'].indexOf(this.tagName) != -1;
    var isSimple = isContainer && ['TD', 'TH', 'TR'].indexOf(this.tagName) != -1;
    var endsLf;

    /*
     * 開き直す先は、いま編集を始めた要素そのもの。フォームを差し込むと
     * LI や TD は中身を作り替えてしまうので、**作り替える前に**覚えておく。
     */
    var resume = {'page': mainPagename,
		  'pagename': this.wikiPagename,
		  'position': this.getAttribute('data-twp'),
		  'tag': this.tagName};

    var form = wikiEditCreateTextForm(hiddens, function(event) {
	if(endsLf)
	    form.textarea.value += '\n';
	scrollSet();
	editingForm.submit();
    }, isSimple, function(event) {
	if(endsLf)
	    form.textarea.value += '\n';
	scrollSet();
	partialEditResumeSet(resume);
	editingForm.submit();
    });
    form.addClassName('partial');
    form.editElement = this;
    wikiEditAppendNotation(form, this);
    form.textarea.disable();

    if(this.tagName == 'LI') {
	this.setAttribute('data-save', this.innerHTML);
	while(this.hasChildNodes() && this.firstChild.tagName != 'UL' && this.firstChild.tagName != 'OL') {
	    this.removeChild(this.firstChild);
	}
	this.insertBefore(form, this.firstChild);
    } else if(this.tagName == 'TR') {
	var tr = $(document.createElement('tr'));
	var td = $(document.createElement('td'));
	td.setAttribute('colspan', this.cells.length);
	this.parentNode.insertBefore(tr, this);
	tr.appendChild(td);
	td.appendChild(form);
	form.removeElement = tr;
	form.showElement = this;
	form.addClassName('row');
	this.hide();
    } else if(isContainer) {
	this.setAttribute('data-save', this.innerHTML);
	this.clearChildren();
	this.appendChild(form);
    } else {
	/*
	 * 欄は編集する要素の手前に兄弟として入る。見出しの深さの字下げ (.heading.css) で
	 * 下がっている wiki の節や Markdown のブロックでは、同じだけ下げないと欄だけ
	 * 左に出る (wiki の節は 1 段浅い位置に出ていた)。隠す前の計算値を写す。
	 */
	if(this.match('section.section, section.markdown > *'))
	    form.setStyle({marginLeft: this.getStyle('margin-left')});
	this.parentNode.insertBefore(form, this);
	this.hide();
	form.showElement = this;
	form.coveredElements = this.wikiEditCoveredElements();
	form.coveredElements.each(function(element) { element.hide(); });
    }
    editingForm = form;
    form.textarea.fitHeight();

    if(isIOSDevice) { // need .focus() in onclick handler
	form.textarea.enable();
	form.textarea.focus();
    }

    var url = '?' + urlPathEncode(this.wikiPagename) + '&' + 
	$H({'option': 'partial',
	    'ticket': this.wikiTicket,
	    'position': this.wikiPosition,
	    'length': this.wikiLength}).toQueryString();
    var ajax = new Ajax.Request(url, {
	method: 'get',
	onSuccess: function(request) {
	    var response = wikiEditResponseGet(request);
	    editingFormIsLoading = false;
	    if(response === false) {
		return;
	    }
	    endsLf = response.source.match(/\n$/);
	    if(endsLf)
		response.source = response.source.replace(/\n$/, '');
	    if(isContainer)
		form.textarea.value = response.source.replace(/\s+$/g, '');
	    else
		form.textarea.value = response.source;
	    form.textarea.originalValue = form.textarea.value;
	    form.textarea.enable();
	    form.textarea.focus();
	    form.textarea.fitHeight();
	}
    });
}

Element.prototype.wikiEditMakeList = function() {
    editingFormIsLoading = false;

    var originalListSection = this;
    if(originalListSection.initializers)
	originalListSection.initializers.each(function(f){f();});
    var editListSection = originalListSection.cloneNode(true);
    originalListSection.hide();
    originalListSection.parentNode.insertBefore(editListSection, originalListSection);
    editingForm = editListSection;
    editingForm.showElement = originalListSection;
    editListSection.addClassName('list_edit');

    var selectMode = 'item';

    editListSection.select('li.listadd').each(function(li) { li.hide(); });
    editListSection.select('li.optional').each(function(li) { li.optionalRemove(); });

    editListSection.select('li[data-twp][data-twl]').each(function(li) {
	if(li.up('section.list') != editListSection)
	    return;
	li.select('a').each(function(a) {
	    a.observe('click', function(event) {
		event.throughClick(a.parentNode);
	    });
	});
	li.observe('click', function(event) {
	    if(event.altKey || event.ctrlKey)
		return;
	    if(selectMode == 'item') {
		li.toggleClassName('selected');
	    } else {
		var nextClassName = null;
		if(li.hasClassName('selected_bottom'))
		    nextClassName = 'selected_top';
		else
		    nextClassName = 'selected_bottom';
		editListSection.clearListItemSelection();
		if(nextClassName)
		    li.addClassName(nextClassName);
	    }
	    submit.updateForm();
	    event.stop();
	});
	var twp = li.getAttribute('data-twp');
	var twl = li.getAttribute('data-twl');
	var targetLi = originalListSection.down('[data-twp="' + twp + '"][data-twl="' + twl + '"]');
	li.observeEditAction(targetLi.wikiEditStartHandler.bind(targetLi));
    });

    var hiddens = {
	'page': mainPagename,
	'pagename': this.wikiPagename,
	'option': 'listedit',
	'action': 'write',
	'redirect': location.href,
	'ticket': this.wikiTicket
    };

    var listEditSubmit = function(event, mode, value) {
	var targets = [];
	editListSection.select('li.selected').each(function(li) {
	    var p, l;
	    if(mode == 'strike') {
		p = li.getAttribute('data-twlp');
		l = li.getAttribute('data-twll');
	    } else {
		p = li.getAttribute('data-twp');
		l = li.getAttribute('data-twl');
	    }
	    if(p && l)
		targets.push(p + ':' + l);
	});

	hiddens.mode = mode;
	hiddens.value = value;
	hiddens.targets = targets.join(',');
	var form = createForm(hiddens);
	form.addClassName('partial');
	form.style.display = 'none';
	form.setAttribute('method', 'POST');
	form.setAttribute('action', '?' + urlPathEncode(mainPagename));
	editListSection.appendChild(form);
	scrollSet();
	form.submit();
    };

    var insertFormList = editListSection.select('>ul, >ol').last();
    var insertLi = new Element('li');
    insertFormList.appendChild(insertLi);
    var form = createForm(hiddens);
    insertLi.appendChild(form);
    var insertInput = new Element('input', {'type': 'text', 'name': 'value', 'required':'required'});
    insertInput.wikiHelperCompletionSetup();

    var replyNote = new Element('small').update(l('Reply to selected item'));
    form.appendChild(replyNote);
    form.appendChild(insertInput);

    var submit = new Element('input', {'type': 'submit', 'name': 'after', 'accesskey': 's'});
    form.appendChild(submit);

    var modeButton = new Element('button', {'type': 'button'}).update(l('Select a location'));
    form.appendChild(modeButton);
    modeButton.observe('click', function(event) {
	if(selectMode == 'item') {
	    var selectedLi = editListSection.down('li.selected');
	    editListSection.clearListItemSelection();
	    if(selectedLi)
		selectedLi.addClassName('selected_bottom');
	    selectMode = 'position';
	    modeButton.update(l('Abort'));
	} else {
	    editListSection.clearListItemSelection();
	    selectMode = 'item';
	    modeButton.update(l('Select a location'));
	}
	submit.updateForm();
	event.stop();
    });
    
    form.observe('submit', function(event) {
	event.stop();
	var topLi = editListSection.down('li.selected_top');
	var bottomLi = editListSection.down('li.selected_bottom');
	var p, l;
	if(topLi) {
	    p = topLi.getAttribute('data-twp');
	    l = topLi.getAttribute('data-twl')
	    hiddens.mode = 'insert_before';
	} else if(bottomLi) {
	    targetLi = bottomLi;
	    p = targetLi.getAttribute('data-twp');
	    l = targetLi.getAttribute('data-twl')
	    var lastChild = bottomLi;
	    var lastPosition = parseInt(p) + parseInt(l);
	    bottomLi.select('[data-twp][data-twl]').each(function(child) {
		var pos = parseInt(child.getAttribute('data-twp')) +
		    parseInt(child.getAttribute('data-twl'));
		if(lastPosition < pos) {
		    lastChild = child;
		    lastPosition = pos;
		}
	    });
	    l = lastPosition - parseInt(p);
	    hiddens.mode = 'insert_after';
	} else {
	    var parentLis = editListSection.select('li.selected');
	    if(parentLis.length == 1) {
		var parentLi = parentLis[0];
		hiddens['parent_twp'] = parentLi.getAttribute('data-twp');
		hiddens['parent_twl'] = parentLi.getAttribute('data-twl');
		parentLi.select('section.list li').each(function(li) {
		    li.removeAttribute('data-twp');
		});
		var lastLis = parentLi.select('li[data-twp][data-twl]');
		if(lastLis.length >= 1) {
		    var lastLi = lastLis.last();
		    p = lastLi.getAttribute('data-twp');
		    l = lastLi.getAttribute('data-twl');
		} else {
		    p = parentLi.getAttribute('data-twp');
		    l = parentLi.getAttribute('data-twl');
		}
		hiddens['mode'] = 'insert_after';
	    } else {
		p = editListSection.getAttribute('data-twp');
		l = editListSection.getAttribute('data-twl');
		hiddens.mode = 'insert_after';
	    }
	}

	hiddens.value = insertInput.value;
	hiddens.targets = p + ':' + l;
	var form = createForm(hiddens);
	form.addClassName('partial');
	form.style.display = 'none';
	form.setAttribute('method', 'POST');
	form.setAttribute('action', '?' + urlPathEncode(mainPagename));
	editListSection.appendChild(form);
	scrollSet();
	form.submit();
    });

    var p = new Element('p');
    editListSection.appendChild(p);
    p.update(l('Selected items will be') + ' ');

    var ul = new Element('ul');
    ul.addClassName('buttons');
    var li;
    p.appendChild(ul);

    var button = new Element('button');
    button.setAttribute('type', 'button');
    li = new Element('li');
    ul.appendChild(li);
    li.appendChild(button);
    button.update(l('Striked'));
    button.observe('click', function(event) { listEditSubmit(event, 'strike', ''); });

    var button = new Element('button');
    button.setAttribute('type', 'button');
    li = new Element('li');
    ul.appendChild(li);
    li.appendChild(button);
    button.update(l('Deleted'));
    button.observe('click', function(event) { listEditSubmit(event, 'delete', ''); });

    var button = new Element('button');
    button.setAttribute('type', 'button');
    li = new Element('li');
    ul.appendChild(li);
    li.appendChild(button);
    button.update(l('Edited'));
    button.observe('click', function(event) {
	var target = null;
	var editLis = editListSection.select('li.selected');
	target = originalListSection;
	if(editLis.length == 1) {
	    target = originalListSection.down(
		'[data-twp="' + editLis[0].getAttribute('data-twp') + '"]' + 
		    '[data-twl="' + editLis[0].getAttribute('data-twl') + '"]');
	}
	target.wikiEditStartHandler(event, true);
    });
    
    var button = new Element('button', {'type': 'button', 'class': 'close'}).update('&times;');
    button.observe('click', wikiEditReset);
    editListSection.appendChild(button);
    
    var initialListStyleType = insertLi.style.listStyleType;

    submit.updateForm = function() {
	replyNote.hide();
	insertLi.style.listStyleType = initialListStyleType;
	if(selectMode == 'item') {
	    if(editListSection.select('li.selected').length == 1) {
		submit.setAttribute('value', l('Insert a child item'));
		replyNote.show();
		insertLi.style.listStyleType = 'none';
	    } else
		submit.setAttribute('value', l('Insert an item'));
	} else {
	    submit.setAttribute('value', l('Insert an item'));
	    insertLi.style.listStyleType = 'none';
	}
    };
    submit.updateForm();

    editListSection.observeEditAction(function(event) { originalListSection.wikiEditStartHandler(event, true); });
}

Element.prototype.wikiEditMakeSelector = function(request) {
    var hiddens = {
	'page': mainPagename,
	'pagename': this.wikiPagename,
	'option': 'replace',
	'action': 'write',
	'redirect': location.href,
	'ticket': this.wikiTicket,
	'position': this.wikiPosition,
	'length': this.wikiLength};
    var form = createForm(hiddens);
    form.addClassName('partial');
    form.setAttribute('method', 'POST');

    this.setAttribute('data-save', this.innerHTML);
    var defaultValue;
    if(this.hasAttribute('data-option-value'))
	defaultValue = this.getAttribute('data-option-value');
    else
	defaultValue = this.textValue();
    
    this.clearChildren();
    this.appendChild(form);
    var select = document.createElement('select');
    select.setAttribute('name', 'value');
    form.appendChild(select);
    var isMatchDefaultValue = false;
    var options = this.wikiOptions.split('/');
    for(var i = 0; i < options.length; i++) {
	var option = new Element('option');
	var fields = options[i].split(':');
	var show, value;
	if(fields.length == 1)
	    show = value = fields[0];
	else {
	    show = fields[0];
	    value = fields[1];
	}
	select.appendChild(option);
	option.appendChild(document.createTextNode(show));
	option.setAttribute('value', value);
	if(defaultValue == value) {
	    option.setAttribute('selected', 'selected');
	    isMatchDefaultValue = true;
	}
    }
    if(!isMatchDefaultValue) {
	select.insertBefore(new Element('option', {'value': '', 'selected': 'selected'}), select.firstChild);
    }
    select.observe('change', function(event) { scrollSet(); form.submit(); });
    
    editingForm = form;
    editingFormIsLoading = false;
}

Element.prototype.wikiRefPageObserve = function() {
    this.observeEditAction(this.wikiRefPageStartHandler.bind(this));
}

Element.prototype.wikiRefPageStartHandler = function(event) {
    event.stop();

    /*
     * 一覧の目次 (&pages(show=toc)) の折りたたみの中では編集を始めない。札を続けて
     * 押して開け閉めしただけで、その項目のページの編集欄が開いてしまうため。
     * 止めた (event.stop) ままにして、外側の節の編集にも渡さない。
     */
    if(event.findElement('details.pages_toc'))
	return;

    if(editingFormIsLoading)
	return;
    if(editingFormIsChange) {
	messagesAdd('error', l('You are editing other part of this page.'));
	return;
    }
    editingFormIsLoading = true;

    this.wikiPagename = this.getAttribute('data-ref-pagename');
    this.wikiTicket = this.getAttribute('data-ref-ticket');

    wikiEditReset();
    this.wikiRefPageMakeTextarea();
}

Element.prototype.wikiRefPageReset = function(event) {
    if(editingFormIsLoading)
	return;
    if(editingFormIsChange) {
	messagesAdd('error', l('You are editing other part of this page.'));
	return;
    }
    editingFormIsLoading = false;
    wikiEditReset();
    //$$('body')[0].stopObserving('click', this.wikiRefPageResetHandler);
}

Element.prototype.wikiRefPageMakeTextarea = function(request) {
    var body = $$('body')[0];

    var hiddens = {
	'page': mainPagename,
	'pagename': this.wikiPagename,
	'option': 'replace',
	'action': 'write',
	'redirect': location.href,
	'ticket': this.wikiTicket,
	'position': 0,
	'length': -1};

    var form = wikiEditCreateTextForm(hiddens, function(event) {
	scrollSet();
	form.submit();
    }, false);
    form.addClassName('refpage');
    form.textarea.disable();

    var h = document.createElement('h1');
    h.appendChild(document.createTextNode(this.wikiPagename));
    form.insertBefore(h, form.firstChild);

    var section = $(document.createElement('section'));
    section.addClassName('refpage');
    section.appendChild(form);
    
    //body.insertBefore(section, body.firstChild);
    body.appendChild(section);
    editingForm = section;
    form.textarea.fitHeight();

    //this.wikiRefPageResetHandler = this.wikiRefPageReset.bind(this);
    //cover.observe('click', this.wikiRefPageResetHandler);
    form.observe('click', function(event) {
	event.stop();
    });
    section.observe('click', this.wikiRefPageReset.bind(this));

    var url = '?' + urlPathEncode(this.wikiPagename) + '&' + 
	$H({'option': 'partial', 'ticket': this.wikiTicket, 'position': 0, 'length': -1}).toQueryString();
    var ajax = new Ajax.Request(url, {
	method: 'get',
	onSuccess: function(request) {
	    var response = wikiEditResponseGet(request);
	    editingFormIsLoading = false;
	    if(response === false)
		return;
	    form.textarea.value = response.source;
	    form.textarea.originalValue = form.textarea.value;
	    form.textarea.enable();
	    form.textarea.focus();
	    form.textarea.fitHeight();
	}
    });
}

Element.prototype.wikiHelperSetup = function() {
    var form = this;
    var textarea = this.down('textarea');
    var ul = form.down('ul');
    form.reset(); // avoid ignoring confrict by browser form value restore

    textarea.fixTextarea();

    var attachUl = document.createElement('ul');
    attachUl.addClassName('attaches');
    //attachUl.style.position = 'relative';
    attachUl.hide();
    form.appendChild(attachUl);

    var isTypeText = form.match('.type_text');

    var helpers = {};

    if(!isTypeText) {
	helpers['Quote'] = {
	    'label': 'Quote',
	    'description': l('Quotationize or Preformation the selection.'),
	    'click': function() {
		replaceSelectedFormInputValue(textarea, function(str) {
		    var lines = str.split("\n");
		    var isQuoted = true;
		    var isPred = true;
		    for(var i = 0; i < lines.length; i++) {
			var c = lines[i].charAt(0);
			if(c != " ") isPred = false;
			if(c != ">") isQuoted = false;
		    }
		    if(isQuoted)
			return str.replace(/^>/, ' ').replace(/\n>/g,"\n ");
		    if(isPred)
			return str.replace(/^ /, '').replace(/\n /g,"\n");
		    return '>' + str.replace(/\n/g,"\n>");
		});
	    }
	};
    }

    helpers['Replace'] = {
	'label': 'Replace',
	'description': l('Replace the word in the selection'),
	'click': function() {
	    var regex = window.prompt(l('Input regex for matching'), '');
	    if(regex == null)
		return;
	    var replacement = window.prompt(l('Input replacement (\'$1\' means backreference)'), '');
	    if(replacement == null)
		return;
	    var pattarn = new RegExp(regex,'gm');
	    var isSelect = false;
	    replaceSelectedFormInputValue(textarea, function(str) {
		if(str == '')
		    return str;
		isSelect = true;
		return str.replace(pattarn, replacement);
	    });
	    if(!isSelect)
		textarea.value = textarea.value.replace(pattarn, replacement);
	}
    };

    if(!isTypeText) {
	helpers['Include'] = {
	    'label': 'Include',
	    'description': l('Embed the attachment file'),
	    'click': function(li) {
		if(attachUl.visible()) {
		    attachUl.hide();
		    return;
		}
		
		var isPartial = form.match('.partial');
		var pageElement = form.up('[data-pagename]');
		wikiPagename = form.down('input[name="pagename"]').value;

		var url = '?' + urlPathEncode(wikiPagename) + '&' + 
		    $H({'option': 'attach', 'action': 'list'}).toQueryString();
		var ajax = new Ajax.Request(url, {
		    method: 'get',
		    onSuccess: function(request) {
			while(attachUl.hasChildNodes())
			    attachUl.removeChild(attachUl.firstChild);
			var response = wikiEditResponseGet(request);
			if(response['pages'].length <= 0) {
			    messagesAdd('notice', l('No file type sub page.'));
			    return;
			}
			for(var i = 0; i < response['pages'].length; i++) {
			    var li = document.createElement('li');
			    var attachButton = document.createElement('button');
			    var attachPagename = response['pages'][i]['relativename'];
			    attachButton.setAttribute('type', 'button');
			    attachButton.appendChild(document.createTextNode(attachPagename.replace(/^.\//, '')));
			    (function(attachPagename) {
				attachButton.observe('click', function(event) {
				    Event.element(event).addClassName('clicked');
				    replaceSelectedFormInputValue(textarea, function(str) {
					editingFormIsChange = true;
					return str + '&include([[' + attachPagename + ']]);';
				    });
				});
			    })(attachPagename);
			    li.appendChild(attachButton);
			    attachUl.appendChild(li);
			}
			if(isPartial) {
			    //attachUl.style.bottom = ul.getHeight() + 'px';
			    //attachUl.style.right = attachUl.getWidth() + 'px';
			}
			attachUl.show();
		    }
		});
	    }
	};
    }

    for(var key in helpers) {
	var helper = helpers[key];
	var li = document.createElement('li');
	li.addClassName('helper');
	var button = document.createElement('button');
	button.innerHTML = l(helper['label']);
	button.setAttribute('type', 'button');
	button.addClassName('helper');
	if(helper['description'])
	    button.setAttribute('title', helper['description']);
	li.appendChild(button);
	(function(helper, li) {
	    button.observe('click', function(event) {
		var before = textarea.value;
		helper['click'](li);
		if(before != textarea.value)
		    editingFormIsChange = true;
	    });
	})(helper, li);
	ul.appendChild(li);
    }
}

Element.prototype.wikiHelperCompletionSetup = function() {
    var completionEnable = configGet('completionEnable') == 'true';

    var textarea = this;
    var body = $$('body')[0];
    var url = '?option=helper';
    var ajax = new Ajax.Request(url, {
	method: 'get',
	onSuccess: function(request) {
	    wikiHelperInfo = request.responseText.evalJSON();
	}
    });
    var targetPagename = null;
    var pagenameGroups = ['starts', 'includes'];
    var completionDone = false;

    textarea.setAttribute('autocomplete', 'off');

    if(!wikiHelperCompletionWindow) {
	wikiHelperCompletionWindow = new Element('section');
	wikiHelperCompletionWindow.addClassName('completion_window');
	wikiHelperCompletionWindowClose();

	wikiHelperCompletionWindow.list = $(document.createElement('ul'));
	wikiHelperCompletionWindow.appendChild(wikiHelperCompletionWindow.list);

	body.appendChild(wikiHelperCompletionWindow);
    }

    var candidateNum = 0;
    var updateCompletionWindow = function() {
	if(!wikiHelperInfo)
	    return;
	var position = textarea.getCursorPosition();
	var nearString = textarea.value.slice(0, position);
	var afterChar = textarea.value.charAt(position);
	var nearStrings = {'linehead': '', 'inline': '', 'function': ''};

	if(!targetPagename) {
	    targetPagename = mainPagename;
	    var pageElement = textarea.up('[data-pagename]');
	    if(pageElement)
		targetPagename = pageElement.getAttribute('data-pagename');
	}

	if((position = nearString.lastIndexOf("\n")) != -1)
	    nearString = nearString.substring(position + 1);

	nearString = nearString.replace(/&[^a-zA-Z0-9]/g, '  ');
	nearString = nearString.replace(/'''([^']*)'''/g, '   $1   ');
	nearString = nearString.replace(/''([^']*)''/g, '  $1  ');
	nearString = nearString.replace(/""([^"]*)""/g, '  $1  ');
	nearString = nearString.replace(/%%([^%]*)%%/g, '  $1  ');
	nearString = nearString.replace(/\[\[([^\]]*)\]\]/g, '  $1  ');

	nearStrings['linehead'] = nearString;
	if((position = nearString.lastIndexOf("}")) != -1)
	    nearString = nearString.substring(position + 1);
	if((position = nearString.lastIndexOf(";")) != -1)
	    nearString = nearString.substring(position + 1);

	if((position = nearString.lastIndexOf("&")) != -1)
	    nearStrings['function'] = nearString.substring(position);
	if(nearString.match(/(['%\["]+[^'%\["]*)$/))
	    nearStrings['inline'] = RegExp.$1;

	var isLineHead = afterChar == "\n" || afterChar == "";

	var pagenamePosition = nearString.lastIndexOf('[[');
	var isPagename = false;
	var pagenameString = '';
	if(pagenamePosition != -1) {
	    pagenameString = nearString.substring(pagenamePosition).substring(2);
	    if(pagenameString.match(/^.*(:|>|>>|\|)(.*)$/))
		pagenameString = RegExp.$2;
	    isPagename = pagenameString.lastIndexOf(']]') == -1;
	}
	    
	wikiHelperCompletionWindow.list.clearChildren();
	wikiHelperCompletionWindow.style.width = 'auto';
	var index = 0;
	var selectedLi = null;

	if(isPagename) {
	    var isRelative = pagenameString.startsWith('./') || pagenameString.startsWith('../');
	    var inputPagename = pagePathToPagename(pagenameString, targetPagename);
	    var inputPagenameLower = inputPagename.toLowerCase();
	    var inputDirnameLower = inputPagenameLower.replace(/[^\/]*$/, '');
	    var inputBasenameLower = inputPagenameLower.replace(/^.*\//, '');
	    if((pagenameString.endsWith('/') || pagenameString.endsWith('/..')) && inputBasenameLower != '') {
		inputDirnameLower += inputBasenameLower + '/';
		inputBasenameLower = '';
	    }

	    var candidatePagenameGroups = {};
	    pagenameGroups.each(function(group) { candidatePagenameGroups[group] = []; });

	    for(var i = 0; i < wikiHelperInfo['pagenames'].length; i++) {
		var candidatePagename = wikiHelperInfo['pagenames'][i];
		var candidatePagenameLower = candidatePagename.toLowerCase();
		if(!candidatePagenameLower.startsWith(inputDirnameLower))
		    continue;
		var candidateBasenameLower = candidatePagenameLower.substring(inputDirnameLower.length);
		if(inputBasenameLower == '' ||
		   candidateBasenameLower.indexOf(inputBasenameLower) != -1) {
		    var candidatePathname = candidatePagename;
		    if(isRelative)
			candidatePathname = pageRelativePath(targetPagename, candidatePagename);
		    (candidateBasenameLower.startsWith(inputBasenameLower) ?
		     candidatePagenameGroups['starts'] : candidatePagenameGroups['includes'])
			.push({'pagename': candidatePagename, 'pathname': candidatePathname});
		}
	    }

	    pagenameGroups.each(function(group) {
		candidatePagenameGroups[group].each(function(candidate) {
		    if(index > 200)
			return;
		    var candidatePathname = candidate['pathname'];
		    (function(candidatePathname) {
			li = wikiHelperCompletionAppendCandidateLi(candidatePathname, candidate, index++, function() {
			    var position = textarea.getCursorPosition();
			    var afterString = textarea.value.substring(position);
			    if((position = afterString.indexOf("\n")) != -1)
				afterString = afterString.substring(0, position);
			    if((position = afterString.indexOf(",")) != -1)
				afterString = afterString.substring(0, position);
			    if((position = afterString.indexOf("[[")) != -1)
				afterString = afterString.substring(0, position);
			    var isClose = false;
			    if((position = afterString.indexOf("]]")) != -1) {
				afterString = afterString.substring(0, position);
				isClose = true;
			    } else {
				afterString = '';
			    }
			    completionDone = true;
			    replaceSelectedFormInputValue(textarea, function(str) {
				return candidatePathname + (isClose ? '' : ']]');
			    }, -pagenameString.length, afterString.length);
			});
		    })(candidatePathname);
		});
	    });
	}

	var dateCompletion = false;
	if(nearString.match(/((\d\d\d\d)([-\/年])(\d+)[-\/月]?(\d*?))$/)) {
	    var inputDate = RegExp.$1;
	    var year = parseInt(RegExp.$2);
	    var sep = RegExp.$3;
	    var month = parseInt(RegExp.$4);
	    var day = RegExp.$5;
	    dateCompletion = 1900 <= year && year <= 2100 && 1 <= month && month <= 12;
	} else if(nearString.match(/((\d+)([-\/月])(\d+))$/)) {
	    var now = new Date();
	    var inputDate = RegExp.$1;
	    var year = now.getFullYear();
	    var sep = RegExp.$3;
	    var month = parseInt(RegExp.$2);
	    var day = RegExp.$4;
	    if(sep == '月')
		sep = '年';
	    dateCompletion = 1 <= month && month <= 12;
	} else if(nearString.match(/\b(tod(ay?)?|yest(e(r(d(ay?)?)?)?)?|tom(o(r(r(ow?)?)?)?)?)$/i)) {
	    var d = new Date();
	    switch(RegExp.$1.substring(0, 3)) {
	    case 'yes': d.setDate(d.getDate() - 1); break;
	    case 'tom': d.setDate(d.getDate() + 1); break;
	    }
	    var inputDate = RegExp.$1;
	    var year = d.getFullYear();
	    var sep = '-';
	    var month = d.getMonth() + 1;
	    var day = d.getDate();
	    month = (month < 10 ? '0' : '') + month;
	    day = (day < 10 ? '0' : '') + day;
	    dateCompletion = true;
	}
	if(dateCompletion) {
	    d = new Date();
	    var todayString = d.toDateString();
	    d.setDate(d.getDate() - 1);
	    var yesterdayString = d.toDateString();
	    d.setDate(d.getDate() + 2);
	    var tomorrowString = d.toDateString();
	    for(var d = 1; d <= 31; d++) {
		var date = new Date(year, month - 1, d);
		if(date.getMonth() != month - 1)
		    break;
		var inputString, dateString;
		if(sep == '年') {
		    inputString = year + sep + month + '月' + day;
		    dateString = year + sep +  month + '月' + d + '日';
		} else {
		    var monthString = ((typeof month != 'string' && month < 10) ? '0' : '') + month;
		    inputString = year + sep + monthString + sep + day;
		    dateString = year + sep + monthString + sep + (d < 10 ? '0' : '') + d;
		}
		if(dateString.startsWith(inputString) || day == d) {
		    (function(dateString) {
			var dayOfWeek = l(DAYOFWEEKS[date.getDay()]);
			dateString = dateString + '(' + dayOfWeek + ')';
			var cString = date.toDateString();
			var dateDescription = l('Date');
			if(cString == todayString)
			    dateDescription = l('Today');
			else if(cString == yesterdayString)
			    dateDescription = l('Yesterday');
			else if(cString == tomorrowString)
			    dateDescription = l('Tomorrow');
			
			li = wikiHelperCompletionAppendCandidateLi(dateString, {'date': dateDescription},
								   index++, function() {
			    completionDone = true;
			    replaceSelectedFormInputValue(textarea, function(str) {
				return dateString;
			    }, -inputDate.length, 0);
			});
		    })(dateString);
		}
	    }
	}

	for(start in wikiHelperInfo['completion']['candidates'])  {
	    var candidate = wikiHelperInfo['completion']['candidates'][start];
	    nearString = nearStrings[candidate['type']];

	    if(candidate['type'] == 'linehead' && !isLineHead)
		continue;

	    if(candidate['type'] == 'function') {
		if(nearString.length <= 0)
		    continue;
		var re = new RegExp('^' + start + '\\b');
		if(nearString.match(re)) {
		    for(var i = 0; i < candidate['examples'].length; i++) {
			var example = candidate['examples'][i];
			if(nearString == example)
			    continue;
			(function(example, nearString) {
			    li = wikiHelperCompletionAppendCandidateLi(example, candidate, index++, function() {
				var position = textarea.getCursorPosition();
				var afterString = textarea.value.substring(position);
				if((position = afterString.indexOf("\n")) != -1)
				    afterString = afterString.substring(0, position);
				if((position = afterString.indexOf(";")) != -1)
				    afterString = afterString.substring(0, position + 1);
				if((position = afterString.indexOf("}")) != -1)
				    afterString = afterString.substring(0, position + 1);
				replaceSelectedFormInputValue(textarea, function(str) {
				    return example;
				}, -nearString.length, afterString.length);
			    });
			})(example, nearString);
		    }
		    continue;
		}
		if(!(start.startsWith(nearString) && start != nearString))
		    continue;
		(function(start, nearString) {
		    li = wikiHelperCompletionAppendCandidateLi(start, candidate, index++, function() {
			replaceSelectedFormInputValue(textarea, function(str) {
			    return str + start.substring(nearString.length);
			});
		    });
		})(start, nearString);
	    } else {
		if(wikiHelperCompletionIsForce) {
		    if(nearString.length <= 0 && candidate['type'] != 'linehead' && 
		       nearStrings['linehead'] == '' && isLineHead)
			continue;
		} else {
		    if(nearString.length <= 0)
			continue;
		}
		if(!start.startsWith(nearString))
		    continue;
		for(var i = 0; i < candidate['examples'].length; i++) {
		    var example = candidate['examples'][i];
		    if(nearString == example)
			continue;
		    (function(example, nearString) {
			li = wikiHelperCompletionAppendCandidateLi(example, candidate, index++, function() {
			    replaceSelectedFormInputValue(textarea, function(str) {
				return str + example.substring(nearString.length);
			    });
			});
		    })(example, nearString);
		}
	    }
	}

	selectedLi = wikiHelperCompletionWindow.list.down('li.selected');
	candidateNum = index;
	if(candidateNum > 0) {
	    if(index <= wikiHelperCompletionSelectIndex) {
		wikiHelperCompletionSelectIndex = index - 1;
		li.addClassName('selected');
		selectedLi = li;
	    }

	    var caretPosition = getCaretPosition(textarea);
	    var textareaOffset = textarea.cumulativeOffset();
	    var scrollOffset = body.cumulativeScrollOffset();
	    caretPosition.top += textareaOffset.top + scrollOffset.top;
	    caretPosition.left += textareaOffset.left + scrollOffset.left;

	    wikiHelperCompletionWindow.style.top = (caretPosition.top + 2) + 'px';
	    wikiHelperCompletionWindow.style.left = (caretPosition.left + 2) + 'px';

	    wikiHelperCompletionWindow.style.width = (wikiHelperCompletionWindow.getWidth() + 30) + 'px';

	    if(selectedLi) {
		var height = wikiHelperCompletionWindow.getHeight() - selectedLi.getHeight();
		if(wikiHelperCompletionWindow.scrollTop + height < selectedLi.offsetTop)
		    wikiHelperCompletionWindow.scrollTop = selectedLi.offsetTop - height;
		if(wikiHelperCompletionWindow.scrollTop > selectedLi.offsetTop)
		    wikiHelperCompletionWindow.scrollTop = selectedLi.offsetTop;
	    } else {
		wikiHelperCompletionWindow.scrollTop = 0;
	    }

	    wikiHelperCompletionWindow.show();
	} else {
	    wikiHelperCompletionWindowClose();
	}    
    };

    var completionWindowKeyFlag = false;

    var updateCompletionSelect = function(di) {
	wikiHelperCompletionSelectIndex += di;
	if(wikiHelperCompletionSelectIndex < 0)
	    wikiHelperCompletionSelectIndex = candidateNum - 1;
	if(wikiHelperCompletionSelectIndex >= candidateNum)
	    wikiHelperCompletionSelectIndex = 0;
	updateCompletionWindow();
    };

    var lastTextareaValue = textarea.value;

    textarea.observe('keydown', function(event) {
	var charCode = event.keyCode ? event.keyCode : event.charCode;
	var keyString = String.fromCharCode(charCode);
	if(event.altKey && event.shiftKey)
	    keyString = 'M-S-' + keyString;
	else if(event.altKey)
	    keyString = 'M-' + keyString;
	if(event.ctrlKey)
	    keyString = 'C-' + keyString;
	//console.log(keyString);
	//console.log(charCode);

	if((event.altKey && charCode == 191) ||
	   (event.ctrlKey && (charCode == 190 || charCode == 188)) ||
	   keyString == 'C- ') {
	    wikiHelperCompletionIsForce = true;
	    wikiHelperCompletionEnableTemporary = true;
	    updateCompletionWindow();
	}

	if(wikiHelperCompletionWindow.visible()) {

	    if((charCode == 38 || keyString == 'C-P' /*|| (charCode == 9 && event.shiftKey)*/)) {
		if(wikiHelperCompletionSelectIndex >= 0) {
		    updateCompletionSelect(-1);
		    event.stop();
		    return false;
		} else {
		    wikiHelperCompletionWindowClose();
		}
	    }
	    if(charCode == 40 || keyString == 'C-N' /*|| (charCode == 9 && !event.shiftKey)*/) {
		updateCompletionSelect(1);
		event.stop();
		return false;
	    }
	    if((charCode == 13 ||
		keyString == 'C-J' || keyString == 'C-M') &&
	       wikiHelperCompletionSelectIndex >= 0) {
		wikiHelperCompletionWindow.list.down('li.selected').insertCompletion(null);
		event.stop();
		return false;
	    }
	    if(charCode == 27 || keyString == 'C-G') {
		wikiHelperCompletionWindowClose();
		event.stop();
		return false;
	    }
	}
	return true;
    });

    textarea.observe('keyup', function(event) {
	/*
	 * オートインデントが書き換えた直後は、その記号に窓を開かず、開いていた窓も閉じる
	 * (古い候補が残ると、続く ↓ が行の移動ではなく候補の選択に取られる。autoIndentApply())
	 */
	if(textarea.autoIndentInserted) {
	    textarea.autoIndentInserted = false;
	    lastTextareaValue = textarea.value;
	    wikiHelperCompletionWindowClose();
	    return;
	}
	if(completionEnable || wikiHelperCompletionEnableTemporary) {
	    if(!completionDone && lastTextareaValue != textarea.value) {
		updateCompletionWindow();
		lastTextareaValue = textarea.value;
	    }
	    completionDone = false;
	}
    });

    textarea.observe('click', function(event) {
	wikiHelperCompletionWindowClose();
    });

}

function wikiHelperCompletionAppendCandidateLi(insert, candidate, index, completionFunction) {
    var li = new Element('li');
    if(insert.charAt(0) == ' ')
	li.innerHTML += '&nbsp;';
    li.appendChild(document.createTextNode(insert));
    li.appendChild(document.createTextNode(' -- '));
    li.insertCompletion = function() {
	wikiHelperCompletionWindowClose();
	completionFunction();
	wikiHelperCompletionEnableTemporary = false;
    };
    li.observe('click', function(event) { li.insertCompletion(); });

    if(candidate['description']) {
	if(candidate['manual_path'] != '') {
	    var url = wikiHelperInfo['manual_url_base'] + candidate['manual_path'];
	    var link = new Element('a', {'href': url});
	    link.observe('click', function(event) {
		event.stop();
		window.open(url);
		return false;
	    });
	    link.appendChild(document.createTextNode(candidate['description']));
	    li.appendChild(link);
	} else {
	    li.appendChild(document.createTextNode(candidate['description']));
	}
    } else if(candidate['display']) {
	li.innerHTML += candidate['display'];
    } else if(candidate['date']) {
	li.appendChild(document.createTextNode(candidate['date']));
    } else if(candidate['pagename']) {
	var url = '?' + urlPathEncode(candidate['pagename']);
	var link = new Element('a', {'href': url});
	link.observe('click', function(event) {
	    event.stop();
	    window.open(url);
	    return false;
	});
	link.appendChild(document.createTextNode(l('Page name')));
	li.appendChild(link);
    }

    if(index == wikiHelperCompletionSelectIndex)
	li.addClassName('selected');

    wikiHelperCompletionWindow.list.appendChild(li);

    return li;
}

function wikiHelperCompletionWindowClose() {
    wikiHelperCompletionWindow.scrollTop = 0;
    wikiHelperCompletionWindow.hide();
    wikiHelperCompletionSelectIndex = -1;
    //document.body.style.overflow = '';
    wikiHelperCompletionIsForce = false;
    wikiHelperCompletionEnableTemporary = false;
}

/*
 * Esc で部分編集の欄を閉じる。書きかけ (欄を開いたときの本文 originalValue と今の本文が違う)
 * があるときは、1 回目では閉じずに案内を出し、続けてもう一度押したら捨てて閉じる。1 回目の
 * あとの Tab は欄の外へ移る (autoIndentKeydown())。確認の窓は出さない (Esc → Tab と打つ途中で
 * 割り込み、Tab と Enter が窓のボタンに当たるため)。書きかけを守る直しなので、個人設定と
 * 関係なく効く。originalValue の無い欄 (一覧・タグの編集、参照ページの差し込み) は今までどおり。
 */
function wikiEditEscape(event) {
    if(event.keyCode != 27 || event.isComposing)
	return;
    var textarea = editingForm ? editingForm.textarea : null;
    if(textarea && textarea.originalValue !== undefined && textarea.value !== textarea.originalValue &&
       !editingForm.escapeArmed) {
	editingForm.escapeArmed = true;
	messagesAdd('info', l('Press Tab to leave the edit box, or Esc again to discard the changes and close it.'));
	return;
    }
    wikiEditReset();
}

function wikiEditReset() {
    if(editingForm != null) {
	var save = null;
	var parent = null;

	if(editingForm.parentNode)
	    save = editingForm.parentNode.getAttribute('data-save');

	if(editingForm.showElement)
	    editingForm.showElement.show();
	if(editingForm.coveredElements)
	    editingForm.coveredElements.each(function(element) { element.show(); });
	if(editingForm.removeElement)
	    editingForm.removeElement.remove();

	if(save) {
	    parent = editingForm.parentNode;
	    editingForm.remove();
	    parent.removeAttribute('data-save');
	    parent.innerHTML = save;
	} else {
	    editingForm.remove();
	}
	
	editingFormIsChange = false;
	editingForm = null;

	if(wikiHelperCompletionWindow) {
	    wikiHelperCompletionWindowClose();
	}
    }
}

function wikiEditCreateTextarea() {
    var textarea = document.createElement('textarea');
    textarea.isManualResize = false;
    textarea.setAttribute('name', 'value');
    textarea.fitHeight = function() {
	var originalHeight = textarea.getHeight();
	if(textarea.div) {
	    textarea.div.style.height = textarea.scrollHeight + 'px';
	} else {
	    textarea.div = $(document.createElement('div'));
	    textarea.parentNode.insertBefore(textarea.div, textarea);
	    textarea.div.hide();
	}

	var lines = textarea.value.split("\n");
	if(lines.length <= 1 && lines[0] != '') {
	    var length = encodeURIComponent(lines[0]).
		replace(/%[0-7]./g,"x").replace(/%..%..%../g,"xx").replace(/%../g,"x").length;
	    var width = Math.min(Math.max(length, 5), 80) * 8.5;
	    var textareaWidth = textarea.getWidth();
	    var article = textarea.up('article');
	    if(article)
		width = Math.min(width, article.getWidth() * 0.8);
	    if(width > textareaWidth)
		textarea.style.width = width + 'px';
	}

	textarea.style.height = '1ex';
	textarea.div.show();
	var height = textarea.scrollHeight;
	textarea.style.overflow = 'hidden';
	if(viewport) {
	    var viewHeight = viewport.height * 0.6;
	    if(viewHeight < height) {
		height = viewHeight;
		textarea.style.overflow = 'auto';
	    }
	}
	if(textarea.isManualResize)
	    textarea.oldHeight = textarea.style.height = Math.max(height, originalHeight) + 'px';
	else
	    textarea.oldHeight = textarea.style.height = height + 'px';
	textarea.div.hide();

    };
    textarea.observe('keyup', textarea.fitHeight.bind(textarea));
    textarea.observe('paste', function(event) {
	setTimeout(textarea.fitHeight.bind(textarea), 10);
    });
    textarea.observe('click', textarea.fitHeight.bind(textarea));
    textarea.fixTextarea();

    var manualResize = function(event) {
	if(textarea.oldWidth  == null || textarea.oldHeight == null){
	    textarea.oldWidth  = textarea.style.width;
	    textarea.oldHeight = textarea.style.height;
	} else if(textarea.style.width != textarea.oldWidth || textarea.style.height != textarea.oldHeight){
            textarea.oldWidth  = textarea.style.width;
            textarea.oldHeight = textarea.style.height;
	    textarea.isManualResize = true;
	}
    };
    textarea.observe('mouseup', manualResize);
    textarea.observe('mousemove', manualResize);

    return textarea;
}

function wikiEditCreateTextForm(hiddens, onsubmit, isSimple, oncontinue) {
    var form = createForm(hiddens);
    form.addClassName('text_edit');
    form.setAttribute('method', 'POST');
    form.setAttribute('action', '?');

    var textarea = wikiEditCreateTextarea();
    textarea.wikiHelperCompletionSetup();
    textarea.autoIndentSetup();
    form.appendChild(textarea);
    textarea.revertWarningSetup();

    var ul = document.createElement('ul');

    var li = document.createElement('li');
    ul.appendChild(li);
    var save = document.createElement('button');
    save.innerHTML = l('Save');
    save.setAttribute('type', 'button');
    save.setAttribute('accesskey', 's');
    li.appendChild(save);
    save.observe('click', function(event) {editingFormIsChange = false; return onsubmit(event);});

    /*
     * 「保存して編集続行」。ページ全体の編集画面 (text_edit の save_and_edit)
     * と同じ働きで、こちらは保存したあとページを読み直し、同じ箇所を
     * 開き直す。呼び出し側が oncontinue を渡したときだけ出す
     * (参照ページの差し込みフォームには開き直す先が無いので出さない)。
     */
    if(oncontinue) {
	li = document.createElement('li');
	ul.appendChild(li);
	var saveAndEdit = document.createElement('button');
	saveAndEdit.innerHTML = l('Save and edit');
	saveAndEdit.setAttribute('type', 'button');
	saveAndEdit.setAttribute('accesskey', 'c');
	li.appendChild(saveAndEdit);
	saveAndEdit.observe('click', function(event) {
	    editingFormIsChange = false;
	    return oncontinue(event);
	});
    }

    form.appendChild(ul);

    form.textarea = textarea;

    if(!isSimple)
	form.wikiHelperSetup();

    var button = new Element('button', {'type': 'button', 'class': 'close'}).update('&times;');
    button.observe('click', function(event) {wikiEditReset(); event.stop();});
    form.appendChild(button);

    return form;
}

function wikiEditResponseGet(request) {
    var response;
    try {
	response = request.responseText.evalJSON();
    } catch(e) {
	messagesAdd('error', l('Server side error.'));
	return false;
    }
    if(response.status == 'permission') {
	messagesAdd('error', l('You have no permission to edit this page.'));
    } else if(response.status == 'lock') {
	messagesAdd('error', l('This page was locked.'));
    } else if(response.status == 'ignorelock') {
	messagesAdd('notice', l('This page was locked.'));
    } else if(response.status != 'ok') {
	if(response.status == 'exists')
	    messagesAdd('error', l('Specified page does not exist.'));
	else if(response.status == 'ticket')
	    messagesAdd('error', l('This page has been changed. Please reload.'));
	else if(response.status == 'type')
	    messagesAdd('error', l('This page is not editable.'));
	else
	    messagesAdd('error', l('Unkown status code: ') + response.status);
	return false;
    }
    return response;
}

function wikiHelperSetup() {
    $$('form.text_edit').each(function(form) {
	var textarea = form.down('textarea');
	textarea.revertWarningSetup();
	if(form.match('.type_wiki'))
	    textarea.wikiHelperCompletionSetup();
	textarea.autoIndentSetup();
	if(viewport) {
	    textarea.style.height = viewport.height * 0.7 + 'px';
	}
	form.wikiHelperSetup();

	var input = form.down('input[name="save_and_edit"]');
	input.observe('click', function(event) {
	    if(mainPagename) {
		textarea.saveCursorStatus();
		cookieSet('cursorpage', encodeURIComponent(mainPagename));
	    }
	});
	if(mainPagename) {
	    var cursorPage = decodeURIComponent(cookieGet('cursorpage'));
	    if(mainPagename == cursorPage)
		textarea.loadCursorStatus();
	    cookieSet('cursorpage', '');
	}
    });
}

function formsHelperSetup() {
    $$('input.redundant').each(function(inputElement) {
	inputElement.hide();
	var form = inputElement.up('form');
	form.getElementsBySelector('select').each(function(selectElement) {
	    selectElement.observe('change', function(event) { scrollSet(); form.submit(); });
	});
    });

    if(!isMobileDevice) {
	var offset = document.body.cumulativeScrollOffset();
	var inputs = $$('input.listadd_text');
	for(var i = 0; i < inputs.length; i++) {
	    var top = inputs[i].cumulativeOffset().top;
	    if(offset.top <= top && top <= offset.top + viewport.height) {
		inputs[i].focus();
		break;
	    }
	}
    }

    /*
    $$('input[type="text"], textarea').each(function(inputElement) {
	inputElement.setEmacsKeybinds();
    });
    */
}

function tagEditSetup() {
    var uls = $$('dl.page_tags dd ul.tags');
    if(uls.length <= 0)
	return;
    var ul = uls[0];
    var dd = ul.parentNode;
    var dl = dd.parentNode;
    var editLi = ul.down('li.edit_tag');
    if(!editLi)
	return;
    var tagEditHandler = function() {
	if(editingFormIsChange) {
	    messagesAdd('error', l('You are editing other part of this page.'));
	    return;
	}

	wikiEditReset();
	var width = ul.getWidth();
	ul.hide();
	var hiddens = {
	    'option': 'tag',
	    'action': 'write',
	    'page': mainPagename,
	    'pagename': mainPagename,
	    'redirect' : location.href
	};
	var tags = ul.getAttribute('data-tags');
	var form = createForm(hiddens);
	form.addClassName('tag_edit');
	var textInput = new Element('input', {'type': 'text', 'name': 'tag_string', 'value': tags});
	textInput.style.width = Math.max(width, 100) + 'px';
	form.appendChild(textInput);
	form.setAttribute('method', 'POST');
	form.setAttribute('action', '?' + urlPathEncode(mainPagename));
	dd.appendChild(form);
	textInput.observe('change', function(event) { editingFormIsChange = true; });
	textInput.focus();

	form.appendChild(new Element('input', {'type': 'submit', 'value': l('Change')}));

	var cancelButton = new Element('button', {'type': 'button', 'class': 'close'}).update('&times;');
	form.appendChild(cancelButton);
	cancelButton.observe('click', function(event) { wikiEditReset(); event.stop(); });

	form.observe('submit', function(event) { editingFormIsChange = false; scrollSet(); });
	form.showElement = ul;
	editingForm = form;
    };
    editLi.observe('click', function(event) {
	event.stop();
	tagEditHandler();
    });
    dl.observeEditAction(tagEditHandler);
}

function urlCopySetup() {
    var links = $$('dl.page_info a.page_url');
    if(links.length <= 0)
	return;
    var link = links[0];
    var url = link.href;
    link.update(l('Show'));
    link.observe('click', function(event) {
	var textInput = new Element('input', {'type': 'text', 'class': 'page_url'});
	textInput.value = url;
	link.parentNode.appendChild(textInput);
	link.remove();
	textInput.select(0, textInput.value.length);
	event.stop();
    });
}


function revertWarningSetup() {
    var revertWarning = function(event) {
	if(editingFormIsChange)
	    return event.returnValue = l('You have unsaved changes.');
    };
    // Event.observe can't work in chrome
    if(window.addEventListener)
        return window.addEventListener('beforeunload', revertWarning, false);
    else if(window.attachEvent)
        return window.attachEvent('onbeforeunload', revertWarning);
    return false;
}

/*
 * このサイトへの POST の値を、送る直前に Base64 に包む。サイト設定の
 * 「フォームの送り方」(POST_ENCODING) を包む側にしたときだけで、そのときは
 * サーバーが <meta name="nextform-post-encoding" content="base64"> を出す。
 *
 * ConoHa WING などの共用サーバーの WAF (SiteGuard Lite など) は、本文の `'--` や
 * `<script>` を攻撃とみなし、PHP に届く前に要求を遮断する。wiki の本文には
 * コード例としてそういう文字列が普通に入る。Base64 には引用符も `-` も `<` も
 * 空白も現れないので、包めば当たらない。サーバーは印の post_encoding=base64 を
 * 見て戻す (util.inc の post_args_get())。
 *
 * formdata イベントは、送信ボタンで送るときにも form.submit() で送るときにも、
 * 送る内容を組み立てた直後に来る。部分編集や一覧の編集は form.submit() で
 * 送るので、submit イベントでは捕まえられない。イベントが無い古いブラウザでは
 * 何もせず、これまでどおり包まずに送る (サーバーはどちらも受け付ける)。
 *
 * GET (検索など) は URL に出るので包まない。ファイルはそのまま送る。
 * MAX_FILE_SIZE は PHP がファイルを受け取る途中で自分で読むので包まない。
 */
function postEncodingSetup() {
    var meta = document.querySelector('meta[name="nextform-post-encoding"]');
    if(!meta || meta.getAttribute('content') != 'base64')
	return;
    if(!window.TextEncoder || !window.URL || !document.addEventListener)
	return;
    document.addEventListener('formdata', function(event) {
	if(!postEncodingIsTarget(event.target))
	    return;
	var formData = event.formData;
	var entries = [];
	formData.forEach(function(value, name) {
	    entries.push([name, value]);
	});
	// 同じ名前が並ぶもの (files[] など) と並び順を保つため、全部消してから入れ直す
	for(var i = 0; i < entries.length; i++)
	    formData.delete(entries[i][0]);
	for(var i = 0; i < entries.length; i++) {
	    var name = entries[i][0];
	    var value = entries[i][1];
	    if(typeof value == 'string' && name != 'MAX_FILE_SIZE')
		value = postEncodingEncode(value);
	    formData.append(name, value);
	}
	formData.append('post_encoding', 'base64');
    }, true);
}

/*
 * 包む相手か。このサイトへの POST だけを包む (ページの中に、よそへ送る
 * フォームがあることもある)。form.method と form.action は、同じ名前の
 * 入力欄があるとその要素を返す (このサイトのフォームは action という名前の
 * hidden を持つ) ので、属性から読む。
 *
 * サイトの比べ方は csrf.inc に合わせてホスト部だけにする。同じホストの別の
 * 置き場所へ送るフォームは包まない。
 */
function postEncodingIsTarget(form) {
    var method = form.getAttribute('method');
    if(!method || method.toLowerCase() != 'post')
	return false;
    var url = new URL(form.getAttribute('action') || '', document.baseURI);
    var directory = function(pathname) {
	return pathname.replace(/[^\/]*$/, '');
    };
    return url.host == location.host &&
	directory(url.pathname) == directory(location.pathname);
}

/* UTF-8 のバイト列をそのまま Base64 にする。ブラウザが包まずに送るときと同じバイト列 */
function postEncodingEncode(value) {
    var bytes = new TextEncoder().encode(value);
    var binary = '';
    for(var i = 0; i < bytes.length; i += 0x8000)
	binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return window.btoa(binary);
}

Element.prototype.revertWarningSetup = function() {
    var textarea = this;
    var form = textarea.up('form');
    if(form.hasClassName('preview'))
	editingFormIsChange = true;
    form.observe('submit', function(event) { editingFormIsChange = false; });
    textarea.originalValue = textarea.value;
    var changeHandler = function(event) {
	editingFormIsChange = textarea.originalValue != textarea.value;
    };
    textarea.observe('change', changeHandler);
    textarea.observe('click', changeHandler);
}

function listAddSetup() {
    $$('form.listadd').each(function(form) {
	if(form.down('input[name="escape"]').value != 'true') {
	    var textInput = form.down('input[name="listadd_text"]');
	    textInput.wikiHelperCompletionSetup();
	}
	var modeHidden = form.down('input[name="mode"]');
	var isBellow = modeHidden.value == 'after';
	var formParent = form.up();
	var formLength = parseInt(formParent.getAttribute('data-twl'));
	var formPosition = parseInt(formParent.getAttribute('data-twp'));
	var targetSection;
	if(isBellow) {
	    for(var i = formParent.childNodes.length - 1; i >= 0; i--) {
		var node = formParent.childNodes[i];
		if(typeof node.tagName == 'undefined' &&
		   node.nodeValue.replace(/(^\s+)|(\s+$)/,'') == '')
		    continue;
		if(node != form)
		    return;
	    }
	    targetSection = formParent.next();
	    if(!targetSection || !targetSection.match('section.list'))
		return;
	    var targetPosition = parseInt(targetSection.getAttribute('data-twp'));
	    if(targetPosition != formPosition + formLength)
		return;
	    targetSection.select('ol').each(function(ol) {
		ol.setAttribute('reversed', 'reversed');
	    });
	} else {
	    if(formParent.firstChild != form)
		return;
	    targetSection = formParent.previous();
	    if(!targetSection || !targetSection.match('section.list'))
		return;
	    var targetLength = parseInt(targetSection.getAttribute('data-twl'));
	    var targetPosition = parseInt(targetSection.getAttribute('data-twp'));
	    if(targetLength + targetPosition != formPosition)
		return;
	}
	targetSection.initializers = [];
	targetSection.listAddSetup(isBellow, form);
    });
}

Element.prototype.listAddSetup = function(isBellow, form) {
    if(!form.hasClassName('nest'))
	return;
    var targetSection = this;
    if(!targetSection.down('li[data-twp][data-twl]'))
	return;
    var isOrdered = form.down('input[name="ordered"]').value == 'true';
    var input = form.down('input[name="listadd_text"]');
    var isComment = form.down('input[name="listadd_name"]');
    var defaultPlaceholder = input.getAttribute('placeholder');
    form.setAttribute('title', isComment ?
		      l('You can click a comment to reply.') : l('You can click a parent item.'));
    var title = isComment ?
	l('Click to reply') : l('Click to insert as a child');
    input.setAttribute('placeholder', defaultPlaceholder);

    var formLi = new Element('li');
    formLi.addClassName('listadd');
    form.remove();
    formLi.appendChild(form);

    var initialList;
    if(isBellow) {
	initialList = targetSection.select('> ul, > ol').first();
	initialList.insert({'top': formLi});
    } else {
	initialList = targetSection.select('> ul, > ol').last();
	initialList.appendChild(formLi);
    }
    var initialLi = new Element('li');
    initialList.insertBefore(initialLi, formLi);

    var cancelButton = new Element('button').update(l('Back'));
    initialLi.hide();
    initialLi.appendChild(cancelButton);
    
    targetSection.select('li[data-twp][data-twl]').each(function(li) {
	if(li.up('section.list') != targetSection)
	    return;
	li.setAttribute('title', title);
	li.observe('click', function(event) {
	    if(event.altKey || event.ctrlKey ||
	       targetSection.down('form.text_edit') || targetSection.down('.list_edit'))
		return;
	    var e = event.findElement('a');
	    if(typeof e != 'undefined' && e != document)
		return;
	    var e = event.findElement('form');
	    if(typeof e != 'undefined' && e != document)
		return;
	    event.stop();
	    input.setAttribute('placeholder',
			       isComment ? l('Reply content') :
			       l('Content of child item')
			      );
	    formLi.remove();
	    form.avoidEdit = true;
	    var childList = li.down('> ul, > ol')
	    if(childList) {
		if(isBellow)
		    childList.insert({'top': formLi});
		else
		    childList.appendChild(formLi);
	    } else
		li.appendChild(new Element(isOrdered ? 'ol' : 'ul')).appendChild(formLi);
	    initialLi.show();

	    if(!window.getSelection || window.getSelection().isCollapsed)
		input.focus();
	});
    });

    var initializeListAdd = function(event) {
	input.setAttribute('placeholder', defaultPlaceholder);
	formLi.remove();
	if(isBellow)
	    initialList.insert({'top': formLi});
	else
	    initialList.appendChild(formLi);
	initialLi.hide();
	form.avoidEdit = false;
    };
    targetSection.initializers.push(initializeListAdd);
    
    cancelButton.observe('click', function(event) {
	initializeListAdd();
	event.stop();
    });

    form.observe('submit', function(event) {
	if(initialLi.visible()) {
	    var li = formLi.parentNode.parentNode;
	    form.addHiddens(
		{'parent_twp': li.getAttribute('data-twp'),
		 'parent_twl': li.getAttribute('data-twl'),
		 'parent_text': li.getListTextWithoutChildren()});
	}
    });
}

Element.prototype.clearListItemSelection = function() {
    this.select('li').each(function(li) {
	li.removeClassName('selected');
	li.removeClassName('selected_top');
	li.removeClassName('selected_bottom');
    });
}

Element.prototype.getListTextWithoutChildren = function() {
    var text = '';
    for(var i = 0; i < this.childNodes.length; i++) {
	childNode = this.childNodes[i];
	if(typeof childNode.tagName == 'undefined')
	    text += childNode.nodeValue;
	else {
	    if(childNode.tagName == 'UL' || childNode.tagName == 'OL')
		break;
	    text += childNode.textValue();
	}
    }
    return text;
}

function templateInputSetup() {
    $$('input[type="text"].templateinput, textarea.templateinput').each(function(input) {
	console.log(input);
	if(!input.match('.escape')) {
	    input.wikiHelperCompletionSetup();
	}
    });
}

function optionalSetup() {
    $$('.optional').each(function(element) {
	element.optionalToggle('hide');
    });
}

Element.prototype.optionalToggle = function(mode) {
    var action;
    if(typeof this.optionalStatus == 'undefined')
	this.optionalStatus = 'show';
    if(mode == 'show' ||
       (mode == 'toggle' && this.optionalStatus == 'hide')) {
	action = function(e){e.show();};
	this.optionalStatus = 'show';
    } else {
	action = function(e){e.hide();};
	this.optionalStatus = 'hide';
    }
    var targetIndex = 1;
    if(this.tagName == 'LI') {
	for(var i = 0; i < this.childNodes.length; i++) {
	    if(typeof (this.childNodes[i].tagName) != 'undefined' &&
	       ['UL', 'OL'].indexOf(this.childNodes[i].tagName) != -1) {
		break;
	    }
	}
	targetIndex = i;
    }
    for(var i = targetIndex; i < this.childNodes.length; i++) {
	action(this.childNodes[i]);
    }
    
    if(!this.toggleButton) {
	var button = new Element('button', {'type': 'button', 'class': 'optional'});
	this.toggleButton = button;
	var e = this;
	if(this.tagName == 'LI') {
	    this.insertBefore(this.toggleButton, this.childNodes[targetIndex]);
	    //this.insertBefore(this.toggleButton, this.firstChild);
	    this.toggleButton.observe('click', function(event) { e.optionalToggle('toggle'); });
	    this.observe('click', function(event) {
		if(event.findElement('*') == e)
		    e.optionalToggle('toggle');
	    });
	}
	else {
	    this.firstChild.appendChild(this.toggleButton);
	    //this.firstChild.insertBefore(this.toggleButton, this.firstChild.firstChild);
	    this.firstChild.observe('click', function(event) { e.optionalToggle('toggle'); });
	}
    }
    if(this.optionalStatus == 'hide')
	this.toggleButton.update('+');
    else
	this.toggleButton.update('-');
}

Element.prototype.optionalRemove = function(mode) {
    this.optionalToggle('show');
    this.select('button.optional').each(function(li){ li.remove(); });
    this.stopObserving('click');
}


function calendarHelperSetup() {
    $$('table.calendar').each(function(calendar) {
	var dds = [];
	var span = calendar.down('span.day_detail');
	var tbody = calendar.down('tbody');
	calendar.select('td.exists').each(function(td) {
	    var dd = td.down('dd');
	    dds.push(dd);
	    var handlerOn = function(event) {
		if(span.getStyle('display') != 'none')
		    return;
		if(event.altKey || event.ctrlKey)
		    return;
		
		dds.each(function(hdd) {hdd.hide(); });
		var width = tbody.getWidth() * 0.75;
		if(!dd.down('h1.pages')) {
		    var h = dd.insertBefore(new Element('h1', {'class': 'pages'}), dd.firstChild);
		    /*
		     * 見出しは日付のページの名前。日付がリンクのとき (目次の表示) はその行き先へ
		     * のリンクにする。&calendar(show=title) でページのある日は日付がリンクでない
		     * (同じ日に複数のページがある) ので、文字だけにする。ページへは中身のタイトルから。
		     * 名前は文字として足す (update() は HTML として読むので使わない)。
		     */
		    var dayLink = td.down('dl > dt > a');
		    var label = h;
		    if(dayLink)
			label = h.appendChild(new Element('a', {'href': dayLink.getAttribute('href')}));
		    label.appendChild(document.createTextNode(td.getAttribute('data-ref-pagename')));
		    var link = h.appendChild(new Element('button', {'class': 'button close'}).update('&times;'));
		}
		dd.addClassName('popup');
		dd.style.display = 'block';
		dd.style.position = 'absolute';
		dd.style.marginLeft = '-' + (width / 2 + 16) + 'px';
		dd.style.marginTop = '12px';
		dd.style.left = '50%';
		dd.style.width = width + 'px';
		dd.style.padding = '16px';
		dd.style.backgroundColor = td.getStyle('background-color');
		dd.style.border = 'solid 1px';
		if(dd.style.backgroundColor == 'transparent' || dd.style.backgroundColor == 'rgba(0, 0, 0, 0)')
		    dd.style.backgroundColor = td.up('body').getStyle('background-color');
	    };
	    var handlerOff = function(event) {
		if(span.getStyle('display') != 'none')
		    return;
		if(event.altKey || event.ctrlKey)
		    return;
		dd.hide();
	    };
	    var handlerToggle = function(event) {
		if(dd.getStyle('display') == 'none')
		    return handlerOn(event);
		else
		    return handlerOff(event);
	    }
	    
	    if(typeof this.ontouchstart == 'undefined') {
		var motionHandler = function (f)  {
		    return function(mevent) {
			if(mevent.findElement('td') != document)
			    f(mevent);
		    };
		};
		td.observe('mouseover', motionHandler(handlerOn));
		td.observe('mouseout', motionHandler(handlerOff));
	    }
	    td.observe('click', handlerToggle);
	    /*
	     * 日付がリンクでないマス (show=title でページのある日)。中身が隠れているとき
	     * (小さい画面とサイド) は、リンクの無い日付がキーボードからの入口になるので、
	     * Tab で止まり (tabindex)、Enter か Space で中身を開け閉めできるようにする。
	     * 広い画面では中身のリンクに直に届くので、押しても何も起きない止まり場所は作らない。
	     * 画面の幅は変わるので、変わるたびに付け直す。
	     */
	    var day = td.down('dl > dt.day');
	    if(day && !day.down('a')) {
		var updateTabStop = function() {
		    if(span.getStyle('display') == 'none')
			day.setAttribute('tabindex', '0');
		    else
			day.removeAttribute('tabindex');
		};
		updateTabStop();
		Event.observe(window, 'resize', updateTabStop);
		day.observe('keydown', function(event) {
		    if(event.keyCode != Event.KEY_RETURN && event.keyCode != 32)
			return;
		    if(span.getStyle('display') != 'none')
			return;
		    event.stop();
		    handlerToggle(event);
		});
	    }
	});
    });
}

function tableSortSetup() {
    $$('table').each(function(tableElement) {
	if(!tableElement.match('.nosort'))
	    tableElement.tableSortSetup();
    });
}

Element.prototype.tableSortSetup = function() {
    var thead = this.down('thead');
    var tbody = this.down('tbody');
    var tfoot = this.down('tfoot');

    if(!thead)
	return;

    var isRowSpan = false;
    var rows = null;
    var isPrepare = false;

    var sortPrepare = function() {
	if(isPrepare)
	    return;
	isPrepare = true;
	isRowSpan = tbody.select('[rowspan]').length > 0;
	if(isRowSpan)
	    return;
	rows = tbody.select('tr');
	var i = 0;
	rows.each(function(tr) {
	    var cells = tr.select('td, th');
	    compareCells = [];
	    var spanCount = 0;
	    for(var j = 0; j < cells.length; j++) {
		var colspan = cells[j].getAttribute('colspan');
		var value = cells[j].textValue();
		if(colspan) {
		    while(colspan-- > 0) {
			compareCells.push(value);
		    }
		} else {
		    compareCells.push(value);
		}
	    }
	    tr.compareCells = compareCells;
	    tr.defaultIndex = i++;
	    //console.log(tr.compareCells);
	});
    };
    
    var headCells = null;
    thead.select('tr').each(function(tr) {
	var cells = tr.select('td, th');
	if(headCells == null || cells.length > headCells.length) {
	    headCells = cells;
	}
    });

    var sortCells = [];

    //var headkey = '';
    //headCells.each(function(cell) { headkey += cell.textValue()});
    var headkey = 'sort_' + headCells.map(function(cell) {
	var text = cell.textValue();
	var key = '';
	if(text) {
	    for(var l = 0; l < text.length; l++)
		key += text.charCodeAt(l);
	}
	return key;
    }).join(',');

    var sortUpdate = function() {
	//console.log(sortCells);
	var i = 1;
	headCells.each(function(cell) {
	    var span = cell.down('span.sort_order');
	    if(!span) {
		span = new Element('span', {'class': 'sort_order'});
		cell.appendChild(span);
	    }
	    var index = sortCells.indexOf(i);
	    if(index == -1)
		index = sortCells.indexOf(-i);
	    if(index == -1) {
		span.innerHTML = '';
	    } else if(sortCells[index] > 0) {
		span.innerHTML = '&#9650;' + (sortCells.length == 1 ? '' : (index + 1));
	    } else {
		span.innerHTML = '&#9660;' + (sortCells.length == 1 ? '' : (index + 1));
	    }
	    i++;
	});
	var numberRreplaceRegex = new RegExp('[\s ,]+', 'g');
	var numberRegex = new RegExp('^[0-9\.]+$');

	rows.sort(function(a, b) {
	    for(var c = 0; c < sortCells.length; c++) {
		var offset = sortCells[c];
		var direction = 1;
		if(offset < 0) {
		    direction = -direction;
		    offset = -offset;
		}
		offset--;
		
		var aVal = '';
		var bVal = '';
		if(a.compareCells[offset])
		    aVal = a.compareCells[offset];
		if(b.compareCells[offset])
		    bVal = b.compareCells[offset];
		var aNum = aVal.replace(numberRreplaceRegex, '');
		var bNum = bVal.replace(numberRreplaceRegex, '');
		//console.log('rep ' + aNum + ':' + bNum);
		if(aNum.match(numberRegex) && bNum.match(numberRegex)) {
		    aNum = parseFloat(aNum);
		    bNum = parseFloat(bNum);
		    if(!isNaN(aNum) && !isNaN(bNum)) {
			aVal = aNum;
			bVal = bNum;
		    }
		}
		//console.log('compare ' + aVal + ':' + bVal);
		if(aVal < bVal) return -direction;
		else if(aVal > bVal) return direction;
	    }
	    return a.defaultIndex - b.defaultIndex;
	});

	tbody.select('tr').each(function(tr) { tr.remove(); });
	rows.each(function(tr) { tbody.appendChild(tr); });
    };

    /* 見出しの欄に nosort があれば、その列は押しても並べ替えない */
    var noSortCells = [];
    var i = 1;
    headCells.each(function(cell) {
	(function(i) {
	    if(cell.hasClassName('nosort')) {
		noSortCells.push(i);
		return;
	    }
	    cell.observe('click', function(event) {
		if(event.altKey || event.ctrlKey  || cell.down('form'))
		    return false;
		if (cell.timer) clearTimeout(cell.timer);
		cell.timer = setTimeout(function() {
		    sortPrepare();
		    if(isRowSpan) {
			messagesAdd('notice', l('Can\'t sort rowspaned table.'));
			return;
		    }
		    var index = sortCells.indexOf(i);
		    if(index == -1) {
			index = sortCells.indexOf(-i);
			if(index == -1) {
			    sortCells.push(i);
			} else {
			    sortCells.splice(index, 1);
			}
		    } else {
			sortCells[index] = -i;
		    }
		    sortUpdate();
		    cookieSetLong(headkey, sortCells.join(','));
		}, 250);
		return true;
	    });
	})(i);
	i++;
    });

    var cookieSort = cookieGet(headkey);
    if(cookieSort) {
	sortCells = cookieSort.split(',').map(function(str) { return parseInt(str); });
	sortCells = sortCells.filter(function(c) { return noSortCells.indexOf(Math.abs(c)) == -1; });
	sortPrepare();
	sortUpdate();
    }
}

function summarySetup() {
    var ul = $$('ul.page_tools')[0];
    if(!ul)
	return;
    var li = ul.down('li.summary');
    if(!li)
	return;
    var link = li.down('a');
    if(!link)
	return;
    
    var metaViewport = document.querySelector("meta[name=viewport]");
    var originalViewportContent = null
    if(metaViewport)
	originalViewportContent = metaViewport.getAttribute('content');

    var summaryToggle = function() {
	link.summarySection.toggle();
	if(!link.summarySection.visible()) {
	    /* TODO: can't work */
	    /* metaViewport.setAttribute('content', originalViewportContent); */
	}
    };

    //li.style.position = 'relative';
    link.observe('click', function(event) {
	event.stop();
	if(!link.summarySection) {
	    if(metaViewport)
		metaViewport.setAttribute('content', originalViewportContent + ',user-scalable=no');

	    summarySection = new Element('section', {'class': 'summary_window'});

	    var closeButton = new Element('button', {'class': 'close'}).update('&times;');
	    summarySection.appendChild(closeButton);

	    var h = new Element('h1');
	    h.appendChild(document.createTextNode(l('Summary')));
	    summarySection.appendChild(h);

	    closeButton.observe('click', summaryToggle);
	    h.observe('click', function(event) { $(window).scroll(0, 0); });
	    
	    link.summarySection = summarySection;
	    ul.parentNode.parentNode.insertBefore(summarySection, ul.parentNode.nextSibling);

	    //summarySection.observe('click', function(event) { summarySection.toggle();});
	    new Ajax.Updater(
		summarySection,
		'?' + urlPathEncode(mainPagename) + '&option=summary&action=only',
		{ method: 'get',
		  insertion: 'bottom',
		  onComplete: function(request) {
		      summarySection.select('a').each(function(a) {
			  a.observe('click', function(event) {
			      setTimeout(anchorUpdateForce, 10);
			      return true;
			  });
		      });
		  }}
	    );

	} else {
	    summaryToggle();
	}
	
	return false;
    });
}

function checkboxLabelSetup() {
    $$('label input[type="checkbox"]').each(function(element) {
	element.setupParentCheckboxLabel();
    });
}

/*
 * 添付画面の一覧の見出しのチェックボックス (attach.inc の attach_show())。
 * 押すたびに、一覧のチェックボックスを全部入れるか全部外すかを切り替える。
 * JavaScript が無いと働かないので、サーバーは見出しの先頭の欄を空で出し、
 * ここで差し込む。一覧のほうを 1 つずつ変えたときは、全部入っているかどうかに
 * 見出しを合わせる。
 * 見出しのこの欄は、押しても並べ替えない (attach.inc が nosort を付ける)。
 * チェックを入れただけでは change が来ないので、見た目 (label.checked) も
 * ここで合わせる。
 */
function attachDownloadSetup() {
    $$('form.attach_download').each(function(form) {
	var cell = form.down('thead th');
	if(!cell)
	    return;
	var checkboxes = form.select('tbody input[type="checkbox"][name="download[]"]');
	var label = new Element('label', {'title': l('Select all')});
	var all = new Element('input', {'type': 'checkbox', 'aria-label': l('Select all')});
	label.appendChild(all);
	cell.insertBefore(label, cell.firstChild);
	all.setupParentCheckboxLabel();

	var update = function() {
	    all.checked = checkboxes.length > 0 &&
		checkboxes.all(function(checkbox) { return checkbox.checked; });
	    all.updateCheckboxLabel();
	};
	all.observe('change', function(event) {
	    checkboxes.each(function(checkbox) {
		checkbox.checked = all.checked;
		if(checkbox.parentCheckboxLabel)
		    checkbox.updateCheckboxLabel();
	    });
	});
	checkboxes.each(function(checkbox) {
	    checkbox.observe('change', update);
	});
	update();
    });
}

Element.prototype.updateCheckboxLabel = function() {
    if(this.checked)
	this.parentCheckboxLabel.addClassName('checked');
    else
	this.parentCheckboxLabel.removeClassName('checked');
    this.parentCheckboxLabel.removeClassName('focus');
}

Element.prototype.setupParentCheckboxLabel = function() {
    var label = this.up('label');
    if(label) {
	this.parentCheckboxLabel = label;
	this.parentCheckboxLabel.addClassName('checkbox');
	this.updateCheckboxLabel();
	this.observe('change', this.updateCheckboxLabel.bind(this));
	this.observe('focus', function(event) { label.addClassName('focus'); });
	this.observe('blur', function(event) { label.removeClassName('focus'); });
    }
}

function anchorSetup() {
    $$('body')[0].observe('click', function(event) {
	setTimeout(anchorUpdate, 10);
    });
}

function anchorUpdateForce() {
    anchorLastUpdateUrl = false;
    anchorUpdate();
}

function anchorUpdate() {
    if(anchorLastUpdateUrl == location.href)
	return;

    anchorLastUpdateUrl = location.href;
    if(location.href.match(/\#([^&]*)/)) {
	/*
	 * 飛び先が無いこともある (見出しの名前を変えたあとの古いリンクなど)。
	 * 確かめずに .down() を呼ぶと例外になり、ページを開いたときなら
	 * main() の残り (検索欄の準備など) が走らなくなる。
	 */
	var id;
	try {
	    id = decodeURI(RegExp.$1);
	} catch(e) {
	    return;
	}
	var target = $(id);
	if(!target)
	    return;
	/*
	 * wiki は id を節 (section) に振り、見出しはその中の h1。
	 * Markdown は id を見出し (h1〜h6) そのものに振る。
	 */
	var anchorElement = /^H[1-6]$/.test(target.tagName) ? target : target.down('h1');
	if(anchorElement) {
	    anchorElement.addClassName('anchor');
	    setTimeout(function() { anchorElement.removeClassName('anchor'); }, 500);
	    setTimeout(function() { anchorElement.addClassName('anchor'); }, 1000);
	    setTimeout(function() { anchorElement.removeClassName('anchor'); }, 1500);
	    var section = anchorElement.up('section.optional');
	    while(section) {
		section.optionalToggle('show');
		section = section.up('section.optional');
	    }
	    /* Markdown の折りたたみ (:::details) の中にあれば、外側まで開く */
	    var details = anchorElement.up('details');
	    while(details) {
		details.open = true;
		details = details.up('details');
	    }
	    location.href = location.href;
	}
    }
}

function searchSetup() {
    $$('form.search').each(function(form) {
	var a = form.down('input[type="search"], input[type="text"]');
	a.observe('keydown', function(event) {
	    form.isShiftKeyDown = event.shiftKey;
	});

	form.observe('submit', function(event) {
	    if(form.isShiftKeyDown) {
		var hidden = document.createElement('input');
		hidden.setAttribute('type', 'hidden');
		hidden.setAttribute('name', 'top');
		hidden.setAttribute('value', 'true');
		form.appendChild(hidden);
	    }
	});
    });
}

function configSetup() {
    var section = $$('section.config')[0];
    if(!section)
	return;
    var localSection = new Element('section', {'class': 'section local_config'});
    var h = document.createElement('h1');
    h.appendChild(document.createTextNode(l('Editing preferences (saved in the browser)')));
    localSection.appendChild(h);
    section.appendChild(localSection);
        
    var ul = $(document.createElement('ul'));
    localSection.appendChild(ul);
    for(key in config) {
	var li = document.createElement('li');
	var value = configGet(key);
	if(config[key]['type'] == 'boolean') {
	    var label = document.createElement('label');
	    var input = document.createElement('input');
	    input.setAttribute('type', 'checkbox');
	    input.checked = (value == 'true');
	    label.appendChild(input);
	    label.appendChild(document.createTextNode(l(config[key]['description'])));
	    li.appendChild(label);
	    ul.appendChild(li);
	    (function(input, key) {
		input.observe('change', function(event) {
		    configSet(key, input.checked);
		});
	    })(input, key);
	}
    }
}

function logoutSetup() {
    $$('a.logout').each(function(element) {
	element.observe('click', function(event) {
	    event.stop();
	    var result = null;
	    try { result = document.execCommand("ClearAuthenticationCache"); } catch(e){}
	    if(!result) {
		var xhr = window.XMLHttpRequest ? new window.XMLHttpRequest() : ( window.ActiveXObject ? new ActiveXObject("Microsoft.XMLHTTP") : null);
		if(xhr) {
		    xhr.open('HEAD', '?option=logout', false, "logout", (new Date()).getTime().toString());
		    xhr.send('');
		}
	    }
            window.location = '?option=logout';
	});
    });
}

function redirectSetup() {
    var nav = $$('nav.redirect');
    if(nav.length == 1) {
	nav = nav[0];
	var button = new Element('button', {'class': 'redirect_cancel'}).update(l('Cancel'));
	nav.appendChild(button);
	button.observe('click', function(event){
	    button.remove();
	    clearTimeout(redirectTimer);
	});
    } else {
	cookieSet('redirect-count', '');
    }
}
function redirectStart(url, timeout) {
    var count = cookieGet('redirect-count');
    count = parseInt(count);
    if(isNaN(count))
	count = 0;
    if(count >= 3) {
	cookieSet('redirect-count', '');
    } else {
	cookieSet('redirect-count', count + 1);
	redirectTimer = setTimeout(function() { window.location = url; }, timeout);
    }
}

function configGet(key) {
    var value = cookieGet('config-' + key);
    if(value)
	return value;
    return config[key]['default'];
}

function configSet(key, value) {
    /* 「ブラウザに保存されます」と出しているので、閉じても残る期限付きのクッキーに書く */
    cookieSetLong('config-' + key, value);
}

function cookieSet(name, value) {
    document.cookie = COOKIE_NAME_PREFIX + '_' + name + '=' + value + ';';
}

function cookieSetLong(name, value) {
    document.cookie = COOKIE_NAME_PREFIX + '_' + name + '=' + value + '; expires=' + 
	new Date(2050, 1).toUTCString();
}

function cookieGet(name) {
    var matches = document.cookie.match(new RegExp(COOKIE_NAME_PREFIX + '_' + name + '=([^;]+)'));
    if(matches)
	return matches[1];
    return null;
}

function createForm(hiddens) {
    var form = document.createElement('form');
    form.addHiddens(hiddens);
    return form;
}

Element.prototype.addHiddens = function(hiddens) {
    for(var key in hiddens) {
	if(hiddens[key] != null) {
	    var hidden = document.createElement('input');
	    hidden.setAttribute('type', 'hidden');
	    hidden.setAttribute('name', key);
	    hidden.setAttribute('value', hiddens[key]);
	    this.appendChild(hidden);
	}
    }
}

function replaceSelectedFormInputValue(inputElement, replaceFunction, startOffset, endOffset) {
    if(!inputElement || !replaceFunction)
	return;

    if(typeof document.selection != 'undefined') {
	inputElement.focus(inputElement.caretPos);
	inputElement.caretPos = document.selection.createRange().duplicate();
	if(startOffset)
	    inputElement.caretPos.moveStart('character', startOffset);
	if(endOffset)
	    inputElement.caretPos.moveEnd('character', endOffset);
	inputElement.caretPos.text = replaceFunction(inputElement.caretPos.text);
	inputElement.caretPos.select();
    } else {
	var startPosition = inputElement.selectionStart;
	var endPosition = inputElement.selectionEnd;
	if(startOffset)
	    startPosition += startOffset;
	if(endOffset)
	    endPosition += endOffset;

	var value = inputElement.value;
	var selectionValue = value.slice(startPosition, endPosition);
	inputElement.value = value.slice(0, startPosition) + 
	    replaceFunction(selectionValue) + value.slice(endPosition);
	var cursorOffset = endPosition + inputElement.value.length - value.length;

	if(startPosition == endPosition || startOffset || endOffset)
	    inputElement.setSelectionRange(cursorOffset,cursorOffset);
	else
	    inputElement.setSelectionRange(startPosition,cursorOffset);
	
	inputElement.focus();
    }
}

function getCaretPosition(textarea) {
    var dummyTextarea, dummySpan;
    if(!textarea.dummyTextarea) {
	dummyTextarea = document.createElement("pre");
	//textarea.parentNode.appendChild(dummyTextarea);
	textarea.parentNode.insertBefore(dummyTextarea, textarea);
	var style = textarea.currentStyle || document.defaultView.getComputedStyle(textarea, '');
	dummyTextarea.style.cssText = textarea.style.cssText;

	dummySpan = document.createElement("span");

	dummyTextarea.style.position = 'absolute';
	dummyTextarea.style.top = '0px';
	dummyTextarea.style.left = '0px';
	dummyTextarea.style.visibility = 'hidden';

	dummyTextarea.addText = function(text) {
	    var lines = text.split("\n");
	};
	
	textarea.dummyTextarea = dummyTextarea;
	textarea.dummySpan = dummySpan;
    } else {
	dummyTextarea = textarea.dummyTextarea;
	dummySpan = textarea.dummySpan;
    }

    var style = textarea.currentStyle || document.defaultView.getComputedStyle(textarea, '');

    dummyTextarea.style.height = style.height;
    dummyTextarea.style.width = style.width;
    dummyTextarea.style.paddingTop = style.paddingTop;
    dummyTextarea.style.paddingLeft = style.paddingLeft;
    dummyTextarea.style.paddingRight = style.paddingRight;
    dummyTextarea.style.paddingBottom = style.paddingBottom;
    dummyTextarea.style.fontSize = style.fontSize;
    dummyTextarea.style.fontStyle = style.fontStyle;
    dummyTextarea.style.fontFamily = style.fontFamily;
    dummyTextarea.style.fontWeight = style.fontWeight;
    dummyTextarea.style.fontVariant = style.fontVariant;
    dummyTextarea.style.lineHeight = style.lineHeight;
    dummyTextarea.style.wordSpacing = style.wordSpacing;
    dummyTextarea.style.letterSpacing = style.letterSpacing;
    dummyTextarea.style.borderBottomWidth = style.borderBottomWidth;
    dummyTextarea.style.borderLeftWidth = style.borderLeftWidth;
    dummyTextarea.style.borderRightWidth = style.borderRightWidth;
    dummyTextarea.style.borderTopWidth = style.borderTopWidth;
    dummyTextarea.style.borderStyle = style.borderStyle;
    dummyTextarea.style.textDecoration = style.textDecoration;
    /*
    dummyTextarea.style.cssText = style.cssText;
    dummyTextarea.style.position = 'absolute';
    dummyTextarea.style.top = '0px';
    dummyTextarea.style.left = '0px';
    dummyTextarea.style.height = style.height;
    dummyTextarea.style.width = style.width;
    dummyTextarea.style.visibility = 'hidden';
    */

    dummyTextarea.style.overflow = 'auto';
    dummyTextarea.style.whiteSpace = 'pre-wrap';
    dummyTextarea.style.wordWrap = 'break-word';
    dummyTextarea.scrollTop = textarea.scrollTop;
    
    var charPosition = Math.max(textarea.selectionStart, textarea.selectionEnd);

    while(dummyTextarea.hasChildNodes())
	dummyTextarea.removeChild(dummyTextarea.firstChild);

    var text1 = textarea.value.substring(0, charPosition);
    var text2 = textarea.value.substring(charPosition) + "\n";

    dummyTextarea.appendChild(document.createTextNode(text1));
    dummyTextarea.appendChild(dummySpan);
    dummyTextarea.appendChild(document.createTextNode(text2));

    var dummyTextareaOffset = dummyTextarea.cumulativeOffset();
    var spanOffset = dummySpan.cumulativeOffset();
    var scrollOffset = dummyTextarea.cumulativeScrollOffset();

    return {
	left: spanOffset.left - dummyTextareaOffset.left - scrollOffset.left + dummySpan.getWidth(),
	top: spanOffset.top - dummyTextareaOffset.top - scrollOffset.top + dummySpan.getHeight()};
}

Element.prototype.getCursorPosition = function() {
    return this.selectionEnd || 0;
}

Element.prototype.saveCursorStatus = function() {
    cookieSet('cursorstatus', [
	this.selectionStart || 0,
	this.selectionEnd || 0,
	this.scrollTop || 0,
	this.scrollLeft || 0
    ].join(':'));
}

Element.prototype.loadCursorStatus = function() {
    var statusString = cookieGet('cursorstatus');
    if(statusString) {
	var status = statusString.split(':');//.map(function(a){return parseInt(a);});
	if(status.length == 4) {
	    var textarea = this;
	    setTimeout(function() {
		textarea.scrollTop = status[2];
		textarea.scrollLeft = status[3];
		textarea.setSelectionRange(status[0], status[1]);
		textarea.focus();
	    }, 100); // for firefox random scroll problem
	}
    }
}

Element.prototype.clearChildren = function() {
    while(this.hasChildNodes()) {
	this.removeChild(this.firstChild);
    }
}

Element.prototype.textValue = function() {
    return this.textContent ? this.textContent : this.innerText;
}

Event.prototype.throughClick = function(target) {
    var clickEvent = document.createEvent("MouseEvent");
    clickEvent.initMouseEvent(this.type, true, true, window, 0, 
                              this.screenX, this.screenY, this.clientX, this.clientY, 
                              this.ctrlKey, this.altKey, this.shiftKey, this.metaKey, 
                              0, null);
    this.stop();
    target.dispatchEvent(clickEvent);
}

Element.prototype.fixTextarea = function() {
    if(/*@cc_on!@*/false) {
	this.style.fontFamily = "'ＭＳ ゴシック', 'MS Gothic', 'Osaka－等幅', Osaka-mono";
    }
}

/*
var emacsMark = {'start': 0, 'end': 0};
var emacsKillRing = '';
Element.prototype.setEmacsKeybinds = function() {
    this.observe('keydown', function(event) {
	var charCode = event.keyCode ? event.keyCode : event.charCode;
	console.log(charCode);
	var element = this;
	var getMarkPosition = function() {
	    var pos1 = element.getCursorPosition();
	    var pos2;
	    if(pos1 > emacsMark['start'])
		pos2 = emacsMark['start'];
	    else
		pos2 = element.value.length - emacsMark['end'];
	    if(pos1 < pos2)
		return [pos1, pos2];
	    else
		return [pos2, pos1];
	};
	
	if(event.ctrlKey && (charCode == 32 || charCode == 64)) { // C-Space or C-@
	    emacsMark['start'] = this.getCursorPosition();
	    emacsMark['end'] = this.value.length - this.getCursorPosition();
	    event.stop();
	}

	if(event.altKey && charCode == 87) { // M-w
	    var position = getMarkPosition();
	    cookieSet('emacskillring', encodeURIComponent(this.value.slice(position[0], position[1])));
	    event.stop();
	}

	if(event.ctrlKey && charCode == 87) { // C-w
	    var position = getMarkPosition();
	    cookieSet('emacskillring', encodeURIComponent(this.value.slice(position[0], position[1])));
	    this.value = this.value.slice(0, position[0]) + this.value.slice(position[1]);
	    this.setSelectionRange(position[0], position[0]);
	    event.stop();
	}

	if(event.ctrlKey && charCode == 75) { // C-k
	    var pos = this.getCursorPosition();
	    var lfPos;
	    if((lfPos = this.value.slice(pos).indexOf("\n")) != -1)
		lfPos += pos;
	    else
		lfPos = this.value.length - 1;
	    if(pos == lfPos)
		lfPos++;
	    cookieSet('emacskillring', encodeURIComponent((this.value.slice(pos, lfPos))));
	    this.value = this.value.slice(0, pos) + this.value.slice(lfPos);
	    this.setSelectionRange(pos, pos);
	    event.stop();
	}

	if(event.ctrlKey && charCode == 89) { // C-y
	    replaceSelectedFormInputValue(this, function(str) {
		return decodeURIComponent(cookieGet('emacskillring'));
	    });
	    event.stop();
	}
    });
}
*/

function pagePathToPagename(path, basename) {
    if(path.startsWith('./') || path.startsWith('../') || path == '.') {
	path = basename + '/' + path;
    } 
    var names = path.split('/');
    var resultNames = [];
    for(var i = 0; i < names.length; i++) {
	var name = names[i];
	if(name == '.' || name == '') {
	} else if(name == '..') {
	    resultNames.pop();
	} else {
	    resultNames.push(name);
	}
    }
    return resultNames.join('/');
}

function pageRelativePath(from, to) {
    from = from.replace(/\/+$/, '');
    to = to.replace(/\/+$/, '');
    var froms = from.split('/');
    var tos = to.split('/');
    var fn = froms.length;
    var tn = tos.length;
    var path = [];
    
    for(i = 0; i < fn && i < tn && froms[i] == tos[i]; i++);
    var sameIndex = i;
    for(i = 0; i < fn - sameIndex; i++)
	path.push('..');
    if(sameIndex < tn && path.length == 0)
	path.push('.');
    for(i = sameIndex; i < tn; i++)
	path.push(tos[i]);

    if(fn <= 1 && path.length >= 1 && path[0] == '..') {
	path.shift();
    }

    if(path.length == 0)
	path = '.';
    else
	path = path.join('/');
    return path;
}

function urlPathEncode(pagename) {
    var names = pagename.split(/\//);
    names = names.map(encodeURIComponent);
    return names.join('/');
}

var DAYOFWEEKS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/*
 * オートインデント (docs/development/design-editor-autoindent.md)。
 *
 * 編集欄で Enter を押すと箇条書きが続き、Tab / Shift+Tab で入れ子になる。
 * ここから下の autoIndent* のうち DOM に触らないものは、本文 (文字列) と選択の位置
 * (UTF-16 の位置。textarea の selectionStart と同じ数え方) だけを受け取り、
 * 置き換え {from, to, text, selectionStart, selectionEnd} か null (横取りしない) を返す。
 * 将来ほかのエディタ (CodeMirror など) に移るときも同じ関数を呼べるよう、
 * prototype.js の機能にも、ES5 に無い文字列の関数 (repeat・startsWith) にも頼らない。
 *
 * 字下げとして扱うのは半角スペースとタブだけ (全角スペースは段落の文字)。
 * タブは CommonMark と同じく 4 桁ごとの位置で数え、入れるのは半角スペースだけ。
 */

/* 行頭の空白の桁数。タブは次の 4 の倍数の桁まで進む */
function autoIndentColumns(whitespace) {
    var columns = 0;
    for(var i = 0; i < whitespace.length; i++) {
	if(whitespace.charAt(i) === '\t')
	    columns += 4 - columns % 4;
	else
	    columns++;
    }
    return columns;
}

/* 半角スペース n 個 */
function autoIndentSpaces(n) {
    var spaces = '';
    for(var i = 0; i < n; i++)
	spaces += ' ';
    return spaces;
}

function autoIndentIsBlank(line) {
    return /^[ \t]*$/.test(line);
}

/*
 * 1 行を行頭の記号ごとに分ける。
 *
 *   quote    引用の印 (Markdown の「> 」の並び。前の空白を含む)
 *   indent   引用のあと、記号の前の空白
 *   marker   箇条書きの記号 (Markdown は - * +、番号つきなら null)
 *   number   番号つきの番号 (番号なしなら null)
 *   delim    番号のあとの . か )
 *   space    記号のあとの空白 (Markdown では 1 つ以上が必須)
 *   check    チェックボックス ([ ] / [x] と、そのあとの空白)
 *   content  残りの中身
 *   isList   箇条書きの項目か
 *   isQuote  引用の中か
 *
 * Markdown: 区切り線 (--- * * * - - -) は箇条書きと見ない。段落の途中の番号 (1. 以外) は
 * 前の行を見ないと分からないので、autoIndentParseAt() が見る。
 *
 * Wiki 記法: 記号は行頭の [+-]+ (空白は要らない。marker に並びをそのまま入れ、
 * 文字の数が深さ)。引用は行頭の >。行頭が空白の行は整形済みテキスト (indent に入る)。
 */
function autoIndentParseLine(line, notation) {
    var result = {quote: '', indent: '', marker: null, number: null, numberText: '', delim: '', space: '',
		  check: '', content: '', isList: false, isQuote: false};
    var rest = line;
    var m;
    if(notation === 'wiki') {
	if(rest.charAt(0) === '>') {
	    result.quote = '>';
	    result.isQuote = true;
	    result.content = rest.slice(1);
	    return result;
	}
	result.indent = /^[ \t]*/.exec(rest)[0];
	rest = rest.slice(result.indent.length);
	result.content = rest;
	m = result.indent === '' ? /^([+-]+)([ \t]*)(.*)$/.exec(rest) : null;
	if(m) {
	    result.isList = true;
	    result.marker = m[1];
	    result.space = m[2];
	    result.content = m[3];
	}
	return result;
    }

    m = /^((?:[ \t]*>[ \t]?)*)/.exec(rest);
    result.quote = m[1];
    result.isQuote = result.quote !== '';
    rest = rest.slice(result.quote.length);
    m = /^[ \t]*/.exec(rest);
    result.indent = m[0];
    rest = rest.slice(result.indent.length);
    result.content = rest;

    if(/^([-*_])([ \t]*\1){2,}[ \t]*$/.test(rest))
	return result;
    m = /^(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(.*)$/.exec(rest);
    if(!m)
	return result;
    result.isList = true;
    if(m[1]) {
	result.marker = m[1];
    } else {
	result.number = parseInt(m[2], 10);
	result.numberText = m[2];
	result.delim = m[3];
    }
    result.space = m[4];
    rest = m[5];
    m = /^(\[[ xX]\](?:[ \t]+|$))(.*)$/.exec(rest);
    if(m) {
	result.check = m[1];
	rest = m[2];
    }
    result.content = rest;
    return result;
}

/*
 * lines[index] を分ける。段落の途中に書いた 1. 以外の番号 (「2024. 年」など) は、
 * CommonMark では段落の続きなので箇条書きと見ない。前の行が空行・箇条書きの項目・
 * 字下げのある行 (項目の続き) のどれかなら箇条書き。
 */
function autoIndentParseAt(lines, index, notation) {
    var p = autoIndentParseLine(lines[index], notation);
    if(p.isList && p.number !== null && p.number !== 1 && index > 0) {
	var previous = lines[index - 1];
	if(!autoIndentIsBlank(previous)) {
	    var pp = autoIndentParseLine(previous, notation);
	    if(!pp.isList && pp.indent === '') {
		p.isList = false;
		p.content = lines[index].slice(p.quote.length + p.indent.length);
	    }
	}
    }
    return p;
}

/* 箇条書きの記号 (番号つきは書いたとおりの番号と区切り) */
function autoIndentMarker(p) {
    return p.number !== null ? p.numberText + p.delim : p.marker;
}

/* 箇条書きの項目の記号から中身の前まで (記号・空白・チェックボックス) */
function autoIndentMarkerText(p) {
    return autoIndentMarker(p) + p.space + p.check;
}

/* 番号 number を書く。もとの番号 like が 0 で始まっていれば、同じ桁に 0 で揃える (01 → 02) */
function autoIndentFormatNumber(number, like) {
    var text = String(number);
    if(like && like.length > 1 && like.charAt(0) === '0') {
	while(text.length < like.length)
	    text = '0' + text;
    }
    return text;
}

/*
 * Wiki 記法の 1 行の { と } を数え、行の終わりで開いている数を返す (open は行の頭で
 * 開いている数)。複数行を開く { は、行頭の記号の直後のもの (-{ :{ ++{) と、関数の直後の
 * もの (&pre{ &color(red){) だけ。囲みの外の文中の { (「function() {」) と、記号を逃がした
 * &{ は数えない。囲みの中では { と } の組を数える。
 */
function autoIndentWikiBraceStep(line, open) {
    var rest = line;
    var m = /^[-+:>*]*(\{+)/.exec(rest);
    if(m) {
	open += m[1].length;
	rest = rest.slice(m[0].length);
    }
    var token = /&[A-Za-z0-9_]+(?:\([^)]*\))?\{*|&[\s\S]|\{|\}/g;
    while((m = token.exec(rest)) !== null) {
	var t = m[0];
	if(t === '{') {
	    if(open > 0)
		open++;
	} else if(t === '}') {
	    if(open > 0)
		open--;
	} else if(/^&[A-Za-z0-9_]/.test(t)) {
	    open += t.length - t.replace(/\{+$/, '').length;
	}
    }
    return open;
}

/*
 * 行ごとに、記号を足したり項目と見たりしてはいけない行か (コードの行) を表にする。
 * コードの行は {indent: 桁, kind: 種類}、ふつうの行は null。種類は 'front' (フロントマター)、
 * 'fence' (コードブロック)、'quote' (引用の中のコードブロック)、'brace' (Wiki 記法の {…} の中)。
 * コードブロックの開きと閉じの行には edge: true を付け、ブロックごとに番号 (block) を振る。
 *   Markdown: フロントマターの行 (桁 0) と、コードブロックの行 (開きの行の字下げの桁)
 *   Wiki 記法: 閉じていない { の中で始まる行 (-{…} の続き、&pre{…} の中)。項目の続きなので桁 1
 * 字下げのあるコードブロックは項目の中身 (子) で、箇条書きを終わらせない。字下げの無い
 * コードブロックとフロントマターは箇条書きを終わらせる。
 */
function autoIndentCodeMap(lines, notation) {
    var map = [];
    var i;
    for(i = 0; i < lines.length; i++)
	map.push(null);
    if(notation === 'wiki') {
	var open = 0;
	for(i = 0; i < lines.length; i++) {
	    if(open > 0)
		map[i] = {indent: 1, kind: 'brace'};
	    open = autoIndentWikiBraceStep(lines[i], open);
	}
	return map;
    }
    i = 0;
    if(lines.length > 1 && /^---[ \t]*$/.test(lines[0])) {
	for(var c = 1; c < lines.length; c++) {
	    if(/^(---|\.\.\.)[ \t]*$/.test(lines[c]))
		break;
	}
	if(c < lines.length) {
	    for(var k = 0; k <= c; k++)
		map[k] = {indent: 0, kind: 'front'};
	    i = c + 1;
	}
    }
    var fence = null;
    var fenceIndent = 0;
    var fenceKind = 'fence';
    var block = 0;
    for(; i < lines.length; i++) {
	var f = autoIndentFence(lines[i]);
	if(fence === null) {
	    if(f) {
		fence = f;
		fenceIndent = autoIndentColumns(/^[ \t]*/.exec(lines[i])[0]);
		fenceKind = /^[ \t]*>/.test(lines[i]) ? 'quote' : 'fence';
		block++;
		map[i] = {indent: fenceIndent, kind: fenceKind, edge: true, block: block};
	    }
	} else {
	    map[i] = {indent: fenceIndent, kind: fenceKind, block: block};
	    if(f && f.mark === fence.mark && f.length >= fence.length && autoIndentIsBlank(f.rest)) {
		map[i].edge = true;
		fence = null;
	    }
	}
    }
    return map;
}

/* lines[index] がコードの行なら {indent: 桁}。表は lines に覚えておく (1 回の判定で何度も引くため) */
function autoIndentCodeAt(lines, index, notation) {
    if(!lines.autoIndentCodeMap || lines.autoIndentCodeNotation !== notation) {
	lines.autoIndentCodeMap = autoIndentCodeMap(lines, notation);
	lines.autoIndentCodeNotation = notation;
    }
    return lines.autoIndentCodeMap[index];
}

/* 行頭の空白の桁 (引用の > の前まで) */
function autoIndentLeadingColumns(line) {
    return autoIndentColumns(/^[ \t]*/.exec(line)[0]);
}

/* コードブロックの境目の行 (``` か ~~~ が 3 つ以上) */
function autoIndentFence(line) {
    var m = /^[ \t>]*(`{3,}|~{3,})(.*)$/.exec(line);
    if(!m)
	return null;
    return {mark: m[1].charAt(0), length: m[1].length, rest: m[2]};
}

/*
 * 位置 position が、記号を足してはいけない所 ('code') の中か。
 *   Markdown: コードブロックの中、フロントマター (本文の 1 行目の --- から、閉じる --- か ... まで)
 *             の中。見るのは position の行より前の行
 *   Wiki 記法: 閉じていない { の中 (-{…} の複数行の項目、&pre{…} など)。本文の先頭から
 *             position までの { と } を数える (position の行の「-{パスタは」も数える)
 */
function autoIndentRegion(text, position, notation) {
    if(notation === 'wiki') {
	var open = 0;
	var upto = text.slice(0, position).split('\n');
	for(var w = 0; w < upto.length; w++)
	    open = autoIndentWikiBraceStep(upto[w], open);
	return open > 0 ? 'code' : null;
    }
    var lineStart = text.lastIndexOf('\n', position - 1) + 1;
    var before = text.slice(0, lineStart);
    if(before === '')
	return null;
    var lines = before.split('\n');
    lines.pop(); /* 最後は行の頭の手前の空文字 */
    var index = lines.length; /* position の行の番号 */
    var i = 0;

    if(/^---[ \t]*$/.test(lines[0])) {
	var all = text.split('\n');
	for(var c = 1; c < all.length; c++) {
	    if(/^(---|\.\.\.)[ \t]*$/.test(all[c]))
		break;
	}
	if(c < all.length) {
	    if(index < c)
		return 'code';
	    i = c + 1;
	}
    }

    var fence = null;
    for(; i < lines.length; i++) {
	var f = autoIndentFence(lines[i]);
	if(!f)
	    continue;
	if(fence === null) {
	    fence = f;
	} else if(f.mark === fence.mark && f.length >= fence.length && autoIndentIsBlank(f.rest)) {
	    fence = null;
	}
    }
    return fence !== null ? 'code' : null;
}

/* 項目の深さ (Markdown は記号の前の空白の桁数、Wiki 記法は記号の数) */
function autoIndentDepth(p, notation) {
    if(notation === 'wiki')
	return p.isList ? p.marker.length : 0;
    return autoIndentColumns(p.indent);
}

/*
 * 探すのをやめる行か (コードの行は autoIndentScanCode() が先に見る)。
 *   Markdown: 字下げの無い、箇条書きでない行 (見出し・段落)
 *   Wiki 記法: 箇条書きでない行 (記号の無い行で箇条書きが終わる)
 * 空行は、Markdown では飛ばし、Wiki 記法では箇条書きを終わらせる (autoIndentSkipsBlank())。
 */
function autoIndentIsBoundary(line, p, notation) {
    if(notation === 'wiki')
	return !p.isList;
    return !p.isList && p.indent === '' && !p.isQuote;
}

/*
 * 上へたどるときのコードの行の扱い。'skip' (項目の中身なので飛ばす)、'stop' (箇条書きを
 * 終わらせるので探すのをやめる)、null (コードの行ではない)。
 */
function autoIndentScanCode(lines, index, notation) {
    var code = autoIndentCodeAt(lines, index, notation);
    if(!code)
	return null;
    return code.indent > 0 ? 'skip' : 'stop';
}

function autoIndentSkipsBlank(notation) {
    return notation !== 'wiki';
}

/*
 * lines[index] の項目の親 (上へたどって最初に見つかる、今より浅い項目) の行の番号。
 * 空行と、今と同じか深い行は飛ばす。無ければ -1。
 */
function autoIndentFindParent(lines, index, notation) {
    var depth = autoIndentDepth(autoIndentParseAt(lines, index, notation), notation);
    for(var i = index - 1; i >= 0; i--) {
	var code = autoIndentScanCode(lines, i, notation);
	if(code === 'skip')
	    continue;
	if(code === 'stop')
	    return -1;
	if(autoIndentIsBlank(lines[i])) {
	    if(autoIndentSkipsBlank(notation))
		continue;
	    return -1;
	}
	var p = autoIndentParseAt(lines, i, notation);
	if(autoIndentIsBoundary(lines[i], p, notation))
	    return -1;
	if(p.isList && autoIndentDepth(p, notation) < depth)
	    return i;
    }
    return -1;
}

/*
 * lines[index] より上で、深さ depth の直前の項目の行の番号。それより浅い項目
 * (親の外) か、箇条書きを終わらせる行まで来たら -1。
 */
function autoIndentPreviousAtDepth(lines, index, depth, notation) {
    for(var i = index - 1; i >= 0; i--) {
	var code = autoIndentScanCode(lines, i, notation);
	if(code === 'skip')
	    continue;
	if(code === 'stop')
	    return -1;
	if(autoIndentIsBlank(lines[i])) {
	    if(autoIndentSkipsBlank(notation))
		continue;
	    return -1;
	}
	var p = autoIndentParseAt(lines, i, notation);
	if(autoIndentIsBoundary(lines[i], p, notation))
	    return -1;
	if(!p.isList)
	    continue;
	var d = autoIndentDepth(p, notation);
	if(d === depth)
	    return i;
	if(d < depth)
	    return -1;
    }
    return -1;
}

/*
 * 深さを変えた項目の記号。移った先の直前の項目 (template) があればその記号に
 * 合わせ、無ければ自分の記号のまま。CommonMark では、同じ深さでも記号が違うと
 * 別の箇条書きに分かれるため。番号つきの番号はいつも 1 (autoIndentNextNumber())。
 */
function autoIndentAdoptMarker(p, template) {
    var q = {marker: p.marker, number: p.number, numberText: p.numberText, delim: p.delim,
	     space: p.space, check: p.check};
    if(template) {
	q.marker = template.marker;
	q.number = template.number !== null ? 1 : null;
	q.numberText = template.number !== null ? autoIndentNextNumber(template) : '';
	q.delim = template.delim;
    } else if(q.number !== null) {
	q.number = 1;
	q.numberText = autoIndentNextNumber(p);
    }
    return q;
}

/*
 * 新しく付ける番号 (書いたとおりの文字)。いつも 1 で、頭に 0 の付いた番号 (01.) なら
 * 同じ桁に揃える。CommonMark では 2 つめ以降の番号は表示に使われないので、1. 1. 1. と
 * 書いても 1, 2, 3 と表示され、途中に項目を足しても原文と表示の番号がずれない (spec §11.1)。
 */
function autoIndentNextNumber(p) {
    return autoIndentFormatNumber(1, p.numberText);
}

function autoIndentEdit(from, to, text, selectionStart, selectionEnd) {
    return {from: from, to: to, text: text, selectionStart: selectionStart,
	    selectionEnd: (selectionEnd === undefined ? selectionStart : selectionEnd)};
}

/*
 * Enter を押したときの置き換え (今までどおりの改行でよいときは null)。
 */
function autoIndentNewline(text, start, end, notation) {
    if(start !== end || (notation !== 'markdown' && notation !== 'wiki'))
	return null;
    var lineStart = text.lastIndexOf('\n', start - 1) + 1;
    var lineEnd = text.indexOf('\n', start);
    if(lineEnd < 0)
	lineEnd = text.length;
    var line = text.slice(lineStart, lineEnd);
    var column = start - lineStart;
    if(autoIndentIsBlank(line))
	return null;

    var lines = text.split('\n');
    var index = text.slice(0, lineStart).split('\n').length - 1;
    var leading = /^[ \t]*/.exec(line)[0];

    /* コードブロックとフロントマターの中では字下げだけ保つ (タブはタブのまま写す) */
    if(autoIndentRegion(text, start, notation) === 'code') {
	if(leading === '' || column < leading.length)
	    return null;
	var keep = '\n' + leading;
	return autoIndentEdit(start, start, keep, start + keep.length);
    }

    var p = autoIndentParseAt(lines, index, notation);
    var prefixLength = p.quote.length + p.indent.length + (p.isList ? autoIndentMarkerText(p).length : 0);
    if(column < prefixLength)
	return null;

    if(p.isList || p.isQuote) {
	var replacement;
	if(autoIndentIsBlank(p.content) && notation === 'wiki') {
	    /*
	     * Wiki 記法の空の項目: 2 段以上なら 1 段上げる (移った先の直前の項目の記号に
	     * 合わせ、無ければ先頭の 1 文字を消す)。1 段と空の引用は記号を消す。記号の無い
	     * 行で箇条書きが終わるので、空行は入れない
	     */
	    if(p.isList && p.marker.length > 1) {
		var above = autoIndentPreviousAtDepth(lines, index, p.marker.length - 1, notation);
		replacement = (above >= 0 ? autoIndentParseAt(lines, above, notation).marker : p.marker.slice(1)) +
		    p.space;
		return autoIndentEdit(lineStart, lineEnd, replacement, lineStart + replacement.length);
	    }
	    return autoIndentEdit(lineStart, lineEnd, '', lineStart);
	}
	if(autoIndentIsBlank(p.content)) {
	    /* 中身が空: 親があれば 1 段上げ、無ければ記号を消して抜ける (空行を 1 行入れる) */
	    var parent = p.isList ? autoIndentFindParent(lines, index, notation) : -1;
	    if(parent < 0)
		return autoIndentEdit(lineStart, lineEnd, '\n', lineStart + 1);
	    var depth = autoIndentDepth(autoIndentParseAt(lines, parent, notation), notation);
	    var at = autoIndentPreviousAtDepth(lines, index, depth, notation);
	    var q = autoIndentAdoptMarker(p, at >= 0 ? autoIndentParseAt(lines, at, notation) : null);
	    replacement = p.quote + autoIndentSpaces(depth) + autoIndentMarkerText(q);
	    return autoIndentEdit(lineStart, lineEnd, replacement, lineStart + replacement.length);
	}
	var next = p.quote + autoIndentSpaces(autoIndentColumns(p.indent));
	if(p.isList) {
	    var n = {marker: p.marker, number: (p.number !== null ? 1 : null),
		     numberText: (p.number !== null ? autoIndentNextNumber(p) : ''),
		     delim: p.delim, space: p.space, check: (p.check !== '' ? '[ ]' + p.check.slice(3) : '')};
	    next += autoIndentMarkerText(n);
	}
	replacement = '\n' + next;
	return autoIndentEdit(start, start, replacement, start + replacement.length);
    }

    /* 箇条書きでない字下げの行は、同じ字下げで改行する (行頭の空白をそのまま写す) */
    if(leading === '')
	return null;
    replacement = '\n' + leading;
    return autoIndentEdit(start, start, replacement, start + replacement.length);
}

/*
 * Shift+Enter を押したときの置き換え (spec §12.1)。箇条書きの項目の行 (Markdown) では、記号を
 * 付けずに、その項目の中身の位置まで下げた行を作る (同じ項目の中で改行する)。そこで ``` と
 * 打てば項目の中のコードブロックに、文を打てば項目の続きの段落になる。それ以外は null
 * (今までどおりのふつうの改行)。Wiki 記法の箇条書きは字下げで続けられないので null。
 */
function autoIndentSoftBreak(text, start, end, notation) {
    if(start !== end || notation !== 'markdown')
	return null;
    var lineStart = text.lastIndexOf('\n', start - 1) + 1;
    if(autoIndentRegion(text, start, notation) === 'code')
	return null;
    var lines = text.split('\n');
    var index = autoIndentLineIndex(text, start);
    if(autoIndentCodeAt(lines, index, notation))
	return null;
    var p = autoIndentParseAt(lines, index, notation);
    if(!p.isList)
	return null;
    if(start - lineStart < p.quote.length + p.indent.length + autoIndentMarkerText(p).length)
	return null;
    var insert = '\n' + p.quote + autoIndentSpaces(autoIndentChildDepth(p, notation));
    return autoIndentEdit(start, start, insert, start + insert.length);
}

/* 位置 position の行の番号 */
function autoIndentLineIndex(text, position) {
    var index = 0;
    for(var i = text.indexOf('\n'); i >= 0 && i < position; i = text.indexOf('\n', i + 1))
	index++;
    return index;
}

/* 子を入れ子にするときの字下げ (Markdown は記号のあとの中身の位置。p の字下げを depth とみなす) */
function autoIndentChildDepth(p, notation, depth) {
    if(depth === undefined)
	depth = autoIndentColumns(p.indent);
    return depth + autoIndentMarker(p).length + p.space.length;
}

/*
 * lines[index] の項目の子 (すぐ下に続く、より深い行と続きの行) の最後の行の番号。
 * 間の空行は含めるが、末尾の空行は含めない。
 *   Markdown: 項目より深い字下げの行 (箇条書きは記号の前の桁、そのほかは行頭の空白の桁)。
 *             項目より深く字下げしたコードブロックは閉じまで子
 *   Wiki 記法: より深い項目と、{…} で複数行にした項目の続き
 */
function autoIndentSubtreeEnd(lines, index, notation) {
    var depth = autoIndentDepth(autoIndentParseAt(lines, index, notation), notation);
    var last = index;
    for(var i = index + 1; i < lines.length; i++) {
	var code = autoIndentCodeAt(lines, i, notation);
	if(code) {
	    if(notation === 'wiki' || code.indent > depth) {
		last = i;
		continue;
	    }
	    break;
	}
	if(autoIndentIsBlank(lines[i])) {
	    if(autoIndentSkipsBlank(notation))
		continue;
	    break;
	}
	var p = autoIndentParseAt(lines, i, notation);
	if(notation === 'wiki') {
	    if(!p.isList || autoIndentDepth(p, notation) <= depth)
		break;
	} else if(p.isList) {
	    if(autoIndentDepth(p, notation) <= depth)
		break;
	} else if(autoIndentLeadingColumns(lines[i]) <= depth) {
	    break;
	}
	last = i;
    }
    return last;
}

/* 1 行の字下げを columns 桁 (半角スペース) にし、記号を q (null なら今のまま) にする */
function autoIndentRebuildLine(line, columns, q, notation) {
    var p = autoIndentParseLine(line, notation);
    var rest = line.slice(p.quote.length + p.indent.length);
    if(q && p.isList)
	rest = autoIndentMarkerText(q) + p.content;
    return p.quote + autoIndentSpaces(columns < 0 ? 0 : columns) + rest;
}

/*
 * 行頭の空白だけを delta 桁動かす (記号も引用の > も見ない。コードの行と項目の続きの行)。
 * 下げるときは行頭に半角スペースを足し、上げるときは最初のタブより前の半角スペースを消す。
 * コードの中のタブはタブのまま残る (CommonMark は項目の分の桁を前のスペースから取る。
 * Makefile などのタブを空白に変えない)。上げるのにスペースが足りないときだけ、タブを桁に
 * 直して割る。
 */
function autoIndentShiftWhitespace(line, delta) {
    if(delta === 0)
	return line;
    if(delta > 0)
	return autoIndentSpaces(delta) + line;
    var leading = /^[ \t]*/.exec(line)[0];
    var spaces = /^ */.exec(leading)[0].length;
    if(-delta <= spaces || spaces === leading.length)
	return line.slice(Math.min(spaces, -delta));
    var columns = autoIndentColumns(leading) + delta;
    return autoIndentSpaces(columns < 0 ? 0 : columns) + line.slice(leading.length);
}

/*
 * Markdown の Tab / Shift+Tab で、lines[first..lastLine] を書き直した行の並び。
 * 動かせないときは null。Tab は上の同じ深さの項目の中身の位置まで、Shift+Tab は
 * 親と同じ位置まで動かす (空行はそのまま)。
 * 選んだ範囲 (endLine まで) の、動かす項目と同じ深さの項目は、移った先の記号に合わせる。
 * その下の子と続きの行は、親の中身の位置が変わった分だけ動かす (記号の幅が変わっても
 * 子のまま)。コードの行は行頭の空白だけを動かし、中の記号や > には触らない。
 */
function autoIndentShiftMarkdown(lines, first, endLine, lastLine, direction) {
    var notation = 'markdown';
    var p0 = autoIndentParseAt(lines, first, notation);
    var depth0 = autoIndentDepth(p0, notation);
    var target;
    if(direction > 0) {
	var sibling = autoIndentPreviousAtDepth(lines, first, depth0, notation);
	if(sibling < 0)
	    return null;
	target = autoIndentChildDepth(autoIndentParseAt(lines, sibling, notation), notation);
    } else {
	var parent = autoIndentFindParent(lines, first, notation);
	if(parent < 0)
	    return depth0 === 0 ? autoIndentUnlistMarkdown(lines, first, endLine, lastLine) : null;
	target = autoIndentDepth(autoIndentParseAt(lines, parent, notation), notation);
    }
    var delta = target - depth0;
    var at = autoIndentPreviousAtDepth(lines, first, target, notation);
    var template = at >= 0 ? autoIndentParseAt(lines, at, notation) : null;

    var childDelta = delta;
    var newLines = [];
    for(var i = first; i <= lastLine; i++) {
	var line = lines[i];
	if(autoIndentIsBlank(line)) {
	    newLines.push(line);
	    continue;
	}
	if(autoIndentCodeAt(lines, i, notation)) {
	    /*
	     * コードブロックは、字下げがあり (項目の中身で)、範囲が確かで、丸ごと動かす範囲に入って
	     * いるときだけ動かす。字下げの無いブロックは箇条書きの外、一部だけ選ばれたブロックは
	     * 開きか閉じの片方だけ動くと離れた所までコードになるので、どちらも動かさない
	     */
	    var code = autoIndentCodeAt(lines, i, notation);
	    var range = code.block ? autoIndentFenceBlock(lines, i, notation) : null;
	    if(range && code.indent > 0 && range.first >= first && range.last <= lastLine &&
	       autoIndentBlockCertain(lines, range, notation))
		newLines.push(autoIndentShiftWhitespace(line, childDelta));
	    else
		newLines.push(line);
	    continue;
	}
	var p = autoIndentParseAt(lines, i, notation);
	if(p.isList && i <= endLine && autoIndentDepth(p, notation) === depth0) {
	    var q = autoIndentAdoptMarker(p, template);
	    template = q;
	    newLines.push(autoIndentRebuildLine(line, target, q, notation));
	    childDelta = autoIndentChildDepth(q, notation, target) - autoIndentChildDepth(p, notation, depth0);
	} else if(p.isList || (p0.isQuote && p.isQuote)) {
	    newLines.push(autoIndentRebuildLine(line, autoIndentColumns(p.indent) + childDelta, null, notation));
	} else if(autoIndentLeadingColumns(line) === 0) {
	    /* 字下げの無い見出しや段落は箇条書きの外。選択に入っていても動かさない */
	    newLines.push(line);
	} else {
	    newLines.push(autoIndentShiftWhitespace(line, childDelta));
	}
    }
    return newLines;
}

/*
 * いちばん外の項目の Shift+Tab: 選んだ範囲の、字下げ 0 の項目の記号 (とチェックボックス) を
 * 外して段落に戻す (spec §11.1)。ほかの行はそのまま。
 */
function autoIndentUnlistMarkdown(lines, first, endLine, lastLine) {
    var notation = 'markdown';
    var newLines = [];
    var changed = false;
    for(var i = first; i <= lastLine; i++) {
	var p = autoIndentParseAt(lines, i, notation);
	if(i <= endLine && !autoIndentCodeAt(lines, i, notation) && p.isList && autoIndentDepth(p, notation) === 0 &&
	   autoIndentPlainContent(p.content, notation)) {
	    newLines.push(p.quote + p.content);
	    changed = true;
	} else {
	    newLines.push(lines[i]);
	}
    }
    return changed ? newLines : null;
}

/*
 * 記号を外した中身を、そのまま段落として置けるか。外すと見出し・箇条書き・引用・表・
 * コードブロック・区切り線などに変わる中身 (「- # x」「- -5度」「-{…}」) は外さない
 * (Shift+Tab で意味を変えない)。
 */
function autoIndentPlainContent(content, notation) {
    if(notation === 'wiki')
	return !/^([-+*:>|,~ \t{]|={4,}|\/\/|\/\*)/.test(content);
    var p = autoIndentParseLine(content, notation);
    return !p.isList && !p.isQuote && !autoIndentHeading(content, notation) && !autoIndentIsTableRow(content) &&
	!autoIndentFence(content) && !/^([-*_])([ \t]*\1){2,}[ \t]*$/.test(content) && !/^[ \t]/.test(content) &&
	!/^(<|:::|\[[^\]]+\]:)/.test(content);
}

/*
 * Wiki 記法の Tab / Shift+Tab で、lines[first..lastLine] を書き直した行の並び。
 * 動かせないときは null。選んだ範囲 (endLine まで) の、最初の項目と同じ深さの項目に
 * 上から順に 1 行ずつ規則を当て (先に動かした行を次の行の「直前の項目」として見る)、
 * その子は記号の頭を親の新しい記号に付け替える。
 *   Tab:       記号が 1 文字増える。移った先の直前の項目があればその記号に合わせ、
 *              無ければ「上の項目の記号 + 自分の種類の文字」(-a / +b の b は -+b)
 *   Shift+Tab: 記号が 1 文字減る。移った先の直前の項目 (親) の記号に合わせ、
 *              無ければ先頭の 1 文字を消す
 */
function autoIndentShiftWiki(lines, first, endLine, lastLine, direction) {
    var notation = 'wiki';
    var work = lines.slice(0);
    var depth0 = autoIndentDepth(autoIndentParseAt(work, first, notation), notation);
    if(direction < 0 && depth0 === 1) {
	/* いちばん外の項目の Shift+Tab: 記号 (とそのあとの空白) を外して段落に戻す */
	var unlisted = false;
	for(var u = first; u <= endLine; u++) {
	    var pu = autoIndentCodeAt(work, u, notation) ? null : autoIndentParseAt(work, u, notation);
	    if(pu && pu.isList && pu.marker.length === 1 && autoIndentPlainContent(pu.content, notation)) {
		work[u] = pu.content;
		unlisted = true;
	    }
	}
	return unlisted ? work.slice(first, lastLine + 1) : null;
    }
    var oldSymbol = null;
    var newSymbol = null;
    for(var i = first; i <= lastLine; i++) {
	if(autoIndentCodeAt(work, i, notation))
	    continue;
	var p = autoIndentParseAt(work, i, notation);
	if(!p.isList)
	    continue;
	var depth = p.marker.length;
	var symbol;
	if(oldSymbol !== null && depth > oldSymbol.length && (i > endLine || depth > depth0)) {
	    /* 動かした項目の子 */
	    symbol = newSymbol + p.marker.slice(oldSymbol.length);
	} else {
	    if(i > endLine)
		break;
	    var at;
	    if(direction > 0) {
		var sibling = autoIndentPreviousAtDepth(work, i, depth, notation);
		if(sibling < 0) {
		    if(i === first)
			return null;
		    continue;
		}
		at = autoIndentPreviousAtDepth(work, i, depth + 1, notation);
		symbol = at >= 0 ? autoIndentParseAt(work, at, notation).marker :
		    autoIndentParseAt(work, sibling, notation).marker + p.marker.charAt(depth - 1);
	    } else {
		if(depth < 2) {
		    if(i === first)
			return null;
		    continue;
		}
		at = autoIndentPreviousAtDepth(work, i, depth - 1, notation);
		symbol = at >= 0 ? autoIndentParseAt(work, at, notation).marker : p.marker.slice(1);
	    }
	    oldSymbol = p.marker;
	    newSymbol = symbol;
	}
	work[i] = symbol + p.space + p.content;
    }
    return work.slice(first, lastLine + 1);
}

/*
 * lines[first..last] を newLines に置き換える置き換え。選択とカーソルは、乗っている行の
 * 長さの増減の分だけずらす (行頭は行頭のまま)。置き換えた行より後ろの位置は、
 * 置き換えた範囲の長さの増減の分だけずらす。
 */
function autoIndentReplaceLines(text, lines, lineStarts, first, last, newLines, start, end) {
    var blockStart = lineStarts[first];
    var blockEnd = lineStarts[last] + lines[last].length;
    var newText = newLines.join('\n');
    var map = function(position) {
	var index = autoIndentLineIndex(text, position);
	if(index < first)
	    return position;
	if(index > last)
	    return position + newText.length - (blockEnd - blockStart);
	var column = position - lineStarts[index];
	var newLine = newLines[index - first];
	if(column > 0)
	    column = Math.min(Math.max(0, column + newLine.length - lines[index].length), newLine.length);
	var result = blockStart;
	for(var j = first; j < index; j++)
	    result += newLines[j - first].length + 1;
	return result + column;
    };
    return autoIndentEdit(blockStart, blockEnd, newText, map(start), map(end));
}

/*
 * Tab で字下げするコードの行なら、Shift+Tab で戻せる字下げの下限の桁。違えば -1 (spec §11.1)。
 *   Markdown: コードブロックの中の行 (引用の中のコードブロックとフロントマターは外す)。
 *             下限は開きの行の字下げ (項目の中のコードブロックを項目の外へ出さない)。
 *             開きと閉じの行は外す (CommonMark では字下げ 3 桁までで、片方だけ 4 桁下げると
 *             ブロックが閉じず、そこから文書の終わりまでがコードになる)
 *   Wiki 記法: 行頭が半角スペースの行 (整形済み)。下限は 1 (空白を全部消すと、
 *             「 *ptr」が見出しに、「 -x」が箇条書きに変わる)
 */
function autoIndentCodeFloor(lines, index, notation) {
    if(notation === 'wiki')
	return lines[index].charAt(0) === ' ' ? 1 : -1;
    var code = autoIndentCodeAt(lines, index, notation);
    return (code && code.kind === 'fence' && !code.edge) ? code.indent : -1;
}

/*
 * コードの行の Tab / Shift+Tab。1 段は 4 桁 (行頭の空白にタブを使っている行ではタブ 1 つ)。
 * Tab: 選択が無ければカーソルの位置に次の 4 の倍数の桁までの空白を入れ、選択があれば
 * かかる行をまとめて 1 段下げる。Shift+Tab: かかる行を前の 4 の倍数の桁まで上げる
 * (下限より浅くしない)。かかる行のうちコードでない行と空行は動かさない。
 * 何も変わらなければ null。
 */
function autoIndentShiftCode(text, lines, lineStarts, start, end, startLine, endLine, notation, direction) {
    var line = lines[startLine];
    var leading;
    if(direction > 0 && start === end) {
	leading = /^[ \t]*/.exec(line)[0];
	var insert = leading.indexOf('\t') >= 0 ? '\t' :
	    autoIndentSpaces(4 - autoIndentColumns(line.slice(0, start - lineStarts[startLine])) % 4);
	return autoIndentEdit(start, start, insert, start + insert.length);
    }
    var newLines = [];
    var changed = false;
    for(var i = startLine; i <= endLine; i++) {
	line = lines[i];
	var floor = autoIndentCodeFloor(lines, i, notation);
	if(floor < 0 || autoIndentIsBlank(line)) {
	    newLines.push(line);
	    continue;
	}
	leading = /^[ \t]*/.exec(line)[0];
	var columns = autoIndentColumns(leading);
	var next = line;
	if(direction > 0) {
	    next = (leading.indexOf('\t') >= 0 ? '\t' : autoIndentSpaces(4 - columns % 4)) + line;
	} else if(leading.indexOf('\t') >= 0) {
	    var tab = leading.indexOf('\t');
	    var candidate = line.slice(0, tab) + line.slice(tab + 1);
	    if(autoIndentLeadingColumns(candidate) >= floor)
		next = candidate;
	} else {
	    var target = columns % 4 === 0 ? columns - 4 : columns - columns % 4;
	    if(target < floor)
		target = floor;
	    if(target < columns)
		next = line.slice(columns - target);
	}
	if(next !== line)
	    changed = true;
	newLines.push(next);
    }
    if(!changed)
	return null;
    return autoIndentReplaceLines(text, lines, lineStarts, startLine, endLine, newLines, start, end);
}

/* lines[index] を含むコードブロックの行の範囲 {first, last} (閉じが無ければ文書の終わりまで) */
function autoIndentFenceBlock(lines, index, notation) {
    var block = autoIndentCodeAt(lines, index, notation).block;
    var first = index;
    var last = index;
    while(first > 0 && autoIndentCodeAt(lines, first - 1, notation) &&
	  autoIndentCodeAt(lines, first - 1, notation).block === block)
	first--;
    while(last + 1 < lines.length && autoIndentCodeAt(lines, last + 1, notation) &&
	  autoIndentCodeAt(lines, last + 1, notation).block === block)
	last++;
    return {first: first, last: last};
}

/*
 * コードブロックの範囲 (autoIndentFenceBlock()) が CommonMark の解釈と確かに合うか。合わない
 * ブロックを丸ごと動かすと、離れた所までコードになったり、コードでなくなったりする。
 *   - 閉じの行がある (閉じが無いと、表の上では文書の終わりまでがブロックになる)
 *   - 閉じの行に > が付いていない、字下げが開きの行 + 3 桁まで (それ以外は閉じではなく中身)
 *   - 開きの行が下がっているとき、中と閉じの行が開きの行より浅くない (浅い行で項目が終わり、
 *     ブロックはそこで閉じている)
 */
function autoIndentBlockCertain(lines, range, notation) {
    var opener = autoIndentCodeAt(lines, range.first, notation);
    var closer = autoIndentCodeAt(lines, range.last, notation);
    if(range.last === range.first || !closer || !closer.edge)
	return false;
    var last = lines[range.last];
    if(opener.kind === 'fence' && /^[ \t]*>/.test(last))
	return false;
    if(autoIndentLeadingColumns(last) > opener.indent + 3)
	return false;
    if(opener.indent > 0) {
	for(var i = range.first + 1; i <= range.last; i++) {
	    if(!autoIndentIsBlank(lines[i]) && autoIndentLeadingColumns(lines[i]) < opener.indent)
		return false;
	}
    }
    return true;
}

/*
 * コードブロック (開きの行 opener) を入れられる段の桁の並び (浅い順)。すぐ上の項目とその親たちの
 * 中身の位置。すぐ上の項目は、上へたどって空行・字下げのある続きの行・字下げのあるコードの行を
 * 飛ばして最初に見つかる項目。字下げの無い箇条書きでない行・引用・字下げの無いコードブロックに
 * 当たったら項目は無い (空の並び)。
 */
function autoIndentBlockLevels(lines, opener, notation) {
    var item = -1;
    for(var i = opener - 1; i >= 0; i--) {
	if(autoIndentIsBlank(lines[i]))
	    continue;
	var code = autoIndentCodeAt(lines, i, notation);
	if(code) {
	    if(code.indent > 0)
		continue;
	    break;
	}
	var p = autoIndentParseAt(lines, i, notation);
	/* 引用の中の項目は、引用の外のブロックを入れる先ではない */
	if(p.isQuote)
	    break;
	if(p.isList) {
	    item = i;
	    break;
	}
	if(autoIndentLeadingColumns(lines[i]) === 0)
	    break;
    }
    var levels = [];
    for(var j = item; j >= 0; j = autoIndentFindParent(lines, j, notation))
	levels.unshift(autoIndentChildDepth(autoIndentParseAt(lines, j, notation), notation));
    return levels;
}

/*
 * コードブロックの開き・閉じの行の Tab / Shift+Tab (spec §12.2)。開きから閉じまでを丸ごと、
 * 段 (autoIndentBlockLevels() と字下げ 0) の 1 つ深い (浅い) 位置へ動かす。開きと閉じと中の行を
 * 同じ桁だけ動かすので、片方だけ下がってブロックが閉じなくなることは無い。空行はそのまま。
 * 範囲が確かでないブロック (autoIndentBlockCertain()) と、動かせないときは null。
 */
function autoIndentShiftBlock(text, lines, lineStarts, start, end, index, notation, direction) {
    var range = autoIndentFenceBlock(lines, index, notation);
    if(!autoIndentBlockCertain(lines, range, notation))
	return null;
    var current = autoIndentCodeAt(lines, range.first, notation).indent;
    var levels = autoIndentBlockLevels(lines, range.first, notation);
    var target = -1;
    var k;
    if(direction > 0) {
	for(k = 0; k < levels.length; k++) {
	    if(levels[k] > current) {
		target = levels[k];
		break;
	    }
	}
    } else {
	levels.unshift(0);
	for(k = 0; k < levels.length; k++) {
	    if(levels[k] < current && levels[k] > target)
		target = levels[k];
	}
    }
    if(target < 0)
	return null;
    var newLines = [];
    for(k = range.first; k <= range.last; k++)
	newLines.push(autoIndentIsBlank(lines[k]) ? lines[k] : autoIndentShiftWhitespace(lines[k], target - current));
    return autoIndentReplaceLines(text, lines, lineStarts, range.first, range.last, newLines, start, end);
}

/* 表の行 (行頭の空白のあとが |) */
function autoIndentIsTableRow(line) {
    return /^[ \t]*\|/.test(line);
}

/*
 * 表の行のセル。[{start, end}] (行の中の位置。end は次の | の位置)。区切りに数えないもの:
 * 逃がした \| (Markdown) と &| (Wiki 記法)、[[…]] の中の | (NextForm の Markdown では
 * [[ページ|表示]] が 1 つのセルに収まる)。Wiki 記法の最後の | のあとは書式でセルではない。
 * Markdown の最後の | のあとに文字があれば、それも 1 つのセル。
 */
function autoIndentTableCells(line, notation) {
    var separators = [];
    for(var i = 0; i < line.length; i++) {
	var c = line.charAt(i);
	if((c === '\\' && notation === 'markdown') || (c === '&' && notation === 'wiki')) {
	    i++;
	    continue;
	}
	if(c === '[' && line.charAt(i + 1) === '[') {
	    var close = line.indexOf(']]', i + 2);
	    if(close >= 0) {
		i = close + 1;
		continue;
	    }
	}
	if(c === '|')
	    separators.push(i);
    }
    var cells = [];
    for(var k = 0; k + 1 < separators.length; k++)
	cells.push({start: separators[k] + 1, end: separators[k + 1]});
    var last = separators[separators.length - 1];
    if(notation === 'markdown' && separators.length > 0 && !autoIndentIsBlank(line.slice(last + 1)))
	cells.push({start: last + 1, end: line.length});
    return cells;
}

/* Markdown の表の区切りの行 (| --- | :---: |) */
function autoIndentIsDelimiterRow(line, notation) {
    if(notation !== 'markdown')
	return false;
    var cells = autoIndentTableCells(line, notation);
    if(cells.length === 0)
	return false;
    for(var i = 0; i < cells.length; i++) {
	if(!/^[ \t]*:?-+:?[ \t]*$/.test(line.slice(cells[i].start, cells[i].end)))
	    return false;
    }
    return true;
}

/* セルの中身 (両端の空白を除く) を選ぶ置き換え。空のセルは中にカーソルを置く */
function autoIndentSelectCell(lineStart, line, cell, start) {
    var s = cell.start;
    var e = cell.end;
    while(s < e && /[ \t]/.test(line.charAt(s)))
	s++;
    while(e > s && /[ \t]/.test(line.charAt(e - 1)))
	e--;
    if(s === e)
	s = e = Math.min(cell.start + 1, cell.end);
    return autoIndentEdit(start, start, '', lineStart + s, lineStart + e);
}

/*
 * 表の行の Tab / Shift+Tab: 次の (前の) セルへ移り、中身を選ぶ。行の端では次の (前の) 行の
 * 最初の (最後の) セルへ。Markdown の区切りの行はセルとして選ばずに飛ばす。表の外へは
 * 出ない (null)。
 */
function autoIndentTableMove(lines, lineStarts, index, column, direction, notation, start) {
    var line = lines[index];
    var cells = autoIndentTableCells(line, notation);
    var current;
    if(autoIndentIsDelimiterRow(line, notation)) {
	current = direction > 0 ? cells.length : -1;
    } else {
	current = (cells.length > 0 && column < cells[0].start) ? -1 : cells.length;
	for(var k = 0; k < cells.length; k++) {
	    if(column >= cells[k].start && column <= cells[k].end) {
		current = k;
		break;
	    }
	}
	var target = current + direction;
	if(target >= 0 && target < cells.length)
	    return autoIndentSelectCell(lineStarts[index], line, cells[target], start);
    }
    var step = direction > 0 ? 1 : -1;
    var j = index + step;
    while(j >= 0 && j < lines.length && autoIndentIsTableRow(lines[j]) && autoIndentIsDelimiterRow(lines[j], notation))
	j += step;
    if(j < 0 || j >= lines.length || !autoIndentIsTableRow(lines[j]) || autoIndentCodeAt(lines, j, notation))
	return null;
    var other = autoIndentTableCells(lines[j], notation);
    if(other.length === 0)
	return null;
    return autoIndentSelectCell(lineStarts[j], lines[j], other[step > 0 ? 0 : other.length - 1], start);
}

/*
 * 見出しの行なら {at: 記号の並びの終わりの位置, count: 記号の数, mark: 記号, max: 上限 (0 は無し)}。
 *   Markdown: ^ {0,3}#{1,6} のあとが空白か行末 (#タグ・#1・4 桁下げた行は見出しではない)
 *   Wiki 記法: 行頭の * の並び。*\/ (複数行のコメントの閉じ) は外す (**\/ にするとコメントが
 *              閉じず、そこから後ろが表示から消える)
 */
function autoIndentHeading(line, notation) {
    var m;
    if(notation === 'wiki') {
	m = /^\*+/.exec(line);
	if(!m || line.charAt(m[0].length) === '/')
	    return null;
	return {at: m[0].length, count: m[0].length, mark: '*', max: 0};
    }
    m = /^( {0,3})(#{1,6})([ \t]|$)/.exec(line);
    if(!m)
	return null;
    return {at: m[1].length + m[2].length, count: m[2].length, mark: '#', max: 6};
}

/*
 * 段落の行か (Tab で箇条書きの項目にする行。spec §11.1)。空行・コードの行・箇条書き・引用・
 * 表・見出しと、次の行は外す。Markdown: 区切り線、下線の見出し (setext) の下線の行と文の行、
 * HTML のブロックらしい行 (<)、折りたたみなどの囲み (:::)、リンクと脚注の定義 ([x]:)。
 * Wiki 記法: 整形済み (行頭の空白)、定義の箇条書き (:)、見出し (*)、表 (| と CSV の ,)、~ の行、
 * { で始まる行と { で複数行を開く行 (&pre{ など。記号を付けると囲みが項目の外に出る)、
 * 区切り線 (====)、コメント (// /*)。
 */
function autoIndentIsParagraphLine(lines, index, notation) {
    var line = lines[index];
    if(autoIndentIsBlank(line) || autoIndentCodeAt(lines, index, notation))
	return false;
    if(autoIndentIsTableRow(line) || autoIndentHeading(line, notation))
	return false;
    var p = autoIndentParseAt(lines, index, notation);
    if(p.isList || p.isQuote)
	return false;
    if(notation === 'wiki')
	return !/^([ \t:*|,~{]|={4,}|\/\/|\/\*)/.test(line) && autoIndentWikiBraceStep(line, 0) === 0;
    var rest = line.slice(p.indent.length);
    var next = index + 1 < lines.length ? lines[index + 1] : '';
    return !/^([-*_])([ \t]*\1){2,}[ \t]*$/.test(rest) && !/^(=+|-+)[ \t]*$/.test(rest) &&
	!/^ {0,3}(=+|-+)[ \t]*$/.test(next) &&
	!/^</.test(rest) && !/^:::/.test(rest) && !/^\[[^\]]+\]:/.test(rest);
}

/*
 * Tab (direction が 1) / Shift+Tab (-1) を押したときの置き換え (spec §11.1)。
 * Tab はいつも欄の中で働き、「1 段深く」(Shift+Tab は「1 段浅く」) にそろえる。選択
 * (無ければカーソルの行) を次の順に見て、最初に当たったもので決める。
 *   1. 箇条書きの項目を含む: 段を変える (いちばん外の Shift+Tab は段落に戻す)
 *   2. コードの行: 字下げ。コードブロックの開き・閉じの行 (1 行の中の選択) なら、ブロックを
 *      丸ごと上の項目に出し入れする (spec §12.2)
 *   3. 表の行 (1 行の中の選択): 次の (前の) セルへ
 *   4. 見出しの行 (1 行の中の選択): 段を変える
 *   5. 段落の行: Tab で箇条書きの項目にする
 *   6. それ以外: 何もしない (キーは飲み込む)
 * Markdown と Wiki 記法の欄では null を返さない (欄の外へは Esc → Tab で出る)。
 * 本文を変えないときは、キーを飲み込むだけの置き換え (from == to、text == '') を返す。
 */
function autoIndentShift(text, start, end, notation, direction) {
    if(notation !== 'markdown' && notation !== 'wiki')
	return null;
    var lines = text.split('\n');
    var startLine = autoIndentLineIndex(text, start);
    var endLine = autoIndentLineIndex(text, end);
    var lineStarts = [];
    for(var k = 0, offset = 0; k < lines.length; k++) {
	lineStarts.push(offset);
	offset += lines[k].length + 1;
    }
    /* 次の行の頭で終わる選択は、その行を含めない */
    if(endLine > startLine && end === lineStarts[endLine])
	endLine--;
    var swallow = autoIndentEdit(start, start, '', start, end);
    var i;

    /* 1. 箇条書きの項目 */
    var isItem = function(index) {
	return !autoIndentCodeAt(lines, index, notation) && autoIndentParseAt(lines, index, notation).isList;
    };
    var first = -1;
    for(i = startLine; i <= endLine; i++) {
	if(isItem(i)) {
	    first = i;
	    break;
	}
    }
    if(first >= 0) {
	/* 選んだ範囲の最後の項目の子までを動かす */
	var lastLine = endLine;
	for(i = endLine; i >= first; i--) {
	    if(isItem(i)) {
		lastLine = Math.max(endLine, autoIndentSubtreeEnd(lines, i, notation));
		break;
	    }
	}
	var shifted = (notation === 'wiki' ? autoIndentShiftWiki : autoIndentShiftMarkdown)(
	    lines, first, endLine, lastLine, direction);
	if(shifted === null)
	    return swallow;
	return autoIndentReplaceLines(text, lines, lineStarts, first, lastLine, shifted, start, end);
    }

    /* 2. コードの行 (選択がコードの行を含めば、そのコードの行だけを動かす) */
    for(i = startLine; i <= endLine; i++) {
	if(autoIndentCodeFloor(lines, i, notation) >= 0)
	    return autoIndentShiftCode(text, lines, lineStarts, start, end, startLine, endLine, notation, direction) ||
		swallow;
    }
    /* 2b. コードブロックの開き・閉じの行 (1 行の中の選択): ブロックを丸ごと項目に出し入れする */
    if(startLine === endLine) {
	var edge = autoIndentCodeAt(lines, startLine, notation);
	if(edge && edge.kind === 'fence' && edge.edge)
	    return autoIndentShiftBlock(text, lines, lineStarts, start, end, startLine, notation, direction) || swallow;
    }

    var line = lines[startLine];
    var lineStart = lineStarts[startLine];
    if(startLine === endLine && !autoIndentCodeAt(lines, startLine, notation)) {
	/* 3. 表の行 */
	if(autoIndentIsTableRow(line))
	    return autoIndentTableMove(lines, lineStarts, startLine, start - lineStart, direction, notation, start) ||
		swallow;
	/* 4. 見出しの行 */
	var heading = autoIndentHeading(line, notation);
	if(heading) {
	    var at = lineStart + heading.at;
	    var move = function(position, delta) {
		return position >= at ? position + delta : position;
	    };
	    if(direction > 0) {
		if(heading.max && heading.count >= heading.max)
		    return swallow;
		return autoIndentEdit(at, at, heading.mark, move(start, 1), move(end, 1));
	    }
	    if(heading.count <= 1)
		return swallow;
	    return autoIndentEdit(at - 1, at, '', move(start, -1), move(end, -1));
	}
    }

    /* 5. 段落の行 (Tab で項目にする) */
    if(direction > 0) {
	var marker = notation === 'wiki' ? '-' : '- ';
	var any = false;
	for(i = startLine; i <= endLine; i++) {
	    if(autoIndentIsBlank(lines[i]))
		continue;
	    if(!autoIndentIsParagraphLine(lines, i, notation))
		return swallow;
	    any = true;
	}
	if(!any)
	    return swallow;
	if(start === end) {
	    var position = lineStart + /^[ \t]*/.exec(line)[0].length;
	    return autoIndentEdit(position, position, marker, start >= position ? start + marker.length : start);
	}
	var newLines = [];
	for(i = startLine; i <= endLine; i++) {
	    var leading = /^[ \t]*/.exec(lines[i])[0];
	    newLines.push(autoIndentIsBlank(lines[i]) ? lines[i] : leading + marker + lines[i].slice(leading.length));
	}
	return autoIndentReplaceLines(text, lines, lineStarts, startLine, endLine, newLines, start, end);
    }
    return swallow;
}

/*
 * ここから下はキーの入口 (DOM に触る)。
 *
 * 部分編集で効かせるのは、行頭から始まる塊を開いた欄だけ (表の 1 行 TR は行頭の | から始まる)。表のセル (TD・TH)、
 * 定義の箇条書きの語と説明 (DT・DD)、テンプレートの値などの文中の要素 (SPAN など) は
 * 行の途中から切り出すので外す (「-5度」のような値を箇条書きと取り違えないように)。
 */
var AUTO_INDENT_BLOCK_TAGS = ['SECTION', 'ARTICLE', 'DIV', 'P', 'LI', 'UL', 'OL', 'PRE', 'BLOCKQUOTE',
			      'TABLE', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'DETAILS', 'DL', 'FIGURE'];

/*
 * 欄の記法 ('markdown' / 'wiki')。効かせない欄なら null。キーを押したときに見る
 * (部分編集の欄は、種別のクラスと開いた要素 editElement が欄を作ったあとで付く)。
 * 種別のクラスが無い欄 (参照ページの差し込み) と文字だけのページ (type_text) は null。
 */
function autoIndentNotation(textarea) {
    var form = textarea.form;
    if(!form)
	return null;
    var classes = ' ' + form.className + ' ';
    var notation = classes.indexOf(' type_markdown ') >= 0 ? 'markdown' :
	(classes.indexOf(' type_wiki ') >= 0 ? 'wiki' : null);
    if(notation === null)
	return null;
    if(form.editElement && AUTO_INDENT_BLOCK_TAGS.indexOf(form.editElement.tagName) < 0)
	return null;
    return notation;
}

/*
 * 置き換えを欄に入れる。execCommand で入れると、手で打ったのと同じく Ctrl+Z 1 回で
 * 戻せ、input イベントも出る。使えないブラウザでは値を代入する (Ctrl+Z の履歴は切れる)。
 * 本文を変えたときは autoIndentInserted を立てる (補完の窓が、入れた記号に反応しないように)。
 */
function autoIndentApply(textarea, edit) {
    if(edit.from === edit.to && edit.text === '') {
	textarea.setSelectionRange(edit.selectionStart, edit.selectionEnd);
	return;
    }
    var before = textarea.value;
    var expected = before.slice(0, edit.from) + edit.text + before.slice(edit.to);
    var done = false;
    textarea.setSelectionRange(edit.from, edit.to);
    try {
	if(edit.text === '')
	    done = document.execCommand('delete', false, null);
	else
	    done = document.execCommand('insertText', false, edit.text);
    } catch(e) {
	done = false;
    }
    if(!done || textarea.value !== expected)
	textarea.value = expected;
    textarea.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    textarea.autoIndentInserted = true;
}

function autoIndentKeydown(textarea, event) {
    var key = event.key || ({13: 'Enter', 9: 'Tab', 27: 'Escape'})[event.keyCode] || '';
    /* Shift などを単独で押したのは数えない (Esc のあとの Shift+Tab で前の欄へ移れるように) */
    if(key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta')
	return;
    var isEscape = key === 'Escape' || key === 'Esc';
    /* 部分編集の Esc の 1 回目のあとにほかのキーを押したら、次の Esc はまた 1 回目 (wikiEditEscape()) */
    if(!isEscape && textarea.form)
	textarea.form.escapeArmed = false;
    if(isEscape) {
	/*
	 * Esc → Tab で欄の外へ (spec §11.2)。補完の窓を閉じた Esc (補完が先に使う) と、
	 * 日本語入力の変換を取り消す Esc では準備しない
	 */
	textarea.autoIndentReleased = !event.defaultPrevented && !event.isComposing && event.keyCode != 229;
	return;
    }
    var released = textarea.autoIndentReleased;
    textarea.autoIndentReleased = false;
    if(released && key === 'Tab')
	return;

    if(configGet('autoIndentEnable') != 'true')
	return;
    /* 補完の窓が Enter を使ったとき */
    if(event.defaultPrevented)
	return;
    /* 日本語入力の変換中 (Safari は確定の Enter で isComposing が false になり、keyCode が 229 になる) */
    if(event.isComposing || event.keyCode == 229)
	return;
    if(event.ctrlKey || event.altKey || event.metaKey)
	return;
    if(key !== 'Enter' && key !== 'Tab')
	return;
    var notation = autoIndentNotation(textarea);
    if(notation === null)
	return;

    var edit;
    if(key === 'Enter' && event.shiftKey)
	/* Shift+Enter: 箇条書きの項目の行では同じ項目の中で改行、ほかはふつうの改行 */
	edit = autoIndentSoftBreak(textarea.value, textarea.selectionStart, textarea.selectionEnd, notation);
    else if(key === 'Enter')
	edit = autoIndentNewline(textarea.value, textarea.selectionStart, textarea.selectionEnd, notation);
    else
	edit = autoIndentShift(textarea.value, textarea.selectionStart, textarea.selectionEnd, notation,
			       event.shiftKey ? -1 : 1);
    if(edit === null)
	return;
    event.preventDefault();
    autoIndentApply(textarea, edit);
}

/*
 * 最初の 1 回だけ、Tab の使い方と欄の外への出方を案内する (クッキー tab_info。ダブルクリックの
 * 案内 partial_edit_info と同じ仕組み)。Tab を横取りしない欄と、個人設定で切ったときは出さない。
 */
function autoIndentHint(textarea) {
    if(cookieGet('tab_info') || configGet('autoIndentEnable') != 'true' || autoIndentNotation(textarea) === null)
	return;
    messagesAdd('info', l('In the edit box, Tab works on lists, tables, headings and code. To leave the box, press Esc and then Tab.'));
    cookieSetLong('tab_info', 'true');
}

/* 編集欄に Enter / Tab / Esc の処理を付ける。何度呼んでも 1 回だけ付く */
Element.prototype.autoIndentSetup = function() {
    var textarea = this;
    if(textarea.autoIndentObserved)
	return;
    textarea.autoIndentObserved = true;
    textarea.observe('keydown', function(event) {
	autoIndentKeydown(textarea, event);
    });
    /*
     * Esc → Tab の準備と、部分編集の Esc の 1 回目は、クリックしたとき・欄から離れたとき・
     * キーを使わずに書き換えたとき (右クリックの貼り付け、ドラッグで落とす) に取り消す
     */
    var cancel = function() {
	textarea.autoIndentReleased = false;
	if(textarea.form)
	    textarea.form.escapeArmed = false;
    };
    textarea.observe('click', cancel);
    textarea.observe('blur', cancel);
    textarea.observe('input', function() {
	if(textarea.form)
	    textarea.form.escapeArmed = false;
    });
    textarea.observe('focus', function() {
	autoIndentHint(textarea);
    });
}

var LANGUAGE = {
    'ja' : {
	'Select all': 'すべて選択',
	'Sun': '日',
	'Mon': '月',
	'Tue': '火',
	'Wed': '水',
	'Thu': '木',
	'Fri': '金',
	'Sat': '土',
	'Date': '日付', 
	'Today': '今日', 
	'Yesterday': '昨日', 
	'Tomorrow': '明日', 
	'Save': '保存',
	'Save and edit': '保存して編集続行',
	'Cancel': 'キャンセル',
	'Deleted': '削除',
	'Striked': '打消',
	'Edited': '編集',
	'Replace': '置換',
	'Quote': '引用',
	'Include': '埋込',
	'Summary': '目次',
	'Tools': 'ツール',
	'Page name': 'ページ名',
	'Insert an item': '項目を追加',
	'Insert a child item': '子項目を追加',
	'Browse': '参照',
        'Preferences': '個人設定',
	'Before': '前に',
	'Change': '変更',
	'Show' : '表示',
	'Load' : '読み込む',
	'Selected items will be': '選択した項目を',
	'Quotationize or Preformation the selection.': '選択範囲を引用文または整形済みにする',
	'Replace the word in the selection': '選択範囲の文字を置換',
	'Embed the attachment file': '添付ファイルを埋め込む',
	'No file type sub page.': '添付ファイルはありません．',
	'Input regex for matching': '置換する対象(正規表現)',
	'Input replacement (\'$1\' means backreference)': '置換する文字列($1で後方参照可能)',
	'Specified page does not exist.': '指定されたページが存在しません．',
	'You have no permission to edit this page.': 'このページを編集する権限がありません．',
	'This page was locked.': 'このページはロックされています．',
	'This page has been changed. Please reload.': 'このページは他から編集されています．リロードして下さい',
	'This page is not editable.': '編集できるページではありません．',
	'Unkown status code: ': '不明なステータス: ',
	'You are editing other part of this page.': '他の部分を編集中です．',
	'You have unsaved changes.' : '保存されていない変更箇所があります．',
	'Can\'t sort rowspaned table.': '縦に連結された表はソートできません．',
	'You can edit this page by double-clicking, too.': '編集したい部分をダブルクリックしても編集が開始できます．',

	'You can click a comment to reply.': '親コメントをクリックで返信になります．',
	'You can click a parent item.': '親項目をクリックで選択できます．',
	'Click to reply': 'クリックで返信',
	'Click to insert as a child': 'クリックで子項目を追加',
	'Reply content': '返信内容',
	'Content of child item': '子項目の内容',
	'Reply to selected comment' : '選択したコメントに返信',
	'Reply to selected item' : '選択した項目の子として追加',
	'Select a location': '位置指定',
	'Abort': 'やめる',
	'Back': '戻す',

	'The passwords do not match.': 'パスワードが一致しません．',

	'Editing preferences (saved in the browser)': '編集設定 (ブラウザに保存されます)',
	'Enable wiki notation completion': 'Wiki記法の補完機能を使用する',
	'Assist formatting with Enter and Tab': 'EnterとTabで書式を補助する',
	'Press Tab to leave the edit box, or Esc again to discard the changes and close it.':
	'Tabで欄の外へ移ります．もう一度Escを押すと変更を捨てて閉じます．',
	'In the edit box, Tab works on lists, tables, headings and code. To leave the box, press Esc and then Tab.':
	'編集欄のTabは，箇条書き・表・見出し・コードに使います．欄の外へ移るには，Escを押してからTabを押します．',
	'Edit by double click': 'ダブルクリックで編集',
	'Edit by Alt+click': 'Alt+クリックで編集',
	'Edit by Control+click': 'Control+クリックで編集',

	'Site menu': 'サイトメニュー',
	'Page menu': 'ページメニュー'
    }
};

function l(key) {
    if((typeof LANGUAGE[LANG]) === 'undefined' || (typeof LANGUAGE[LANG][key]) === 'undefined')
	return key;
    return LANGUAGE[LANG][key];
}

Element.observe(window, 'load', function() {
    messagesPositionUpdate();
    if(messagesElement.adjust)
	messagesElement.adjust();
});
Event.observe(document, 'dom:loaded', main);
