import type { AvailabilityStatus, ParsedAvailabilityEntry } from "../types";

/** 1/4~1/10 or 1/5〜8 */
const RANGE_RE =
  /(\d{1,2})\s*[/／月]\s*(\d{1,2})\s*[日]?\s*[~〜～\-–—ー]\s*(\d{1,2})\s*(?:[/／月]\s*(\d{1,2})\s*[日]?)?/g;
const SINGLE_RE = /(\d{1,2})\s*[/／月]\s*(\d{1,2})\s*[日]?/g;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function resolveYear(month: number, day: number, today: Date): number {
  const y = today.getFullYear();
  const candidate = Date.UTC(y, month - 1, day);
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  if (candidate < todayUtc) return y + 1;
  return y;
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

function eachDay(
  y1: number,
  m1: number,
  d1: number,
  y2: number,
  m2: number,
  d2: number
): string[] {
  const start = Date.UTC(y1, m1 - 1, d1);
  const end = Date.UTC(y2, m2 - 1, d2);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  const out: string[] = [];
  for (let t = start; t <= end; t += 86400000) {
    const dt = new Date(t);
    out.push(
      `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
    );
  }
  return out;
}

function hasFirmAvailability(clause: string): boolean {
  // A concrete open window (time-of-day or all-day OK) counts as committed free.
  return /(?:\d{1,2}\s*[:：]\s*\d{2}\s*(?:以降|から)|\d{1,2}\s*時\s*(?:以降|から)|夜から|夜なら|夜でも|夕方から|午後から|PM|ＰＭ|午後|午前|終日|一日).{0,16}(?:空き|空いて|行け|いける|OK|ｏｋ|大丈夫)|(?:空き|空いて|行け|いける|OK|ｏｋ|大丈夫).{0,16}(?:\d{1,2}\s*[:：]\s*\d{2}\s*(?:以降|から)|\d{1,2}\s*時\s*(?:以降|から)|夜から|夜なら|夜でも|夕方|午後|PM|終日|一日)/iu.test(
    clause
  );
}

function classifyClause(clause: string): AvailabilityStatus {
  const t = clause.trim();
  if (/厳し|無理|ダメ|だめ|不可|NG|ng|行けな/.test(t)) return "busy";

  // Soft uncertainty only (no firm window) → maybe
  if (/かも|たぶん|多分|微妙|できれば|おそらく|未定/.test(t)) return "maybe";

  // "仕事なければ終日" alongside a firm evening window is still free that day;
  // the condition upgrades earlier availability and is kept in the time note.
  if (/仕事なければ/.test(t) && !hasFirmAvailability(t)) return "maybe";

  return "free";
}

/** Extract a short time constraint label; omit plain all-day availability. */
export function extractTimeNote(clause: string): string | undefined {
  const t = clause.trim();
  // Order: condition → all-day → concrete clock/part-of-day (specific before broad)
  const patterns: Array<[RegExp, string | ((m: RegExpMatchArray) => string)]> = [
    [/仕事なければ/u, "仕事なければ"],
    [/終日|一日/u, "終日"],
    [/(\d{1,2})\s*[:：]\s*(\d{2})\s*以降/u, (m) => `${m[1]}:${m[2]}以降`],
    [/(\d{1,2})\s*[:：]\s*(\d{2})\s*から/u, (m) => `${m[1]}:${m[2]}から`],
    [/(\d{1,2})\s*時\s*以降/u, (m) => `${m[1]}時以降`],
    [/(\d{1,2})\s*時\s*から/u, (m) => `${m[1]}時から`],
    [/夜から|夜なら|夜でも/u, "夜から"],
    [/夕方から/u, "夕方から"],
    [/午後から/u, "午後から"],
    [/\bPM\b|ＰＭ/iu, "PM"],
    [/午後/u, "PM"],
    [/朝から|午前/u, "午前"],
  ];

  const notes: string[] = [];
  for (const [re, label] of patterns) {
    const m = t.match(re);
    if (!m) continue;
    const note = typeof label === "function" ? label(m) : label;
    if (!notes.includes(note)) notes.push(note);
  }

  // Prefer 「午後から」 over broad 「PM」
  if (notes.includes("午後から")) {
    const i = notes.indexOf("PM");
    if (i >= 0) notes.splice(i, 1);
  }

  // Skip annotation when only all-day with no partial/conditional constraint
  if (notes.length === 1 && notes[0] === "終日") return undefined;
  if (notes.length === 0) return undefined;
  return notes.join("・");
}

type Span = { start: number; end: number; dates: string[] };

function extractSpans(text: string, today: Date): Span[] {
  const spans: Span[] = [];
  const occupied: Array<[number, number]> = [];

  const overlaps = (start: number, end: number) =>
    occupied.some(([s, e]) => !(end <= s || start >= e));

  for (const m of text.matchAll(RANGE_RE)) {
    const month1 = Number(m[1]);
    const day1 = Number(m[2]);
    let month2: number;
    let day2: number;
    if (m[4] != null && m[4] !== "") {
      month2 = Number(m[3]);
      day2 = Number(m[4]);
    } else {
      month2 = month1;
      day2 = Number(m[3]);
    }

    const y1 = resolveYear(month1, day1, today);
    let y2 = resolveYear(month2, day2, today);
    if (Date.UTC(y2, month2 - 1, day2) < Date.UTC(y1, month1 - 1, day1)) {
      y2 = y1;
    }
    const dates = eachDay(y1, month1, day1, y2, month2, day2);
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (dates.length === 0 || overlaps(start, end)) continue;
    occupied.push([start, end]);
    spans.push({ start, end, dates });
  }

  for (const m of text.matchAll(SINGLE_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlaps(start, end)) continue;
    const month = Number(m[1]);
    const day = Number(m[2]);
    const year = resolveYear(month, day, today);
    const iso = toIso(year, month, day);
    if (!iso) continue;
    occupied.push([start, end]);
    spans.push({ start, end, dates: [iso] });
  }

  return spans.sort((a, b) => a.start - b.start);
}

export function parseMemberAvailabilityText(
  displayName: string,
  body: string,
  today = new Date()
): ParsedAvailabilityEntry {
  const spans = extractSpans(body, today);
  const byDate = new Map<
    string,
    { status: AvailabilityStatus; timeNote?: string }
  >();

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const nextStart = i + 1 < spans.length ? spans[i + 1].start : body.length;
    const clause = body.slice(span.start, nextStart);
    const status = classifyClause(clause);
    const timeNote = extractTimeNote(clause);
    const rank = { busy: 3, maybe: 2, free: 1 } as const;
    for (const date of span.dates) {
      const prev = byDate.get(date);
      if (!prev || rank[status] >= rank[prev.status]) {
        byDate.set(date, { status, timeNote });
      }
    }
  }

  return {
    displayName,
    dates: [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        status: v.status,
        timeNote: v.timeNote,
      })),
    note: body.slice(0, 80),
  };
}

function isPlaceholderName(name: string): boolean {
  return /^(string|number|boolean|null|undefined|name|displayName|取り込み|インポート|import)$/i.test(
    name
  );
}

function looksLikeDateLine(line: string): boolean {
  return /(\d{1,2})\s*[/／月]\s*(\d{1,2})/.test(line);
}

/**
 * Split import text into per-member bodies.
 * Supports:
 * - classic: `名前: 1/4 OK, 1/5は夜から`
 * - multiline: `名前` then date lines until the next name
 */
export function splitMemberBlocks(
  text: string
): Array<{ name: string; body: string }> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: Array<{ name: string; body: string }> = [];

  // Pass 1: classic "名前: 本文" lines
  for (const line of lines) {
    const m = line.match(/^(.+?)[：:]\s*(.+)$/);
    if (!m) continue;
    const name = m[1].trim();
    const body = m[2].trim();
    if (!name || !body) continue;
    if (isPlaceholderName(name)) continue;
    // Avoid treating "12/10 16:00からOK" as name=12/10 16, body=00からOK
    if (looksLikeDateLine(name)) continue;
    blocks.push({ name, body });
  }
  if (blocks.length > 0) return blocks;

  // Pass 2: multiline "名前\n日付行…"
  let currentName: string | null = null;
  let currentLines: string[] = [];
  const flush = () => {
    if (!currentName || currentLines.length === 0) {
      currentLines = [];
      return;
    }
    blocks.push({ name: currentName, body: currentLines.join("、") });
    currentLines = [];
  };

  for (const line of lines) {
    if (looksLikeDateLine(line)) {
      if (!currentName) continue;
      currentLines.push(line);
      continue;
    }
    // Name-only line starts a new member block
    if (isPlaceholderName(line) || line.length > 40) continue;
    flush();
    currentName = line;
  }
  flush();

  return blocks;
}

export function parseImportDeterministic(
  text: string,
  today = new Date(),
  fallbackDisplayName?: string | null
): { targetMonth: string | null; members: ParsedAvailabilityEntry[] } {
  let blocks = splitMemberBlocks(text);

  // Nameless date list → attribute to the sender
  if (
    blocks.length === 0 &&
    fallbackDisplayName &&
    looksLikeDateLine(text)
  ) {
    blocks = [{ name: fallbackDisplayName, body: text }];
  }

  const members = blocks
    .map((b) => parseMemberAvailabilityText(b.name, b.body, today))
    .filter((m) => m.dates.length > 0);

  const allDates = members.flatMap((m) => m.dates.map((d) => d.date)).sort();
  const targetMonth =
    allDates.length > 0 ? allDates[Math.floor(allDates.length / 2)].slice(0, 7) : null;

  return { targetMonth, members };
}
