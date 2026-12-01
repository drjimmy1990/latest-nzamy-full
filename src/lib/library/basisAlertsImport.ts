/**
 * basisAlertsImport.ts — the pure half of scripts/library-basis-alerts.mjs
 * (batch l21, library delivery 30-Nov-2026 §2.2: graph/alerts_accepted_*.json,
 * 561 «تغيّر السند النظامي بعد صدور الحكم» alerts on 248 principles).
 *
 * Reads his alerts file (a JSON array, {alerts: [...]}, or JSONL), keeps the
 * ACCEPTED `basis_changed_alert` rows whose reader text is his exact wording,
 * and turns each into one library_graph.basis_alerts row (20261220_71). His
 * dates (effect date, ruling date) are deliberately NOT carried: the reader
 * must never show the instrument's date as an effective date. Nothing here
 * touches a database or the network: `node --test` loads it directly.
 */

/** The only wording the reader shows (owner delivery 30-Nov §2.2). */
export const BASIS_ALERT_TEXT = "تغيّر السند النظامي بعد صدور الحكم";

/** Words the alert must never say (owner: «لا يكتب باطل ولا ملغى»). */
export const BASIS_ALERT_FORBIDDEN_WORDS = ["باطل", "ملغى", "ملغي"] as const;

export interface BasisAlertRow {
  edge_id: string;
  from_doc: string;
  from_principle: string | null;
  to_doc: string | null;
  to_article: string | null;
  changing_instrument: string;
  effect_code: string | null;
  confidence: string | null;
}

export type BasisAlertReject =
  | "not_an_alert"
  | "not_accepted"
  | "reader_text_differs"
  | "bad_edge_id"
  | "missing_from_doc"
  | "missing_instrument"
  | "value_too_long"
  | "duplicate_edge_id";

export interface BasisAlertImport {
  rows: BasisAlertRow[];
  rejected: Array<{ edge_id: string; reason: BasisAlertReject }>;
  report: {
    alerts: number;
    rows: number;
    principles: number;
    instruments: number;
    byEffect: Record<string, number>;
    rejects: Record<string, number>;
    refusals: string[];
  };
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const clean = (v: unknown): string => str(v).replace(/\s+/g, " ").trim();
const latin = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));

/** His file: a JSON array, an object with `alerts` / `edges`, or JSONL. Throws on anything else. */
export function readBasisAlerts(text: string): Array<Record<string, unknown>> {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const trimmed = t.trimStart();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const json = JSON.parse(t) as unknown;
      if (Array.isArray(json)) return json as Array<Record<string, unknown>>;
      if (json && typeof json === "object") {
        const o = json as Record<string, unknown>;
        if (Array.isArray(o.alerts)) return o.alerts as Array<Record<string, unknown>>;
        if (Array.isArray(o.edges)) return o.edges as Array<Record<string, unknown>>;
      }
    } catch {
      // not one JSON document: JSONL below
    }
  }
  const out: Array<Record<string, unknown>> = [];
  for (const line of t.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as unknown;
      if (o && typeof o === "object" && !Array.isArray(o)) out.push(o as Record<string, unknown>);
    } catch {
      // an unreadable line is skipped; the count of alerts tells
    }
  }
  if (out.length === 0) throw new Error("no alert found (expected his JSON array, {alerts: [...]}, or JSONL)");
  return out;
}

export function buildBasisAlertRows(alerts: Array<Record<string, unknown>>): BasisAlertImport {
  const rows: BasisAlertRow[] = [];
  const rejected: BasisAlertImport["rejected"] = [];
  const rejects: Record<string, number> = {};
  const byEffect: Record<string, number> = {};
  const seen = new Map<string, string>();
  const reject = (edge_id: string, reason: BasisAlertReject) => {
    rejects[reason] = (rejects[reason] ?? 0) + 1;
    rejected.push({ edge_id, reason });
  };
  for (const a of alerts) {
    const edgeId = clean(a.edge_id).toLowerCase();
    if (clean(a.type) !== "basis_changed_alert") { reject(edgeId, "not_an_alert"); continue; }
    if (clean(a.status) !== "accepted") { reject(edgeId, "not_accepted"); continue; }
    if (clean(a.reader_text) !== BASIS_ALERT_TEXT) { reject(edgeId, "reader_text_differs"); continue; }
    if (!/^[0-9a-f]{16}$/.test(edgeId)) { reject(edgeId, "bad_edge_id"); continue; }
    const from = (a.from && typeof a.from === "object" ? a.from : {}) as Record<string, unknown>;
    const to = (a.to && typeof a.to === "object" ? a.to : {}) as Record<string, unknown>;
    const effect = (a.effect && typeof a.effect === "object" ? a.effect : {}) as Record<string, unknown>;
    const fromDoc = clean(from.doc);
    if (!fromDoc) { reject(edgeId, "missing_from_doc"); continue; }
    const instrument = clean(a.changing_instrument);
    if (!instrument) { reject(edgeId, "missing_instrument"); continue; }
    const code = clean(effect.code);
    const row: BasisAlertRow = {
      edge_id: edgeId,
      from_doc: fromDoc,
      from_principle: latin(clean(from.principle)) || null,
      to_doc: clean(to.doc) || null,
      to_article: latin(clean(to.article)) || null,
      changing_instrument: instrument,
      effect_code: /^[a-z_]{3,60}$/.test(code) ? code : null,
      confidence: clean(a.confidence).slice(0, 30) || null,
    };
    if (row.from_doc.length > 200 || row.changing_instrument.length > 200 || (row.to_doc?.length ?? 0) > 200
        || (row.from_principle?.length ?? 0) > 50 || (row.to_article?.length ?? 0) > 50) {
      reject(edgeId, "value_too_long");
      continue;
    }
    const key = JSON.stringify(row);
    const prior = seen.get(edgeId);
    if (prior !== undefined) {
      if (prior !== key) reject(edgeId, "duplicate_edge_id");
      continue;
    }
    seen.set(edgeId, key);
    byEffect[row.effect_code ?? "(none)"] = (byEffect[row.effect_code ?? "(none)"] ?? 0) + 1;
    rows.push(row);
  }
  const refusals: string[] = [];
  if (rejects.duplicate_edge_id) refusals.push(`${rejects.duplicate_edge_id} edge_id(s) name two different alerts`);
  if (rows.length === 0) refusals.push("no alert to load");
  return {
    rows,
    rejected,
    report: {
      alerts: alerts.length,
      rows: rows.length,
      principles: new Set(rows.map((r) => `${r.from_doc}#${r.from_principle ?? ""}`)).size,
      instruments: new Set(rows.map((r) => r.changing_instrument)).size,
      byEffect,
      rejects,
      refusals,
    },
  };
}

export function formatBasisAlertReport(r: BasisAlertImport["report"], sha256: string): string {
  return [
    `alerts in the file: ${r.alerts} (sha256 ${sha256})`,
    `rows to load into library_graph.basis_alerts: ${r.rows} — on ${r.principles} principle(s), ${r.instruments} changing instrument(s)`,
    `by effect: ${JSON.stringify(r.byEffect)}`,
    `rejected (not loaded): ${JSON.stringify(r.rejects)}`,
    "no date is loaded: the reader never shows the instrument's date as an effective date",
    r.refusals.length ? `--apply would REFUSE this file:\n  - ${r.refusals.join("\n  - ")}` : "--apply would load this file.",
  ].join("\n");
}

// ── the reader side (precedent route + principle block) ──────────────────────

export interface BasisAlertLink {
  /** The changing instrument's title, as the library holds it. */
  instrumentTitle: string;
  /** Its page on the site. */
  href: string;
}

/** One RPC row → the link the reader shows, or null when it cannot be linked safely. */
export function basisAlertLink(row: { instrument_kind?: unknown; instrument_key?: unknown; instrument_title?: unknown }): BasisAlertLink | null {
  const kind = str(row.instrument_kind);
  const key = str(row.instrument_key).trim();
  const title = clean(row.instrument_title);
  if (!key || !title) return null;
  if (kind === "law" && /^[a-z0-9][a-z0-9-]{0,199}$/i.test(key)) return { instrumentTitle: title, href: `/laws/${encodeURIComponent(key)}` };
  if (kind === "decree" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
    return { instrumentTitle: title, href: `/laws/orders/${key.toLowerCase()}` };
  }
  return null;
}

/** RPC rows → principle id → its links (one per instrument, title order). */
export function groupBasisAlerts(rows: ReadonlyArray<Record<string, unknown>>): Map<string, BasisAlertLink[]> {
  const out = new Map<string, BasisAlertLink[]>();
  for (const row of rows) {
    const id = str(row.principle_id);
    const link = basisAlertLink(row);
    if (!id || !link) continue;
    const list = out.get(id) ?? [];
    if (!list.some((l) => l.href === link.href)) list.push(link);
    out.set(id, list);
  }
  return out;
}

/** The API's `basisAlerts` field → links, defensively (the client side). */
export function readBasisAlertLinks(raw: unknown): BasisAlertLink[] {
  if (!Array.isArray(raw)) return [];
  const out: BasisAlertLink[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const t = clean((x as Record<string, unknown>).instrumentTitle);
    const h = str((x as Record<string, unknown>).href);
    if (t && /^\/laws\/[^/?#\s]+(?:\/[^/?#\s]+)?$/.test(h)) out.push({ instrumentTitle: t, href: h });
  }
  return out;
}
