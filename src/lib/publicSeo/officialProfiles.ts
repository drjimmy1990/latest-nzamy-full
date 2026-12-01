/**
 * officialProfiles.ts — the platform's official accounts as ONE admin setting
 * (owner decision ٢٥٨, batch seo3).
 *
 * The owner: the accounts use the one handle NEZAMY.SA and are being set up
 * now; an account link is added to the Organization `sameAs` only once it
 * works, or through a field the admin switches on in the settings. So the
 * list is an admin setting, and an entry is published ONLY while the admin
 * has switched it on:
 *
 *   official_profiles   {"linkedin": {"url": "...", "active": true}, ...}
 *
 * written through PATCH /api/v1/admin/settings (validated by
 * officialProfilesSettingIssue + audited there). No row, or no active entry,
 * publishes nothing. Each address must be an https link on that platform's
 * own host (an exact host match), with no query, fragment, port or user part.
 * The Wikidata entry takes the item address (/wiki/Q…) once the owner has
 * created the item, so it reaches `sameAs` with no code change. l21 (owner
 * P-08): the bare item id («Q123…») is accepted too and published as
 * https://www.wikidata.org/wiki/Q123….
 *
 * Published in: the home page's Organization JSON-LD (same @id as the
 * site-wide node) and the «تابعنا على» icons of /contact — the active
 * entries only, through GET /api/v1/public/official-profiles.
 *
 * Pure: no imports, so `node --test` loads it and client code may import it.
 */

export const OFFICIAL_PROFILES_KEY = "official_profiles";

export type OfficialProfilePlatform =
  | "linkedin"
  | "youtube"
  | "x"
  | "instagram"
  | "tiktok"
  | "snapchat"
  | "wikidata";

export interface OfficialProfilePlatformInfo {
  id: OfficialProfilePlatform;
  labelAr: string;
  labelEn: string;
  /** What the admin pastes (shown under the field; no scheme on purpose). */
  hintAr: string;
  /** A follow link with an icon on /contact (Wikidata is a reference, not an account). */
  social: boolean;
  /** Exact hosts accepted (lower case). */
  hosts: readonly string[];
  /** The address path the platform uses for an account page. */
  path: RegExp;
}

// X reserves these first path segments for its own pages, never an account.
const X_RESERVED = /^\/(?:intent|share|home|i|search|explore|settings|login|signup|hashtag|messages|notifications)\/?$/i;

/** In this order on the admin card, in `sameAs` and on /contact. */
export const OFFICIAL_PROFILE_PLATFORMS: readonly OfficialProfilePlatformInfo[] = Object.freeze([
  {
    id: "linkedin",
    labelAr: "لينكدإن",
    labelEn: "LinkedIn",
    hintAr: "رابط صفحة الشركة، مثل: linkedin.com/company/…",
    social: true,
    hosts: ["linkedin.com", "www.linkedin.com"],
    path: /^\/(?:company|showcase)\/[A-Za-z0-9._%-]{1,100}\/?$/,
  },
  {
    id: "youtube",
    labelAr: "يوتيوب",
    labelEn: "YouTube",
    hintAr: "رابط القناة، مثل: youtube.com/@…",
    social: true,
    hosts: ["youtube.com", "www.youtube.com"],
    path: /^\/(?:@[A-Za-z0-9._-]{1,100}|channel\/[A-Za-z0-9_-]{1,64}|c\/[A-Za-z0-9._%-]{1,100})\/?$/,
  },
  {
    id: "x",
    labelAr: "إكس",
    labelEn: "X",
    hintAr: "رابط الحساب، مثل: x.com/… (أحرف إنجليزية وأرقام وشرطة سفلية فقط)",
    social: true,
    hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
    path: /^\/[A-Za-z0-9_]{1,15}\/?$/,
  },
  {
    id: "instagram",
    labelAr: "إنستغرام",
    labelEn: "Instagram",
    hintAr: "رابط الحساب، مثل: instagram.com/…",
    social: true,
    hosts: ["instagram.com", "www.instagram.com"],
    path: /^\/[A-Za-z0-9._]{1,30}\/?$/,
  },
  {
    id: "tiktok",
    labelAr: "تيك توك",
    labelEn: "TikTok",
    hintAr: "رابط الحساب، مثل: tiktok.com/@…",
    social: true,
    hosts: ["tiktok.com", "www.tiktok.com"],
    path: /^\/@[A-Za-z0-9._]{1,24}\/?$/,
  },
  {
    id: "snapchat",
    labelAr: "سناب شات",
    labelEn: "Snapchat",
    hintAr: "رابط الحساب، مثل: snapchat.com/add/… أو snapchat.com/@…",
    social: true,
    hosts: ["snapchat.com", "www.snapchat.com"],
    path: /^\/(?:add\/|@)[A-Za-z0-9._-]{1,30}\/?$/,
  },
  {
    id: "wikidata",
    labelAr: "ويكي بيانات",
    labelEn: "Wikidata",
    hintAr: "رابط عنصر المنصة بعد إنشائه، مثل: www.wikidata.org/wiki/Q…، أو معرّفه وحده مثل Q…",
    social: false,
    hosts: ["www.wikidata.org"],
    path: /^\/wiki\/Q[1-9][0-9]{0,11}$/,
  },
]);

const BY_ID = new Map<string, OfficialProfilePlatformInfo>(OFFICIAL_PROFILE_PLATFORMS.map((p) => [p.id, p]));

const MAX_URL = 200;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f\s]/;

export interface OfficialProfile {
  platform: OfficialProfilePlatform;
  url: string;
}

/** l21 (owner P-08): a bare Wikidata item id, «Q» and 1–12 digits, no leading zero. */
const WIKIDATA_QID = /^Q[1-9][0-9]{0,11}$/;

/** The address as published: origin + path, no trailing slash. null when it is not this platform's account page. */
export function normalizeProfileUrl(platform: string, raw: unknown): string | null {
  const info = BY_ID.get(platform);
  if (!info || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const value = info.id === "wikidata" && WIKIDATA_QID.test(trimmed) ? `https://www.wikidata.org/wiki/${trimmed}` : trimmed;
  if (!value || value.length > MAX_URL || CONTROL.test(value)) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash) return null;
  if (value.includes("?") || value.includes("#")) return null;
  if (!info.hosts.includes(u.hostname.toLowerCase())) return null;
  if (!info.path.test(u.pathname)) return null;
  if (info.id === "x" && X_RESERVED.test(u.pathname)) return null;
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : u.pathname;
  return `https://${u.hostname.toLowerCase()}${path}`;
}

/** One entry's problem in Arabic, or null. An empty address is allowed only while the entry is off. */
export function officialProfileIssue(platform: string, url: unknown, active: unknown): string | null {
  const info = BY_ID.get(platform);
  if (!info) return `منصة غير معروفة: ${platform}`;
  if (typeof active !== "boolean") return `حقل التفعيل في ${info.labelAr} يجب أن يكون نعم أو لا`;
  if (typeof url !== "string") return `رابط ${info.labelAr} يجب أن يكون نصاً (اتركه فارغاً إن لم يجهز الحساب)`;
  if (!url.trim()) return active ? `لا يُفعَّل ${info.labelAr} قبل كتابة رابطه` : null;
  if (normalizeProfileUrl(platform, url) === null) {
    return `رابط ${info.labelAr} غير صالح — ${info.hintAr}، ويبدأ بـ https وبلا علامات استفهام أو إضافات`;
  }
  return null;
}

/** The admin PATCH validator for official_profiles. Returns an Arabic error or null. */
export function officialProfilesSettingIssue(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return 'قيمة official_profiles يجب أن تكون كائناً بالشكل: {"linkedin": {"url": "…", "active": false}, …}';
  }
  for (const [platform, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!BY_ID.has(platform)) return `منصة غير معروفة: ${platform}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return `قيمة ${platform} يجب أن تكون كائناً فيه url و active`;
    }
    const { url, active, ...rest } = entry as Record<string, unknown>;
    if (Object.keys(rest).length) return `حقول غير معروفة في ${platform}: ${Object.keys(rest).join(", ")}`;
    const issue = officialProfileIssue(platform, url, active);
    if (issue) return issue;
  }
  return null;
}

/** The ACTIVE, valid entries of a stored value, in platform order. Anything malformed is left out. */
export function activeOfficialProfiles(value: unknown): OfficialProfile[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  const stored = value as Record<string, unknown>;
  const out: OfficialProfile[] = [];
  const seen = new Set<string>();
  for (const info of OFFICIAL_PROFILE_PLATFORMS) {
    const entry = stored[info.id];
    if (typeof entry !== "object" || entry === null) continue;
    const { url, active } = entry as { url?: unknown; active?: unknown };
    if (active !== true) continue;
    const normalized = normalizeProfileUrl(info.id, url);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push({ platform: info.id, url: normalized });
  }
  return out;
}

/** platform_settings rows ({key, value}[]) → the active entries. */
export function officialProfilesFromRows(rows: unknown): OfficialProfile[] {
  if (!Array.isArray(rows)) return [];
  const row = rows.find(
    (r) => r && typeof r === "object" && (r as { key?: unknown }).key === OFFICIAL_PROFILES_KEY,
  ) as { value?: unknown } | undefined;
  return activeOfficialProfiles(row?.value);
}

/** The Organization `sameAs`: every active entry (accounts and the Wikidata item). */
export function sameAsUrls(profiles: readonly OfficialProfile[]): string[] {
  return profiles.map((p) => p.url);
}

/** The /contact follow icons: active accounts only (no Wikidata), with their labels. */
export function socialProfileLinks(
  profiles: readonly OfficialProfile[],
): Array<OfficialProfile & { labelAr: string; labelEn: string }> {
  const out: Array<OfficialProfile & { labelAr: string; labelEn: string }> = [];
  for (const p of profiles) {
    const info = BY_ID.get(p.platform);
    if (!info || !info.social) continue;
    // Re-checked: the list may come from the network.
    const url = normalizeProfileUrl(p.platform, p.url);
    if (!url) continue;
    out.push({ platform: info.id, url, labelAr: info.labelAr, labelEn: info.labelEn });
  }
  return out;
}
