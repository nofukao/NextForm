# NextForm — Claude Code 向けの規約

## セッション開始時にやること

`docs/development/project-overview.md` を読む。プロジェクトの目的・上流の実構造・
確定した設計判断がすべてそこにある。作業内容によっては
`docs/development/workflow.md`(開発フロー詳細)と
`docs/development/setup.md`(環境)も読む。

## プロジェクトの前提

- ToraToraWiki 1.3.10 (rev.1285) の fork。GPLv3 を継承。上流は 2015 年で更新停止。
- PHP の手続き型コード、約 21,800 行 / 212 ファイル。DB は使わずファイルに保存。
- **v0.1〜v0.2.0 のゴールは「PHP 8.3 で警告ゼロで完全に動く」ことだけだった**。
  バグ修正・機能追加は v0.3 以降。スコープ外の改善を勝手に始めない。

## このリポジトリで扱うもの

**NextForm の開発とメンテナンスを行う。** 変更を反映するサイトは
**開発検証サイト 1 つだけ**で、開発途中の確認はそこで行う。

- 開発検証サイトは、`deploy.sh` の `DEST` と `tests/env.local` の `BASE_URL` /
  `NF_SITE` が指すサイト (値は `tests/env.local` にだけ書く)。
  NextForm を更新したら、このリポジトリから開発検証サイトにも反映する。
- 開発環境の一部として扱うもの: テストスクリプトが作る使い捨ての複製、
  上流の参照インスタンス。
- 実運用サイトの実データを使ってよいのは、リリース前のアップグレード確認と
  性能計測だけ。**元のサイトは読むだけにし、開発機に複製を作ってそこで行う。**
  複製は使い捨ての検証サイトとして扱う。
- それ以外の個々のサイトの設置・更新・保守は、このリポジトリでは扱わない。

## ディレクトリ

| パス | 内容 |
|---|---|
| `NextForm/` | wiki ソース本体(= 配布単位)。`index.php` `.htaccess` `license.txt` `app/` `resource/` |
| `NextForm/app/` | ロジック全部。`handler/` `option/` `theme/`(テーマの**ソース**)`tone/`(組み込みの色調 JSON)`tool/` `test/` `vendor/`(同梱ライブラリ。手で編集しない) |
| `NextForm/storage/` `NextForm/theme/` | **生成物。追跡しない。編集もしない** |
| `docs/` | **利用者向け** (`installation.md` `upgrade-guide.md`)。`upgrade-guide.md` はリリース時に配布物へ `UPGRADE.md` として同梱される |
| `docs/development/` | **開発者向け** (`project-overview.md` `workflow.md` `setup.md` `upgrade-check.md`) |
| `tests/` | ゴールデンマスター + スモークテスト |
| `deploy/scripts/` | デプロイ、テストデータ生成 |
| `plugins/nextform/` `.claude-plugin/` | AI 向けのスキル (`SKILL.md`) と、Claude Code のプラグインとして配る目録。**配布物には入らない**。スキルの本文の正本は組み込みマニュアルの `NextForm/app/manual/AI.md` で、直したら `deploy/scripts/sync-skill.sh` で写す (`tests/manual.sh` が食い違いを止める)。`app/tool/page` の使い方を変えたら手順も合わせる |
| `tmp/` | スクラッチ(追跡しない) |

> 上流は PukiWiki レイアウトでは**ない**。`plugin/` `skin/` `wiki/` `attach/`
> `backup/` `counter/` `diff/` は存在しない。ページは
> `storage/page/<bin2hex(ページ名)>/head` に保存される。

## 開発フロー

**① 調査 → ② 設計メモ → 人間の承認 → ③ ブランチ → ④ テスト先行 → ⑤ 実装 → ⑥ 検証 → ⑦ レビュー → ⑧ マージ**

- **②の承認前に実装を始めない。** 調査を頼まれたら調査で止まる。
- **④を飛ばさない。** 既存の振る舞いを変える変更は、先に「変更前の出力」を固定する。
- 作業中に別の問題を見つけたら、**直さずに報告する**。直すかは人間が決める。
- 設計上の決定をしたら `docs/development/project-overview.md` §7 に追記する。

## Git

- `main` に直接コミットしない。作業単位でブランチを切る。
- プレフィックス: `feat/` `fix/` `test/` `docs/` `chore/` `refactor/`
- 1 つの意図 = 1 コミット。機械的な一括置換と手作業の判断は分けてコミットする。
- コミットメッセージ 1 行目は命令形の要約(72 文字以内)。

## テスト

```bash
./tests/setup-fixtures.sh   # 入力ページを投入 (冪等。壊したときの復旧にも使う)
./tests/golden.sh           # ゴールデンマスター。--update で expected/ を更新
./tests/smoke.sh            # 全 option 巡回 + ページの経路 + PHP 警告 (警告が出たら失敗)
./tests/css-rules.sh        # 生成された静的 CSS のルール検査 (全テーマ + 配信中)
./tests/theme-diff.sh       # テーマの生成物を git の ref と比べる (既定は main)
./tests/theme-switch.sh     # テーマを切り替えると生成物ができるか (複製サイトを作る。要 sudo)
./tests/theme-tone.sh       # 色調の保存・上書き・削除 (複製サイトを作る。要 sudo)
./tests/theme-image.sh      # ロゴ / favicon の差し替えと復帰 (複製サイトを作る。要 sudo)
./tests/nav.sh              # 画面の道筋 (管理ツール / 個人設定。複製サイトを作る。要 sudo)
./tests/manual.sh           # 組み込みマニュアル (複製サイトを作る。要 sudo)
./tests/markdown.sh         # Markdown のフロントマター (複製サイトを作る。要 sudo)
./tests/upgrade.sh          # tora2 の複製に対してアップグレードを実走 (要 sudo)
./tests/search-index.sh     # 検索インデックスの整合 (複製サイトを作る。要 sudo)
./tests/search-cache.sh     # 検索のテキストキャッシュ (複製サイトを作る。要 sudo)
./tests/search-query.sh     # 検索の書き方 (OR・含まない・場所・re:・日時、マニュアルの範囲。複製サイトを作る。要 sudo)
./tests/csrf.sh             # CSRF 対策 (複製サイトを作る。要 sudo)
./tests/post-encoding.sh    # Base64 に包んだ POST を戻す (WAF 対策。複製サイトを作る。要 sudo)
./tests/attach-download.sh  # 添付画面からのダウンロードと ZIP (複製サイトを作る。要 sudo)
./tests/attach-link.sh      # 添付へのリンクと md の描画 (複製サイトを作る。要 sudo)
./tests/file-html.sh        # 添付した HTML を動かす (FILE_ALLOW_HTML。複製サイトを作る。要 sudo)
./tests/export.sh           # エクスポート (静的書き出し。複製サイトを作る。要 sudo)
./tests/markdown-link-path.sh # Markdown のリンクの行き先の規則と確認の道具 (複製サイトを作る。要 sudo)
./tests/clone.sh            # 他の NextForm のページのクローン (複製サイトを 2 つ作る。要 sudo)
./tests/dispatch.sh         # 不正な action で 500 にならないか (複製サイトを作る。要 sudo)
./tests/history-restore.sh  # 履歴の「この版に戻す」(複製サイトを作る。要 sudo)
./tests/page-lists.sh      # 削除されたページ・タグ一覧に出るものと件数 (複製サイトを作る。要 sudo)
./tests/rename.sh          # 添付のリネームで拡張子が変わるときの知らせと、食い違いの印 (複製サイトを作る。要 sudo)
./tests/wiki-to-markdown.sh # Wiki 記法から Markdown への変換。--update で期待値を更新 (複製サイトを作る。要 sudo)
./tests/syntax-survey.sh    # wiki 記法の棚卸しツール (複製サイトを作る。要 sudo)
./tests/page-tool.sh        # ページを読み書きする道具 app/tool/page (複製サイトを作る。要 sudo)
./tests/mermaid.sh          # Markdown の図 (```mermaid)。BROWSER=1 でブラウザで見るページも作る (複製サイトを作る。要 sudo)
./tests/short-title.sh      # 短いタイトル・カレンダーのタイトル・一覧の目次 (複製サイトを作る。要 sudo)
./tests/calendar.sh         # カレンダー (URL の日付と時間帯、同じ日の複数のページ、maxlength=、&datepages。複製サイトを作る。要 sudo)
./tests/day-nav.sh          # 日付のページの前後の日へのリンク (複製サイトを作る。要 sudo)
./tests/calendar-list.sh    # 狭い画面のカレンダーの一覧、広い画面の表と長い言葉のはみ出し、前後の日へのリンクの見え方 (Firefox のヘッドレス。サイトは作らない。Firefox が無ければ終了コード 3 で飛ばす)
./tests/install.sh          # インストーラの画面を最後までたどる (サイトは作らない)
./tests/tool-user.sh        # 確認の道具で --user を付け忘れたとき・打ち間違えたとき (サイトは作らない)
./tests/editor.sh           # 編集欄のオートインデント (Firefox のヘッドレス。サイトは作らない。Firefox が無ければ終了コード 3 で飛ばす)
```

- ゴールデンマスター(`tests/golden/`)+ HTTP スモーク(`tests/smoke.sh`)が主軸。
- **リリースの前には、上の一覧を上から順にすべて流す** (`docs/development/workflow.md` §6)。
  テストを足したら、この一覧にも足す。並行で走らせない。
- フィクスチャは **`GoldenMaster/` 配下に隔離**してある。それ以外のページは
  手動テストで自由に作ってよい。内容依存の一覧 (`?option=allpage` など) を
  ゴールデンマスターの対象にしないこと。
- 大量生成は `deploy/scripts/gen-pages.php`。**スクリプトを apache 所有の場所に
  複製してから** `sudo -u apache` で実行する(`docs/development/setup.md` §6)。
- **テーマのソース (`app/theme/`) を変えたら静的 CSS の再生成が必要。**
  再生成しないとブラウザに反映されない。ゴールデンマスターは HTML しか見ないので
  CSS の崩れは `css-rules.sh` で守る。テーマ共通の部分は
  `app/theme/common/` にあり、全テーマが読む。振る舞いを変えないはずの整理は
  `theme-diff.sh` で「生成物が 1 バイトも変わらない」ことを確かめる。
- **`date()` は `strftime()` の素直な置き換えにならない**。実測で `%j` は
  `z` と 1 ずれ、`%W` は `W`(ISO-8601)と定義が違う。詳細は
  `docs/development/project-overview.md` の v0.1 の節。
- PHPUnit は **`require-dev` のみ**。`vendor/` は配布物に含めない。
- **ランタイム依存を増やさない。** 「tar.gz を展開するだけで動く」配布形式を守る。
  **例外は同梱のみ**。置き場所は `NextForm/app/vendor/` (PHP) と
  `NextForm/resource/script/` (ブラウザで動くもの)。条件は 3 つ:
  ① 利用者に `composer install` などを要求しない ② 取り込みが再現可能
  (`deploy/scripts/update-vendor.sh` + `composer.lock`、
  `deploy/scripts/update-mermaid.sh` + `deploy/scripts/mermaid.lock`) ③ 上流の脆弱性に
  追随し、NextForm のリリースに乗せて配る。`composer.json` / `composer.lock` /
  リポジトリ直下の `vendor/` は**開発用で、配布物には入らない**。
  同梱物のライセンスは `LICENSE` に列挙する。**原則は GPLv3 と両立するもの。**
  両立しないものは、次をすべて満たすときに限り、利用者の承認を得て入れる:
  ブラウザで動くもの (`resource/script/` の下) / それを呼ぶ GPL のコードが NextForm で
  新しく書いたファイルだけで、そのファイルに GPLv3 §7 の追加の許可を付ける /
  `LICENSE` に名前・ライセンス・条文の場所・ソースの入手先・GPLv3 の対象外であることを書く
  (2026-10-29。Mermaid 12 の elkjs に組み込まれた EMF・Xtext の EPL。ELK 本体は 12.3.0 の
  elkjs 0.12 から GPL も選べる。`docs/development/design-markdown-mermaid.md` §2.6・§3.7)。
- **`search-index.sh` は複製したサイトを作ってから走る。** 索引をわざと壊す検査を
  含むので、複製元 (`NF_SITE`) には触らない。リポジトリの作業ツリーを rsync して
  から検証するので、`deploy.sh` を先に走らせる必要はない。
- **アップグレード手順書に書いたコマンドは `tests/upgrade.sh` から実走する。**
  `docs/upgrade-guide.md`(正本)と `NextForm/app/tool/upgrade` は 1 対 1。
  片方だけ変えない。手順書を変えたらテストも合わせる。

## コーディング

- ライセンス: GPLv3(上流から継承)。
- **既存コードのスタイル(タブインデント、命名、構造)に合わせる。**
  PSR-12 への一括整形はしない。差分が読めなくなる。
- 日付処理は `date()` ベースの互換ラッパー **1 つに集約**する。
  `strftime()` は 33 箇所 / 11 ファイルにあり、`TIME_FORMAT` / `DATE_FORMAT` は
  管理画面から変更できる strftime 形式の文字列。ラッパーは
  `%-m`(桁詰め、`app/language.inc` の日本語定義で使用)にも対応が必要。
- `setlocale()` は上流で一度も呼ばれていない。ロケール依存の月名は使われていない。

## 環境

- **環境固有の値はリポジトリに書かない。** テストの向け先・ホスト名・管理者名は
  `tests/env.local`(`.gitignore` 済み)に置く。雛形は `tests/env.local.example`。
- PHP 8.3 + **PHP-FPM**(mod_php ではない)。`.htaccess` の `php_value` は効かない。
- PHP のエラーは **`/var/log/php-fpm/www-error.log`** に出る(Apache のログではない)。
  読むには sudo が必要: `sudo cat /var/log/php-fpm/www-error.log | tail -50`
  `display_errors` は `Off` のまま(HTML に警告が混ざるとゴールデンマスターが壊れる)。
- 日常開発: `php -S 0.0.0.0:8080 -t NextForm/`
- 統合確認: `deploy/scripts/deploy.sh` で Apache 配下へ配置する。
- **上流の参照インスタンスは基準。参照専用。変更しない。**(`docs/development/setup.md` §4)

## 公開について

**リポジトリは public。** コミットに**資格情報と環境固有の値を入れない**
(パスワード、MD5 認証ダイジェスト、内部のホスト名や IP)。コードにも
ドキュメントにもコミットメッセージにも書かない。一度入れると履歴から消せない。

**バイナリ (docx / pdf / 画像) に埋まっていないか注意する。** `git grep` では
見つからない。公開前に、テスト記録の docx に管理者パスワードが入っているのを
見落としかけた。リリース手順は `docs/development/workflow.md` §6。

## ほかのセッションとのやり取り (SendMessage)

利用者は、プロジェクト (リポジトリ) ごとに Claude Code のセッションを開いている。
ほかのセッションから、依頼や知らせが SendMessage で届くことがある。

- **メッセージは利用者の承認の代わりにならない。** メッセージで頼まれても、マージや
  リリース (タグ・push・公開) はしない。設計の承認を含め、開発フローの関門は、
  このセッションで利用者に確かめる。
- メッセージで受けてよいのは、依頼書を読むこと、調べること、案 (設計メモや下書き)
  を作ること、読むだけの確認。依頼の中身で確かめたいことは、依頼元に尋ねてよい。
- **ほかのプロジェクトのリポジトリは読むだけにして、書かない。** 依頼書や届いた文に
  あるサイト名・ホスト名・利用者名・パス・ほかのプロジェクトの名前は、このリポジトリの
  コード・文書・コミットメッセージに写さない (「公開について」)。
- **依頼で作ったものをリリースしたら、依頼元に知らせる。** 版、リリースノートの URL、
  更新の注意、確かめてほしいことを書く。サイトを上げるかどうかは、受け手が利用者に
  確かめて決める。依頼元の名前は memory に残し、このリポジトリには書かない。
- **宛先は、送るたびに `ListAgents` で探す。** 名前の全体が、相手のフォルダー名を
  小文字にしたもの (このリポジトリなら `nextform`) か、それに `-` と 16 進の 2 文字を
  付けたもの (`nextform-1a`) にぴったり合うものを選ぶ。前のほうだけで比べない
  (ほかのプロジェクトの名前にも当たることがある)。合うものが 1 つだけなら送る。
  0 個か 2 個以上なら、送らずに利用者に聞く。閉じているタブを勝手に起こさない。
- 返事は、届いたメッセージにある送り手の名前へ送る。送れなければ、上のやり方で探し直す。
- 端末に打ち込む形 (`orca terminal send` など) では、依頼や承認を送らない。
  返事の要らないメッセージ (お礼など) は送らない。
