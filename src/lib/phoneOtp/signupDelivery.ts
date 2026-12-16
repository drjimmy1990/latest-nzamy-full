import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function messageFingerprint(id: unknown): string | undefined {
  if (typeof id !== "string" || !id.trim() || id.length > 512) return;
  return createHash("sha256").update(id.trim()).digest("hex");
}

export function acceptedFingerprint(response: unknown) {
  const body = object(response);
  const data = object(body.data ?? body);
  return messageFingerprint(data.messageId ?? data.message_id);
}

// Never use free-text errors: they can carry a phone number or the message.
export function deliveryErrorCode(payload: unknown): string | null {
  const body = object(payload);
  const message = object(body.message);
  for (const error of [body.error, message.error, message.deliveryError]) {
    const code = object(error).code;
    if ((typeof code === "string" || typeof code === "number") && /^\d{1,8}$/.test(String(code))) return String(code);
  }
  return null;
}

export async function recordSignupDelivery(db: SupabaseClient, key: string,
  state: "accepted" | "sent" | "failed" | "delivered" | "read", challenge: string | null, code: string | null) {
  const { error } = await db.rpc("record_signup_delivery", {
    p_key: key, p_challenge: challenge, p_state: state, p_code: code,
  });
  if (error) throw new Error("signup delivery write failed");
}
