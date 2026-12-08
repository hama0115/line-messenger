import {
  computeCandidates,
  formatAvailabilityClause,
  formatDateJa,
  formatImportSnapshot,
  formatProposalSummary,
  formatStatus,
} from "./compute";
import type { AvailabilityRow, MemberRow } from "../types";
import { parseCommand } from "../bot/commands";
import { parseImportDeterministic } from "../parse/dates";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const members: MemberRow[] = [
  {
    id: "m1",
    group_id: "g1",
    line_user_id: null,
    display_name: "太郎",
    created_at: "",
    updated_at: "",
  },
  {
    id: "m2",
    group_id: "g1",
    line_user_id: null,
    display_name: "花子",
    created_at: "",
    updated_at: "",
  },
];

const availability: AvailabilityRow[] = [
  {
    id: "a1",
    group_id: "g1",
    member_id: "m1",
    date: "2026-04-12",
    status: "free",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
  {
    id: "a2",
    group_id: "g1",
    member_id: "m2",
    date: "2026-04-12",
    status: "free",
    raw_text: null,
    time_note: "夜から",
    updated_at: "",
  },
  {
    id: "a3",
    group_id: "g1",
    member_id: "m1",
    date: "2026-04-20",
    status: "free",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
  {
    id: "a4",
    group_id: "g1",
    member_id: "m2",
    date: "2026-04-20",
    status: "maybe",
    raw_text: null,
    time_note: "PM",
    updated_at: "",
  },
  {
    id: "a5",
    group_id: "g1",
    member_id: "m1",
    date: "2026-04-21",
    status: "free",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
  {
    id: "a6",
    group_id: "g1",
    member_id: "m2",
    date: "2026-04-21",
    status: "busy",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
];

const candidates = computeCandidates(members, availability, "2026-04", 5);
assert(candidates.length === 2, `expected 2 candidates, got ${candidates.length}`);
assert(candidates[0].date === "2026-04-12", "all_free should rank first");
assert(candidates[0].tier === "all_free", "expected all_free");
assert(
  candidates[0].timeNotes.some((t) => t.note === "夜から"),
  "time note on all_free"
);
assert(candidates[1].date === "2026-04-20", "with_maybe second");
assert(candidates[1].tier === "with_maybe", "expected with_maybe");

const summaryWithNotes = formatProposalSummary(candidates, 1);
assert(summaryWithNotes.includes("夜から"), "summary shows time note");
assert(
  summaryWithNotes.includes("全員空き（時間指定あり）"),
  "label mentions time constraint"
);

// Unmentioned member on a date = busy (不可)
const partialAvailability: AvailabilityRow[] = [
  {
    id: "p1",
    group_id: "g1",
    member_id: "m1",
    date: "2026-04-15",
    status: "free",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
];
const partial = computeCandidates(members, partialAvailability, "2026-04", 5);
assert(partial.length === 0, "unmentioned date should be treated as busy");

const summary = formatProposalSummary(candidates, 1, "花子が変更");
assert(summary.includes("第1版"), "version in summary");
assert(summary.includes("全員空き"), "all free label");
assert(summary.includes("変更反映"), "change note");

assert(formatDateJa("2026-04-12").includes("4/12"), "format date");

const status = formatStatus(members, availability, "2026-04");
assert(status.includes("太郎"), "status has member");

assert(
  formatAvailabilityClause("2026-11-02", "free", null) === "11/2は空き",
  "free clause"
);
assert(
  formatAvailabilityClause("2026-11-04", "free", "夜から") === "11/4は夜から",
  "free with note"
);
assert(
  formatAvailabilityClause("2026-12-12", "maybe", null) === "12/12は微妙",
  "maybe clause"
);

const snapAvail: AvailabilityRow[] = [
  {
    id: "s1",
    group_id: "g1",
    member_id: "m1",
    date: "2026-11-02",
    status: "free",
    raw_text: null,
    time_note: null,
    updated_at: "",
  },
  {
    id: "s2",
    group_id: "g1",
    member_id: "m1",
    date: "2026-11-04",
    status: "free",
    raw_text: null,
    time_note: "夜から",
    updated_at: "",
  },
  {
    id: "s3",
    group_id: "g1",
    member_id: "m2",
    date: "2026-11-03",
    status: "free",
    raw_text: null,
    time_note: "午後から",
    updated_at: "",
  },
];
const snap = formatImportSnapshot(members, snapAvail, "2026-11");
assert(snap, "snapshot exists");
assert(snap!.startsWith("（これは「いったん確定」によるメッセージです。）"), "snapshot header");
assert(snap!.includes("\n取り込み\n"), "snapshot has 取り込み");
assert(snap!.includes("太郎: 11/2は空き、11/4は夜から"), "snapshot taro line");
assert(snap!.includes("花子: 11/3は午後から"), "snapshot hanako line");

const roundTrip = parseImportDeterministic(
  snap!.split("\n").slice(2).join("\n"),
  new Date("2026-11-01T00:00:00Z")
);
assert(roundTrip.members.length === 2, "snapshot re-import members");
const taro = roundTrip.members.find((m) => m.displayName === "太郎")!;
assert(
  taro.dates.find((d) => d.date === "2026-11-04")?.timeNote === "夜から",
  "snapshot re-import time note"
);

const importCmd = parseCommand("@bot 取り込み\n太郎: 4/10 OK");
assert(importCmd.type === "import", "import command");
if (importCmd.type === "import") {
  assert(importCmd.body.includes("太郎"), "import body");
}
assert(parseCommand("候補").type === "candidates", "candidates command");
assert(parseCommand("状況").type === "status", "status command");
assert(parseCommand("リセット").type === "reset", "reset command");
assert(parseCommand("reset").type === "reset", "reset en command");
assert(parseCommand("いったん確定").type === "confirm", "confirm command");
assert(parseCommand("確定").type === "confirm", "confirm short");
assert(parseCommand("ヘルプ").type === "help", "help command");
assert(parseCommand("こんにちは").type === "none", "none command");

console.log("all compute/command tests passed");
