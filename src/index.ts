import { Hono } from "hono";
import { handleJoin, handleTextMessage } from "./bot/handlers";
import { LineClient } from "./line/client";
import { verifyLineSignature } from "./line/verify";
import type { LineEvent, LineWebhookBody } from "./types";

type AppEnv = { Bindings: Env };

const app = new Hono<AppEnv>();

app.get("/", (c) =>
  c.json({
    ok: true,
    service: "line-messenger",
    message: "LINE schedule coordination bot",
  })
);

app.get("/health", (c) => c.json({ ok: true }));

app.post("/webhook", async (c) => {
  const bodyText = await c.req.text();
  const signature = c.req.header("x-line-signature");

  const valid = await verifyLineSignature(
    bodyText,
    signature ?? null,
    c.env.LINE_CHANNEL_SECRET
  );

  if (!valid) {
    return c.json({ error: "invalid signature" }, 401);
  }

  let payload: LineWebhookBody;
  try {
    payload = JSON.parse(bodyText) as LineWebhookBody;
  } catch {
    return c.json({ error: "invalid json" }, 400);
  }

  const line = new LineClient(c.env.LINE_CHANNEL_ACCESS_TOKEN);

  // Return 200 immediately. If we await OpenAI inside the webhook request,
  // LINE may disconnect and the Worker can be cancelled mid-import.
  // Import/monitor handlers ack quickly via replyToken, then push results.
  c.executionCtx.waitUntil(processEvents(c.env, line, payload.events ?? []));

  return c.json({ ok: true });
});

async function processEvents(
  env: Env,
  line: LineClient,
  events: LineEvent[]
): Promise<void> {
  for (const event of events) {
    try {
      if (event.type === "join") {
        const groupId = event.source.groupId;
        if (groupId && event.replyToken) {
          await handleJoin(env, line, event.replyToken, groupId);
        }
        continue;
      }

      if (event.type === "message" && event.message.type === "text") {
        await handleTextMessage(env, line, event);
      }
    } catch (err) {
      console.error("processEvents error", err);
    }
  }
}

export default app;
