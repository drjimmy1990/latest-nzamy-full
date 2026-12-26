/** The old drafter through the real start and callback of a run (runCore), on runs kept in memory: what is sent to its workflow, stored and refused. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callbackWith, startRunWith } from "./runCore.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { ARTICLES, fakeLibrary, LAWS } from "./citationGate.test-helper.ts";
import type { Retrieved } from "./retrieval.ts";

export type Row = Record<string, unknown> & { id: string; status: string; error_code?: string; usage?: Record<string, unknown> | null };
export type Json = Record<string, unknown>;
const FACTS = "عمل سالم لدى الشركة خمس سنوات ثم أُنهي عقده بلا سبب ولم تُصرف مكافأته.";
export const FRAME = { kind: "claim", client_role: "plaintiff", branch: "عمالي", facts: FACTS };
export const FOUND: Retrieved = {
  sources: [],
  map: Object.fromEntries([77, 80].map((n, i) => [`S${i + 1}`, { kind: "article", id: `labor__art-${n}`, title: `نظام العمل — المادة ${n}`, url: `/laws/labor#${n}` }])),
};
export const cite = (article: unknown, law = "نظام العمل") => ({ law, article, as_written: `المادة ${article}` });
export const analysis = (basis: string, cited: unknown[] = []): Json => ({
  facts_summary: "عمل المدعي خمس سنوات ثم فُصل.", issues: [{ title: "مشروعية الفصل", detail: "دون إنذار" }],
  defenses: [{ title: "الفصل دون سبب مشروع", basis, issue: 1 }], requests: ["مكافأة نهاية الخدمة"], missing: [], cited,
});
export const memo = (body: string, cited: unknown[] = []): Json => ({
  title: "لائحة دعوى عمالية", sections: [{ heading: "الوقائع", body: "عمل المدعي لدى الشركة." }, { heading: "الأسانيد", body }],
  requests: ["إلزام المدعى عليها بمكافأة نهاية الخدمة"], cited,
});
export const GOOD = "تنص المادة 77 من نظام العمل على التعويض [S1].";
export const DRAFT = { phase: "draft", ...FRAME, issues: [{ title: "مشروعية الفصل", detail: "" }], defenses: [{ title: "الفصل دون سبب", basis: "" }], requests: ["مكافأة نهاية الخدمة"] };

export function platform(texts: Array<{ kind: string; id: string; title: string }> = Object.values(FOUND.map)) {
  const runs: Row[] = [], sent: Array<{ path: string; body: Json }> = [];
  let conversation: string | undefined, library = texts;
  const { client } = fakeDb((q: FakeQuery) => {
    const eq = Object.fromEntries(q.filters.filter(([k]) => k === "eq").map(([, c, v]) => [c, v]));
    const p = q.payload as Json;
    if (q.table === "ai_start_run" || q.table === "ai_start_section_edit") {
      const row: Row = { id: randomUUID(), status: "running", class: "job", user_id: p.p_user, tool: p.p_tool ?? "legal-drafter", conversation_id: p.p_conversation, input: p.p_input, file_ids: p.p_file_ids ?? [], deadline_at: p.p_deadline, source_ids: {}, output: null };
      runs.push(row);
      return { data: [{ run_id: row.id, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.table === "ai_fail_run") {
      Object.assign(runs.find((r) => r.id === p.p_run_id || r.id === p.p_run) ?? {}, { status: "failed", error_code: p.p_code, error_message: p.p_message });
      return { data: true };
    }
    if (q.table === "platform_staff") return { data: { staff_role: "super_admin" } };
    if (q.table !== "ai_runs") return { data: null };
    const match = runs.filter((r) => Object.entries(eq).every(([c, v]) => r[c] === v)
      && q.filters.every(([k, c, v]) => k !== "in" || (v as unknown[]).includes(r[c]))
      && q.filters.every(([k, c]) => k !== "is" || (c === "usage->>corrected" && !r.usage?.corrected)));
    if (q.op === "update") {
      match.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(q.payload))));
      return { data: match.map((r) => ({ id: r.id })) };
    }
    return { data: eq.id ? (match[0] ?? null) : match };
  });
  const admin = Object.assign(client, { schema: fakeLibrary(LAWS, ARTICLES).schema, storage: { from: () => ({ download: async () => ({ data: null, error: {} }) }) } }) as never;
  const deps = {
    callbackUrl: "https://nezamy.test/api/v1/ai/callback",
    libraryAccess: async () => null,
    n8n: async (call: { path: string; body: Json }) => {
      if (call.path === "nzamy-ai/lib-queries") return { kind: "result", result: { run_id: call.body.run_id, status: "succeeded", output: { queries: ["إنهاء العقد"] } } };
      sent.push(call);
      return { kind: "accepted" };
    },
    retrieve: async () => ({
      sources: library.map((t, i) => ({ sid: `S${i + 1}`, kind: t.kind, title: t.title, text: `متن ${t.id}` })),
      map: Object.fromEntries(library.map((t, i) => [`S${i + 1}`, { url: "/laws/x", ...t }])),
    }),
    resolveFiles: async () => ({ ok: true, files: [{ id: "file-1", name: "العقد.pdf", mime: "application/pdf", bytes: 1, pages: 1, url: "https://x", url_expires_at: "" }], pages: 1 }),
  } as never;
  async function start(input: Json, more: Json = {}) {
    const r = await startRunWith(admin, deps, { userId: "u", userType: "admin", practiceKind: null, displayName: null } as never, {
      tool: "legal-drafter", input, idempotencyKey: randomUUID(), ...(conversation ? { conversationId: conversation } : {}), ...more,
    });
    assert.equal(r.status, 202, JSON.stringify(r.body));
    conversation = r.body.conversationId as string;
    return sent.at(-1)!.body;
  }
  /** The callback as its route calls it. `mins`: how long before the run's deadline. */
  async function answer(output: Json, over: { n8n?: string; mins?: number; citations?: string[]; plain?: true } = {}) {
    const run = runs.at(-1)!;
    const citations = over.citations ?? [...new Set(JSON.stringify(output).match(/S\d+(?=\])/g) ?? [])];
    await callbackWith(admin, { run_id: run.id, status: "succeeded", output, citations, usage: { model: "m", input_tokens: 100, output_tokens: 50, cache_read_tokens: 0 } }, over.plain ? {} : {
      correct: { callbackUrl: "https://nezamy.test/api/v1/ai/callback", now: () => new Date(Date.parse(String(run.deadline_at)) - (over.mins ?? 12) * 60_000), n8n: async (call: { path: string; body: unknown }) => {
        if (over.n8n) return { kind: "failed", code: "n8n_unreachable", detail: over.n8n };
        sent.push(call as never);
        return { kind: "accepted" };
      } },
    } as never);
    return run;
  }
  /** What the library finds from now on. */
  const finds = (next: typeof texts) => { library = next; };
  return { runs, sent, start, answer, finds };
}
