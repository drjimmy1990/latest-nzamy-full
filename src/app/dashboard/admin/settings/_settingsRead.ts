/**
 * Reading the stored platform settings before a settings card may save
 * (profile audit 2026-12-10, F-14).
 *
 * Each settings card starts from its defaults, reads GET /api/v1/admin/settings
 * and fills in what is stored. A card may save only after that read answered:
 * a refused or failed read (any non-2xx, a dropped connection, a body with no
 * `data` object) leaves the card in "failed", says so, and keeps Save disabled
 * — the defaults on screen are not the stored values, and saving them would
 * replace what is stored.
 *
 * Pure, no imports: `node --test` loads it.
 */

export type SettingsLoad = "loading" | "ready" | "failed";

export type AdminSettingsRead = { ok: true; data: Record<string, unknown> } | { ok: false };

/** A read is good only when the server said 2xx AND sent a `data` object. */
export function adminSettingsFrom(resOk: boolean, body: unknown): AdminSettingsRead {
  if (!resOk || !body || typeof body !== "object") return { ok: false };
  const data = (body as { data?: unknown }).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false };
  return { ok: true, data: data as Record<string, unknown> };
}

type Fetcher = (input: string, init?: { cache?: "no-store" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** GET /api/v1/admin/settings, never throwing: every failure is `{ ok: false }`. */
export async function readAdminSettings(fetcher: Fetcher = fetch as unknown as Fetcher): Promise<AdminSettingsRead> {
  try {
    const res = await fetcher("/api/v1/admin/settings", { cache: "no-store" });
    const body = await res.json().catch(() => null);
    return adminSettingsFrom(res.ok, body);
  } catch {
    return { ok: false };
  }
}

/** Save is offered only once the stored values were read. */
export function canSaveSettings(load: SettingsLoad): boolean {
  return load === "ready";
}

export const SETTINGS_LOAD_FAILED_AR = "تعذّر تحميل القيم المحفوظة، فلا يمكن الحفظ حتى تُقرأ: القيم الظاهرة افتراضية وقد تختلف عن المحفوظ.";
