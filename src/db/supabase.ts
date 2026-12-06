import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AvailabilityRow,
  AvailabilityStatus,
  CandidateDate,
  GroupRow,
  MemberRow,
  ProposalRow,
} from "../types";

export function createSupabase(env: Env): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function upsertGroup(
  sb: SupabaseClient,
  lineGroupId: string,
  name?: string | null,
  targetMonth?: string | null
): Promise<GroupRow> {
  const payload: Record<string, unknown> = {
    line_group_id: lineGroupId,
    updated_at: new Date().toISOString(),
  };
  if (name !== undefined) payload.name = name;
  if (targetMonth !== undefined) payload.target_month = targetMonth;

  const { data, error } = await sb
    .from("groups")
    .upsert(payload, { onConflict: "line_group_id" })
    .select()
    .single();

  if (error) throw new Error(`upsertGroup: ${error.message}`);
  return data as GroupRow;
}

export async function getGroupByLineId(
  sb: SupabaseClient,
  lineGroupId: string
): Promise<GroupRow | null> {
  const { data, error } = await sb
    .from("groups")
    .select("*")
    .eq("line_group_id", lineGroupId)
    .maybeSingle();

  if (error) throw new Error(`getGroupByLineId: ${error.message}`);
  return data as GroupRow | null;
}

export async function upsertMemberByName(
  sb: SupabaseClient,
  groupId: string,
  displayName: string,
  lineUserId?: string | null
): Promise<MemberRow> {
  const existing = await sb
    .from("members")
    .select("*")
    .eq("group_id", groupId)
    .eq("display_name", displayName)
    .maybeSingle();

  if (existing.error) {
    throw new Error(`upsertMemberByName lookup: ${existing.error.message}`);
  }

  if (existing.data) {
    if (lineUserId && !existing.data.line_user_id) {
      const { data, error } = await sb
        .from("members")
        .update({
          line_user_id: lineUserId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.data.id)
        .select()
        .single();
      if (error) throw new Error(`upsertMemberByName update: ${error.message}`);
      return data as MemberRow;
    }
    return existing.data as MemberRow;
  }

  const { data, error } = await sb
    .from("members")
    .insert({
      group_id: groupId,
      display_name: displayName,
      line_user_id: lineUserId ?? null,
    })
    .select()
    .single();

  if (error) throw new Error(`upsertMemberByName insert: ${error.message}`);
  return data as MemberRow;
}

export async function findMemberByLineUserId(
  sb: SupabaseClient,
  groupId: string,
  lineUserId: string
): Promise<MemberRow | null> {
  const { data, error } = await sb
    .from("members")
    .select("*")
    .eq("group_id", groupId)
    .eq("line_user_id", lineUserId)
    .maybeSingle();

  if (error) throw new Error(`findMemberByLineUserId: ${error.message}`);
  return data as MemberRow | null;
}

export async function findMemberByDisplayName(
  sb: SupabaseClient,
  groupId: string,
  displayName: string
): Promise<MemberRow | null> {
  const { data, error } = await sb
    .from("members")
    .select("*")
    .eq("group_id", groupId)
    .ilike("display_name", displayName)
    .maybeSingle();

  if (error) throw new Error(`findMemberByDisplayName: ${error.message}`);
  return data as MemberRow | null;
}

export async function listMembers(
  sb: SupabaseClient,
  groupId: string
): Promise<MemberRow[]> {
  const { data, error } = await sb
    .from("members")
    .select("*")
    .eq("group_id", groupId)
    .order("display_name");

  if (error) throw new Error(`listMembers: ${error.message}`);
  return (data ?? []) as MemberRow[];
}

export async function replaceMemberAvailability(
  sb: SupabaseClient,
  groupId: string,
  memberId: string,
  entries: Array<{
    date: string;
    status: AvailabilityStatus;
    timeNote?: string;
  }>,
  rawText?: string
): Promise<void> {
  const { error: delError } = await sb
    .from("availability")
    .delete()
    .eq("group_id", groupId)
    .eq("member_id", memberId);

  if (delError) throw new Error(`replaceMemberAvailability delete: ${delError.message}`);

  if (entries.length === 0) return;

  const rows = entries.map((e) => ({
    group_id: groupId,
    member_id: memberId,
    date: e.date,
    status: e.status,
    time_note: e.timeNote ?? null,
    // Fallback storage if time_note column is not migrated yet
    raw_text: e.timeNote ?? rawText ?? null,
    updated_at: new Date().toISOString(),
  }));

  const inserted = await sb.from("availability").insert(rows);
  if (inserted.error && /time_note/i.test(inserted.error.message)) {
    const fallback = rows.map(({ time_note: _t, ...rest }) => rest);
    const retry = await sb.from("availability").insert(fallback);
    if (retry.error) {
      throw new Error(`replaceMemberAvailability insert: ${retry.error.message}`);
    }
    return;
  }
  if (inserted.error) {
    throw new Error(`replaceMemberAvailability insert: ${inserted.error.message}`);
  }
}

export async function upsertAvailabilityEntries(
  sb: SupabaseClient,
  groupId: string,
  memberId: string,
  entries: Array<{
    date: string;
    status: AvailabilityStatus;
    timeNote?: string;
  }>,
  rawText?: string
): Promise<void> {
  if (entries.length === 0) return;

  const rows = entries.map((e) => ({
    group_id: groupId,
    member_id: memberId,
    date: e.date,
    status: e.status,
    time_note: e.timeNote ?? null,
    raw_text: e.timeNote ?? rawText ?? null,
    updated_at: new Date().toISOString(),
  }));

  const upserted = await sb.from("availability").upsert(rows, {
    onConflict: "group_id,member_id,date",
  });
  if (upserted.error && /time_note/i.test(upserted.error.message)) {
    const fallback = rows.map(({ time_note: _t, ...rest }) => rest);
    const retry = await sb.from("availability").upsert(fallback, {
      onConflict: "group_id,member_id,date",
    });
    if (retry.error) {
      throw new Error(`upsertAvailabilityEntries: ${retry.error.message}`);
    }
    return;
  }
  if (upserted.error) {
    throw new Error(`upsertAvailabilityEntries: ${upserted.error.message}`);
  }
}

export async function listAvailability(
  sb: SupabaseClient,
  groupId: string
): Promise<AvailabilityRow[]> {
  const { data, error } = await sb
    .from("availability")
    .select("*")
    .eq("group_id", groupId);

  if (error) throw new Error(`listAvailability: ${error.message}`);
  return ((data ?? []) as AvailabilityRow[]).map((row) => ({
    ...row,
    // Prefer dedicated column; fall back to raw_text used as time note storage
    time_note: row.time_note ?? row.raw_text ?? null,
  }));
}

export async function getLatestProposal(
  sb: SupabaseClient,
  groupId: string
): Promise<ProposalRow | null> {
  const { data, error } = await sb
    .from("proposals")
    .select("*")
    .eq("group_id", groupId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`getLatestProposal: ${error.message}`);
  return data as ProposalRow | null;
}

export async function insertProposal(
  sb: SupabaseClient,
  groupId: string,
  candidateDates: CandidateDate[],
  summaryText: string,
  version: number
): Promise<ProposalRow> {
  const { data, error } = await sb
    .from("proposals")
    .insert({
      group_id: groupId,
      candidate_dates: candidateDates,
      summary_text: summaryText,
      version,
    })
    .select()
    .single();

  if (error) throw new Error(`insertProposal: ${error.message}`);
  return data as ProposalRow;
}

export async function logMessage(
  sb: SupabaseClient,
  params: {
    groupId?: string | null;
    lineGroupId?: string | null;
    userId?: string | null;
    text: string;
    intent?: string | null;
    handled?: boolean;
  }
): Promise<void> {
  const { error } = await sb.from("message_logs").insert({
    group_id: params.groupId ?? null,
    line_group_id: params.lineGroupId ?? null,
    user_id: params.userId ?? null,
    text: params.text,
    intent: params.intent ?? null,
    handled: params.handled ?? false,
  });

  if (error) throw new Error(`logMessage: ${error.message}`);
}
