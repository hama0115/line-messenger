# LINE グループ日程調整ボット

LINE 公式アカウントを複数人グループに招待し、メンバーの空き情報から候補日を抽出・監視・再提案するボットです。

- **Runtime**: Cloudflare Workers (Hono)
- **DB**: Supabase (Postgres)
- **解析**: 日付の取り込み・変更は主にルールベース（口語の一部は LLM フォールバック）

## できること

1. 「取り込み」で既存の空き文面を貼り付け → 候補日を返信
2. 以降のグループメッセージを監視し、日程変更なら案を再構成して返信
3. 「候補」「状況」「いったん確定」「リセット」「ヘルプ」コマンド

> LINE Messaging API はボット参加前の過去ログを取得できません。初回は空き文面の貼り付けが必要です。

**グループ運用の説明書:** [docs/使い方.md](docs/使い方.md)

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
2. SQL Editor で [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql) を実行（既存DBなら [`002_add_time_note.sql`](supabase/migrations/002_add_time_note.sql) も）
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

運用ルール・取り込みと通常メッセージの使い分けは **[docs/使い方.md](docs/使い方.md)** を参照。

要約:

1. 公式アカウントをグループに招待
2. `取り込み` でプロフィール名付きの空きを貼る（その人は全置換）
3. 1日の変更は普通のメッセージで送る
4. `候補` / `状況` / `ヘルプ`

## 候補日ロジック

- 対象は取り込み時に推定した `target_month`（YYYY-MM）
- 書いていない日は不可
- 優先: 全員 `free`（時間指定があれば注釈）
- 次点: `busy` がおらず `maybe` のみ混在
- 最大 14 日まで提案

## プロジェクト構成

```
src/
  index.ts              # Hono + webhook
  bot/commands.ts       # コマンド解析・ヘルプ文
  bot/handlers.ts       # 取り込み・監視・返信
  line/client.ts        # LINE Messaging API
  line/verify.ts        # 署名検証
  parse/dates.ts        # ルールベース日付解析
  parse/llm.ts          # OpenAI フォールバック
  schedule/compute.ts   # 候補日交差
  db/supabase.ts        # Supabase アクセス
  types.ts
docs/
  使い方.md             # グループ運用の説明書
supabase/migrations/
  001_init.sql
  002_add_time_note.sql
```

## 注意

- 取り込み名は LINE プロフィール名に合わせる（連絡先の呼び名ではない）
- `取り込み` は全置換。1日修正は通常メッセージ
- 口語・方言（行かれへん / 埋まって など）は取りこぼすことがある
