/*
 * 編集欄のオートインデントの検査の表 (tests/editor.sh・runner.js)。
 * 振る舞いの正本は docs/development/design-editor-autoindent.md §4。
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

var CASES = [
    /* Markdown の Enter (spec §4.2) */
    ['md-enter-bullet',        'markdown', 'Enter', '- a‸', '- a\n- ‸'],
    ['md-enter-star',          'markdown', 'Enter', '* a‸', '* a\n* ‸'],
    ['md-enter-split',         'markdown', 'Enter', '- ab‸cd', '- ab\n- ‸cd'],
    ['md-enter-middle',        'markdown', 'Enter', '- a‸\n- b', '- a\n- ‸\n- b'],
    ['md-enter-nested',        'markdown', 'Enter', '- x\n  - a‸', '- x\n  - a\n  - ‸'],
    ['md-enter-ordered',       'markdown', 'Enter', '1. a‸', '1. a\n2. ‸'],
    ['md-enter-ordered-paren', 'markdown', 'Enter', '9) a‸', '9) a\n10) ‸'],
    ['md-enter-ordered-space', 'markdown', 'Enter', '1.  a‸', '1.  a\n2.  ‸'],
    ['md-enter-task',          'markdown', 'Enter', '- [x] a‸', '- [x] a\n- [ ] ‸'],
    ['md-enter-quote',         'markdown', 'Enter', '> a‸', '> a\n> ‸'],
    ['md-enter-quote-list',    'markdown', 'Enter', '> - a‸', '> - a\n> - ‸'],
    ['md-enter-tab-indent',    'markdown', 'Enter', '- x\n\t- a‸', '- x\n\t- a\n    - ‸'],
    ['md-enter-emoji',         'markdown', 'Enter', '- 😀あ‸', '- 😀あ\n- ‸'],
    ['md-enter-empty-nested',  'markdown', 'Enter', '- a\n  - ‸', '- a\n- ‸'],
    ['md-enter-empty-adopt',   'markdown', 'Enter', '1. a\n   - ‸', '1. a\n2. ‸'],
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
    ['md-enter-num-afterblank','markdown', 'Enter', 'これは\n\n2024. 年‸', 'これは\n\n2024. 年\n2025. ‸'],
    ['md-enter-one-midpara',   'markdown', 'Enter', 'これは\n1. 年‸', 'これは\n1. 年\n2. ‸'],
    ['md-enter-before-marker', 'markdown', 'Enter', '‸- a', 'pass'],
    ['md-enter-in-marker',     'markdown', 'Enter', '-‸ a', 'pass'],
    ['md-enter-selection',     'markdown', 'Enter', '- ⟦ab⟧', 'pass'],
    ['md-enter-fullwidth',     'markdown', 'Enter', '　段落‸', 'pass'],
    ['md-enter-plain',         'markdown', 'Enter', 'abc‸', 'pass'],
    ['md-enter-empty-text',    'markdown', 'Enter', '‸', 'pass'],
    ['md-enter-long',          'markdown', 'Enter', LONG_MD + '- a‸', LONG_MD + '- a\n- ‸', {maxMs: 50}]
];
