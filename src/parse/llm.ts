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

function isPlaceholderName(name: unknown): boolean {
  const n = String(name ?? "").trim();
  if (!n) return true;
  return /^(string|number|boolean|null|undefined|name|displayName)$/i.test(n);
}

function normalizeImport(parsed: ImportParseResult): ImportParseResult {
  return {
    ...parsed,
    members: (parsed.members ?? [])
      .filter((m) => !isPlaceholderName(m?.displayName))
      .map((m) => ({
        ...m,
        displayName: String(m.displayName).trim(),
        dates: (m.dates ?? [])
          .filter((d) => d?.date)
          .map((d) => {
            const raw = d as {
              date: string;
              status: unknown;
              note?: string;
              timeNote?: string;
            };
            const timeNote = raw.timeNote ?? raw.note;
            return {
              date: String(raw.date).slice(0, 10),
              status: normalizeStatus(raw.status),
              ...(timeNote ? { timeNote: String(timeNote) } : {}),
            };
          }),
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
      "displayName": "<person name exactly as written>",
      "dates": [{"date":"YYYY-MM-DD","status":"free"|"busy"|"maybe","note":"optional time detail"}],
      "note": "optional short Japanese note"
    }
  ],
  "summary": "optional short Japanese summary"
}

CRITICAL: displayName must be a real person name from the source text.
Never use placeholders like "string", "name", or "displayName".

Rules:
- Today is ${today}. Default year for omitted years is ${referenceYear}.
- If a month/day without year would fall in the past relative to today, use the next calendar year (e.g. today in December → January means next year).
- Expand ranges like 4/10-12 or 1/5~1/8 into each day.
- status MUST be exactly one of: free, busy, maybe.

Day-level availability (IMPORTANT):
- This app matches by DATE only, not by clock time.
- Any positive availability that day — including 終日 / 一日 / OK / 空いてる / PM / 午後 / 夜から / 夕方から / N時以降 / 17:30以降 — is status "free".
- Put the time detail in that date's note (e.g. "夜から", "18時以降"). Do NOT use maybe just because it is evening-only.
- Use maybe ONLY for uncertainty (かも / たぶん / 微妙 / 仕事なければ / できれば).
- Use busy ONLY when they explicitly say they cannot (不可 / NG / 厳しい / 無理 / ダメ).
- NEVER invent dates. NEVER fill unmentioned days as free or busy. Omit unmentioned days (the app treats omission as unavailable).

Examples:
- "1/5~1/8は夜からOK" → 1/5,1/6,1/7,1/8 all free (note: 夜から)
- "1/4はPM空いてる" → 1/4 free (note: PM)
- "1/9は17:30以降" → 1/9 free (note: 17:30以降)
- "仕事なければ終日" → free or maybe with note 仕事なければ (prefer maybe if conditional)
- Prefer targetMonth as the month most dates fall into.
- Keep displayName exactly as written in the source text.`,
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
- Day-level: PM / 夜から / 夜なら / N時以降 means free (not busy), even if they also mention work earlier that day.
- Example: "1/5は仕事入ったから夜なら行けます" → 1/5 free.
- Example: "1/5は厳しい" → 1/5 busy.
- Expand date ranges. Omit year using reference year / target month.
- Only include dates explicitly mentioned. Never invent extra dates.`,
    text
  )) as IntentParseResult;

  return normalizeIntent(parsed);
}
