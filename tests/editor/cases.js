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
var CASES = [
    ['md-enter-bullet',        'markdown', 'Enter', '- a‸', '- a\n- ‸']
];
