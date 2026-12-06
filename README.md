# LINE グループ日程調整ボット

LINE 公式アカウントを複数人グループに招待し、メンバーの空き情報から候補日を抽出・監視・再提案するボットです。

- **Runtime**: Cloudflare Workers (Hono)
- **DB**: Supabase (Postgres)
- **LLM**: OpenAI API（空き文面の構造化・変更検知）

## できること

1. 「取り込み」で既存の空き文面を貼り付け → 候補日を返信
2. 以降のグループメッセージを監視し、日程変更なら案を再構成して返信
3. 「候補」「状況」「ヘルプ」コマンド

> LINE Messaging API はボット参加前の過去ログを取得できません。初回は空き文面の貼り付けが必要です。

## セットアップ

### 1. 依存関係

```bash
npm install
cp .dev.vars.example .dev.vars
npm test        # 候補日ロジックの簡易テスト
npm run typecheck
```

`.dev.vars` に各シークレットを記入します。

### 2. Supabase

1. プロジェクトを作成
2. SQL Editor で [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql) を実行
3. Project URL と `service_role` キーを `.dev.vars` に設定

### 3. LINE Developers

1. 未使用の公式アカウント / Messaging API チャネルを開く
2. **Channel secret** と **Channel access token** を `.dev.vars` に設定
3. 応答設定:
   - Webhook: オン
   - グループ・複数人トークへの参加を許可
4. Webhook URL（デプロイ後）:
   - `https://<your-worker>.workers.dev/webhook`
5. 検証ボタンで疎通確認

### 4. OpenAI

1. API キーを発行して `.dev.vars` の `OPENAI_API_KEY` に設定
2. モデルは `wrangler.toml` の `OPENAI_MODEL`（既定: `gpt-4o-mini`）

### 5. ローカル開発

```bash
npm run dev
```

別ターミナルでトンネル（例: cloudflared / ngrok）を張り、LINE の Webhook URL にその HTTPS エンドポイント + `/webhook` を設定します。

```bash
# 例: cloudflared
cloudflared tunnel --url http://localhost:8787
```

### 6. 本番デプロイ

```bash
npx wrangler secret put LINE_CHANNEL_SECRET
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put OPENAI_API_KEY

npm run deploy
```

デプロイ後の URL を LINE Webhook に設定してください。

## 使い方（グループ）

1. 公式アカウントをグループに招待
2. 空き情報を貼り付け:

```
取り込み
太郎: 4/10-12, 4/20 OK
花子: 4/11-15 空いてる
次郎: 4/12は厳しい、4/20は大丈夫
```

3. 変更があれば普通に発言（例: `4/12はやはり無理かも`）→ ボットが再提案
4. その他コマンド: `候補` / `状況` / `ヘルプ`

## 候補日ロジック

- 対象は取り込み時に推定した `target_month`（YYYY-MM）
- 優先: 全員 `free`
- 次点: `busy` がおらず `maybe` のみ混在
- 最大 5 日を提案

## プロジェクト構成

```
src/
  index.ts              # Hono + webhook
  bot/commands.ts       # コマンド解析
  bot/handlers.ts       # 取り込み・監視・返信
  line/client.ts        # LINE Messaging API
  line/verify.ts        # 署名検証
  parse/llm.ts          # OpenAI 構造化
  schedule/compute.ts   # 候補日交差
  db/supabase.ts        # Supabase アクセス
  types.ts
supabase/migrations/
  001_init.sql
```

## 注意

- 取り込み時の表示名と LINE の表示名が違うと、変更監視時に別人として扱われることがあります。できるだけ実名（LINE 表示名）で貼ってください。
- グループの全テキストを受信しますが、日程っぽいキーワードがある場合のみ LLM を呼びます。
