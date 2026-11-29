/**
 * accountDevice.ts — the pure half of owner answer ٢٣٣ (LIVE-17, 27 Nov 2026):
 * the device limit covers the WHOLE account, one mobile + one computer,
 * registered silently; an extra device is refused («تواصل مع الإدارة»), the
 * old device is never signed out; admins and staff are exempt.
 *
 * The decision is in Postgres (public.account_device_gate,
 * supabase/migrations/20261209_40_l19_account_device_limit.sql); the I/O is
 * accountDeviceGate.ts (the proxy's page hook and the library routes).
 *
 * NO node: IMPORTS — the proxy bundle loads this file (WebCrypto only), and so
 * may a client component (the refusal text).
 *
 * WHAT A DEVICE IS. The same httpOnly cookie the library limit already set
 * (`nz_lib_device`, 32 random bytes in base64url, 400 days); only its SHA-256
 * hex is stored. Keeping the name keeps every browser the library already
 * registered. A random 256-bit value whose hash is all the server keeps cannot
 * be guessed or forged, so it needs no signature. Its class (mobile / desktop)
 * is read once, when it registers, and stored: the stored class wins later.
 */

export const ACCOUNT_DEVICE_COOKIE = "nz_lib_device";

/** 400 days — the longest a browser keeps a cookie (Chrome's cap). */
export const ACCOUNT_DEVICE_COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;

export function accountDeviceCookieOptions(isProduction: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
} {
  return { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/", maxAge: ACCOUNT_DEVICE_COOKIE_MAX_AGE_S };
}

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{43}$/;

/** True for a cookie value this code minted (32 bytes in base64url, 43 characters). */
export function isAccountDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEVICE_ID_RE.test(value);
}

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 32 random bytes → 43 base64url characters, no padding (same as Buffer's "base64url"). */
export function accountDeviceIdFrom(random: Uint8Array): string {
  if (random.length !== 32) throw new Error("accountDeviceIdFrom: 32 random bytes expected");
  let out = "";
  let i = 0;
  for (; i + 3 <= random.length; i += 3) {
    const n = (random[i] << 16) | (random[i + 1] << 8) | random[i + 2];
    out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63] + B64URL[(n >> 6) & 63] + B64URL[n & 63];
  }
  // 32 = 30 + 2: two bytes left → three characters.
  const n = (random[i] << 16) | (random[i + 1] << 8);
  out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63] + B64URL[(n >> 6) & 63];
  return out;
}

/** A new device id from the platform's CSPRNG. */
export function newAccountDeviceId(): string {
  return accountDeviceIdFrom(crypto.getRandomValues(new Uint8Array(32)));
}

/** The stored form: hex SHA-256 of the cookie value (WebCrypto; equals node's createHash). */
export async function accountDeviceHash(id: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ── the class of a device ───────────────────────────────────────────────────

export type DeviceKind = "mobile" | "desktop";

const MOBILE_UA = /iPhone|iPod|iPad|Android|Mobi|Tablet|Kindle|Silk\/|Opera Mini|IEMobile|BlackBerry/i;

/**
 * mobile: `Sec-CH-UA-Mobile: ?1` (Chromium sends it by default), or a
 * user-agent naming a phone or tablet (a tablet is the owner's handheld
 * class). desktop: everything else. Two honest edges: iPadOS Safari sends a
 * Mac user-agent (→ desktop), and a phone set to «desktop site» before it
 * first registers registers as a computer.
 */
export function deviceKindFrom(userAgent: string | null | undefined, chUaMobile: string | null | undefined): DeviceKind {
  if (typeof chUaMobile === "string" && chUaMobile.trim() === "?1") return "mobile";
  const ua = typeof userAgent === "string" ? userAgent.slice(0, 512) : "";
  return MOBILE_UA.test(ua) ? "mobile" : "desktop";
}

/**
 * «كمبيوتر — Chrome / Windows», «جوال — Safari / iPhone»: what the admin and
 * the user see in the list of devices. Rough on purpose — it names the device
 * for a person, it identifies nothing. (Moved here from deviceLimit.ts so the
 * proxy can use it; deviceLimit.ts re-exports it.)
 */
export function deviceLabelFromUserAgent(ua: string | null | undefined): string {
  const s = typeof ua === "string" ? ua.slice(0, 512) : "";
  if (!s.trim()) return "جهاز غير معروف";

  let os = "";
  let kind: "phone" | "tablet" | "computer" = "computer";
  if (/iPhone|iPod/.test(s)) { os = "iPhone"; kind = "phone"; }
  else if (/iPad/.test(s)) { os = "iPad"; kind = "tablet"; }
  else if (/Android/.test(s)) { os = "Android"; kind = /Mobile/.test(s) ? "phone" : "tablet"; }
  else if (/Windows/.test(s)) os = "Windows";
  else if (/CrOS/.test(s)) os = "ChromeOS";
  else if (/Mac OS X|Macintosh/.test(s)) os = "macOS";
  else if (/Linux/.test(s)) os = "Linux";
  else if (/Mobi/.test(s)) kind = "phone";

  let browser = "";
  if (/Edg(e|A|iOS)?\//.test(s)) browser = "Edge";
  else if (/OPR\/|Opera/.test(s)) browser = "Opera";
  else if (/SamsungBrowser\//.test(s)) browser = "Samsung Internet";
  else if (/Firefox\/|FxiOS\//.test(s)) browser = "Firefox";
  else if (/Chrome\/|CriOS\//.test(s)) browser = "Chrome";
  else if (/Safari\//.test(s)) browser = "Safari";

  const kindAr = kind === "phone" ? "جوال" : kind === "tablet" ? "جهاز لوحي" : "كمبيوتر";
  const detail = [browser, os].filter(Boolean).join(" / ");
  return detail ? `${kindAr} — ${detail}` : kindAr;
}

/**
 * The label with the class the server decided. A Chromium phone that sent
 * `?1` with a desktop-looking user-agent is still named «جوال».
 */
export function accountDeviceLabel(userAgent: string | null | undefined, kind: DeviceKind): string {
  const label = deviceLabelFromUserAgent(userAgent);
  if (kind === "mobile" && label.startsWith("كمبيوتر")) return label.replace(/^كمبيوتر/, "جوال");
  return label;
}

// ── the refusal ─────────────────────────────────────────────────────────────

export const ACCOUNT_DEVICE_LIMIT_CODE = "account_device_limit";

/** Owner ٢٣٣, his exact sentence. */
export const ACCOUNT_DEVICE_LIMIT_AR =
  "تم الوصول إلى الحد الأقصى للأجهزة المسموحة لهذا الحساب (جوال واحد وحاسوب واحد). " +
  "لفتح جهاز جديد أو تبديله يُرجى التواصل مع الدعم / إدارة نظامي";

/** The answer to «remove a device» while the account limit is on (owner ٢٣٣: switching goes through the administration). */
export const ACCOUNT_DEVICE_SWITCH_AR =
  "تبديل الأجهزة أو إزالتها يتم عن طريق إدارة نظامي. تواصل معنا وسنعيد ضبط أجهزتك.";

/** The public page a refused device is sent to (not PROTECTED in src/proxy.ts: no loop). */
export const ACCOUNT_DEVICE_LIMIT_PATH = "/device-limit";

export function accountDeviceRefusalBody(): { error: string; code: typeof ACCOUNT_DEVICE_LIMIT_CODE } {
  return { error: ACCOUNT_DEVICE_LIMIT_AR, code: ACCOUNT_DEVICE_LIMIT_CODE };
}

// ── the database's answer ───────────────────────────────────────────────────

export type AccountGateStatus = "disabled" | "exempt" | "ok" | "pending" | "registered" | "refused";

const STATUSES: ReadonlySet<string> = new Set(["disabled", "exempt", "ok", "pending", "registered", "refused"]);

export interface AccountGateRow {
  status: AccountGateStatus;
  deviceId: string | null;
  kind: DeviceKind | null;
}

/** PostgREST's answer (an array of one row, or the row) → the row, or null when it is not one this code understands. */
export function parseAccountGateRow(json: unknown): AccountGateRow | null {
  const row = Array.isArray(json) ? json[0] : json;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.status !== "string" || !STATUSES.has(r.status)) return null;
  return {
    status: r.status as AccountGateStatus,
    deviceId: typeof r.device_id === "string" && r.device_id !== "" ? r.device_id : null,
    kind: r.device_kind === "mobile" || r.device_kind === "desktop" ? r.device_kind : null,
  };
}

export type AccountGateDecision =
  | { action: "allow"; remember: "switch_off" | "user" | "device" | null }
  | { action: "refuse" };

/**
 * ONLY an explicit `refused` refuses. No row (a timeout, a missing function,
 * an unparsable answer) allows — the caller raises the admin alert. `remember`
 * says what may be memoised; a refusal never is (an admin reset applies on the
 * next request).
 */
export function accountGateDecision(row: AccountGateRow | null): AccountGateDecision {
  if (!row) return { action: "allow", remember: null };
  switch (row.status) {
    case "refused":
      return { action: "refuse" };
    case "disabled":
      return { action: "allow", remember: "switch_off" };
    case "exempt":
      return { action: "allow", remember: "user" };
    default:
      return { action: "allow", remember: "device" };
  }
}

/** library_monitor_settings row → the account switch (null = unknown). */
export function accountSwitchFrom(json: unknown): boolean | null {
  const row = Array.isArray(json) ? json[0] : json;
  if (!row || typeof row !== "object") return null;
  const v = (row as Record<string, unknown>).account_device_limit_enabled;
  return typeof v === "boolean" ? v : null;
}

/** PostgREST / Postgres codes for "20261209_40 is not applied yet". */
const MISSING_CODES: ReadonlySet<string> = new Set(["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"]);

export function isMissingAccountDeviceSchema(code: unknown): boolean {
  return typeof code === "string" && MISSING_CODES.has(code);
}

/**
 * l20 (owner ٢٥٣ item 3): the switch row → the public switch and the test
 * accounts it is already on for (library_monitor_settings.
 * account_device_limit_test_users, 20261215_60). A row without the list (the
 * migration not run yet) lists nobody. enabled null = unknown.
 */
export function accountSwitchStateFrom(json: unknown): { enabled: boolean | null; testUsers: string[] } {
  const row = Array.isArray(json) ? json[0] : json;
  const raw = row && typeof row === "object" ? (row as Record<string, unknown>).account_device_limit_test_users : null;
  const testUsers = Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)).map((v) => v.toLowerCase()).slice(0, 50)
    : [];
  return { enabled: accountSwitchFrom(json), testUsers };
}

/** Is the limit on for this user: the public switch, or the user is one of the test accounts. */
export function accountLimitAppliesTo(state: { enabled: boolean; testUsers: readonly string[] }, userId: string | null | undefined): boolean {
  if (state.enabled) return true;
  return typeof userId === "string" && userId !== "" && state.testUsers.includes(userId.toLowerCase());
}

// ── l20 (owner ٢٥٣): self-service removal, idle release ─────────────────────

/** One self-service removal per this many days … */
export const DEVICE_SELF_SWAP_EVERY_DAYS = 30;
/** … and at most this many in this many days (20261215_60, account_device_swap_window). */
export const DEVICE_SELF_SWAP_MAX = 2;
export const DEVICE_SELF_SWAP_WINDOW_DAYS = 90;
/** A device unseen for this many days holds no slot (account_device_gate). */
export const DEVICE_IDLE_DAYS = 60;

const DAY_MS = 86_400_000;

/** True when a device's last use is older than the idle limit (60 days). An unreadable date is not idle. */
export function isIdleDevice(lastSeen: unknown, now: number): boolean {
  if (typeof lastSeen !== "string") return false;
  const at = Date.parse(lastSeen);
  return Number.isFinite(at) && now - at > DEVICE_IDLE_DAYS * DAY_MS;
}

/** The rule, as the settings show it. */
export const ACCOUNT_DEVICE_SELF_SWAP_RULE_AR =
  "يمكنك إزالة أحد جهازيك المسجّلين بنفسك مرة واحدة كل ٣٠ يوماً، وبحد أقصى مرتين خلال ٩٠ يوماً، ثم يُسجَّل الجهاز الجديد تلقائياً عند دخولك منه. " +
  "والجهاز الذي لم يُستخدم منذ ٦٠ يوماً يُحرَّر مكانه تلقائياً.";

/** The removal is asked from a device that is not one of the account's two. */
export const ACCOUNT_DEVICE_CALLER_UNREGISTERED_AR =
  "تتم إزالة الأجهزة من إعدادات حسابك على أحد جهازيك المسجّلين. إن لم يكن أيٌّ منهما معك فتواصل مع الدعم / إدارة نظامي لإعادة ضبط أجهزتك.";

/** The refused device's page (/device-limit) and the readers' card: the way out without the administration. */
export const ACCOUNT_DEVICE_SELF_SWAP_HINT_AR =
  "وإن كان معك أحد جهازيك المسجّلين فيمكنك أن تزيل الجهاز القديم بنفسك من «الإعدادات ← الأمان ← أجهزتي» (مرة واحدة كل ٣٠ يوماً، ومرتان كحد أقصى خلال ٩٠ يوماً)، ثم تدخل من هذا الجهاز.";

/** The confirmation before a counted removal. */
export const ACCOUNT_DEVICE_SELF_SWAP_CONFIRM_AR =
  "سيُزال هذا الجهاز من حسابك ويُحرَّر مكانه لجهاز جديد، وتُحسب هذه الإزالة من التبديل المتاح لك (مرة كل ٣٠ يوماً، ومرتان كحد أقصى خلال ٩٠ يوماً). هل تريد المتابعة؟";

/** Riyadh's calendar date in Arabic words («١٥ ديسمبر ٢٠٢٦»), or the ISO date when Intl cannot. */
export function deviceSwapDateAr(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  try {
    return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", {
      timeZone: "Asia/Riyadh", year: "numeric", month: "long", day: "numeric",
    }).format(new Date(at));
  } catch {
    return new Date(at).toISOString().slice(0, 10);
  }
}

/** The allowance is used: when the next removal is allowed, and the support path before that. */
export function deviceSwapWindowAr(nextAllowedAt: string | null | undefined): string {
  const date = typeof nextAllowedAt === "string" ? deviceSwapDateAr(nextAllowedAt) : "";
  const when = date ? ` يمكنك إزالة جهاز آخر بنفسك ابتداءً من ${date}.` : "";
  return `استخدمت التبديل الذاتي المتاح لك (مرة كل ٣٠ يوماً، ومرتان كحد أقصى خلال ٩٠ يوماً).${when} ولإعادة ضبط أجهزتك قبل ذلك تواصل مع الدعم / إدارة نظامي.`;
}

export type SelfRemoveStatus =
  | "disabled"
  | "exempt"
  | "not_found"
  | "caller_unregistered"
  | "released_idle"
  | "window"
  | "removed";

const SELF_REMOVE_STATUSES: ReadonlySet<string> = new Set([
  "disabled", "exempt", "not_found", "caller_unregistered", "released_idle", "window", "removed",
]);

export interface SelfRemoveRow {
  status: SelfRemoveStatus;
  nextAllowedAt: string | null;
  used30: number;
  used90: number;
}

/** public.account_device_self_remove / account_device_swap_window → the row (null when not one this code understands). */
export function parseSelfRemoveRow(json: unknown): SelfRemoveRow | null {
  const row = Array.isArray(json) ? json[0] : json;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.status !== "string" || !SELF_REMOVE_STATUSES.has(r.status)) return null;
  return {
    status: r.status as SelfRemoveStatus,
    nextAllowedAt: typeof r.next_allowed_at === "string" && r.next_allowed_at !== "" ? r.next_allowed_at : null,
    used30: typeof r.used_30 === "number" ? r.used_30 : 0,
    used90: typeof r.used_90 === "number" ? r.used_90 : 0,
  };
}

/** What the settings screen shows of the allowance (GET /api/v1/library/devices, `selfSwap`). */
export interface SelfSwapState {
  allowed: boolean;
  nextAllowedAt: string | null;
  used30: number;
  used90: number;
}

/** account_device_swap_window's row → the allowance (null when unreadable). */
export function selfSwapStateFrom(json: unknown): SelfSwapState | null {
  const row = Array.isArray(json) ? json[0] : json;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.used_30 !== "number" || typeof r.used_90 !== "number") return null;
  const next = typeof r.next_allowed_at === "string" && r.next_allowed_at !== "" ? r.next_allowed_at : null;
  return {
    allowed: next === null && r.used_30 < 1 && r.used_90 < DEVICE_SELF_SWAP_MAX,
    nextAllowedAt: next,
    used30: r.used_30,
    used90: r.used_90,
  };
}

/**
 * The removal route's answer for a self-remove row, or "fallback" — the
 * limit is off for this user (or he is exempt): the old free removal of owner
 * ٤٢٧ applies.
 */
export function selfRemoveAnswer(row: SelfRemoveRow):
  | "fallback"
  | { status: number; body: Record<string, unknown> } {
  switch (row.status) {
    case "disabled":
    case "exempt":
      return "fallback";
    case "removed":
    case "released_idle":
      return {
        status: 200,
        body: { revoked: 1, counted: row.status === "removed", nextAllowedAt: row.nextAllowedAt },
      };
    case "window":
      return {
        status: 429,
        body: { error: deviceSwapWindowAr(row.nextAllowedAt), code: "device_swap_window", nextAllowedAt: row.nextAllowedAt },
      };
    case "caller_unregistered":
      return { status: 403, body: { error: ACCOUNT_DEVICE_CALLER_UNREGISTERED_AR, code: "device_swap_from_own_device" } };
    case "not_found":
    default:
      return { status: 404, body: { error: "الجهاز غير موجود." } };
  }
}

/** The admin's patch of the account switch: { enabled: boolean } only (the limit is fixed at 1 + 1). */
export function parseAccountSwitchPatch(body: unknown): { ok: true; enabled: boolean } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  if (typeof b.enabled !== "boolean") return { ok: false, error: "قيمة التفعيل غير صالحة" };
  return { ok: true, enabled: b.enabled };
}
