/*
 * 編集欄のオートインデントの検査の表 (tests/editor.sh・runner.js)。
 * 振る舞いの正本は docs/development/design-editor-autoindent.md §4 と §11。
 *
 * [名前, 記法, キー, 前, 期待, (省略可) {maxMs: 数}]
 *   記法: 'markdown' | 'wiki'
 *   キー: 'Enter' | 'Tab' | 'S-Tab' (Shift+Tab)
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
    ['md-tab-paragraph',       'markdown', 'Tab',   'text‸', 'pass'],
    ['md-tab-quote-only',      'markdown', 'Tab',   '> a‸', 'pass'],
    ['md-tab-in-fence',        'markdown', 'Tab',   '```\n- a\n- b‸', 'pass'],
    ['md-tab-partial',         'markdown', 'Tab',   '  - 子‸', 'swallow'],
    ['md-stab-basic',          'markdown', 'S-Tab', '- a\n  - b‸', '- a\n- b‸'],
    ['md-stab-adopt-parent',   'markdown', 'S-Tab', '1. a\n   - b‸', '1. a\n1. b‸'],
    ['md-stab-top',            'markdown', 'S-Tab', '- a‸', 'swallow'],
    ['md-stab-partial',        'markdown', 'S-Tab', '  - 子‸', 'swallow'],
    ['md-stab-subtree',        'markdown', 'S-Tab', '- a\n  - b‸\n    - c', '- a\n- b‸\n  - c'],
    ['md-stab-tabchar',        'markdown', 'S-Tab', '- a\n\t- b‸', '- a\n- b‸'],
    ['md-tab-multi',           'markdown', 'Tab',   '- a\n⟦- b\n- c⟧', '- a\n⟦  - b\n  - c⟧'],
    ['md-tab-multi-midline',   'markdown', 'Tab',   '- a\n- b⟦b\n- c⟧c', '- a\n  - b⟦b\n  - c⟧c'],
    ['md-tab-multi-blank',     'markdown', 'Tab',   '- a\n⟦- b\n\n- c⟧', '- a\n⟦  - b\n\n  - c⟧'],
    ['md-tab-multi-nolist',    'markdown', 'Tab',   '⟦a\nb⟧', 'pass'],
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
    ['wiki-stab-top',          'wiki', 'S-Tab', '-a‸', 'swallow'],
    ['wiki-stab-subtree',      'wiki', 'S-Tab', '-a\n--b‸\n---c', '-a\n-b‸\n--c'],
    ['wiki-tab-multi',         'wiki', 'Tab',   '-a\n⟦-b\n-c⟧', '-a\n⟦--b\n--c⟧'],
    ['wiki-tab-para',          'wiki', 'Tab',   'text‸', 'pass'],
    ['wiki-enter-long',        'wiki', 'Enter', LONG_WIKI + '-a‸', LONG_WIKI + '-a\n-‸', {maxMs: 50}],

    /* 最終レビューで見つかったもの */
    /* 次の行の頭で終わる選択 (Shift+↓・トリプルクリック) の Tab で、選択がずれない */
    ['md-tab-sel-nextline',    'markdown', 'Tab',   '- a\n⟦- b\n⟧- c', '- a\n⟦  - b\n⟧- c'],
    ['md-tab-sel-nextline2',   'markdown', 'Tab',   '- a\n⟦- b\n- c\n⟧- d\n- e', '- a\n⟦  - b\n  - c\n⟧- d\n- e'],
    ['md-stab-sel-nextline',   'markdown', 'S-Tab', '- a\n⟦  - b\n  - c\n⟧- d', '- a\n⟦- b\n- c\n⟧- d'],
    ['wiki-tab-sel-nextline',  'wiki', 'Tab',       '-a\n⟦-b\n-c\n⟧-d', '-a\n⟦--b\n--c\n⟧-d'],
    /* 選択がコードブロックをまたいでも、コードの中の文字は空白の足し引きだけ */
    ['md-tab-sel-fence',       'markdown', 'Tab',   '- x\n⟦- a\n```\n1. step\n* star\n>>> p\n```\n- b⟧',
     '- x\n⟦  - a\n  ```\n  1. step\n  * star\n  >>> p\n  ```\n  - b⟧'],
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
    ['md-tab-zero-child',      'markdown', 'Tab',   '01. a\n- b‸', '01. a\n    - b‸']
];
