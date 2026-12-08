import type {
  AvailabilityRow,
  AvailabilityStatus,
  CandidateDate,
  MemberRow,
} from "../types";

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

export function computeCandidates(
  members: MemberRow[],
  availability: AvailabilityRow[],
  targetMonth: string | null,
  limit = 14
): CandidateDate[] {
  if (members.length === 0) return [];

  const byDate = new Map<
    string,
    Map<string, { status: AvailabilityStatus; timeNote: string | null }>
  >();

  for (const row of availability) {
    if (targetMonth && !row.date.startsWith(targetMonth)) continue;
    let memberMap = byDate.get(row.date);
    if (!memberMap) {
      memberMap = new Map();
      byDate.set(row.date, memberMap);
    }
    memberMap.set(row.member_id, {
      status: row.status,
      timeNote: row.time_note ?? null,
    });
  }

  const candidates: CandidateDate[] = [];

  // People usually list only days they can attend. Unmentioned dates = busy.
  for (const [date, memberMap] of byDate) {
    const freeNames: string[] = [];
    const maybeNames: string[] = [];
    const busyNames: string[] = [];
    const timeNotes: Array<{ name: string; note: string }> = [];

    for (const member of members) {
      const entry = memberMap.get(member.id);
      const status = entry?.status ?? "busy";
      if (status === "free") freeNames.push(member.display_name);
      else if (status === "maybe") maybeNames.push(member.display_name);
      else busyNames.push(member.display_name);

      if (entry?.timeNote && (status === "free" || status === "maybe")) {
        timeNotes.push({ name: member.display_name, note: entry.timeNote });
      }
    }

    if (busyNames.length > 0) continue;

    if (maybeNames.length === 0 && freeNames.length === members.length) {
      candidates.push({
        date,
        tier: "all_free",
        freeNames,
        maybeNames,
        busyNames,
        timeNotes,
      });
    } else if (freeNames.length + maybeNames.length === members.length) {
      candidates.push({
        date,
        tier: "with_maybe",
        freeNames,
        maybeNames,
        busyNames,
        timeNotes,
      });
    }
  }

  candidates.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier === "all_free" ? -1 : 1;
    }
    return a.date.localeCompare(b.date);
  });

  return candidates.slice(0, limit);
}

export function formatDateJa(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = WEEKDAYS_JA[dt.getUTCDay()];
  return `${m}/${d}（${weekday}）`;
}

function formatTimeNotes(
  timeNotes: Array<{ name: string; note: string }>
): string | null {
  if (!timeNotes.length) return null;
  // Only show people who have a time constraint (already filtered)
  return timeNotes.map((t) => `${t.name}:${t.note}`).join(" / ");
}

export function formatProposalSummary(
  candidates: CandidateDate[],
  version: number,
  changeNote?: string
): string {
  const lines: string[] = [`候補日（第${version}版）`];

  if (candidates.length === 0) {
    lines.push("・現時点で全員が合う日付は見つかりませんでした。");
  } else {
    for (const c of candidates) {
      const hasTimeNotes = (c.timeNotes ?? []).length > 0;
      if (c.tier === "all_free") {
        lines.push(
          hasTimeNotes
            ? `・${formatDateJa(c.date)} — 全員空き（時間指定あり）`
            : `・${formatDateJa(c.date)} — 全員空き`
        );
      } else {
        const free = c.freeNames.join("・") || "なし";
        const maybe = c.maybeNames.join("・") || "なし";
        const suffix = hasTimeNotes ? "（時間指定あり）" : "";
        lines.push(
          `・${formatDateJa(c.date)} — ${free} 空き / ${maybe} maybe${suffix}`
        );
      }
      const notes = formatTimeNotes(c.timeNotes ?? []);
      if (notes) {
        lines.push(`  （${notes}）`);
      }
    }
  }

  if (changeNote) {
    lines.push("");
    lines.push(`変更反映: ${changeNote}`);
  }

  return lines.join("\n");
}

export function formatStatus(
  members: MemberRow[],
  availability: AvailabilityRow[],
  targetMonth: string | null
): string {
  const lines = ["提出状況"];
  if (targetMonth) {
    lines.push(`対象月: ${targetMonth}`);
  }

  for (const member of members) {
    const rows = availability.filter(
      (a) =>
        a.member_id === member.id &&
        (!targetMonth || a.date.startsWith(targetMonth))
    );
    if (rows.length === 0) {
      lines.push(`・${member.display_name}: 未提出`);
      continue;
    }
    const free = rows.filter((r) => r.status === "free").length;
    const maybe = rows.filter((r) => r.status === "maybe").length;
    const busy = rows.filter((r) => r.status === "busy").length;
    lines.push(
      `・${member.display_name}: free ${free} / maybe ${maybe} / busy ${busy}`
    );
  }

  return lines.join("\n");
}

function formatDateMd(dateStr: string): string {
  const [, m, d] = dateStr.split("-");
  return `${Number(m)}/${Number(d)}`;
}

/** One day fragment for re-importable snapshot text. */
export function formatAvailabilityClause(
  date: string,
  status: AvailabilityStatus,
  timeNote: string | null | undefined
): string {
  const day = formatDateMd(date);
  const note = timeNote?.trim() || "";

  if (status === "busy") {
    return note ? `${day}は${note}` : `${day}は不可`;
  }
  if (status === "maybe") {
    if (note) {
      return note.includes("微妙") || note.includes("かも")
        ? `${day}は${note}`
        : `${day}は微妙・${note}`;
    }
    return `${day}は微妙`;
  }
  // free: with a time window, omit redundant 「空き」 (matches legacy snapshot style)
  return note ? `${day}は${note}` : `${day}は空き`;
}

/**
 * Snapshot current availability as paste-ready 取り込み text.
 * Premise: parsing can drift; when the state looks right, dump a recoverable copy.
 */
export function formatImportSnapshot(
  members: MemberRow[],
  availability: AvailabilityRow[],
  targetMonth: string | null
): string | null {
  const bodyLines: string[] = [];

  for (const member of members) {
    const rows = availability
      .filter(
        (a) =>
          a.member_id === member.id &&
          (!targetMonth || a.date.startsWith(targetMonth)) &&
          a.status !== "busy"
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    if (rows.length === 0) continue;

    const clauses = rows.map((r) =>
      formatAvailabilityClause(r.date, r.status, r.time_note)
    );
    bodyLines.push(`${member.display_name}: ${clauses.join("、")}`);
  }

  if (bodyLines.length === 0) return null;

  return [
    "（これは「いったん確定」によるメッセージです。）",
    "取り込み",
    ...bodyLines,
  ].join("\n");
}
