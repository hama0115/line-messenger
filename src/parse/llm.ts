import OpenAI from "openai";
import type { ImportParseResult, IntentParseResult } from "../types";

function client(env: Env): OpenAI {
  return new OpenAI({ apiKey: env.OPENAI_API_KEY });
}

function model(env: Env): string {
  return env.OPENAI_MODEL || "gpt-4o-mini";
}

export async function parseImportText(
  env: Env,
  text: string,
  referenceYear: number
): Promise<ImportParseResult> {
  const openai = client(env);

  const completion = await openai.chat.completions.create({
    model: model(env),
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You extract group schedule availability from Japanese text.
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
- Reference year is ${referenceYear} when year is omitted.
- Expand ranges like 4/10-12 into each day.
- If someone says they are free on dates, mark those as free.
- If they say they are busy / NG / 厳しい / 無理, mark as busy.
- If uncertain (かも / たぶん / 微妙), mark as maybe.
- Prefer targetMonth as the month most dates fall into.
- Keep displayName as written in the source text.`,
      },
      { role: "user", content: text },
    ],
  });

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error("OpenAI import parse returned empty content");
  return JSON.parse(raw) as ImportParseResult;
}

export async function parseScheduleIntent(
  env: Env,
  text: string,
  displayName: string,
  targetMonth: string | null,
  referenceYear: number
): Promise<IntentParseResult> {
  const openai = client(env);

  const completion = await openai.chat.completions.create({
    model: model(env),
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You classify whether a LINE group message changes someone's schedule availability.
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
- Expand date ranges. Omit year using reference year / target month.
- Only include dates mentioned or clearly implied.`,
      },
      { role: "user", content: text },
    ],
  });

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error("OpenAI intent parse returned empty content");
  return JSON.parse(raw) as IntentParseResult;
}
