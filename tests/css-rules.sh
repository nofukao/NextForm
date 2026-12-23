#!/bin/bash
# 生成された静的 CSS のルール検査
#
#   ./tests/css-rules.sh              全テーマ + 配信中のサイト
#   ./tests/css-rules.sh basic plain  テーマを絞る
#
# 環境変数:
#   BASE_URL   配信中のサイト (既定: http://localhost:8080)
#
# app/theme/<名前>/style/*.css は PHP テンプレートで、theme_convert() が
# theme/<名前>/style/main.css を生成する。ゴールデンマスターは HTML しか見ないので
# 生成 CSS の崩れを検出できず、これまでサイドバーのレイアウトと編集画面の
# カーソルの 2 件を取り逃がしている。
#
# 検査は 2 段階ある。
#
#   ローカル生成   作業ツリーの複製に対して全テーマ分の CSS を生成して検査する。
#                  静的ファイルは「選ばれているテーマ」の分しか作られないため、
#                  配信中のサイトを見るだけでは他のテーマを検査できない。
#   配信中         実際に配信されている CSS を検査する。サイトの設定
#                  (SIDE_PAGENAME など) が絡む項目はこちらでしか見られない。
#
# 全体のスナップショットは取らない。フォントサイズや配色は管理画面から変更
# できるため、それだけで落ちてしまう。過去に壊れた箇所を名指しで検査する。
# 生成物が変わっていないことを丸ごと確かめたいときは tests/theme-diff.sh を使う。

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# 向け先は tests/env.local に書く (Git には入らない)。
# 無い場合は下の既定値を使う。tests/env.local.example を参照。
[[ -f "${REPO_ROOT}/tests/env.local" ]] && . "${REPO_ROOT}/tests/env.local"
. "${REPO_ROOT}/tests/theme-lib.sh"

BASE_URL="${BASE_URL:-http://localhost:8080}"
CSS=""
fail=0

# 判定の式で使う: セレクタ (完全一致) の文字の大きさ (px)。後に書いた規則が勝つので最後のもの
SIZE_OF="(lambda sel: [int(re.search(r'font-size:\s*([0-9]+)px', b).group(1)) for s, b in re.findall(r'([^{}]*)\{([^{}]*)\}', css) if sel in [re.sub(r'\s*>\s*', ' > ', re.sub(r'\s+', ' ', x.strip())) for x in s.split(',')] and re.search(r'font-size:\s*[0-9]+px', b)][-1])"
# 同じく margin-left (px)。その規則が無ければ None
MARGIN_OF="(lambda sel: ([int(m.group(1)) for s, b in re.findall(r'([^{}]*)\{([^{}]*)\}', css) if sel in [re.sub(r'\s*>\s*', ' > ', re.sub(r'\s+', ' ', x.strip())) for x in s.split(',')] for m in [re.search(r'margin-left:\s*(-?[0-9]+)(px)?\s*(;|$)', b)] if m] or [None])[-1])"

# $1 説明  $2 判定用の python 式 ($CSS を読んだ css 変数が使える)
check() {
    local desc="$1" expr="$2"
    if python3 -c "
import re, sys
css = open('$CSS', encoding='utf-8').read()
css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
sys.exit(0 if ($expr) else 1)
"; then
        printf '  ok    %s\n' "$desc"
    else
        printf '  FAIL  %s\n' "$desc"
        fail=$((fail + 1))
    fi
}

# --- どのテーマでも成り立つべき項目 ------------------------------
# 実体は app/theme/common/style/ にあり、全テーマが同じものを読む。

rules_common() {
    # 編集画面のカーソルが行頭で見えなくなる問題 (Chrome)。
    # padding が 0 だとキャレットが内容ボックスの左端に描かれ、Chrome でクリップされる。
    check "編集用 textarea に左パディングがある" \
          "bool(re.search(r'form\.text_edit\s*>\s*textarea\s*\{[^}]*padding:[^;}]*\b([1-9][0-9]*)px\s*(;|\})', css, re.S))"
    check "編集用 textarea が border-box (幅がはみ出さない)" \
          "bool(re.search(r'form\.text_edit\s*>\s*textarea\s*\{[^}]*box-sizing:\s*border-box', css, re.S))"

    # 入力欄の枠。背景色と入力欄の背景色が近い色調では、枠が無いと入力欄が
    # どこにあるのか分からなくなる (色調の設定の識別子・表示名で実際に起きた)。
    check "テキスト入力欄に枠がある" \
          "bool(re.search(r'input\[type=.text.\][^{]*\{[^}]*border:\s*1px\s+solid\s+#[0-9a-f]{6}', css, re.S))"

    # &pre の長い行は横スクロールではなく折り返す。
    # ただしアスキーアート (pre.paa) は折り返すと絵が崩れるので除外する。
    check "pre が折り返す (white-space: pre-wrap)" \
          "bool(re.search(r'(^|\})\s*pre\s*\{[^}]*white-space:\s*pre-wrap', css, re.S))"
    check "pre が長い連続文字も折る (overflow-wrap)" \
          "bool(re.search(r'(^|\})\s*pre\s*\{[^}]*overflow-wrap:\s*break-word', css, re.S))"
    check "アスキーアート pre.paa は折り返さない" \
          "bool(re.search(r'pre\.paa\s*\{[^}]*white-space:\s*pre\s*;', css, re.S))"

    # 一覧の目次 (&pages(show=toc)) の折りたたみの札が押せると分かること。
    check "一覧の目次の折りたたみの札が押せると分かる" \
          "bool(re.search(r'details\.pages_toc\s*>\s*summary\s*\{[^}]*cursor:\s*pointer', css, re.S))"

    # カレンダーの同じ日のページ (&calendar(show=title))。箇条書きの印を付けず、1 ページの
    # ときは今までのタイトルと同じ見た目にする。「＋」は小さい字でも指で押せる大きさにする。
    check "カレンダーの同じ日のページの箇条書きに印を付けない" \
          "bool(re.search(r'table\.calendar[^{},]*ul\.day_pages\s*\{[^}]*list-style:\s*none', css, re.S))"
    check "カレンダーの「＋」は指で押せる幅 (24px 以上)" \
          "bool(re.search(r'table\.calendar[^{},]*a\.create\s*\{[^}]*min-width:\s*(2[4-9]|[3-9][0-9])px', css, re.S))"
    check "カレンダーの「＋」は指で押せる高さ (24px 以上)" \
          "bool(re.search(r'table\.calendar[^{},]*a\.create\s*\{[^}]*min-height:\s*(2[4-9]|[3-9][0-9])px', css, re.S))"

    # 狭い画面のカレンダーの一覧。表と一覧は両方書き出してあるので、切り替える規則が狭い
    # @media screen の外に出ると、広い画面や印刷で両方見えるか、どちらも見えなくなる。
    # 見え方そのものは calendar-list.sh がブラウザで見る。
    check "カレンダーの一覧と順のボタンは狭い画面の @media の中でだけ見せる" \
          "len(re.findall(r'(?:calendar_list|list_order)\[hidden\]', css)) == 2 and bool(re.search(r'@media screen and \(max-width: 767px\) \{(?:[^{}]*\{[^{}]*\})*?[^{}]*list_order\[hidden\](?:[^{}]*\{[^{}]*\})*?[^{}]*calendar_list\[hidden\]', css, re.S))"
    check "カレンダーの一覧の題名は 3 行で切る" \
          "bool(re.search(r'calendar_list a\.title span\.text\s*\{[^}]*-webkit-line-clamp:\s*3', css, re.S))"

    # 広い画面のカレンダーの表と、Markdown の表と、文章の長い言葉。収まらないときに画面から
    # はみ出させない。見え方そのものは calendar-list.sh がブラウザで見る。
    check "カレンダーの表は、列に収まらない言葉を折る (@media の外。印刷でも効く)" \
          "bool(re.search(r'(?:^|\})\s*(?:/\*.*?\*/\s*)*article:not\(\.side\) table\.calendar td\s*\{[^}]*overflow-wrap:\s*anywhere', css, re.S))"
    check "文章の長い言葉を折る (表の幅の計算に響かない break-word)" \
          "bool(re.search(r'section\.page,\s*article\.main > h1\s*\{[^}]*overflow-wrap:\s*break-word', css, re.S))"
    check "Markdown の表は、収まらなければ中で横に送る (画面だけ。カレンダーと埋め込んだ Wiki の表は外す)" \
          "bool(re.search(r'@media screen\s*\{\s*section\.markdown table:not\(\.calendar\):not\(:where\([^{]*\)\)\s*\{[^}]*overflow-x:\s*auto', css, re.S))"

    # 日付のページの前後のリンク。テーマによらず印刷で消し、指で押せる高さにする。
    check "前後の日のリンクは印刷で出ない" \
          "bool(re.search(r'@media print\s*\{[^{}]*nav\.day_nav\s*\{[^}]*display:\s*none', css, re.S))"
    check "前後の日のリンクは 44px 以上の高さ" \
          "bool(re.search(r'nav\.day_nav a\s*\{[^}]*min-height:\s*(4[4-9]|[5-9][0-9])px', css, re.S))"

    # 添付の拡張子が中身と違うときの印。エラーの色は明るい色調では薄い背景色で、
    # 文字の色にすると読めない。背景に対するコントラスト (WCAG の 4.5) を見る。
    check "拡張子の食い違いの印は、背景に対して読める赤" \
          "(lambda bg, fg: int(fg[0:2], 16) > max(int(fg[2:4], 16), int(fg[4:6], 16)) and (lambda a, b: (max(a, b) + 0.05) / (min(a, b) + 0.05) >= 4.5)(*[sum(w * (lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)(int(x[i:i + 2], 16) / 255) for w, i in ((0.2126, 0), (0.7152, 2), (0.0722, 4))) for x in (bg, fg)]))(re.findall(r'(?:^|\})\s*body,[^{}]*\{[^}]*background-color:\s*#([0-9a-fA-F]{6})', css)[-1], (re.findall(r'small\.extension_mismatch\s*\{[^}]*?color:\s*#([0-9a-fA-F]{6})', css) or ['000000'])[-1])"

    # 折りたたみ (:::details) の summary が押せると分かること。
    # cursor が既定のままだと、畳まれた見出しがただの太字に見えて誰も押さない。
    check "折りたたみの summary に cursor: pointer がある" \
          "bool(re.search(r'section\.markdown\s+details\s*>\s*summary\s*\{[^}]*cursor:\s*pointer', css, re.S))"
    # 折りたたみの中の字下げは details 自身の padding で付ける。子の margin-left で
    # 付けると ul, ol { margin-left: 24px } を置き換えてしまい、中の箇条書きの
    # 記号が見出しより左に出た。
    check "折りたたみの中の子の margin-left を上書きしていない" \
          "not re.search(r'section\.markdown\s+details\s*>\s*\*[^{]*\{[^}]*margin-left', css, re.S)"
    check "折りたたみの中身は details の padding-left で下げる" \
          "bool(re.search(r'section\.markdown\s+details\s*\{[^}]*padding-left:\s*[1-9]', css, re.S))"
    check "折りたたみの summary は字下げの分だけ戻す" \
          "bool(re.search(r'section\.markdown\s+details\s*>\s*summary\s*\{[^}]*margin-left:\s*-[1-9]', css, re.S))"

    # 図 (```mermaid)。描けた <pre> はコードの見た目をやめて白い下地に置く。
    # 暗い色調では Mermaid の既定の色 (白地向け、背景は透明) が沈む。テーマの
    # pre (plain の左の線、docs の枠) より強い詳細度で打ち消す。
    check "描けた図 (pre.diagram) は白い下地" \
          "bool(re.search(r'section\.markdown\s+pre\.diagram\s*\{[^}]*background-color:\s*#ffffff', css, re.S))"
    check "  pre.diagram はテーマの pre の線や枠を消す" \
          "bool(re.search(r'section\.markdown\s+pre\.diagram\s*\{[^}]*border:\s*none', css, re.S))"
    check "  pre.diagram は white-space を素に戻す (ラベルの空白を変えない)" \
          "bool(re.search(r'section\.markdown\s+pre\.diagram\s*\{[^}]*white-space:\s*normal', css, re.S))"
    # 図の中の設定 (useMaxWidth: false) で本文より広く描かれても、枠の外 (サイドの欄の上) へ
    # はみ出さず、横に送れるように。はみ出すと、サイドのメニューに見せかけたリンクを置ける
    check "  pre.diagram は本文の幅からはみ出さない (overflow-x: auto)" \
          "bool(re.search(r'section\.markdown\s+pre\.diagram\s*\{[^}]*overflow-x:\s*auto', css, re.S)) and not re.search(r'section\.markdown\s+pre\.diagram\s*\{[^}]*overflow:\s*visible', css, re.S)"
    check "描けなかった図の誤り (p.diagram_error) に色がある" \
          "bool(re.search(r'section\.markdown\s+p\.diagram_error\s*\{[^}]*color:\s*#[0-9a-f]{6}', css, re.S))"

    # リンクで見出しに飛んだときの点滅 (nextform.js の anchorUpdate() が .anchor を
    # 付け外しする)。wiki は節の h1 に付くが、Markdown は h1〜h6 に直接付く。
    # h1.anchor だけだと、Markdown の ## 以下の見出しでは何も光らない。
    check "Markdown の見出しにも飛び先の強調が当たる" \
          "bool(re.search(r'section\.markdown\s+\.anchor[^{]*\{[^}]*background-color', css, re.S))"

    # 見出しの見え方が種別をまたいで揃っていること。
    #
    # 種別 wiki は深さを section.section の入れ子で表し要素は常に h1、
    # 種別 markdown は h1〜h6 のフラットで、DOM の形が違う。セレクタを
    # 別々に書くと片方だけ直したときにずれるので、対応する wiki と
    # markdown が**同じ規則の中に並んでいる**ことを見る
    # (app/theme/common/.constants.php の theme_heading_selectors())。
    # Markdown の # は題名に使うので、wiki の * (深さ 1) に当たるのは ## (h2)。
    # 本文に残った # (題名にならなかったもの) は、* より一段大きい。
    check "wiki の深さ 1〜3 と、1 段深い markdown の見出しが同じ規則に入っている" \
          "all(re.search(r'article\.main section\.page(\s*>\s*section\.section){%d}\s*>\s*h1,\s*article\.main section\.markdown h%d\s*[,{][^{]*\{[^}]*font-size' % (n, n + 1), css, re.S) for n in (1, 2, 3))"
    check "一番深い段に markdown の h5・h6 が入っている" \
          "bool(re.search(r'article\.main section\.markdown h5,\s*article\.main section\.markdown h6\s*\{[^}]*font-size', css, re.S))"
    check "markdown の ## と ### は、wiki の * と ** と同じ大きさ" \
          "all(${SIZE_OF}('article.main section.markdown h%d' % (n + 1)) == ${SIZE_OF}('article.main section.page' + ' > section.section' * n + ' > h1') for n in (1, 2))"
    check "本文に残った markdown の # は、wiki の * より大きい" \
          "${SIZE_OF}('article.main section.markdown h1') > ${SIZE_OF}('article.main section.page > section.section > h1')"
    check "  # にも、* と同じ飾りの規則 (深さ 1) が当たる" \
          "bool(re.search(r'article\.main section\.page\s*>\s*section\.section\s*>\s*h1,[^{]*article\.main section\.markdown h1\s*[,{]', css, re.S))"
    check "見出しは深いほど小さい" \
          "(lambda a: a == sorted(a, reverse=True))([${SIZE_OF}('article.main section.markdown h%d' % n) for n in (1, 2, 3, 4, 5, 6)])"
    # 折りたたみ (:::details) の札は、見出しの先頭に # を書いたとき (data-heading-level が
    # 数のとき) だけ、その深さの見出しと同じ大きさにする。書かないときは本文と同じ大きさ。
    check "# を書いた折りたたみの札は、その深さの見出しと同じ大きさ" \
          "all(${SIZE_OF}('article.main section.markdown details > summary[data-heading-level=\"%d\"]' % n) == ${SIZE_OF}('article.main section.markdown h%d' % n) for n in (1, 2, 3, 4, 5, 6))"
    check "  # を書いていない札には大きさを当てない" \
          "not any('details > summary' in re.sub(r'\s*>\s*', ' > ', s) and '[data-heading-level' not in s and 'font-size' in b for s, b in re.findall(r'([^{}]*)\{([^{}]*)\}', css))"
    # 見出しの深さの字下げは設定 (THEME_HEADING_INDENT) で変わるので、ここでは見ない。
    # 配信中のサイトがどちらを選んでいても落ちないように。rules_heading_indent と
    # rules_heading_flat を参照。
    check "Markdown の引用が pre 扱いのままになっていない" \
          "bool(re.search(r'section\.markdown blockquote\s*\{[^}]*white-space:\s*normal', css, re.S))"

    # 箇条書きに空行を入れると間隔が広がる問題。
    # CommonMark では項目のあいだの空行がリスト全体を loose にし、全項目の中身が
    # <p> で包まれる (tests/golden/input/GoldenMaster/MarkdownList.md)。素の
    # p { margin: 8px } が当たるうえ、li { padding: 3px } のせいで li の外へ
    # 相殺されず、項目の間隔が 6px から 22px に跳ねる。blockquote と同じ手当てを
    # li にも入れて、項目の上下の端では余白を出さないようにする。
    check "箇条書きの項目は中身の最初のブロックの上に余白を出さない" \
          "bool(re.search(r'section\.markdown li\s*>\s*\*:first-child\s*\{[^}]*margin-top:\s*0', css, re.S))"
    check "箇条書きの項目は中身の最後のブロックの下に余白を出さない" \
          "bool(re.search(r'section\.markdown li\s*>\s*\*:last-child\s*\{[^}]*margin-bottom:\s*0', css, re.S))"
    # 打ち消すのは端だけ。項目の中に段落が 2 つあるときの間は残す。
    check "段落そのものの余白は消していない" \
          "bool(re.search(r'(^|\})[^{}]*\bp,[^{}]*\{[^}]*margin-top:\s*[1-9]', css, re.S))"
    # そのうえで、原文で空行を入れた所だけを空ける。HTML 側は空行のあとに
    # 始まる項目と入れ子のリストに blank_before を付けている (tests/markdown.sh)。
    # 幅は Wiki 記法で空行がリストを切ったとき (section.section 直下のブロックの
    # 間) と同じにして、2 つの記法で見え方をそろえる。密度の設定でどちらも変わる。
    local wiki_gap="int(re.search(r'section\.section\s*>\s*section\.list[^{]*\{[^}]*margin-top:\s*([0-9]+)px', css, re.S).group(1))"
    check "空行のあとの項目の上は、Wiki 記法でリストが分かれたときと同じだけ空ける" \
          "int(re.search(r'section\.markdown li\.blank_before[^{]*\{[^}]*margin-top:\s*([0-9]+)px', css, re.S).group(1)) == $wiki_gap"
    check "空行のあとに始まる入れ子のリストの上も同じだけ空ける" \
          "int(re.search(r'section\.markdown li\s*>\s*ul\.blank_before[^{]*\{[^}]*margin-top:\s*([0-9]+)px', css, re.S).group(1)) == $wiki_gap"
    check "  番号つきの入れ子も" \
          "int(re.search(r'section\.markdown li\s*>\s*ol\.blank_before[^{]*\{[^}]*margin-top:\s*([0-9]+)px', css, re.S).group(1)) == $wiki_gap"

    # 記法の例 (:::example) の札。dt が本文と同じ大きさだと、「ソース」「表示」が
    # 例の中身と同じ強さで読まれて、どこからが例なのか分からなくなる。
    check "記法の例の dt が本文より小さい" \
          "bool(re.search(r'section\.markdown dl\.example\s*>\s*dt\s*\{[^}]*font-size:\s*[0-9]+%', css, re.S))"

    # Markdown のページへのリンク (dom_append_empty_page_link() が type_markdown を
    # 付ける) には、色調の「Markdown のページ」用の色を当てる。訪問済み・未読も。
    check "Markdown のページへのリンクに色がある" \
          "bool(re.search(r'(^|[},])\s*a\.type_markdown\s*[,{][^}]*\bcolor:\s*#[0-9a-f]{6}', css, re.S))"
    check "  訪問済みにも色がある" \
          "bool(re.search(r'a\.type_markdown:visited\s*[,{][^}]*\bcolor:\s*#[0-9a-f]{6}', css, re.S))"
    check "  未読の下線も同じ色" \
          "bool(re.search(r'a\.type_markdown\.unread\s*\{[^}]*border-bottom-color:\s*#[0-9a-f]{6}', css, re.S))"

    # 編集欄の目印。いま書いているのが Wiki 記法か Markdown かを、上の札
    # (text_edit_append_notation() / nextform.js) と、Markdown だけに付ける入力欄の
    # 左の線 (Markdown のページへのリンクの色) で示す。線の有無で一目で分かるように、
    # Wiki 記法には線を付けない。部分編集の欄も同じ form.text_edit なので同じ規則が当たる。
    check "Wiki 記法の編集欄には左の線を付けない" \
          "not re.search(r'form\.text_edit\.type_wiki\s*>\s*textarea\s*\{[^}]*border-left', css, re.S)"
    check "Markdown の編集欄の左に線がある" \
          "bool(re.search(r'form\.text_edit\.type_markdown\s*>\s*textarea\s*\{[^}]*border-left:\s*solid\s+[1-9][0-9]*px\s+#[0-9a-f]{6}', css, re.S))"
    check "記法の札は右に寄せる" \
          "bool(re.search(r'form\.text_edit\s*>\s*\.notation\s*\{[^}]*text-align:\s*right', css, re.S))"

    # 設定画面のまとまり (色調の個別設定・見出しの構成) は、項目名と入力欄を
    # グリッドで並べる。項目名を float で置いていたときは、項目名が 2 行に
    # 折り返すと、次の入力欄が前の項目名の 2 行目の横に入り込み、そこから下の
    # 対応がずれた (「未訪問リンクの色 (Markdownのページ)」で起きた)。
    check "設定画面のまとまりはグリッドで並べる" \
          "bool(re.search(r'\.setup dl\.group\s*\{[^}]*display:\s*grid', css, re.S))"
    check "  項目名を float で置いていない" \
          "not re.search(r'\.setup dl\.group dt\s*\{[^}]*float:', css, re.S)"

    # ブロックごとの &pre(wrap) / &pre(nowrap) は、サイトの既定がどちらでも効く。
    check "ブロック指定 pre.wrap がある" \
          "bool(re.search(r'pre\.wrap\s*\{[^}]*white-space:\s*pre-wrap', css, re.S))"
    check "ブロック指定 pre.nowrap がある" \
          "bool(re.search(r'pre\.nowrap\s*\{[^}]*white-space:\s*pre\s*;', css, re.S))"

    # 添付画面 (option/attach.inc)。アップロードの行と「添付ファイル」の見出しが
    # 詰まっていると、どこまでがアップロードなのか分からない。見出しの前を
    # 1 行ほど空け、添付ファイルの表 (とダウンロードのボタン) を右に下げる。
    check "添付画面の「添付ファイル」の前を空ける" \
          "bool(re.search(r'form\.attach\s*\+\s*section\s*\{[^}]*margin-top:\s*[1-9][0-9]*px', css, re.S))"
    check "添付ファイルの表を右に下げる" \
          "bool(re.search(r'form\.attach_download\s*\{[^}]*margin-left:\s*[1-9][0-9]*px', css, re.S))"
}

# 見出しの深さを字下げでも表す (THEME_HEADING_INDENT が既定の indent のとき)。
#
# 種別 wiki は節 (section.section) ごと下げる。中の箇条書きや図の余白は足し算になる。
# 種別 markdown は見出しがフラットなので、本文の直下のブロックに付けた印
# (data-section-level。handler/markdown.inc の markdown_set_section_levels()) で下げる。
# wiki の * (深さ 1) は Markdown の ## に当たり、どちらも下げない。
# 値はどれも app/theme/common/.constants.php の theme_heading_indent_px() から出す。
# 全テーマの既定で流す (テーマが margin-left を上書きしていないかも見る)。
# $1 テーマ名
rules_heading_indent() {
    local theme="${1:-}"
    check "wiki の入れ子の節を 24px 下げる" \
          "${MARGIN_OF}('section.section section.section:not(.page)') == 24"
    check "  各ページの直下の節 (* の節。取り込んだページの中も) は下げない" \
          "${MARGIN_OF}('section.page.section > section.section') == 0"
    # 2 つの規則は特定度が同じなので、後に書いたほうが勝つ
    check "  下げない規則は、下げる規則より後にある" \
          "(lambda a, b: a is not None and b is not None and b.start() > a.start())(re.search(r'section\.section\s+section\.section:not\(\.page\)\s*\{', css), re.search(r'section\.page\.section\s*>\s*section\.section\s*\{', css))"
    check "Markdown の ### / #### / ##### / ###### の節を 24 / 48 / 72 / 96px 下げる (見出しも本文も)" \
          "all(${MARGIN_OF}('section.markdown > h%d' % h) == px and ${MARGIN_OF}('section.markdown > [data-section-level=\"%d\"]:not(.gravity_right)' % h) == px for h, px in ((3, 24), (4, 48), (5, 72), (6, 96)))"
    check "  # と ## の節は下げない" \
          "not re.search(r'data-section-level=.[12].', css) and ${MARGIN_OF}('section.markdown > h1') is None and ${MARGIN_OF}('section.markdown > h2') is None"
    # 自分で margin-left を持つブロックに字下げの値をそのまま当てると、元の余白が消える。
    # 箇条書きでは記号が本文より左に出る (折りたたみの中で一度踏んだ。上の details の検査)
    check "  箇条書き (ul / ol) は自分の 24px を足す" \
          "all(${MARGIN_OF}('section.markdown > %s[data-section-level=\"%d\"]:not(.gravity_right)' % (t, h)) == px + 24 for t in ('ul', 'ol') for h, px in ((3, 24), (4, 48), (5, 72), (6, 96)))"
    check "    足す 24px は ul, ol の字下げと同じ" \
          "bool(re.search(r'(^|\})\s*ul,\s*ol,\s*dd\s*\{[^}]*margin-left:\s*24px', css, re.S))"
    # 右に寄せた図 (gravity_right) の margin-left は本文との間の余白で、意味が違う
    check "  印の規則はどれも右に寄せた図を外している" \
          "bool(re.search(r'data-section-level', css)) and not re.search(r'\[data-section-level=.[0-9].\](?!:not\(\.gravity_right\))', css)"
    if [[ "$theme" == plain ]]; then
        check "  plain の引用は自分の 4px を足す" \
              "all(${MARGIN_OF}('section.markdown > blockquote[data-section-level=\"%d\"]:not(.gravity_right)' % h) == px + 4 for h, px in ((3, 24), (4, 48), (5, 72), (6, 96)))"
    fi
}

# 設定を既定から動かしたときだけ見る項目。
# 生成し直して確かめるので、既定の巡回とは別に呼ぶ。
rules_heading_flat() {
    check "文字の大きさだけ: 節の入れ子に字下げが付いていない" \
          "not re.search(r'section\.section\s+section\.section[^{]*\{[^}]*margin-left', css, re.S)"
    check "  Markdown の印による字下げも無い" \
          "'data-section-level' not in css"
    check "  文字の大きさの段差は残る" \
          "(lambda a: a == sorted(a, reverse=True) and len(set(a)) > 1)([${SIZE_OF}('article.main section.markdown h%d' % n) for n in (1, 2, 3, 4, 5, 6)])"
}

rules_pre_scroll() {
    check "横スクロールを選ぶと pre が折り返さない" \
          "bool(re.search(r'(^|\})\s*pre\s*\{[^}]*white-space:\s*pre\s*;', css, re.S))"
    check "横スクロールでも pre.wrap は折り返す" \
          "bool(re.search(r'pre\.wrap\s*\{[^}]*white-space:\s*pre-wrap', css, re.S))"
}

rules_density_compact() {
    check "詰めると段落の余白が既定より狭い (24px -> 20px)" \
          "bool(re.search(r'margin-top:\s*20px', css))"
    check "詰めても余白が消えていない" \
          "not re.search(r'margin-top:\s*0px;\s*margin-bottom:\s*0px', css)"
}

# Markdown のページへのリンクの色は、空 (既定) なら未訪問・訪問済みリンクの色と同じ。
# 個別設定のサイトは新しい色の値を持っていないので、ここが崩れると
# 更新しただけでリンクの色が固定の既定色 (ベージュ/グリーンの緑) に変わる。
LINK_COLOR_OF='(lambda sel: (lambda m: m.group(1) if m else None)(re.search(r"(?:^|[},])\s*(?:[^{}]*,\s*)?" + re.escape(sel) + r"\s*[,{][^}]*?(?<![-\w])color:\s*(#[0-9a-f]{6})", css, re.S)))'
# 編集欄の左の線の色
EDIT_LINE_OF='(lambda t: (lambda m: m.group(1) if m else None)(re.search(r"form\.text_edit\.type_" + t + r"\s*>\s*textarea\s*\{[^}]*border-left:\s*solid\s+[0-9]+px\s+(#[0-9a-f]{6})", css, re.S)))'
rules_markdown_link_same() {
    check "編集欄の左の線は、Markdown なら Markdown 用 (空ならリンクの色)" \
          "$EDIT_LINE_OF('markdown') is not None and $EDIT_LINE_OF('markdown') == $LINK_COLOR_OF('a.type_markdown')"
    check "Markdown 用が空なら未訪問リンクの色と同じ" \
          "$LINK_COLOR_OF('a.type_markdown') is not None and $LINK_COLOR_OF('a.type_markdown') == $LINK_COLOR_OF('a:link')"
    check "Markdown 用が空なら訪問済みリンクの色と同じ" \
          "$LINK_COLOR_OF('a.type_markdown:visited') is not None and $LINK_COLOR_OF('a.type_markdown:visited') == $LINK_COLOR_OF('a:visited')"
    check "外部リンクが空なら未訪問リンクの色と同じ" \
          "$LINK_COLOR_OF('a.external') is not None and $LINK_COLOR_OF('a.external') == $LINK_COLOR_OF('a:link')"
    check "訪問済み外部リンクが空なら訪問済みリンクの色と同じ" \
          "$LINK_COLOR_OF('a.external:visited') is not None and $LINK_COLOR_OF('a.external:visited') == $LINK_COLOR_OF('a:visited')"
}
rules_default()   { rules_markdown_link_same; }
rules_tone_custom() { rules_markdown_link_same; }

# 個別設定でリンクの色だけを決めたサイト。空の色 (Markdown 用・外部リンク) は
# リンクの色に付いてくる。外部リンクの既定が固定の色だった頃は、リンクの色を
# 変えても外部リンクだけ元の色のまま残った。
rules_link_color_only() {
    rules_markdown_link_same
    check "外部リンクがリンクの色に付いてくる" \
          "$LINK_COLOR_OF('a.external') == '#111111' and $LINK_COLOR_OF('a.external:visited') == '#222222'"
}

rules_markdown_link_color() {
    check "設定した Markdown 用の未訪問リンクの色が出る" \
          "$LINK_COLOR_OF('a.type_markdown') == '#123456'"
    check "設定した Markdown 用の訪問済みリンクの色が出る" \
          "$LINK_COLOR_OF('a.type_markdown:visited') == '#654321'"
    check "ほかのリンクの色は変わらない" \
          "$LINK_COLOR_OF('a:link') not in ('#123456', '#654321')"
    check "Markdown の編集欄の左の線もその色" \
          "$EDIT_LINE_OF('markdown') == '#123456'"
}

rules_density_loose() {
    check "ゆったりで段落の余白が既定より広い (24px -> 28px)" \
          "bool(re.search(r'margin-top:\s*28px', css))"
}

# --- テーマ固有の項目 --------------------------------------------
# テーマを足したら rules_<テーマ名> を書く。無ければ共通項目だけを見る。
# そのテーマを「そのテーマたらしめている点」を 1〜2 件書けばよい。

# common/style/.standard.css の段組みを使うテーマ向け。
# サイドバーが本文の横に並ぶこと。
rules_standard_layout() {
    check "article.main が段組みになっている (float + 100% 未満)" \
          "bool(re.search(r'(^|\})\s*article\.main\s*\{[^}]*float:\s*right[^}]*width:\s*[0-9]+%', css, re.S))"
    check "article.side が左に回り込む" \
          "bool(re.search(r'article\.side\s*\{[^}]*float:\s*left', css, re.S))"
}

rules_basic() {
    rules_standard_layout
}

rules_plain() {
    rules_standard_layout
    # 見出しの規則は種別 markdown の h2〜h6 も一緒に持つ (theme_headings_selector())
    check "見出しの下線が消えている (線と余白で段差を出す)" \
          "bool(re.search(r'(^|\})\s*h1,\s*section\.markdown h2[^{]*\{[^}]*border-bottom:\s*none', css, re.S))"
}

rules_docs() {
    rules_standard_layout
    check "本文の幅が止めてある (max-width)" \
          "bool(re.search(r'article\.main\s*>\s*section\.page[^{]*\{[^}]*max-width', css, re.S))"
    check "サイドが画面に留まる (position: sticky)" \
          "bool(re.search(r'article\.side\s*\{[^}]*position:\s*sticky', css, re.S))"
}

rules_card() {
    rules_standard_layout
    check "本文がカードになっている (角丸 + 影)" \
          "bool(re.search(r'article\.main\s*>\s*section\.page[^{]*\{[^}]*border-radius[^}]*box-shadow', css, re.S))"
}

# --- 配信中のサイトでしか見られない項目 --------------------------
# サイトの設定に依存するので、生成しただけでは判定できない。

rules_live() {
    # install.inc が SIDE_PAGENAME を '' に上書きしていると、
    # article.main が全幅になり Side が下へ回り込む。
    check "サイドバー無効化ルールが出ていない" \
          "not re.search(r'article\.main\s*\{[^}]*margin-left:\s*0px;\s*width:\s*100%', css)"
}

# --- ローカル生成 -------------------------------------------------

if [[ $# -gt 0 ]]; then
    themes=("$@")
else
    mapfile -t themes < <(theme_lib_themes)
fi

work="$(mktemp -d)"
trap 'theme_lib_cleanup; rm -rf "$work"' EXIT
site="$(theme_lib_make_site "${REPO_ROOT}/NextForm")"

for theme in "${themes[@]}"; do
    echo "[ローカル生成] ${theme}"
    if ! theme_lib_generate "$site" "$theme" default "$work/$theme"; then
        fail=$((fail + 1))
        continue
    fi
    CSS="$work/$theme/main.css"
    rules_common
    rules_heading_indent "$theme"
    if declare -F "rules_${theme}" > /dev/null; then
        "rules_${theme}"
    else
        echo "  --    ${theme} 固有の検査はまだ無い (rules_${theme} を書く)"
    fi
    echo
done

# --- 既定から動かした設定 ------------------------------------------
# 生成し直さないと確かめられないので、代表して basic で見る。
# (どのテーマも同じ common/style/ を読むため、テーマごとに回す必要はない)

for pattern in default tone-custom markdown-link-color link-color-only pre-scroll density-compact density-loose heading-flat; do
    echo "[設定] ${pattern}"
    if ! theme_lib_generate "$site" basic "$pattern" "$work/$pattern"; then
        fail=$((fail + 1))
        continue
    fi
    CSS="$work/$pattern/main.css"
    "rules_${pattern//-/_}"
    echo
done

# --- 配信中のサイト -----------------------------------------------

echo "[配信中] ${BASE_URL}"
html="$(curl -sk "${BASE_URL}/")"
css_path="$(sed -n 's|.*href="\(theme/[^"]*/style/main\.css\)[^"]*".*|\1|p' <<< "$html" | head -1)"
if [[ -z "$css_path" ]]; then
    echo "  FAIL  トップページが theme/*/style/main.css を参照していない"
    fail=$((fail + 1))
else
    live_theme="$(basename "$(dirname "$(dirname "$css_path")")")"
    CSS="$work/live-main.css"
    code=$(curl -sk -o "$CSS" -w '%{http_code}' "${BASE_URL}/${css_path}?nocache=$RANDOM")
    if [[ "$code" != "200" ]]; then
        echo "  FAIL  CSS を取得できない: HTTP $code (${css_path})"
        fail=$((fail + 1))
    else
        echo "  テーマ: ${live_theme}"
        rules_common
        if declare -F "rules_${live_theme}" > /dev/null; then
            "rules_${live_theme}"
        fi
        rules_live
    fi
fi

echo
if [[ $fail -eq 0 ]]; then
    echo "全項目 ok"
    exit 0
fi
echo "${fail} 件 失敗"
exit 1
