/*
 * 編集欄のオートインデントの検査の表 (tests/editor.sh・runner.js)。
 * 振る舞いの正本は docs/development/design-editor-autoindent.md §4・§11・§12。
 *
 * [名前, 記法, キー, 前, 期待, (省略可) {maxMs: 数}]
 *   記法: 'markdown' | 'wiki'
 *   キー: 'Enter' | 'S-Enter' (Shift+Enter) | 'Tab' | 'S-Tab' (Shift+Tab)
 *   前・期待: ‸ がカーソル、⟦ ⟧ が選択
 *   期待の 'pass' は「横取りしない (関数が null を返す)」、'swallow' は
 *   「キーは飲み込むが本文は変えない (from == to かつ text == '')」
 */

/* 長いページ (コードブロック 1 つと箇条書き 5000 行)。先頭から数える処理が重くならないこと */
var LONG_MD = (function() {
    var lines = ['```', 'code', '```'];
    for(var i = 1; i <= 5000; i++)
	lines.push('- item ' + i);
    return lines.join('\n') + '\n';
})();

/* Wiki 記法の長いページ (&pre{…} の囲み 1 つと箇条書き 5000 行) */
var LONG_WIKI = (function() {
    var lines = ['&pre{', 'code', '}'];
    for(var i = 1; i <= 5000; i++)
	lines.push('-item ' + i);
    return lines.join('\n') + '\n';
})();

var CASES = [
    /* Markdown の Enter (spec §4.2) */
    ['md-enter-bullet',        'markdown', 'Enter', '- a‸', '- a\n- ‸'],
    ['md-enter-star',          'markdown', 'Enter', '* a‸', '* a\n* ‸'],
    ['md-enter-split',         'markdown', 'Enter', '- ab‸cd', '- ab\n- ‸cd'],
    ['md-enter-middle',        'markdown', 'Enter', '- a‸\n- b', '- a\n- ‸\n- b'],
    ['md-enter-nested',        'markdown', 'Enter', '- x\n  - a‸', '- x\n  - a\n  - ‸'],
    ['md-enter-ordered',       'markdown', 'Enter', '1. a‸', '1. a\n1. ‸'],
    ['md-enter-ordered-paren', 'markdown', 'Enter', '9) a‸', '9) a\n1) ‸'],
    ['md-enter-ordered-space', 'markdown', 'Enter', '1.  a‸', '1.  a\n1.  ‸'],
    ['md-enter-task',          'markdown', 'Enter', '- [x] a‸', '- [x] a\n- [ ] ‸'],
    ['md-enter-quote',         'markdown', 'Enter', '> a‸', '> a\n> ‸'],
    ['md-enter-quote-list',    'markdown', 'Enter', '> - a‸', '> - a\n> - ‸'],
    ['md-enter-tab-indent',    'markdown', 'Enter', '- x\n\t- a‸', '- x\n\t- a\n    - ‸'],
    ['md-enter-emoji',         'markdown', 'Enter', '- 😀あ‸', '- 😀あ\n- ‸'],
    ['md-enter-empty-nested',  'markdown', 'Enter', '- a\n  - ‸', '- a\n- ‸'],
    ['md-enter-empty-adopt',   'markdown', 'Enter', '1. a\n   - ‸', '1. a\n1. ‸'],
    ['md-enter-empty-top',     'markdown', 'Enter', '- a\n- ‸', '- a\n\n‸'],
    ['md-enter-empty-task',    'markdown', 'Enter', '- a\n- [ ] ‸', '- a\n\n‸'],
    ['md-enter-empty-quote',   'markdown', 'Enter', '> a\n> ‸', '> a\n\n‸'],
    ['md-enter-empty-partial', 'markdown', 'Enter', '  - 子\n  - ‸', '  - 子\n\n‸'],
    ['md-enter-indented-para', 'markdown', 'Enter', '- a\n\n  b‸', '- a\n\n  b\n  ‸'],
    ['md-enter-blank-ws',      'markdown', 'Enter', '- a\n  ‸', 'pass'],
    ['md-enter-fence',         'markdown', 'Enter', '```\n  code‸', '```\n  code\n  ‸'],
    ['md-enter-fence-list',    'markdown', 'Enter', '```\n- x‸', 'pass'],
    ['md-enter-fence-closed',  'markdown', 'Enter', '```\nx\n```\n- a‸', '```\nx\n```\n- a\n- ‸'],
    ['md-enter-tilde-fence',   'markdown', 'Enter', '~~~\n- x‸', 'pass'],
    ['md-enter-frontmatter',   'markdown', 'Enter', '---\ntags:\n  - a‸\n---', '---\ntags:\n  - a\n  ‸\n---'],
    ['md-enter-fm-empty',      'markdown', 'Enter', '---\ntags:\n  - ‸\n---', '---\ntags:\n  - \n  ‸\n---'],
    ['md-enter-hr',            'markdown', 'Enter', 'a\n\n---‸', 'pass'],
    ['md-enter-hr-star',       'markdown', 'Enter', 'a\n\n* * *‸', 'pass'],
    ['md-enter-hr-dash',       'markdown', 'Enter', 'a\n\n- - -‸', 'pass'],
    ['md-enter-dash-only',     'markdown', 'Enter', 'a\n-‸', 'pass'],
    ['md-enter-num-midpara',   'markdown', 'Enter', 'これは\n2024. 年‸', 'pass'],
    ['md-enter-num-afterblank','markdown', 'Enter', 'これは\n\n2024. 年‸', 'これは\n\n2024. 年\n1. ‸'],
    ['md-enter-one-midpara',   'markdown', 'Enter', 'これは\n1. 年‸', 'これは\n1. 年\n1. ‸'],
    ['md-enter-before-marker', 'markdown', 'Enter', '‸- a', 'pass'],
    ['md-enter-in-marker',     'markdown', 'Enter', '-‸ a', 'pass'],
    ['md-enter-selection',     'markdown', 'Enter', '- ⟦ab⟧', 'pass'],
    ['md-enter-fullwidth',     'markdown', 'Enter', '　段落‸', 'pass'],
    ['md-enter-plain',         'markdown', 'Enter', 'abc‸', 'pass'],
    ['md-enter-empty-text',    'markdown', 'Enter', '‸', 'pass'],
    ['md-enter-long',          'markdown', 'Enter', LONG_MD + '- a‸', LONG_MD + '- a\n- ‸', {maxMs: 50}],

    /* Markdown の Tab / Shift+Tab (spec §4.2) */
    ['md-tab-basic',           'markdown', 'Tab',   '- a\n- b‸', '- a\n  - b‸'],
    ['md-tab-caret-mid',       'markdown', 'Tab',   '- a\n- b‸c', '- a\n  - b‸c'],
    ['md-tab-under-ordered',   'markdown', 'Tab',   '1. a\n- b‸', '1. a\n   - b‸'],
    ['md-tab-ordered-self',    'markdown', 'Tab',   '1. a\n2. b‸', '1. a\n   1. b‸'],
    ['md-tab-adopt',           'markdown', 'Tab',   '- a\n  * x\n- b‸', '- a\n  * x\n  * b‸'],
    ['md-tab-no-parent',       'markdown', 'Tab',   '- a‸', 'swallow'],
    ['md-tab-subtree',         'markdown', 'Tab',   '- a\n- b‸\n  - c\n- d', '- a\n  - b‸\n    - c\n- d'],
    ['md-tab-heading-stop',    'markdown', 'Tab',   '## A\n- a\n## B\n- b‸', 'swallow'],
    ['md-tab-blank-between',   'markdown', 'Tab',   '- a\n\n- b‸', '- a\n\n  - b‸'],
    ['md-tab-paragraph',       'markdown', 'Tab',   'text‸', '- text‸'],
    ['md-tab-quote-only',      'markdown', 'Tab',   '> a‸', 'swallow'],
    ['md-tab-in-fence',        'markdown', 'Tab',   '```\n- a\n- b‸', '```\n- a\n- b ‸'],
    ['md-tab-partial',         'markdown', 'Tab',   '  - 子‸', 'swallow'],
    ['md-stab-basic',          'markdown', 'S-Tab', '- a\n  - b‸', '- a\n- b‸'],
    ['md-stab-adopt-parent',   'markdown', 'S-Tab', '1. a\n   - b‸', '1. a\n1. b‸'],
    ['md-stab-top',            'markdown', 'S-Tab', '- a‸', 'a‸'],
    ['md-stab-partial',        'markdown', 'S-Tab', '  - 子‸', 'swallow'],
    ['md-stab-subtree',        'markdown', 'S-Tab', '- a\n  - b‸\n    - c', '- a\n- b‸\n  - c'],
    ['md-stab-tabchar',        'markdown', 'S-Tab', '- a\n\t- b‸', '- a\n- b‸'],
    ['md-tab-multi',           'markdown', 'Tab',   '- a\n⟦- b\n- c⟧', '- a\n⟦  - b\n  - c⟧'],
    ['md-tab-multi-midline',   'markdown', 'Tab',   '- a\n- b⟦b\n- c⟧c', '- a\n  - b⟦b\n  - c⟧c'],
    ['md-tab-multi-blank',     'markdown', 'Tab',   '- a\n⟦- b\n\n- c⟧', '- a\n⟦  - b\n\n  - c⟧'],
    ['md-tab-multi-nolist',    'markdown', 'Tab',   '⟦a\nb⟧', '⟦- a\n- b⟧'],
    ['md-tab-long',            'markdown', 'Tab',   LONG_MD + '- a\n- b‸', LONG_MD + '- a\n  - b‸', {maxMs: 50}],

    /* Wiki 記法 (spec §4.3) */
    ['wiki-enter-bullet',      'wiki', 'Enter', '-a‸', '-a\n-‸'],
    ['wiki-enter-space',       'wiki', 'Enter', '- a‸', '- a\n- ‸'],
    ['wiki-enter-mixed',       'wiki', 'Enter', '-a\n-+b‸', '-a\n-+b\n-+‸'],
    ['wiki-enter-split',       'wiki', 'Enter', '--ab‸cd', '--ab\n--‸cd'],
    ['wiki-enter-empty-deep',  'wiki', 'Enter', '-a\n--‸', '-a\n-‸'],
    ['wiki-enter-empty-adopt', 'wiki', 'Enter', '+a\n+-‸', '+a\n+‸'],
    ['wiki-enter-empty-top',   'wiki', 'Enter', '-a\n-‸', '-a\n‸'],
    ['wiki-enter-dashes4',     'wiki', 'Enter', '----‸', '---‸'],
    ['wiki-enter-quote',       'wiki', 'Enter', '>a‸', '>a\n>‸'],
    ['wiki-enter-quote-empty', 'wiki', 'Enter', '>a\n>‸', '>a\n‸'],
    ['wiki-enter-pre',         'wiki', 'Enter', ' code‸', ' code\n ‸'],
    ['wiki-enter-blank-ws',    'wiki', 'Enter', 'a\n ‸', 'pass'],
    ['wiki-enter-brace',       'wiki', 'Enter', '-{パスタは‸', 'pass'],
    ['wiki-enter-brace-inner', 'wiki', 'Enter', '&pre{\n--oneline‸', 'pass'],
    ['wiki-enter-brace-closed','wiki', 'Enter', '&pre{\nx\n}\n-a‸', '&pre{\nx\n}\n-a\n-‸'],
    ['wiki-enter-deflist',     'wiki', 'Enter', ':語|説明‸', 'pass'],
    ['wiki-enter-hr',          'wiki', 'Enter', '====‸', 'pass'],
    ['wiki-enter-fullwidth',   'wiki', 'Enter', '　a‸', 'pass'],
    ['wiki-tab',               'wiki', 'Tab',   '-a\n-b‸', '-a\n--b‸'],
    ['wiki-tab-mixed',         'wiki', 'Tab',   '-a\n+b‸', '-a\n-+b‸'],
    ['wiki-tab-adopt',         'wiki', 'Tab',   '-a\n-+x\n-b‸', '-a\n-+x\n-+b‸'],
    ['wiki-tab-noparent',      'wiki', 'Tab',   '-a‸', 'swallow'],
    ['wiki-tab-blank-stop',    'wiki', 'Tab',   '-a\n\n-b‸', 'swallow'],
    ['wiki-stab',              'wiki', 'S-Tab', '-a\n--b‸', '-a\n-b‸'],
    ['wiki-stab-adopt',        'wiki', 'S-Tab', '-a\n-+b‸', '-a\n-b‸'],
    ['wiki-stab-top',          'wiki', 'S-Tab', '-a‸', 'a‸'],
    ['wiki-stab-subtree',      'wiki', 'S-Tab', '-a\n--b‸\n---c', '-a\n-b‸\n--c'],
    ['wiki-tab-multi',         'wiki', 'Tab',   '-a\n⟦-b\n-c⟧', '-a\n⟦--b\n--c⟧'],
    ['wiki-tab-para',          'wiki', 'Tab',   'text‸', '-text‸'],
    ['wiki-enter-long',        'wiki', 'Enter', LONG_WIKI + '-a‸', LONG_WIKI + '-a\n-‸', {maxMs: 50}],

    /* 最終レビューで見つかったもの */
    /* 次の行の頭で終わる選択 (Shift+↓・トリプルクリック) の Tab で、選択がずれない */
    ['md-tab-sel-nextline',    'markdown', 'Tab',   '- a\n⟦- b\n⟧- c', '- a\n⟦  - b\n⟧- c'],
    ['md-tab-sel-nextline2',   'markdown', 'Tab',   '- a\n⟦- b\n- c\n⟧- d\n- e', '- a\n⟦  - b\n  - c\n⟧- d\n- e'],
    ['md-stab-sel-nextline',   'markdown', 'S-Tab', '- a\n⟦  - b\n  - c\n⟧- d', '- a\n⟦- b\n- c\n⟧- d'],
    ['wiki-tab-sel-nextline',  'wiki', 'Tab',       '-a\n⟦-b\n-c\n⟧-d', '-a\n⟦--b\n--c\n⟧-d'],
    /* 選択がコードブロックをまたいでも、コードの中の文字は書き換えない (字下げの無いブロックは箇条書きの外なので動かさない) */
    ['md-tab-sel-fence',       'markdown', 'Tab',   '- x\n⟦- a\n```\n1. step\n* star\n>>> p\n```\n- b⟧',
     '- x\n⟦  - a\n```\n1. step\n* star\n>>> p\n```\n  - b⟧'],
    /* 子は、親の中身の位置が変わった分だけ動く (記号の幅が変わっても子のまま) */
    ['md-stab-child-width',    'markdown', 'S-Tab', '1. a\n   - b‸\n     - c', '1. a\n1. b‸\n   - c'],
    ['md-tab-child-width',     'markdown', 'Tab',   '- a\n  1. x\n- b‸\n  - c', '- a\n  1. x\n  1. b‸\n     - c'],
    /* 項目の中の字下げしたコードブロックと引用は子として一緒に動き、親探しも止めない */
    ['md-tab-child-fence',     'markdown', 'Tab',   '1. install\n2. config‸\n   ```\n   x\n   ```\n3. run',
     '1. install\n   1. config‸\n      ```\n      x\n      ```\n3. run'],
    ['md-tab-child-quote',     'markdown', 'Tab',   '- a\n- b‸\n  > q', '- a\n  - b‸\n    > q'],
    ['md-tab-after-fence-item','markdown', 'Tab',   '1. a\n   ```\n   x\n   ```\n2. b‸', '1. a\n   ```\n   x\n   ```\n   1. b‸'],
    ['wiki-tab-after-brace',   'wiki', 'Tab',       '+x\n++{a\nb}\n++c‸', '+x\n++{a\nb}\n+++c‸'],
    /* Wiki 記法の閉じていない { は、行頭の記号か関数の直後のものだけ数える (&{ と文中の { は数えない) */
    ['wiki-enter-escaped-brace','wiki', 'Enter',    '-波括弧は &{ と書く\n-a‸', '-波括弧は &{ と書く\n-a\n-‸'],
    ['wiki-tab-text-brace',    'wiki', 'Tab',       '-関数は function() { で始まる\n-a\n-b‸', '-関数は function() { で始まる\n-a\n--b‸'],
    /* コードブロックと箇条書きでない字下げの行では、行頭の空白をそのまま写す (タブはタブのまま) */
    ['md-enter-fence-tab',     'markdown', 'Enter', '```\n\tfoo‸', '```\n\tfoo\n\t‸'],
    ['md-enter-plain-tab',     'markdown', 'Enter', '- a\n\n\tb‸', '- a\n\n\tb\n\t‸'],
    /* 新しく付ける番号はいつも 1 (spec §11.1)。頭に 0 の付いた番号は桁を保つ */
    ['md-enter-zero-pad',      'markdown', 'Enter', '01. a‸', '01. a\n01. ‸'],
    ['md-enter-zero-carry',    'markdown', 'Enter', '09. a‸', '09. a\n01. ‸'],
    ['md-enter-zero-caret',    'markdown', 'Enter', '001.‸ a', 'pass'],
    ['md-tab-zero-child',      'markdown', 'Tab',   '01. a\n- b‸', '01. a\n    - b‸'],

    /* Tab の場所ごとの役割 (spec §11.1) */
    /* いちばん外の項目の Shift+Tab は段落に戻す。字下げのある親の無い項目は何もしない (md-stab-partial) */
    ['md-stab-top-task',       'markdown', 'S-Tab', '- [ ] a‸', 'a‸'],
    ['md-stab-top-ordered',    'markdown', 'S-Tab', '1. a‸', 'a‸'],
    ['wiki-stab-top-space',    'wiki', 'S-Tab',     '- a‸', 'a‸'],
    /* 箇条書きの複数行の選択で、字下げの無い見出しや段落は動かさない */
    ['md-tab-multi-heading',   'markdown', 'Tab',   '- x\n⟦- a\n## B⟧', '- x\n⟦  - a\n## B⟧'],
    /* コードの行: 選択が無ければカーソルに次の 4 桁までの空白、選択があれば行をまとめて 1 段 */
    ['md-tab-code-caret',      'markdown', 'Tab',   '```\nab‸', '```\nab  ‸'],
    ['md-tab-code-tabline',    'markdown', 'Tab',   '```\n\tx‸', '```\n\tx\t‸'],
    ['md-tab-code-sel',        'markdown', 'Tab',   '```\n⟦a\n\nb⟧', '```\n⟦    a\n\n    b⟧'],
    ['md-stab-code',           'markdown', 'S-Tab', '```\n      x‸', '```\n    x‸'],
    ['md-stab-code-four',      'markdown', 'S-Tab', '```\n    x‸', '```\nx‸'],
    ['md-stab-code-tab',       'markdown', 'S-Tab', '```\n\t\tx‸', '```\n\tx‸'],
    ['md-stab-code-in-item',   'markdown', 'S-Tab', '- a\n  ```\n  code‸\n  ```', 'swallow'],
    ['md-stab-code-in-item2',  'markdown', 'S-Tab', '- a\n  ```\n      code‸\n  ```', '- a\n  ```\n    code‸\n  ```'],
    ['md-tab-frontmatter',     'markdown', 'Tab',   '---\ntitle: X‸\n---', 'swallow'],
    ['md-tab-quote-fence',     'markdown', 'Tab',   '> ```\n> code‸', 'swallow'],
    ['wiki-tab-pre',           'wiki', 'Tab',       ' code‸', ' code   ‸'],
    ['wiki-stab-pre',          'wiki', 'S-Tab',     '     x‸', '    x‸'],
    ['wiki-stab-pre-min',      'wiki', 'S-Tab',     '  x‸', ' x‸'],
    ['wiki-stab-pre-keep',     'wiki', 'S-Tab',     ' x‸', 'swallow'],
    ['wiki-tab-brace-text',    'wiki', 'Tab',       '-{パスタは\nおいしい‸', 'swallow'],
    /* 表の行: 次のセル・前のセルへ。区切りの行は飛ばす */
    ['md-tab-table-next',      'markdown', 'Tab',   '| a‸ | b |\n|---|---|\n| c | d |', '| a | ⟦b⟧ |\n|---|---|\n| c | d |'],
    ['md-tab-table-rowend',    'markdown', 'Tab',   '| a | b‸ |\n|---|---|\n| c | d |', '| a | b |\n|---|---|\n| ⟦c⟧ | d |'],
    ['md-tab-table-delim',     'markdown', 'Tab',   '| a | b |\n|-‸--|---|\n| c | d |', '| a | b |\n|---|---|\n| ⟦c⟧ | d |'],
    ['md-tab-table-last',      'markdown', 'Tab',   '| a | b |\n|---|---|\n| c | d‸ |', 'swallow'],
    ['md-stab-table-prev',     'markdown', 'S-Tab', '| a | b |\n|---|---|\n| c | d‸ |', '| a | b |\n|---|---|\n| ⟦c⟧ | d |'],
    ['md-stab-table-rowstart', 'markdown', 'S-Tab', '| a | b |\n|---|---|\n| c‸ | d |', '| a | ⟦b⟧ |\n|---|---|\n| c | d |'],
    ['md-tab-table-escaped',   'markdown', 'Tab',   '| a \\| x‸ | b |', '| a \\| x | ⟦b⟧ |'],
    ['md-tab-table-wikilink',  'markdown', 'Tab',   '| [[P|表示]]‸ | b |', '| [[P|表示]] | ⟦b⟧ |'],
    ['md-tab-table-empty',     'markdown', 'Tab',   '| a‸ |  |', '| a | ‸ |'],
    ['wiki-tab-table',         'wiki', 'Tab',       '|a‸|b|h\n|c|d|', '|a|⟦b⟧|h\n|c|d|'],
    ['wiki-tab-table-rowend',  'wiki', 'Tab',       '|a|b‸|h\n|c|d|', '|a|b|h\n|⟦c⟧|d|'],
    ['wiki-tab-table-escaped', 'wiki', 'Tab',       '|a&|x‸|b|', '|a&|x|⟦b⟧|'],
    /* 見出しの行: 1 段深く・浅く (Markdown は 6 つまで)。#タグ は段落、*\/ はコメントの閉じ */
    ['md-tab-heading',         'markdown', 'Tab',   '## A‸', '### A‸'],
    ['md-tab-heading-caret0',  'markdown', 'Tab',   '‸## A', '‸### A'],
    ['md-stab-heading',        'markdown', 'S-Tab', '### A‸', '## A‸'],
    ['md-tab-heading-max',     'markdown', 'Tab',   '###### A‸', 'swallow'],
    ['md-stab-heading-min',    'markdown', 'S-Tab', '# A‸', 'swallow'],
    ['md-tab-hashtag',         'markdown', 'Tab',   '#タグ‸', '- #タグ‸'],
    ['wiki-tab-heading',       'wiki', 'Tab',       '*A‸', '**A‸'],
    ['wiki-stab-heading',      'wiki', 'S-Tab',     '**A‸', '*A‸'],
    ['wiki-stab-heading-min',  'wiki', 'S-Tab',     '*A‸', 'swallow'],
    ['wiki-tab-comment-close', 'wiki', 'Tab',       '/*\nx\n*/‸', 'swallow'],
    /* 段落の行: Tab で項目にする。Shift+Tab と、段落でない行は何もしない */
    ['md-tab-para-caret0',     'markdown', 'Tab',   '‸text', '- ‸text'],
    ['md-tab-para-mixed',      'markdown', 'Tab',   '⟦a\n## B⟧', 'swallow'],
    ['md-stab-para',           'markdown', 'S-Tab', 'text‸', 'swallow'],
    ['md-tab-blank',           'markdown', 'Tab',   'a\n‸', 'swallow'],
    ['md-tab-hr',              'markdown', 'Tab',   'a\n\n---‸', 'swallow'],
    ['wiki-tab-deflist',       'wiki', 'Tab',       ':語|説明‸', 'swallow'],
    ['wiki-tab-quote',         'wiki', 'Tab',       '>a‸', 'swallow'],

    /* §11 の最終レビューで見つかったもの */
    /* コードブロックの境目の行は Tab で動かさない (片方だけ 4 桁下げると、後ろが全部コードになる) */
    ['md-tab-fence-closer-sel','markdown', 'Tab',   '```\n⟦print(1)\n```⟧\n\n## 次\n本文', '```\n⟦    print(1)\n```⟧\n\n## 次\n本文'],
    ['md-tab-fence-whole-sel', 'markdown', 'Tab',   '⟦```\nx\n```⟧', '⟦```\n    x\n```⟧'],
    ['md-tab-fence-opener',    'markdown', 'Tab',   '段落\n\n‸```\nprint(1)\n```', 'swallow'],
    ['md-tab-fence-opener-end','markdown', 'Tab',   '```‸\nx\n```', 'swallow'],
    ['md-stab-fence-edge',     'markdown', 'S-Tab', '- a\n  ```‸\n  x\n  ```', '- a\n```‸\nx\n```'],
    /* Wiki 記法の CSV の表の行 (行頭が ,) は項目にしない */
    ['wiki-tab-csv',           'wiki', 'Tab',       ',名前,値‸\n,a,1', 'swallow'],
    /* { で複数行を開く行は項目にしない。いちばん外の Shift+Tab で意味が変わるなら何もしない */
    ['wiki-tab-pre-block',     'wiki', 'Tab',       '&pre{‸\n code\n}', 'swallow'],
    ['wiki-stab-top-brace',    'wiki', 'S-Tab',     '-{パスタは‸\nおいしい}', 'swallow'],
    ['wiki-stab-top-dash',     'wiki', 'S-Tab',     '- -5度‸', 'swallow'],
    ['wiki-stab-top-star',     'wiki', 'S-Tab',     '-*a‸', 'swallow'],
    ['md-stab-top-heading',    'markdown', 'S-Tab', '- # x‸', 'swallow'],
    ['md-stab-top-nested',     'markdown', 'S-Tab', '- - x‸', 'swallow'],
    /* 下線の見出し (setext) の文の行と下線の行は項目にしない */
    ['md-tab-setext-text',     'markdown', 'Tab',   '見出し‸\n===', 'swallow'],
    ['md-tab-setext-dash',     'markdown', 'Tab',   '見出し\n--‸', 'swallow'],

    /* §12.1 Shift+Enter は同じ項目の中で改行 (項目の中身の位置まで下げる。Markdown だけ) */
    ['md-senter-bullet',       'markdown', 'S-Enter', '- a‸', '- a\n  ‸'],
    ['md-senter-ordered',      'markdown', 'S-Enter', '1. a‸', '1. a\n   ‸'],
    ['md-senter-nested',       'markdown', 'S-Enter', '- x\n  - a‸', '- x\n  - a\n    ‸'],
    ['md-senter-quote',        'markdown', 'S-Enter', '> - a‸', '> - a\n>   ‸'],
    ['md-senter-task',         'markdown', 'S-Enter', '- [ ] a‸', '- [ ] a\n  ‸'],
    ['md-senter-mid',          'markdown', 'S-Enter', '- ab‸cd', '- ab\n  ‸cd'],
    ['md-senter-empty-item',   'markdown', 'S-Enter', '- ‸', '- \n  ‸'],
    ['md-senter-before-marker','markdown', 'S-Enter', '‸- a', 'pass'],
    ['md-senter-selection',    'markdown', 'S-Enter', '- ⟦a⟧', 'pass'],
    ['md-senter-code',         'markdown', 'S-Enter', '```\n- a‸', 'pass'],
    ['md-senter-para',         'markdown', 'S-Enter', 'abc‸', 'pass'],
    ['wiki-senter',            'wiki', 'S-Enter',     '-a‸', 'pass'],

    /* §12.2 コードブロックの開き・閉じの行の Tab は、ブロックを丸ごと上の項目に出し入れする */
    ['md-tab-block-into-item', 'markdown', 'Tab',   '- 手順 1\n```‸\nmake\n```', '- 手順 1\n  ```‸\n  make\n  ```'],
    ['md-tab-block-nested-1',  'markdown', 'Tab',   '- a\n  - b\n```‸\nx\n```', '- a\n  - b\n  ```‸\n  x\n  ```'],
    ['md-tab-block-nested-2',  'markdown', 'Tab',   '- a\n  - b\n  ```‸\n  x\n  ```', '- a\n  - b\n    ```‸\n    x\n    ```'],
    ['md-tab-block-deepest',   'markdown', 'Tab',   '- a\n  ```‸\n  x\n  ```', 'swallow'],
    ['md-stab-block-nested',   'markdown', 'S-Tab', '- a\n  - b\n    ```‸\n    x\n    ```', '- a\n  - b\n  ```‸\n  x\n  ```'],
    ['md-stab-block-top',      'markdown', 'S-Tab', '```‸\nx\n```', 'swallow'],
    ['md-tab-block-closer',    'markdown', 'Tab',   '- a\n```\nx\n```‸', '- a\n  ```\n  x\n  ```‸'],
    ['md-tab-block-unclosed',  'markdown', 'Tab',   '- a\n```‸\nx', 'swallow'],
    ['md-tab-block-relative',  'markdown', 'Tab',   '1. a\n```‸\nif x:\n    y\n```', '1. a\n   ```‸\n   if x:\n       y\n   ```'],
    ['md-tab-block-blank-in',  'markdown', 'Tab',   '- a\n```‸\nx\n\ny\n```', '- a\n  ```‸\n  x\n\n  y\n  ```'],
    ['md-tab-block-blank-above','markdown', 'Tab',  '- a\n\n```‸\nx\n```', '- a\n\n  ```‸\n  x\n  ```'],
    ['md-tab-block-after-cont','markdown', 'Tab',   '- a\n  続き\n```‸\nx\n```', '- a\n  続き\n  ```‸\n  x\n  ```'],
    ['md-tab-block-caret0',    'markdown', 'Tab',   '- a\n‸```\nx\n```', '- a\n‸  ```\n  x\n  ```'],
    ['md-tab-block-heading',   'markdown', 'Tab',   '- a\n## B\n```‸\nx\n```', 'swallow'],
    ['md-tab-block-quote',     'markdown', 'Tab',   '- a\n> ```‸\n> x\n> ```', 'swallow'],
    ['md-tab-block-tilde',     'markdown', 'Tab',   '- a\n~~~‸\nx\n~~~', '- a\n  ~~~‸\n  x\n  ~~~'],

    /* §12 の最終レビューで見つかったもの */
    /* ブロックの範囲が確かでなければ (閉じが無い・項目の終わりで閉じている・閉じの行が怪しい) 何もしない */
    ['md-tab-block-unclosed-rest','markdown', 'Tab', '- 手順 1\n```‸\n## 次の節\n本文\n- x\n  - y', 'swallow'],
    ['md-stab-block-unclosed-item','markdown', 'S-Tab', '- a\n  ```‸\n  x\n- b\n  - c\n\n## H\n  - d', 'swallow'],
    ['md-stab-block-ended-by-item','markdown', 'S-Tab', '- a\n  ```\n  x\n- b\n```‸\ny\n```', 'swallow'],
    ['md-tab-block-quote-closer','markdown', 'Tab',  '- a\n```‸\n> ```\nx\n```\n## H', 'swallow'],
    ['md-tab-block-deep-closer','markdown', 'Tab',   '- a\n```‸\nx\n    ```\n```', 'swallow'],
    /* 引用の中の項目は「すぐ上の項目」にしない */
    ['md-tab-block-quote-item','markdown', 'Tab',    '> - a\n>   - b\n```‸\nx\n```', 'swallow'],
    /* 動かしたコードの行のタブはタブのまま (前に空白を足す・前の空白を消す) */
    ['md-tab-block-tab',       'markdown', 'Tab',    '- a\n```‸\nall:\n\tmake\n```', '- a\n  ```‸\n  all:\n  \tmake\n  ```'],
    ['md-stab-block-tab',      'markdown', 'S-Tab',  '- a\n  ```‸\n  all:\n  \tmake\n  ```', '- a\n```‸\nall:\n\tmake\n```'],
    ['md-tab-subtree-codetab', 'markdown', 'Tab',    '- a\n- b‸\n  ```\n  \tx\n  ```', '- a\n  - b‸\n    ```\n    \tx\n    ```'],
    /* 箇条書きの選択がコードブロックの途中で切れても、ブロックの一部だけは動かさない */
    ['md-tab-list-sel-fence',  'markdown', 'Tab',    '- a\n⟦- b\n```⟧\nx\n```\n## next', '- a\n⟦  - b\n```⟧\nx\n```\n## next'],
    ['md-tab-list-sel-fence2', 'markdown', 'Tab',    '- a\n⟦- b\n```\nx⟧\ny\n```\n## next\ntext', '- a\n⟦  - b\n```\nx⟧\ny\n```\n## next\ntext'],
    ['md-tab-list-sel-partial','markdown', 'Tab',    '- a\n  - b\n⟦  - c\n  ```⟧\n  x\n  ```', '- a\n  - b\n⟦    - c\n  ```⟧\n  x\n  ```']
];
