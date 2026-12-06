import type {
  AvailabilityStatus,
  ImportParseResult,
  IntentParseResult,
} from "../types";

function model(env: Env): string {
  return env.OPENAI_MODEL || "gpt-4o-mini";
}

async function chatJson(env: Env, system: string, user: string): Promise<unknown> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model(env),
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${body.slice(0, 500)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content;
  if (!raw) throw new Error("OpenAI returned empty content");
  return JSON.parse(raw) as unknown;
}

function normalizeStatus(raw: unknown): AvailabilityStatus {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!s) return "free";
  if (
    s === "busy" ||
    s.includes("busy") ||
    s.includes("ng") ||
    s.includes("厳しい") ||
    s.includes("無理") ||
    s.includes("だめ") ||
    s.includes("不可")
  ) {
    return "busy";
  }
  if (
    s === "maybe" ||
    s.includes("maybe") ||
    s.includes("かも") ||
    s.includes("微妙") ||
    s.includes("たぶん")
  ) {
    return "maybe";
  }
  // OK / free / PM OK / 空いてる etc. → free at day level
  return "free";
}

function normalizeImport(parsed: ImportParseResult): ImportParseResult {
  return {
    ...parsed,
    members: (parsed.members ?? []).map((m) => ({
      ...m,
      dates: (m.dates ?? [])
        .filter((d) => d?.date)
        .map((d) => ({
          date: String(d.date).slice(0, 10),
          status: normalizeStatus(d.status),
        })),
    })),
  };
}

function normalizeIntent(parsed: IntentParseResult): IntentParseResult {
  return {
    ...parsed,
    updates: (parsed.updates ?? [])
      .filter((d) => d?.date)
      .map((d) => ({
        date: String(d.date).slice(0, 10),
        status: normalizeStatus(d.status),
      })),
  };
}

export async function parseImportText(
  env: Env,
  text: string,
  referenceYear: number,
  todayIso?: string
): Promise<ImportParseResult> {
  const today = todayIso ?? new Date().toISOString().slice(0, 10);

  const parsed = (await chatJson(
    env,
    `You extract group schedule availability from Japanese text.
Return JSON only with this shape:
{
  "targetMonth": "YYYY-MM",
  "members": [
    {
      "displayName": "string",
      "dates": [{"date":"YYYY-MM-DD","status":"free"|"busy"|"maybe"}],
      "note": "optional string"
    }
  ],
  "summary": "optional short Japanese summary"
}

Rules:
- Today is ${today}. Default year for omitted years is ${referenceYear}.
- If a month/day without year would fall in the past relative to today, use the next year.
- Expand ranges like 4/10-12 or 1/4~1/10 into each day.
- status MUST be exactly one of: free, busy, maybe (never OK / PM / times).
- Day-level only: if someone is free for part of a day (PM / 夜から / 18時以降など), mark that date as "free" and put the time detail in note.
- If they say they are busy / NG / 厳しい / 無理 for a day, mark as busy.
- If uncertain (かも / たぶん / 微妙), mark as maybe.
- Prefer targetMonth as the month most dates fall into.
- Keep displayName exactly as written in the source text (including initials like A/B/C).`,
    text
  )) as ImportParseResult;

  return normalizeImport(parsed);
}

export async function parseScheduleIntent(
  env: Env,
  text: string,
  displayName: string,
  targetMonth: string | null,
  referenceYear: number
): Promise<IntentParseResult> {
  const parsed = (await chatJson(
    env,
    `You classify whether a LINE group message changes someone's schedule availability.
Speaker display name: ${displayName}
Target month: ${targetMonth ?? "unknown"}
Reference year: ${referenceYear}

Return JSON only:
{
  "intent": "availability_update" | "schedule_change" | "confirm" | "irrelevant",
  "updates": [{"date":"YYYY-MM-DD","status":"free"|"busy"|"maybe"}],
  "note": "optional short Japanese note of what changed"
}

Rules:
- availability_update: providing or updating free/busy dates.
- schedule_change: changing previously stated availability.
- confirm: agreeing with a proposed date without new constraints.
- irrelevant: unrelated chat.
- status MUST be exactly one of: free, busy, maybe.
- Expand date ranges. Omit year using reference year / target month.
- Only include dates mentioned or clearly implied.`,
    text
  )) as IntentParseResult;

  return normalizeIntent(parsed);
}
