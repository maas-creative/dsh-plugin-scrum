# Scrum 実行・設定リファレンス

利用開始は[README](../README.md)を参照してください。ここでは実行契約と追加設定を説明します。

## 実行と確認

- 親別の状態、停止後の遅延結果の拒否、前景・背景委譲、既存担当セッションへの追加指示。
- 役割・カテゴリ・スキルによる委譲。担当から親の制御ツールを利用できません。
- 名前付きTeam、メンバー、claim/lease/heartbeat、shutdown要求と応答。
- 正本タスクを参照するDAG、依存関係、checkpoint、再試行、定義ハッシュ、作成の重複抑制、永続イベント、履歴再構成、overflow付きカーソル取得。
- Boulder/Atlas/hyperplan/ulw-research/refactor/handoffの工程と依存条件。作業報告だけでは完成になりません。
- 子の終了報告を元の親に永続配送し、親の応答中は待機。日付変更後も元の親に届けます。
- 大容量ファイルのstreaming hash・保存版、フォルダmanifest、レビューとハッシュ照合、進捗反映。
- Gitプロジェクトでは隔離worktreeを作り、差分とfingerprintを確認してから明示的に統合します。共有フォルダ・dirtyな元リポジトリへ勝手に落としません。

DSHの標準goalに実際の目標・phase・revisionを保存します。**継続の実行主体はScrumに一本化し、DSH標準round driverはdisarmedにします。** 台帳を更新しない二つ目の継続ループを起動しません。HardTackleは実ユーザーのキーワードで指示モードを有効にし、コード・引用・配送通知では有効にしません。モード指定だけでは目標を作成しません。

## メモリ・編集・操作

Git Markdownメモリはworktree間で共有します。履歴・diff・rollback・修復・検証済みbundleのbackup/restore、出典付きSQLite移行、人物カード・aliases・persona・human・boundaries・soul告知に対応します。自動recallは独立実装の語句検索・CJK BM25・順位融合を使用し、実ユーザーの会話と各セッションを区別します。埋め込み検索とは称しません。

reflection/dream/factsは出典付きの整理案を隔離worktreeで検証し、正本のHEAD・提案hash・記録を照合して適用します。外部へのメモリ同期は`/memory-remote`から本人が明示操作します。モデルからのremote操作ツールはありません。

Hashline、LSP、AST-grep、条件付きルール、ディレクトリ文書、プロジェクトのコマンド、保存セッションの検索を利用できます。ASTのapplyはDSHの版確認付きwriteを経由し、古いpreviewや重なった編集を拒否します。プロジェクトコマンドは実際のagent turnをキューに入れます。

ブラウザはowned/attachedを明示し、JS状態と接続を保持します。connectedモードは外部BrowserSkill CLI/daemonと対象ChromiumのBrowserSkill拡張が必要です（[導入手順](../skills/browser/references/install.md)）。回収可能な起動APIを実測した対応版はbsk 0.3.2です。`bsk --version`と`bsk status --json`でCLI/稼働daemonを確認し、古い環境は`bsk update`後にdaemonを再起動してください。接続はremote作成前に対応APIを確認し、不足時は明示エラーで停止します。ownedはPlaywrightが専用ブラウザを起動し、attachedは明示CDP endpointへ接続するため、BrowserSkill依存とは別です。`browser_stop`後は`/scrum-browser-resume`が必要です。実PTY・stdout/stderr監視はUTF-8境界を保持し、終了通知を所有agentのinboxへ入れます。通知だけで停止中のagentを起こしません。

Mac arm64のdesktopエンジンを同梱します。画像はDSH attachmentとして返します。入力はホスト全体のlease・OS権限・ネイティブ緊急停止が必要です。`/scrum-desktop-resume`は本人の操作です。macOSでは、実行ファイルに画面収録とアクセシビリティの許可を設定してください。

## MCPと配送

`DSH_HOME/scrum/mcp.json`の`mcpServers`を使います。stdio/HTTP、役割別allowTools、allowResources、allowPrompts、OAuth PKCEに対応します。OAuthは`/scrum-mcp-login SERVER`で開始し、認証後にセッションを再起動します。トークンは0600で保存します。スキル内のコマンドや未承認サーバーは無条件に起動しません。

Threadの9操作・relayの8操作は台帳に保存します。HTTP外部配送は明示設定・信頼したendpoint・認証・本人による特定message IDの送信が必要です。単独起動config.relayを指定した場合だけ`/scrum-relay-send`を登録します。応答不明は勝手に再送しません。このHTTPスキーマはScrum独自のもので、OpenClawとの互換性を確認したとは主張しません。

LSP format/renameはDSH edit-intent・replaceIfVersionを使用します。作業フォルダ外、未観測のrename対象、resource create/delete/path rename、確認注釈は拒否またはpreview-onlyです。

Claude command/HTTP hookは既定無効です。管理者の`claudeHooks.enabled:true`と明示した設定で登録済みイベントを接続します。[設定と制限](../CLAUDE_HOOKS.md)を参照してください。native deny/ask/cancelをallowへ変更せず、toolの自動再実行もしません。

### 原音声の解析担当

Scrumの管理者設定で `audio: {enabled: true, provider: "antigravity", model: "antigravity-gemini-3.7-flash"}` を指定すると有効になります。ホストにはログイン済みの `antigravity-auth` が必要です。単体パッケージでは既定無効で、認証プラグインなしでも起動できます。設定変更後はセッションを再起動してください。

音声担当だけが原音声を受け取り、最終回答はGPT 6.1 Sol lowが生成します。上記カタログモデルは `gemini-3-flash` へ接続します。一つの音声ストリーム、120秒、12 MiBまで全量を送り、超過時は切り詰めず失敗します。元データのハッシュと実測した長さを保持します。音・順序・確信度の記述は推定であり、全量送信は全ての音の認識を保証しません。無効時は一般的な音響分析を文字起こしへ置き換えません。

### PreCompact provider

Disable the `compaction-basic` loader entry and insert `dsh-plugin-scrum/compaction` under a new ID, retaining the existing BasicCompactionEngine configuration. Configure `claudeHooks` on Scrum as usual. The provider uses the public `summarize` override and appends hook context to a fresh summarization input. It does not edit the session log or routed model request. Manual compaction uses `trigger: manual`, automatic compaction uses `trigger: auto`. The dashboard DSH patch selects this provider.

### Claude Code MCP設定の取込み

`DSH_HOME/scrum/mcp.json`に`"claudeCode":{"enabled":true,"allowedEnvVars":["SEARCH_API_KEY"]}`を設定すると、`~/.claude.json`、`CLAUDE_CONFIG_DIR/.mcp.json`（既定は`~/.claude/.mcp.json`）、作業ディレクトリの`.mcp.json`、`.claude/.mcp.json`の順で読み込みます。同名サーバーは後の設定を優先し、`disabled:true`は継承したサーバーを除外します。`scope:"local"`は`projectPath`配下でのみ適用します。最後にScrum自身の`mcpServers`を重ねるため、ここで役割別`allowTools`等を指定できます。環境変数の`${NAME}`と`${NAME:-default}`は標準環境変数と`allowedEnvVars`のみ展開します。追加した設定を使うにはセッションを再起動してください。

### 継続状態と設定の再読み込み

`/scrum-reload`でカスタムコマンドの追加・変更・削除を反映します。組込みコマンドは上書きしません。Dashboardの「エージェント設定を再読み込み」も同じDSHコマンドを呼びます。AGENTS・ルールは各応答、担当定義は委譲時にディスクから読み込みます。MCPやホストのプラグイン構成はこのコマンドの対象ではなく、セッション再起動が必要です。

親の最新台帳にはワークフローの段階・チェックポイント・依存関係から計算した実行可能タスクを渡します。タスクの成果物が確認済みでも、所有する担当・Team・監視の終了が残る間はワークフローを完了にしません。

ThreadのforkはDSHの公開`buildForkSeed`で履歴と親子関係を引き継ぎます。`thread_read`は独立した読み取り実装を利用し、`max_bytes`、`cursor`、履歴変更時の`cursor_stale`を扱います。先頭の1項目だけで上限を超える場合は、項目を飛ばしたり上限を超えて返したりせず、`message_too_large`と上限を増やす手順を返します。

## エージェントによるOAuth設定

親エージェントは `oauth_setup` で `discover → plan → apply → authorize → verify` を実行できます。`plan` の input は name、purpose、url、scopes、scopeReasons、allowTools（役割ごとの許可ツール）を指定します。GitHubでは provider=github と permissions を指定し、個人専用GitHub AppのManifestを生成します。共通アプリは使いません。

登録・認可・切断の直前にDSHの質問ツールが要求先と権限を確認します。エージェントから承認フラグや秘密を渡すことはできません。標準MCP OAuthの動的登録に対応していれば登録要求まで自動送信します。非対応サービスは browser-required を返し、開発者コンソールでの登録と本人認証が必要です。既存の専用クライアントは600モードのJSONファイル（clientId/clientSecret）から読み込めます。設定後は skill_mcp が再起動なしで新しい役割別許可を読み込みます。

status のトークン有無は接続成功とは別です。verify は実際にMCPの初期化とツール一覧取得を行います。disconnect はローカル設定とトークンを無効化し、提供元での認可取消は別途必要と明示します。現在の自動設定対象はMCP OAuthとGitHub Appで、任意サービスの管理APIを汎用的に代行する機能ではありません。

## Computer Use

独立実装のSwiftヘルパーと、別途MITライセンスのPeekabooを使用します。OMOのsenpi-desktopバイナリは配布候補に含めません。Mac arm64の画面・アクセシビリティ・マウス・キーボード操作を computer ツールから利用できます。親エージェントと実行担当に接続し、計画用の子セッションと読み取り専用担当ではOS操作を拒否します。

初期値はread_only=trueです。入力する場合はread_only=falseを指定します。入力経路はセッション間の排他制御とネイティブの緊急停止を必須にします。停止ショートカットはControl+Option+Command+Escape。computer_stopでも停止でき、停止後はユーザーが /scrum-desktop-resume を明示して再開します。macOSの権限不足は /scrum-doctor で確認できます。

DSH Webの公開UI拡張APIで、会話上部に「Scrum接続済み／未接続」と「hdt有効／停止」を常時表示します。会話上部のボタンで有効化・停止・再開できます。上部の「担当一覧」から右側のScrumタブを開くと、役割・モデル・実行状態・待機／失敗理由・成果物・確認状態・結果を表示します。接続失敗時は実行状態を推測せず、操作を無効にします。表示の更新はモデルを呼び出しません。

### ローカル GPU と担当モデル

右側の「GPU」は会話で選択中のモデルを確認し、内蔵ゲートウェイが扱う接続先に限って最適化を ON と表示します。自動検出と手動登録を区別します。表示のための推論要求は送りません。接続先がキャッシュ拡張を受け付けず標準フィールドへ切り替えた場合は、その旨も表示します。

計測値はゲートウェイ起動後の接続先別の累計です。同じ接続先を利用する会話が含まれます。`/scrum-auto-local-metrics` と、手動登録の `/scrum-local-gpu-metrics` でも確認できます。

| 表示 | 集計方法 |
| --- | --- |
| KV キャッシュヒット率 | プロバイダから報告されたキャッシュ読み取りトークン数を入力トークン総数で割ります。入力使用量がないときは「—」を表示します。 |
| 平均 TTFT | 送信処理の開始から最初の応答までの平均時間です。ゲートウェイ内の待ち時間を含み、計測前は「—」です。 |
| Single-flight 待機 | 同じプレフィックスを準備中の先行リクエストを待った件数と、現在の待機件数を表示します。並列上限だけで待った要求は含みません。 |
| アクティブ枠 | 内蔵ゲートウェイが許可した実行中の要求数と並列上限です。サーバー全体の GPU 使用率は計測しません。 |

「Compact」はメインの標準構成で44ツールです。「Expanded」は DSH と役割が許可する全ツールを使います。変更は現在のエージェントの次のターンから有効です。実行中は切り替えられません。直近の送信数は、この会話・モデルでツール定義を送った直近の完了要求を基に表示します。ツールの登録状況と権限によって件数は変わります。

「モデル」は、DSH の登録一覧と Scrum の設定から担当モデルを表示します。ローカルモデルが1つなら共用し、複数ならモデル ID と入力能力に応じて割り当てます。共通モデルや役割を選ぶと保存され、次に起動する担当へ適用されます。推論強度はモデル別の対応レベルから選びます。「設定を戻す」で対象の指定を解除できます。タスク・カテゴリの指定がある場合は、該当する設定も解決時に使用します。現在の会話のモデルは DSH から変更します。

通常のバンドル導入では Plugins の Scrum 設定ページも使えます。外部ホストが担当設定を所有する場合は、該当ホストで変更します。

この UI は DSH Web の公開スロットを使用します。Dashboard 独自 UI の会話画面には自動挿入しません。TUI／SDK では `/scrum-panel` などを利用できます。`client-source.js` を起点に `client-view.jsx`、`client-session.mjs`、`client-messages.mjs`、`client-style.mjs` を `npm run build:client` で配布用の `client.js` にまとめます。ホストや DSH 本体のコードは書き換えません。


## 成果物と担当実施報告、却下後の再提出

書き込み可能な担当は、タスクの `output` に成果物を作成します。`scrum_report(content)` は実施内容・検証結果・障害をScrum管理データ領域の `.scrum-reports/<assignmentIdのSHA256>.md` に別保存します。成果物の作成や承認の代わりにはなりません。旧版で保存先が成果物と同じになっている実行も、書き込み担当の実施報告はこの別保存先を使います。

読み取り専用の調査・レビュー担当は通常の write/edit を持たないため、従来どおり `scrum_report` で報告書自体をタスクの成果物として保存します。この場合は実施サマリーではなく、完了条件を満たす報告書全文を渡します。同じ担当の報告書は置換されます。

`scrum_review` で却下された割当は `blocked` になり、同じ assignmentId の再承認はできません。親は `task({taskId, session_id: 既存担当のrunId, prompt: 修正指示, run_in_background: false})` で再提出を依頼します。旧割当が `cancelled`、新割当が実行・収集後に `review` となります。親は新しい assignmentId、成果物全文、実行証跡と収集された SHA256 を確認し、その新hashで承認します。非同期委譲の場合も収集完了を待ちます。ファイルの修正だけでは再提出やdone登録にならず、旧hash・古いタスク版・収集後に変更されたファイルの承認は拒否します。

### コマンド審査の観測

Scrumの実行前フックで既存の許可・拒否を変えずに審査結果を記録する。`auto-review.mjs` は単純な既知コマンドをルールで識別し、複合シェルを安全と断定しない。未対応のものは設定済みのループバック `/v1/chat/completions` へ渡す。審査モデルは実作業モデルと別設定で、モデル未設定・接続失敗・不正な応答でも実行権限を変更しない。直近の本人発言のみを入力し、ツール出力・中継メッセージは除外する。履歴は本文を含めず100件まで。ダッシュボード設定画面で接続を設定・確認し、スマホは結果の閲覧のみ可能。これは自動承認や安全性保証ではなく、導入評価のための観測モード。
