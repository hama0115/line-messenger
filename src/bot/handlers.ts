import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createSupabase,
  findMemberByLineUserId,
  getGroupByLineId,
  getLatestProposal,
  insertProposal,
  listAvailability,
  listMembers,
  logMessage,
  replaceMemberAvailability,
  resetGroupData,
  upsertAvailabilityEntries,
  upsertGroup,
  upsertMemberByName,
} from "../db/supabase";
import type { LineClient } from "../line/client";
import {
  parseImportDeterministic,
  parseMemberAvailabilityText,
} from "../parse/dates";
import { parseImportText, parseScheduleIntent } from "../parse/llm";
import {
  computeCandidates,
  formatProposalSummary,
  formatStatus,
} from "../schedule/compute";
import type { LineMessageEvent } from "../types";
import { HELP_TEXT, parseCommand } from "./commands";

export async function handleJoin(
  env: Env,
  line: LineClient,
  replyToken: string,
  groupId: string
): Promise<void> {
  let groupName: string | null = null;
  try {
    const summary = await line.getGroupSummary(groupId);
    groupName = summary.groupName;
  } catch {
    // Group summary may fail depending on permissions; continue.
  }

  await upsertGroup(createSupabase(env), groupId, groupName);

  await line.reply(replyToken, [
    {
      type: "text",
      text:
        "日程調整ボットを追加しました。\n\n" +
        "まず「取り込み」のあとに、すでに出ている空き情報を貼り付けてください。\n" +
        "詳しくは「ヘルプ」と送ってください。",
    },
  ]);
}

export async function handleTextMessage(
  env: Env,
  line: LineClient,
  event: LineMessageEvent
): Promise<void> {
  if (event.message.type !== "text") return;

  const text = event.message.text;
  const source = event.source;
  const sb = createSupabase(env);

  if (source.type !== "group" || !source.groupId) {
    if (event.replyToken) {
      await line.reply(event.replyToken, [
        {
          type: "text",
          text: "このボットはグループでの日程調整向けです。グループに招待して使ってください。",
        },
      ]);
    }
    return;
  }

  const lineGroupId = source.groupId;
  const userId = source.userId ?? null;
  const command = parseCommand(text);

  let group = await getGroupByLineId(sb, lineGroupId);
  if (!group) {
    let groupName: string | null = null;
    try {
      groupName = (await line.getGroupSummary(lineGroupId)).groupName;
    } catch {
      // ignore
    }
    group = await upsertGroup(sb, lineGroupId, groupName);
  }

  let displayName = "メンバー";
  if (userId) {
    try {
      displayName = (
        await line.getGroupMemberProfile(lineGroupId, userId)
      ).displayName;
    } catch {
      try {
        displayName = (await line.getProfile(userId)).displayName;
      } catch {
        // keep default
      }
    }
  }

  try {
    if (command.type === "help") {
      await logMessage(sb, {
        groupId: group.id,
        lineGroupId,
        userId,
        text,
        intent: "command_help",
        handled: true,
      });
      await line.reply(event.replyToken, [{ type: "text", text: HELP_TEXT }]);
      return;
    }

    if (command.type === "import") {
      await handleImport({
        env,
        sb,
        line,
        replyToken: event.replyToken,
        groupId: group.id,
        lineGroupId,
        userId,
        displayName,
        body: command.body,
        originalText: text,
      });
      return;
    }

    if (command.type === "candidates") {
      await handleCandidates({
        sb,
        line,
        replyToken: event.replyToken,
        groupId: group.id,
        lineGroupId,
        userId,
        text,
      });
      return;
    }

    if (command.type === "status") {
      await handleStatus({
        sb,
        line,
        replyToken: event.replyToken,
        groupId: group.id,
        lineGroupId,
        userId,
        text,
        targetMonth: group.target_month,
      });
      return;
    }

    if (command.type === "confirm") {
      await handleConfirm({
        sb,
        line,
        replyToken: event.replyToken,
        groupId: group.id,
        lineGroupId,
        userId,
        displayName,
        text,
      });
      return;
    }

    if (command.type === "reset") {
      await handleReset({
        sb,
        line,
        replyToken: event.replyToken,
        groupId: group.id,
        lineGroupId,
        userId,
        text,
      });
      return;
    }

    await handleMonitoredMessage({
      env,
      sb,
      line,
      replyToken: event.replyToken,
      groupId: group.id,
      lineGroupId,
      userId,
      displayName,
      text,
      targetMonth: group.target_month,
    });
  } catch (err) {
    console.error("handleTextMessage error", err);
    try {
      await line.reply(event.replyToken, [
        {
          type: "text",
          text: "処理中にエラーが起きました。しばらくしてからもう一度試してください。",
        },
      ]);
    } catch (replyErr) {
      console.error("error reply failed", replyErr);
    }
  }
}

async function handleImport(params: {
  env: Env;
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  displayName: string;
  body: string;
  originalText: string;
}): Promise<void> {
  const {
    env,
    sb,
    line,
    replyToken,
    groupId,
    lineGroupId,
    userId,
    displayName,
    body,
    originalText,
  } = params;

  if (!body) {
    await logMessage(sb, {
      groupId,
      lineGroupId,
      userId,
      text: originalText,
      intent: "command_import",
      handled: false,
    });
    await line.reply(replyToken, [
      {
        type: "text",
        text:
          "取り込み本文が空です。\n「取り込み」のあとに空き情報を貼り付けてください。",
      },
    ]);
    return;
  }

  // Ack first: OpenAI parsing can exceed LINE replyToken lifetime (~30s).
  await line.reply(replyToken, [
    {
      type: "text",
      text: "取り込みを開始しました。解析が終わるまで少し待ってください…",
    },
  ]);

  try {
    // Prefer deterministic parsing so LLM cannot invent unmentioned dates.
    let parsed = parseImportDeterministic(body, new Date(), displayName);
    if (!parsed.members.length) {
      const year = new Date().getFullYear();
      const today = new Date().toISOString().slice(0, 10);
      parsed = await parseImportText(env, body, year, today);
    }

    if (!parsed.members?.length) {
      await logMessage(sb, {
        groupId,
        lineGroupId,
        userId,
        text: originalText,
        intent: "command_import",
        handled: false,
      });
      await line.push(lineGroupId, [
        {
          type: "text",
          text: "空き情報を読み取れませんでした。名前と日付が分かる形で貼り付けてください。",
        },
      ]);
      return;
    }

    await upsertGroup(sb, lineGroupId, undefined, parsed.targetMonth ?? null);

    for (const member of parsed.members) {
      const row = await upsertMemberByName(sb, groupId, member.displayName);
      await replaceMemberAvailability(
        sb,
        groupId,
        row.id,
        member.dates ?? [],
        member.note ?? body
      );
    }

    const proposal = await recomputeAndStore(sb, groupId, parsed.targetMonth);
    await logMessage(sb, {
      groupId,
      lineGroupId,
      userId,
      text: originalText,
      intent: "command_import",
      handled: true,
    });

    await line.push(lineGroupId, [
      {
        type: "text",
        text:
          `${parsed.members.length}人分の空きを取り込みました。\n\n` +
          proposal.summary_text,
      },
    ]);
  } catch (err) {
    console.error("handleImport failed", err);
    const detail = err instanceof Error ? err.message.slice(0, 180) : String(err);
    try {
      await line.push(lineGroupId, [
        {
          type: "text",
          text:
            "取り込み中にエラーが起きました。内容を短くして再送してみてください。\n" +
            `（詳細: ${detail}）`,
        },
      ]);
    } catch (pushErr) {
      console.error("import error push failed", pushErr);
    }
    try {
      await logMessage(sb, {
        groupId,
        lineGroupId,
        userId,
        text: originalText,
        intent: "command_import",
        handled: false,
      });
    } catch (logErr) {
      console.error("import error log failed", logErr);
    }
  }
}

async function handleCandidates(params: {
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  text: string;
}): Promise<void> {
  const { sb, line, replyToken, groupId, lineGroupId, userId, text } = params;
  const latest = await getLatestProposal(sb, groupId);

  await logMessage(sb, {
    groupId,
    lineGroupId,
    userId,
    text,
    intent: "command_candidates",
    handled: true,
  });

  if (!latest) {
    await line.reply(replyToken, [
      {
        type: "text",
        text: "まだ候補日がありません。「取り込み」で空き情報を貼り付けてください。",
      },
    ]);
    return;
  }

  await line.reply(replyToken, [
    { type: "text", text: latest.summary_text },
  ]);
}

async function handleStatus(params: {
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  text: string;
  targetMonth: string | null;
}): Promise<void> {
  const {
    sb,
    line,
    replyToken,
    groupId,
    lineGroupId,
    userId,
    text,
    targetMonth,
  } = params;

  const members = await listMembers(sb, groupId);
  const availability = await listAvailability(sb, groupId);

  await logMessage(sb, {
    groupId,
    lineGroupId,
    userId,
    text,
    intent: "command_status",
    handled: true,
  });

  if (members.length === 0) {
    await line.reply(replyToken, [
      {
        type: "text",
        text: "まだメンバー情報がありません。「取り込み」から始めてください。",
      },
    ]);
    return;
  }

  await line.reply(replyToken, [
    {
      type: "text",
      text: formatStatus(members, availability, targetMonth),
    },
  ]);
}

async function handleConfirm(params: {
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  displayName: string;
  text: string;
}): Promise<void> {
  const {
    sb,
    line,
    replyToken,
    groupId,
    lineGroupId,
    userId,
    displayName,
    text,
  } = params;

  const latest = await getLatestProposal(sb, groupId);

  await logMessage(sb, {
    groupId,
    lineGroupId,
    userId,
    text,
    intent: "command_confirm",
    handled: true,
  });

  if (!latest) {
    await line.reply(replyToken, [
      {
        type: "text",
        text:
          "まだ候補日がありません。「取り込み」で空き情報を貼り付けてから確定してください。",
      },
    ]);
    return;
  }

  const candidates = Array.isArray(latest.candidate_dates)
    ? latest.candidate_dates
    : [];

  if (candidates.length === 0) {
    await line.reply(replyToken, [
      {
        type: "text",
        text:
          `${displayName}さん、いったん確定ですね。\n` +
          "ただ、いま全員が合う候補日はまだありません。\n" +
          "空きを追加・修正してから、もう一度「いったん確定」してください。",
      },
    ]);
    return;
  }

  await line.reply(replyToken, [
    {
      type: "text",
      text:
        `${displayName}さん、いったんこの候補で進めましょう。\n\n` +
        latest.summary_text +
        "\n\n変更があれば通常メッセージか「取り込み」で知らせてください。",
    },
  ]);
}

async function handleReset(params: {
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  text: string;
}): Promise<void> {
  const { sb, line, replyToken, groupId, lineGroupId, userId, text } = params;

  const result = await resetGroupData(sb, lineGroupId);

  await logMessage(sb, {
    groupId: result.deleted ? null : groupId,
    lineGroupId,
    userId,
    text,
    intent: "command_reset",
    handled: true,
  });

  if (!result.deleted) {
    await line.reply(replyToken, [
      {
        type: "text",
        text: "このグループの登録データはありませんでした。",
      },
    ]);
    return;
  }

  await line.reply(replyToken, [
    {
      type: "text",
      text:
        "このグループの空き・候補・メンバー情報を削除しました。\n" +
        "やり直すときは「取り込み」で空き情報を貼り付けてください。",
    },
  ]);
}

async function handleMonitoredMessage(params: {
  env: Env;
  sb: SupabaseClient;
  line: LineClient;
  replyToken: string;
  groupId: string;
  lineGroupId: string;
  userId: string | null;
  displayName: string;
  text: string;
  targetMonth: string | null;
}): Promise<void> {
  const {
    env,
    sb,
    line,
    replyToken,
    groupId,
    lineGroupId,
    userId,
    displayName,
    text,
    targetMonth,
  } = params;

  if (text.trim().length < 2 || !looksScheduleRelated(text)) {
    await logMessage(sb, {
      groupId,
      lineGroupId,
      userId,
      text,
      intent: "irrelevant",
      handled: true,
    });
    return;
  }

  // Prefer deterministic date/status parsing (same rules as import).
  // LLM alone often marks "仕事入ったが夜なら行ける" as busy.
  const det = parseMemberAvailabilityText(displayName, text, new Date());
  let updates = det.dates;
  let changeNote: string | undefined;
  let intent = "schedule_change";

  if (updates.length > 0) {
    const bits = updates.map((u) => {
      const label =
        u.status === "busy" ? "不可" : u.status === "maybe" ? "maybe" : "空き";
      const when = u.timeNote ? `${u.timeNote}なら${label}` : label;
      const [, mm, dd] = u.date.split("-");
      return `${Number(mm)}/${Number(dd)}は${when}`;
    });
    changeNote = bits.join("、");
  } else {
    const year = new Date().getFullYear();
    const parsed = await parseScheduleIntent(
      env,
      text,
      displayName,
      targetMonth,
      year
    );
    intent = parsed.intent;

    if (
      parsed.intent === "irrelevant" ||
      parsed.intent === "confirm" ||
      !parsed.updates?.length
    ) {
      await logMessage(sb, {
        groupId,
        lineGroupId,
        userId,
        text,
        intent: parsed.intent,
        handled: true,
      });
      return;
    }

    updates = parsed.updates;
    changeNote = parsed.note;
  }

  let member =
    userId != null
      ? await findMemberByLineUserId(sb, groupId, userId)
      : null;

  if (!member) {
    member = await upsertMemberByName(sb, groupId, displayName, userId);
  } else if (!member.line_user_id && userId) {
    member = await upsertMemberByName(sb, groupId, member.display_name, userId);
  }

  await upsertAvailabilityEntries(sb, groupId, member.id, updates, text);

  const group = await getGroupByLineId(sb, lineGroupId);
  const proposal = await recomputeAndStore(
    sb,
    groupId,
    group?.target_month ?? targetMonth,
    changeNote
      ? `${displayName}「${text}」→ ${changeNote}`
      : `${displayName}「${text}」`
  );

  await logMessage(sb, {
    groupId,
    lineGroupId,
    userId,
    text,
    intent,
    handled: true,
  });

  await line.reply(replyToken, [
    { type: "text", text: proposal.summary_text },
  ]);
}

async function recomputeAndStore(
  sb: SupabaseClient,
  groupId: string,
  targetMonth: string | null,
  changeNote?: string
) {
  const members = await listMembers(sb, groupId);
  const availability = await listAvailability(sb, groupId);
  const candidates = computeCandidates(members, availability, targetMonth, 14);
  const latest = await getLatestProposal(sb, groupId);
  const version = (latest?.version ?? 0) + 1;
  const summary = formatProposalSummary(candidates, version, changeNote);
  return insertProposal(sb, groupId, candidates, summary, version);
}

/** Cheap gate so casual chat does not hit the LLM on every message. */
function looksScheduleRelated(text: string): boolean {
  return /(?:\d{1,2}[\/月]\d{1,2}|\d{1,2}日|週末|平日|来週|再来週|今月|来月|空き|空いて|都合|予定|厳しい|無理|ダメ|だめ|NG|ng|OK|ok|大丈夫|いけ|出席|欠席|参加|キャンセル|変更|maybe|かも|微妙|調整)/i.test(
    text
  );
}
