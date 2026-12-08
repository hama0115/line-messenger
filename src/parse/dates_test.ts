import {
  extractTimeNote,
  parseImportDeterministic,
  parseMemberAvailabilityText,
} from "./dates";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const today = new Date("2026-12-06T00:00:00Z");
const text = `濱口 哲大: 1/4~1/10 OK
くぼた しょうご: 1/4,1/9,1/10は一日空いてる,1/5~1/8は夜からOK
池田 沙紀: 1/4はPM空いてる,1/5~1/8は18時以降空いてる,1/9は17:30以降空いてる、仕事なければ終日空いてる
門脇 大: 1/4、1/7、1/8、1/9 一日空いてる、1/5はPM空いてる`;

const parsed = parseImportDeterministic(text, today);
assert(parsed.members.length === 4, `expected 4 members, got ${parsed.members.length}`);
assert(parsed.targetMonth === "2027-01", `month ${parsed.targetMonth}`);

const byName = Object.fromEntries(
  parsed.members.map((m) => [m.displayName, new Map(m.dates.map((d) => [d.date, d.status]))])
);

const hamaguchi = byName["濱口 哲大"];
assert(hamaguchi.get("2027-01-06") === "free", "A has 1/6");
assert(hamaguchi.get("2027-01-10") === "free", "A has 1/10");

const kubotaEntry = parsed.members.find((m) => m.displayName === "くぼた しょうご")!;
const kubota = byName["くぼた しょうご"];
assert(kubota.get("2027-01-06") === "free", "B night range includes 1/6");
assert(kubota.get("2027-01-08") === "free", "B night range includes 1/8");
assert(
  kubotaEntry.dates.find((d) => d.date === "2027-01-06")?.timeNote === "夜から",
  "B time note 夜から"
);

const ikedaEntry = parsed.members.find((m) => m.displayName === "池田 沙紀")!;
const ikeda = byName["池田 沙紀"];
assert(ikeda.get("2027-01-06") === "free", "C evening range includes 1/6");
assert(ikeda.has("2027-01-10") === false, "C must not invent 1/10");
assert(
  ikeda.get("2027-01-09") === "free",
  "C 1/9 firm 17:30 window → free (not maybe)"
);
assert(
  ikedaEntry.dates.find((d) => d.date === "2027-01-09")?.timeNote ===
    "仕事なければ・終日・17:30以降",
  "C 1/9 time note order"
);
assert(
  ikedaEntry.dates.find((d) => d.date === "2027-01-06")?.timeNote === "18時以降",
  "C time note 18時以降"
);

const kadowakiEntry = parsed.members.find((m) => m.displayName === "門脇 大")!;
const kadowaki = byName["門脇 大"];
assert(kadowaki.has("2027-01-06") === false, "D must not invent 1/6");
assert(kadowaki.has("2027-01-10") === false, "D must not invent 1/10");
assert(kadowaki.get("2027-01-07") === "free", "D has 1/7");
assert(kadowaki.get("2027-01-05") === "free", "D PM 1/5");
assert(
  kadowakiEntry.dates.find((d) => d.date === "2027-01-05")?.timeNote === "PM",
  "D time note PM"
);

const eveningUpdate = parseMemberAvailabilityText(
  "濱口 哲大",
  "ごめん、1/5は仕事入ったから夜なら行けますわ",
  today
);
assert(eveningUpdate.dates.length === 1, "evening update has 1 date");
assert(eveningUpdate.dates[0].date === "2027-01-05", "evening update date");
assert(eveningUpdate.dates[0].status === "free", "evening update is free");
assert(eveningUpdate.dates[0].timeNote === "夜から", "evening update note");

const withPlaceholder = parseImportDeterministic(
  `string: 12/8 は空き、12/10 は空き
北岡駿佑: 12/1は空き
喜多柊人: 12/10は空き`,
  today
);
assert(
  withPlaceholder.members.every((m) => m.displayName !== "string"),
  "placeholder name string must be ignored"
);
assert(
  withPlaceholder.members.some((m) => m.displayName === "北岡駿佑"),
  "real names still parsed"
);

assert(
  extractTimeNote("12/10 16:00からOK") === "16:00から",
  "16:00から time note"
);
assert(
  extractTimeNote("12/10 午後から空き") === "午後から",
  "午後から without redundant PM"
);

const multiline = parseImportDeterministic(
  `喜多柊人
12/10 午後から空き
12/12 微妙 予約入る可能性あり
12/17 空き`,
  today
);
assert(multiline.members.length === 1, "multiline one member");
assert(multiline.members[0].displayName === "喜多柊人", "multiline name");
const m10 = multiline.members[0].dates.find((d) => d.date === "2026-12-10");
assert(m10?.status === "free", "multiline 12/10 free");
assert(m10?.timeNote === "午後から", "multiline 12/10 note");
const m12 = multiline.members[0].dates.find((d) => d.date === "2026-12-12");
assert(m12?.status === "maybe", "multiline 12/12 maybe");

const nameless = parseImportDeterministic(
  `12/8 夕方からOK
12/10 16:00からOK
12/15 OK`,
  today,
  "濱口 哲大"
);
assert(nameless.members.length === 1, "nameless falls back to sender");
assert(nameless.members[0].displayName === "濱口 哲大", "nameless sender name");
const n8 = nameless.members[0].dates.find((d) => d.date === "2026-12-08");
assert(n8?.timeNote === "夕方から", "nameless evening note");
const n10 = nameless.members[0].dates.find((d) => d.date === "2026-12-10");
assert(n10?.timeNote === "16:00から", "nameless clock note");

console.log("all date parse tests passed");
