export type AvailabilityStatus = "free" | "busy" | "maybe";

export type MessageIntent =
  | "availability_update"
  | "schedule_change"
  | "confirm"
  | "irrelevant"
  | "command_import"
  | "command_candidates"
  | "command_status"
  | "command_confirm"
  | "command_reset";

export interface LineWebhookBody {
  destination: string;
  events: LineEvent[];
}

export type LineEvent =
  | LineMessageEvent
  | LineJoinEvent
  | LineLeaveEvent
  | LineFollowEvent
  | LineUnfollowEvent
  | LinePostbackEvent;

export interface LineMessageEvent {
  type: "message";
  replyToken: string;
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
  message: LineMessage;
}

export interface LineJoinEvent {
  type: "join";
  replyToken: string;
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
}

export interface LineLeaveEvent {
  type: "leave";
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
}

export interface LineFollowEvent {
  type: "follow";
  replyToken: string;
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
}

export interface LineUnfollowEvent {
  type: "unfollow";
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
}

export interface LinePostbackEvent {
  type: "postback";
  replyToken: string;
  source: LineSource;
  timestamp: number;
  mode: string;
  webhookEventId: string;
  deliveryContext: { isRedelivery: boolean };
  postback: { data: string; params?: Record<string, string> };
}

export interface LineSource {
  type: "user" | "group" | "room";
  userId?: string;
  groupId?: string;
  roomId?: string;
}

export type LineMessage =
  | { type: "text"; id: string; quoteToken?: string; text: string }
  | { type: "image" | "video" | "audio" | "file" | "location" | "sticker"; id: string };

export interface ParsedAvailabilityEntry {
  displayName: string;
  dates: Array<{
    date: string; // YYYY-MM-DD
    status: AvailabilityStatus;
    timeNote?: string; // e.g. 夜から / PM / 18時以降
  }>;
  note?: string;
}

export interface ImportParseResult {
  targetMonth: string; // YYYY-MM
  members: ParsedAvailabilityEntry[];
  summary?: string;
}

export interface IntentParseResult {
  intent: Exclude<
    MessageIntent,
    "command_import" | "command_candidates" | "command_status"
  >;
  updates: Array<{
    date: string;
    status: AvailabilityStatus;
  }>;
  note?: string;
}

export interface CandidateDate {
  date: string;
  tier: "all_free" | "with_maybe";
  freeNames: string[];
  maybeNames: string[];
  busyNames: string[];
  /** Only members who have a time constraint that day */
  timeNotes: Array<{ name: string; note: string }>;
}

export interface GroupRow {
  id: string;
  line_group_id: string;
  name: string | null;
  target_month: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface MemberRow {
  id: string;
  group_id: string;
  line_user_id: string | null;
  display_name: string;
  created_at: string;
  updated_at: string;
}

export interface AvailabilityRow {
  id: string;
  group_id: string;
  member_id: string;
  date: string;
  status: AvailabilityStatus;
  raw_text: string | null;
  time_note: string | null;
  updated_at: string;
}

export interface ProposalRow {
  id: string;
  group_id: string;
  candidate_dates: CandidateDate[];
  summary_text: string;
  version: number;
  created_at: string;
}
