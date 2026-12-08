/**
 * The shapes the outreach page reads from its API routes (plan
 * D:\nzwt\reports\outreach-PLAN.md, "API contracts"). Types only: every import
 * here is `import type`, so node's type stripping and the browser bundle both
 * drop them, and nothing server-side reaches the client.
 */
import type { OutreachFilters } from "@/lib/outreach/filters";
import type { OutreachTemplate, VarSource, TemplateButton } from "@/lib/outreach/zernioOutreach";
import type { RegionCode } from "@/lib/outreach/saudiRegions";
import type { AutoReplyTrack, TrackReply } from "@/lib/outreach/autoReplyMedia";

export type { OutreachFilters, OutreachTemplate, VarSource, TemplateButton, AutoReplyTrack, TrackReply };

export type TabId = "import" | "contacts" | "campaigns" | "replies" | "settings";

/** One row of GET /contacts: the contact columns + `registered`. */
export interface ContactRow {
  id: string;
  phone_e164: string;
  full_name: string | null;
  is_lawyer: boolean;
  is_firm: boolean;
  city: string | null;
  region: RegionCode | null;
  office_name: string | null;
  membership: string | null;
  verification: string | null;
  sources: string[];
  opted_out_at: string | null;
  opt_out_source: "button" | "reply" | "manual" | null;
  opt_out_note: string | null;
  send_count: number;
  last_sent_at: string | null;
  last_template: string | null;
  last_status: string | null;
  templates_sent: string[];
  reply_count: number;
  last_reply_at: string | null;
  last_reply_kind: string | null;
  registered: boolean;
}

export interface Facets {
  total: number;
  optedOut: number;
  regions: { code: string; count: number }[];
  cities: { city: string; count: number }[];
  memberships: { value: string; count: number }[];
  verifications: { value: string; count: number }[];
  templates: { name: string; count: number }[];
}

export interface ImportRow {
  id: string;
  file_name: string | null;
  format: "gold" | "firms" | "generic" | null;
  status: "running" | "done" | "failed";
  rows_total: number | null;
  rows_valid: number | null;
  rows_invalid: number | null;
  dup_in_file: number | null;
  inserted: number | null;
  updated: number | null;
  started_at: string | null;
  finished_at: string | null;
}

export type CampaignStatus = "ready" | "sending" | "paused" | "done" | "cancelled";
export type MessageStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped";

export interface Campaign {
  id: string;
  name: string;
  template_name: string;
  template_language: string;
  template_category: string | null;
  header_format: string | null;
  header_media_url: string | null;
  body_preview: string | null;
  status: CampaignStatus;
  total: number;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  /** A super admin's re-test to the test numbers (20270101_10). */
  retest?: boolean;
  /** §3 — the campaign's own auto-reply (20270101_20); null → read from the template's name. */
  auto_reply_track?: AutoReplyTrack | null;
  counts?: Partial<Record<MessageStatus, number>>;
}

export interface CampaignMessage {
  id: string;
  contact_id: string;
  full_name: string | null;
  phone_e164: string;
  city: string | null;
  status: MessageStatus;
  error: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
}

export interface CampaignDetailData {
  campaign: Campaign;
  counts: Partial<Record<MessageStatus, number>>;
  messages: CampaignMessage[];
}

export type ReplyKind = "stop" | "video_brochure" | "call_request" | "text";

export interface ReplyRow {
  id: string;
  contact_id: string | null;
  kind: ReplyKind;
  text: string | null;
  received_at: string;
  auto_reply_status: "sent" | "failed" | "skipped" | null;
  auto_reply_error: string | null;
  handled_at: string | null;
  note: string | null;
  /** the first attachment's type (voice note, image, …), from the stored event */
  media_type?: string | null;
  media_voice?: string | null;
  full_name: string | null;
  phone_e164: string | null;
  city: string | null;
}

export interface OutreachSettings {
  video_url: string | null;
  brochure_url: string | null;
  auto_reply_text: string;
  stop_reply_text: string | null;
  stop_keywords: string[];
  daily_limit: number;
  send_interval_ms: number;
  /** Owner's note 4 — the super admin's re-test numbers (+9665…, at most 5); absent before 20270101_10. */
  test_phones?: string[];
  /** §3 — «كلمات/أزرار تشغيل الرد الآلي»; absent before 20270101_20. */
  trigger_keywords?: string[];
  /** §3 — per campaign kind, the video / PDF / link / text; absent before 20270101_20. */
  auto_replies?: Partial<Record<AutoReplyTrack, TrackReply>>;
  updated_at?: string | null;
}

/** What the contacts tab hands the campaigns tab after «اختيار». */
export interface PickedSet {
  ids: string[];
  /** Contacts matching the filters (opted-out excluded) when the pick was made. */
  total: number;
  filters: OutreachFilters;
  random: boolean;
  /** Up to 3 picked contacts with their fields, for the preview. */
  sample: ContactRow[];
  /** True when `sample` holds rows that are NOT among the picked ids (a random pick). */
  sampleIsExample: boolean;
  pickedAt: number;
}
