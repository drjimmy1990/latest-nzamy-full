/**
 * sealedTexts.ts — a library text shown to the lawyer (the gap search, sayeghGaps.ts) and
 * handed back when he approves it. The browser returns what the server signed, so a text
 * can only enter his memo's sources as the library's own word for word.
 *
 *   base64url(JSON) + "." + base64url(HMAC-SHA256(NZAMY_AI_KEY, "gap-text:v1:" + payload))
 *
 * Server code only (node:crypto), pure, so `node --test` runs it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CitedStatus } from "./citationStatus.ts";
import type { SourceKind } from "./retrieval.ts";

export interface SealedText {
  kind: SourceKind;
  id: string;
  /** As a citation shows it. */
  title: string;
  /** As the model reads it, when that says more («مادة ملغاة»). */
  sent?: string;
  url: string;
  text: string;
  status?: CitedStatus;
}

export const SEALED_TTL_MS = 24 * 60 * 60 * 1000;

const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(`gap-text:v1:${payload}`).digest("base64url");
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function sealText(source: SealedText, userId: string, secret: string, now = Date.now()): string | null {
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({ u: userId, e: now + SEALED_TTL_MS, s: source })).toString("base64url");
  return `${payload}.${mac(payload, secret)}`;
}

/** The texts of these tokens, each once, or null when one of them is not this user's, is old or was changed. */
export function openSealedTexts(tokens: unknown, userId: string, secret: string, now = Date.now()): SealedText[] | null {
  if (!Array.isArray(tokens)) return null;
  const out: SealedText[] = [];
  for (const token of tokens) {
    const [payload, sign, rest] = typeof token === "string" ? token.split(".") : [];
    if (!secret || !payload || !sign || rest !== undefined || !same(sign, mac(payload, secret))) return null;
    const { u, e, s } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u: string; e: number; s: SealedText };
    if (u !== userId || e <= now) return null;
    if (!out.some((x) => x.id === s.id && x.title === s.title)) out.push(s);
  }
  return out;
}
