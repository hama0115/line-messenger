import { parseImportDeterministic } from "./dates";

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

const kubota = byName["くぼた しょうご"];
assert(kubota.get("2027-01-06") === "free", "B night range includes 1/6");
assert(kubota.get("2027-01-08") === "free", "B night range includes 1/8");

const ikeda = byName["池田 沙紀"];
assert(ikeda.get("2027-01-06") === "free", "C evening range includes 1/6");
assert(ikeda.has("2027-01-10") === false, "C must not invent 1/10");
assert(ikeda.get("2027-01-09") === "maybe", "C conditional 1/9 → maybe");

const kadowaki = byName["門脇 大"];
assert(kadowaki.has("2027-01-06") === false, "D must not invent 1/6");
assert(kadowaki.has("2027-01-10") === false, "D must not invent 1/10");
assert(kadowaki.get("2027-01-07") === "free", "D has 1/7");
assert(kadowaki.get("2027-01-05") === "free", "D PM 1/5");

console.log("all date parse tests passed");
