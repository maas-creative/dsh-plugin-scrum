<p align="center">
  <img src="docs/assets/logo.png" alt="Scrum logo" width="112" height="112">
</p>

# Scrum

**Beta · v0.7.0**

**DSHで、計画・担当への委譲・結果回収・成果物確認をつなぐマルチエージェントプラグイン。**

依頼を親エージェントに伝え、担当の役割とモデルを割り当て、結果を親へ回収します。成果物を確認し、タスクの状態を更新するまでを同じ実行記録で管理します。

```text
hdt このプロジェクトの不具合を調査して修正し、テストと成果物の確認まで行ってください
```

`hdt`はHardTackleというScrum独自のモード名の略です。計画から実行・確認まで継続するモードを有効にします。通常の依頼でも担当への委譲は利用できます。

[リリース](https://github.com/maas-creative/dsh-plugin-scrum/releases) · [設定と実行仕様](docs/runtime-reference.md) · [Issues](https://github.com/maas-creative/dsh-plugin-scrum/issues)

## コンテキスト管理

会話の圧縮・要約・上限超過からの復旧には、DSH 標準の `@deepseek-ai/dsh-compaction-basic` を使います。ローカルモデルでは、Scrum がコンテキスト容量に応じて圧縮のタイミングを調整し、キャッシュを再利用できる先頭部分を保ちます。

Docker隔離を設定すると、担当ごとにDocker Sandboxes内でDSHのSDKプロセスを実行します。担当は個別の作業領域と履歴を持ち、指定した推論APIへ接続します。報告と変更差分を親が回収し、成果物を確認します。

![DSH WebでのScrum接続状態、hdt操作、担当一覧](docs/assets/scrum-workspace.png)

*DSH Web上のScrum表示。担当の状態は公開用サンプルです。*

<details>
<summary>GPU の状態と担当ごとのモデル設定を見る</summary>

![DSH Webのローカル最適化とツール切替](docs/assets/local-gpu.png)

*モデルを呼び出す前の画面です。KV ヒット率と平均 TTFT は計測後に表示されます。*

![DSH Webの役割別モデル選択](docs/assets/worker-models.png)

</details>

## できること

| 機能 | 使い方・動作 |
| --- | --- |
| 担当への委譲 | 役割・カテゴリ・スキルを指定して、前景または背景で作業を実行します。既存の担当への追加指示もできます。 |
| 担当ごとのモデル設定 | DSHのモデル一覧から担当のモデルを選択します。保存した設定は次に起動する担当へ適用されます。 |
| 結果回収と成果物確認 | 担当の終了報告を元の親へ配送します。親がファイルの内容とハッシュを確認し、タスクの完了を反映します。 |
| 依存関係と再開 | タスクの依存関係、チェックポイント、再試行、Team状態を保存します。成果物の確認と終了処理を経てワークフローを完了します。 |
| Gitメモリ | MarkdownとGitでメモリを保持し、検索・履歴・整理案の確認と適用を行います。 |
| 編集・検索・外部操作 | LSP、AST検索、ブラウザ、macOSのComputer Use、MCPを接続できます。追加ツールには個別の依存関係や権限設定が必要です。 |

## 導入

対応環境は**macOS arm64、Node.js `^24.22.3 || >=26.13.1`、DeepSeek Harness 0.3.0-rc.4**です。モデルの認証は DSH 側で設定します。ローカルモデルを選ぶと、登録済みの候補から役割ごとに選択します。利用可能なモデルと料金は接続先によります。

GitHubからソースを取得して導入します。

```sh
git clone https://github.com/maas-creative/dsh-plugin-scrum.git
cd dsh-plugin-scrum
npm ci
```

DSHのWebプロファイルへ、ローカルのScrumパッケージをバンドルとして導入し、起動します。`/absolute/path/to/dsh-plugin-scrum`はクローン先の絶対パスへ置き換えてください。

```sh
npx dsh plugin --profile web add /absolute/path/to/dsh-plugin-scrum
npx dsh web
```

DSHのプラグイン管理はpnpmを使用します。利用環境でpnpmを実行できるようにしてください。バンドル導入により、Scrumの実行機能とDSH Web用の画面拡張を登録します。DSH側のPluginsページで有効化状態を確認できます。

実行記録の保存先を指定する場合は、`$DSH_HOME/profiles/web/cordis.patch.yml`に次の上書き設定を追加します。既存の設定を丸ごと上書きしないでください。指定後はDSHを再起動します。

```yaml
- id: scrum
  config:
    standalone:
      dataDir: /absolute/path/to/scrum-data
```

CLIとプロファイル構成は[DSHの説明](https://github.com/shiguredo/deepseek-harness)を参照してください。

## 最初の依頼

DSHの会話で、完成させたいものと確認条件を伝えます。

```text
hdt ログイン失敗の原因を調べ、修正してください。
完了条件は、正常ログインと認証エラーのテストが通り、変更内容を説明できることです。
```

親が計画とタスクを作成し、担当へ委譲します。結果の回収後、親が成果物の内容とハッシュを検証して完了を記録します。

| 操作 | コマンド |
| --- | --- |
| HardTackleを有効にして依頼 | `hdt 依頼内容` または `/hdt 依頼内容` |
| 状態を見る | `/scrum status` |
| 担当一覧を開く | `/scrum-panel` |
| 一時停止 | `/scrum pause` |
| 再開 | `/scrum resume` |
| 接続・依存関係を診断 | `/scrum-doctor` |
| カスタムコマンド設定を再読み込み | `/scrum-reload` |

`hdt`だけを入力するとモードを有効にしますが、目標は作りません。引用やコード内のキーワードでは開始しません。明示停止後は、利用者の再開操作が必要です。

## DSHの画面で見る

DSH Webの会話上部に、**Scrumの接続状態**と**hdtの有効・停止状態**を表示します。有効化・停止・再開も上部から操作できます。

「担当一覧」を開くと、右側の Scrum パネルで3つの表示を切り替えられます。

| タブ | 確認・変更できること |
| --- | --- |
| 担当一覧 | 作業名、役割、モデル、実行状態、待機・失敗理由を表示します。「要確認」「成果物」で絞り込み、結果やファイルのハッシュを展開できます。 |
| GPU | 最適化の ON／OFF、プロバイダ、KV ヒット率、平均 TTFT、Single-flight 待機数、アクティブ枠を確認できます。実行の合間に Compact と Expanded を切り替えられます。 |
| モデル | 1モデル共用と役割別の割り当てを確認できます。役割を開いてモデルと推論強度を選ぶと、このホストで次に起動する担当に反映されます。個別指定はリセットできます。 |

DSH Webでは画面から、CLI／SDKではコマンドと実行APIから操作できます。

## LM Studio・Ollama などのローカルモデルを使う

Scrum を有効にした DSH で **Settings → Models** を開き、OpenAI Chat Completions 互換のプロバイダーを1件登録します。LM Studio の例は Base URL `http://localhost:1234/v1`、Ollama の例は `http://127.0.0.1:11434/v1` です。llama.cpp や vLLM でも、起動済みサーバーの OpenAI 互換 URL を登録します。

DSH のモデル検出で一覧を取得し、使うモデルを保存します。一覧を提供しないサーバーは、配信 ID を DSH のモデル設定に直接入力します。API キーを要求するサーバーは DSH の同じ設定画面で認証を設定します。保存したローカルモデルを会話で選択すると、Scrum がコンパクトなツール一覧、Prefix キャッシュ、通常コールの並列化、ローカル向け圧縮を適用します。Scrum 専用のプロバイダーや環境変数は不要です。

- サーバーがコンテキスト長・出力上限を通知する場合はその値を使用します。通知しない場合は DSH のモデル設定で実際の値を確認します。Scrum は DSH が採用した汎用の未指定上限に対して、コンテキスト 32K・出力 2,048 の既定を使います。DSH に表示・予算計上する値は実スロットのままです。ローカル実行では `@earendil-works/pi-ai` が出力上限計算に予約する 4,096 トークンを内部呼び出しだけで補正するため、実スロット 8K（`contextWindow: 8192`）でも `max_completion_tokens` が 1 に潰れません。ただし初回プロンプトの余裕を確保するため、ローカル LLM は実スロット **16K〜32K tokens** を推奨し、8K を使う場合は実スロット値を明示してください。
- 親が登録済みローカルモデルを選択し、担当モデルの指定がない場合、モデル1件なら同じモデルを使います。複数なら同じ接続先の保存済み一覧から、モデル ID と入力能力を基に役割へ割り当てます。明示的なモデル選択、Scrum の担当設定、既存の手動ルーティングが優先されます。配信構成が変わった場合は DSH で再検出・保存します。
- `/scrum-auto-local-metrics` に HTTP 要求、ウォームアップ、待機、キャッシュ使用量のカウンターを表示します。`/scrum-local-tools expanded` は次のターンからツール一覧を展開し、`compact` で戻します。元のツール許可はどちらにも適用されます。 DSH rc.3 の標準構成では、メインの44ツールに `wait_agent` が含まれます。言語サーバー診断の `lsp_diagnostics` は実装・レビュー・検証などの担当ロールで既定に含まれ、メインでも `expanded` や既存の `toolCatalog.extraTools` で元の許可範囲内から利用できます。実際の件数は登録済みツールと許可設定に従います。`contextWindow` が 8,192 以下のローカルルート（実際の 8K スロット）では、ツール一覧を自動で最小プロファイルに絞り、組み込みスキル一覧も `hardtackle`・`ulw-plan`・`ulw-execute`・`ulw-loop` に限定します。プロジェクト設定のスキルと `toolCatalog.extraTools`・明示的に保持したツールは残ります。`/scrum-local-tools expanded` はこの自動絞り込みも解除し、元のツール許可の範囲で展開一覧を使います。`scrum_changes` と `scrum_integrate` は Compact 一覧に含まれないため、ローカルで隔離 worktree の差分確認・統合を行う場合は `expanded` または `toolCatalog.extraTools` を指定してください。
- 自動検出の対象は、URL に直接指定した `localhost`、ループバック、私設 IPv4、ULA・リンクローカル IPv6 です。公開ホスト名やクラウドの URL を DNS で探索しません。拡張項目が未知だとサーバーが返した場合は、同じリクエストを標準フィールドで一度再送します。以後その接続先には標準フィールドを使用します。
- 通常はサーバーの自動スロット選択を使います。`slots: 2` を明示した既存設定も自動選択になり、通常コールは2枠を使えます。タイトル生成は `cache_prompt: false` を送り、対応モデルで `low` を選びます。必要なら DSH の `session-title-llm` を無効化できます。

Scrum の追加設定から配備全体で切り替える場合に限り、パッチを使えます。従来の明示的な `localGpu.providers` は同じ設定で使用できます。

```yaml
- id: scrum
  config:
    localOptimization: false  # DSH 標準プロバイダーへの自動適用を無効化
```

`localOptimization: {toolCatalog: false}` はツール一覧だけ、`localOptimization: {compaction: false}` は圧縮の自動適用だけを無効にします。

## Dashboardと組み合わせる

[Dashboard](https://github.com/maas-creative/dsh-plugin-dashboard)と連携すると、プロジェクト・締切・提出記録にScrumの実行IDを結び付けられます。Scrumが担当の実行を管理し、Dashboardが業務の進捗と提出状態を表示します。設定は[接続契約](execution-contract.md)を参照してください。

## 追加設定と認証

- [実行・メモリ・MCP・ブラウザ・Computer Useの設定](docs/runtime-reference.md)
- [Claude互換フック](CLAUDE_HOOKS.md)：既定無効です。
- [GitHub専用Appの登録と接続](GITHUB_SETUP.md)
- [BrowserSkillの導入](skills/browser/references/install.md)

原音声の解析などでAntigravityを利用する場合は、DSHホストに認証サービスを接続し、`ANTIGRAVITY_CLIENT_ID`と`ANTIGRAVITY_CLIENT_SECRET`を設定します。コールバックは`http://localhost:51121/oauth-callback`です。

## 開発と検証

テストと検証用データは`tests/`にまとめています。開発時は[uv](https://docs.astral.sh/uv/getting-started/installation/)を導入し、Python環境とネイティブツールを準備して実行します。準備スクリプトはmacOS arm64に対応しています。

```sh
npm run test:prepare
npm test
```

DSH Webの画面を変更した場合は、配布用クライアントを再生成します。

```sh
npm run build:client
```

Playwright の Chromium を利用できる環境では、`npm run test:web` で DSH Web の操作を検証できます。専用の一時プロファイルでクラウドとローカルの表示を確認し、推論 API は呼び出しません。画面の再撮影手順は[公開画像とロゴ](docs/visual-assets.md)にあります。

## ライセンスと開発元

MaaS Creativeが開発しています。Scrumは[AGPL-3.0-only](LICENSE)です。同梱する第三者ソフトウェアにはそれぞれのライセンスが適用されます。[NOTICE](NOTICE.md)と[第三者ライセンス](THIRD_PARTY_NOTICES.md)を参照してください。

エージェント協調の設計では[Oh My Openagent](https://github.com/code-yeongyu/oh-my-openagent)を参考にしています。実装と出典の記録は[実装対応表](docs/independent-implementation-inventory.json)にまとめています。
