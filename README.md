# NextForm

**ToraToraWiki 1.3.10 を PHP 8 で動くようにした fork です。**
データベースを使わず、展開してブラウザで開くだけで動く wiki エンジンです。

---

## NextForm とは

[ToraToraWiki](http://toratora.wiki/) は、データベースを必要としない
PHP 製の wiki エンジンです。よくできたソフトウェアですが、
**2015 年の 1.3.10 (rev.1285) を最後に更新が止まりました。**

その後 PHP は 8 系に進み、ToraToraWiki は**起動すらできなくなりました**。
`get_magic_quotes_gpc()` が PHP 8 で削除されたためで、インストーラにも到達できません。

NextForm はこの状態を解消するための fork です。
**まず「今の PHP でちゃんと動く」ところまで戻すこと**を第一の目的としています。

### 受け継いでいるもの

- **データベース不要。** ページも添付ファイルもファイルとして保存します
- **展開するだけで動く。** composer も外部ライブラリも要りません
- **PHP だけで完結。** 追加の拡張モジュールは不要です

この「持ち込みの少なさ」は上流の美点なので、今後も崩さない方針です。

---

## 現在の状態

最新の版と、版ごとの変更点は [CHANGELOG.md](CHANGELOG.md) にあります。
上流の ToraToraWiki 1.3.10 から、主に次のことが変わっています。

| 版 | 主な変更 |
|---|---|
| v0.1〜v0.2 | PHP 8.3 で警告ゼロで動くようにした (下の「出発点」)。既存サイトのアップグレードの道具と手順書 |
| v0.3〜v0.4 | 検索の索引の壊れを直し、検索を速くした。CSRF 対策などのセキュリティの見直し |
| v0.8 | 表示の設定とテーマ、Markdown 記法、マニュアルの組み込み (v0.5〜v0.8 の作業をまとめて公開) |
| v0.9〜v0.16 | Markdown の折りたたみと部分編集、WAF 対策、添付のまとめてダウンロード、ほかの NextForm のページのクローン、添付へのリンク、Wiki 記法から Markdown への変換、履歴の「この版に戻す」 |
| v0.17〜v0.20 | コマンドラインでページを読み書きする道具と AI 向けの手順、Mermaid の図、検索の書き方 (OR・含まない・場所・日時)、AI 向けのマニュアルのページ |
| v0.21〜 | 短いタイトル、カレンダーのマスのタイトルと同じ日の複数のページ、一覧の目次、Markdown の `[[名前]]` を子ページへのリンクに ([リンクの行き先の書き方](#リンクの行き先の書き方)) |

### 出発点 — v0.1 でやったこと

v0.1 のゴールは **「PHP 8.3 で警告ゼロで完全に動くこと」だけ**でした。
バグ修正や機能追加は意図的に含めず、土台を固めてから先に進みました。

PHP 8.3 で全画面を巡回すると **4,980 件**の警告・非推奨が出る状態から始めました。

| 分類 | 件数 | 対応 |
|---|---:|---|
| 参照渡しコールバック (`usort` に `function f(&$a, &$b)`) | 4,554 | 8 関数から `&` を外した |
| null への配列アクセス | 378 | ページツール 11 関数を修正 |
| null 引数の非推奨 (`explode` `unpack` `urlencode`) | 184 | `app/util.inc` の 3 行に集中していた |
| `strftime()` の非推奨 | 37 | `date()` ベースの互換ラッパー `nf_date()` に集約 |
| PHP 8 で削除済みの関数 | 2 | `get_magic_quotes_gpc()` / `each()` |
| その他 (非数値の演算など) | 4 | |

**結果は 0 件です。** 対象は 33 ファイル、すべて `app/` の中に収まっています。

作業中は一貫して**ゴールデンマスターテスト**で HTML 出力を突き合わせ、
**振る舞いが変わっていないこと**を確認しながら進めました。
ページの保存形式は上流から一切変えていません。

### あわせて直した表示の不具合

実運用のテストで見つかったものです。

- インストーラがサイドバーを無効化する設定を書き込み、サイドバーが本文の下に回り込む
- 編集画面で、行頭にカーソルがあると Chrome で見えなくなる
- `&pre` の長い行が折り返されず、横スクロールが必要になる

---

## 動作環境

| | |
|---|---|
| PHP | **8.3** で動作確認 (PHP-FPM) |
| web サーバー | Apache 2.4 で動作確認。`.htaccess` を使います |
| データベース | **不要** |
| PHP 拡張 | 標準構成のみ。intl / bcmath などは不要です |
| その他 | 設置ディレクトリに web サーバーからの書き込み権限が必要です |

---

## 入手

**[Releases](https://github.com/nofukao/NextForm/releases/latest) から
`NextForm.tar.gz` をダウンロードしてください。**

> ⚠️ GitHub が自動で付ける「Source code (zip / tar.gz)」は**リポジトリ全体**です。
> 開発用のファイル (`tests/` `deploy/` `docs/`) を含み、`UPGRADE.md` が入らず、
> 展開先も `NextForm-0.2.0/` になるため、下の手順のままでは設置できません。
> 設置に使うのは**リリースに添付されている `NextForm.tar.gz`** のほうです。

---

## インストール

配布物を展開して web サーバーに置き、ブラウザで開くだけです。

```bash
tar xzf NextForm.tar.gz
sudo mv NextForm /var/www/html/mywiki
sudo chown -R apache:apache /var/www/html/mywiki
```

ブラウザで `https://example.com/mywiki/` を開くとインストーラが起動します。
言語・管理者・テーマを設定すると、`index.php` が書き換えられて設置完了です。

詳しい手順と設置後の注意は **[docs/installation.md](docs/installation.md)** にあります。

---

## 既存の ToraToraWiki からのアップグレード

**すでに ToraToraWiki 1.3.10 を運用している場合、そのまま NextForm にできます。**
ページも添付ファイルも設定もそのままです。保存形式を変えていないためです。

同梱のスクリプトを使う方法と、手作業で行う方法の 2 通りを用意しています。
まず `--dry-run` で、何が起きるかだけ確認できます。

```bash
php NextForm/app/tool/upgrade /var/www/html/mywiki/index.php --dry-run
```

手順の詳細は **[docs/upgrade-guide.md](docs/upgrade-guide.md)** にあります
(配布物の中では `UPGRADE.md` という名前で同梱しています)。

書き換えるのは `app/` `resource/` `license.txt` と、再生成される `theme/` だけです。
`index.php` `install-info.dat` `storage/` `.htaccess` には触れません。
利用者が `app/plugin/` に置いたプラグインや独自テーマも、削除せずそのまま残します。

---

## リンクの行き先の書き方

ページは `親/子` の名前で階層を作れます。リンクにページ名を書くとき、`./` も `../` も
付けない名前だけの意味は、記法で違います (0.25.0 から)。

| `料理/イタリアン` に書いたとき | Wiki 記法 `[[..]]` | Markdown 記法 `[[..]]` と `[..](..)` |
|---|---|---|
| `ピザ` | `ピザ` (トップの階層) | `料理/イタリアン/ピザ` (子) |
| `./ピザ` | `料理/イタリアン/ピザ` | `料理/イタリアン/ピザ` |
| `../和食` | `料理/和食` | `料理/和食` |
| `/和食` | `和食` | `和食` |

Wiki 記法は、上流の ToraToraWiki と同じく名前だけをトップの階層から読みます。
Markdown 記法は、ディレクトリと同じく名前だけをそのページの子として読みます。
Markdown のページでは `[[ピザ]]` と書くだけで子ページへのリンクになります。

詳しくは組み込みマニュアルの、トップのページ (`NextFormManual/ja`) の「相対ページ名」と、
「Markdown記法のリンク・画像・添付」(`NextFormManual/ja/Markdown/Link`) にあります。
0.24.0 までのサイトから上げるときは、手順書の「Markdown の `[[名前]]` の行き先を確かめる」を
見てください。

---

## AI でページを編集する

NextForm 0.17.0 から、ページを読み書きするコマンドラインの道具 **`app/tool/page`** を
同梱しています。Web の画面を使わずに、サーバーの上でページの一覧・読み出し・書き込みが
できます。AI (Claude Code など) に作業の記録をページへ残させる、といった使い方を想定しています。

```bash
sudo -u apache php /var/www/html/wiki/app/tool/page /var/www/html/wiki/index.php \
    write 作業記録/2026-10 --user editor --dry-run < 原稿.md
```

- 画面から保存したときと同じ扱いで書きます (題名とタグが本文から取られます)
- 既にあるページは `--overwrite` を付けたときだけ書き換え、前の版は必ず履歴に残します
- 結果は JSON で出します。使い方は **[docs/page-tool.md](docs/page-tool.md)** にあります

AI 向けの手順 (スキル `SKILL.md`) も用意しています。接続先
(SSH の別名、サイトの場所、サイトの所有者、書き手の名前) は推測せずに利用者に聞き、
書く前に必ず確認を求めます。AI への渡し方は 3 通りです。

AI はサイトのサーバーの上で道具を動かして書きます (Web の画面からは書きません)。
**サイトのサーバーに SSH で入れることが前提**で、SSH で入れないサイトには書けません。

### サイトのマニュアルの URL を渡す (NextForm 0.20.0 以降)

同じ手順が、サイトの組み込みマニュアル `NextFormManual/AI` にあります。AI には、
たとえば次のように頼みます。手元に何も入れずに済み、手順はそのサイトの版に合います。

> https://〈サイト〉/?〈ページ名〉 に○○を書いてください。書き方は
> https://〈サイト〉/?NextFormManual/AI を読んでください。
> サーバーには SSH の別名 〈別名〉 でつながります。

- **0.20.0 以降のサイトの URL を渡してください。** それより前の版では `NextFormManual/AI` が
  組み込みのページではなく、書く権限のある人なら誰でも普通のページとして作れます。
- ログインしないと読めないサイトでは、AI は Web から手順を読めません。下の 2 つの
  どちらかで手元に入れてください。

### Claude Code のプラグインとして入れる

```
/plugin marketplace add nofukao/NextForm
/plugin install nextform@nextform
```

- Claude Code 2.1.275 以降なら `/plugin install nextform --marketplace nofukao/NextForm`
  の 1 行でも入ります。
- NextForm のページを扱う場面で自動で呼ばれます。明示して呼ぶときは `/nextform:nextform-pages` です。
- 更新は自動では届きません (公式以外のマーケットプレイスは自動更新が既定で切れています)。
  `/plugin` の Marketplaces から自動更新を有効にするか、
  `claude plugin marketplace update nextform` のあと `claude plugin update nextform@nextform` を
  実行してください。
- 版を固定するときは `/plugin marketplace add nofukao/NextForm#v0.17.0` のようにタグを付けます。

### SKILL.md をフォルダーに写す

スキルは [plugins/nextform/skills/nextform-pages/SKILL.md](plugins/nextform/skills/nextform-pages/SKILL.md)
の 1 ファイルだけです。読み込む AI ツールのスキルのフォルダーに写します。
本文はサイトのマニュアル `NextFormManual/AI` と同じです
(正本は [NextForm/app/manual/AI.md](NextForm/app/manual/AI.md))。

```bash
mkdir -p ~/.claude/skills/nextform-pages
curl -fsSL https://raw.githubusercontent.com/nofukao/NextForm/main/plugins/nextform/skills/nextform-pages/SKILL.md \
    -o ~/.claude/skills/nextform-pages/SKILL.md
```

| AI ツール | 写す先 |
|---|---|
| Claude Code | `~/.claude/skills/nextform-pages/` (リポジトリごとなら `.claude/skills/nextform-pages/`) |
| OpenAI Codex・GitHub Copilot・Gemini CLI・Cursor | `~/.agents/skills/nextform-pages/` |

`SKILL.md` は AI ツールに共通の形式 ([Agent Skills](https://agentskills.io/)) で書いています。
更新は自分で写し直してください。

---

## 配布物の構成

```
NextForm/
├── index.php          エントリポイント (インストール時に書き換わる)
├── .htaccess
├── license.txt
├── UPGRADE.md         アップグレード手順
├── app/               ロジック全部
│   ├── handler/       ページ種別 (wiki / text / file)
│   ├── option/        画面 (42 種)
│   ├── theme/         テーマの**ソース**
│   ├── plugin/        利用者が追加するプラグインの置き場
│   └── tool/          CLI ツール (upgrade / update_wiki / page など)
└── resource/          JavaScript や画像
```

設置後、次の 3 つが生成されます。**配布物には含まれません。**

| | |
|---|---|
| `storage/` | ページ・添付ファイル・検索インデックス |
| `theme/` | 配信される静的な CSS / JavaScript / 画像 |
| `install-info.dat` | サイトの設定 |

> `app/theme/` は**テーマのソース**で、実際に配信される `theme/` はそこから
> 生成されます。`app/theme/` を編集しただけではブラウザに反映されません。
> 管理ツールの「外観の設定」をそのまま適用するか、`app/tool/update_wiki` を実行してください。

---

## これから

次の予定と、これまでに決めたことは、開発者向けの
[docs/development/project-overview.md](docs/development/project-overview.md) (ロードマップ) にあります。
版ごとの変更点は [CHANGELOG.md](CHANGELOG.md) にあります。

---

## 開発について

| ドキュメント | 内容 |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | 開発の進め方の要約。まずここから |
| [docs/development/project-overview.md](docs/development/project-overview.md) | 目的・上流の実構造・確定した設計判断・ロードマップ |
| [docs/development/workflow.md](docs/development/workflow.md) | 開発フローとテスト戦略 |
| [docs/development/setup.md](docs/development/setup.md) | 開発環境の作り方 |

テストは 4 本立てです。

```bash
./tests/golden.sh      # ゴールデンマスター。HTML 出力が変わっていないこと
./tests/smoke.sh       # 全 42 画面の巡回と PHP 警告の集計
./tests/css-rules.sh   # 生成された静的 CSS のルール検査
./tests/upgrade.sh     # 既存サイトの複製に対してアップグレードを実走
```

---

## 上流との関係

NextForm は**独立した fork** です。上流は 11 年間更新されていないため、
変更を送り返すことはしていません。

素の上流は Git のタグ **`upstream/1.3.10`** にあります。fork が何を変えたかは
これで確認できます。

```bash
git diff upstream/1.3.10 v0.2.0 -- NextForm/app/
```

ToraToraWiki の作者である terus 氏に感謝します。
データベースを使わずここまで作り込まれた wiki エンジンは貴重で、
NextForm はその土台の上に成り立っています。

---

## ライセンス

**GPLv3** です。上流の ToraToraWiki から継承しています。
詳細と、同梱している第三者ソフトウェア (Prototype.js / google-code-prettify /
JSColor / md5.js) のライセンスについては [LICENSE](LICENSE) を参照してください。
