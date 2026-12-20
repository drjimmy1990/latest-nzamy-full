/** A library (laws + articles) and one stored run for the document tools' callback (release 29, track C). */
import { fakeDb } from "../payments/fakeDb.test-helper.ts";

export interface FakeLaw { slug: string; title: string; status?: string }
export interface FakeArticle { law_slug: string; number: number; status?: string }
/** An item of a regulation the library keeps inside its law's articles (library.article_regulations). */
export interface FakeRegulationItem { ref: string; law_slug: string; reg_num: number }

const likeToRegex = (p: string) =>
  new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, "u");

/** `fail(n)`: does the n-th library read (from 1) answer with a database error? */
export function fakeLibrary(laws: FakeLaw[], articles: FakeArticle[], fail: (read: number) => boolean = () => false, regulations: FakeRegulationItem[] = []) {
  const log = { reads: 0 };
  const answer = <T>(rows: T[]) => {
    log.reads += 1;
    return fail(log.reads) ? { data: null, error: { code: "57014", message: "timeout" } } : { data: rows, error: null };
  };
  const items = () => {
    let rows: Array<Record<string, unknown>> = regulations.map((r) => ({
      ...r, reg_num: String(r.reg_num), id: `${r.law_slug}-${r.reg_num}`, article_id: `${r.law_slug}__art-1`, status: "active", is_secondary_display: false,
    }));
    const c: Record<string, unknown> = { select: () => c, limit: () => c };
    c.eq = (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), c);
    c.in = (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), c);
    c.ilike = (k: string, v: string) => ((rows = rows.filter((r) => likeToRegex(v).test(String(r[k])))), c);
    c.then = (ok: (x: unknown) => unknown) => Promise.resolve(answer(rows)).then(ok);
    return c;
  };
  const schema = () => ({
    from: (table: string) =>
      table === "article_regulations"
        ? items()
        : table === "laws"
        ? {
            select: () => ({
              ilike: (_c: string, pattern: string) => ({
                limit: async () => answer(laws.filter((l) => likeToRegex(pattern).test(l.title)).map((l) => ({ status: "active", ...l }))),
              }),
            }),
          }
        : {
            select: () => ({
              in: (_c: string, slugs: string[]) => ({
                in: async (_c2: string, numbers: string[]) =>
                  answer(
                    articles
                      .filter((a) => slugs.includes(a.law_slug) && numbers.includes(String(a.number)))
                      .map((a) => ({ status: "active", ...a, id: `${a.law_slug}__art-${a.number}`, number: String(a.number) })),
                  ),
              }),
            }),
          },
  });
  return { schema, log };
}

export const LAWS: FakeLaw[] = [
  { slug: "labor", title: "نظام العمل" },
  { slug: "civil", title: "نظام المعاملات المدنية لعام 1444هـ" },
  { slug: "companies", title: "نظام الشركات" },
  { slug: "execution", title: "نظام التنفيذ" },
  { slug: "evidence", title: "نظام الإثبات" },
];
export const ARTICLES: FakeArticle[] = [
  ...[5, 8, 12, 74, 77, 80, 81].map((number) => ({ law_slug: "labor", number })),
  { law_slug: "labor", number: 39, status: "repealed" },
  { law_slug: "civil", number: 94 },
  { law_slug: "companies", number: 5 },
  { law_slug: "execution", number: 5 },
  { law_slug: "evidence", number: 3 },
];

export const RUN = "11111111-2222-4333-8444-555555555555";

/** The admin client callbackWith sees: one running job, the library, what was stored and what was refunded. */
export function fakeRun(
  tool: string,
  input: Record<string, unknown>,
  opts: { laws?: FakeLaw[]; articles?: FakeArticle[]; regulations?: FakeRegulationItem[]; fail?: (read: number) => boolean; files?: Record<string, { name: string; mime: string; body: string }> } = {},
) {
  const saved: Array<Record<string, unknown>> = [];
  const failed: Array<Record<string, unknown>> = [];
  const files = opts.files ?? {};
  const { client } = fakeDb((q) => {
    if (q.table === "ai_runs" && q.op === "select") {
      return { data: { id: RUN, user_id: "u", tool, class: "job", status: "running", input, source_ids: { S1: { kind: "law", id: "labor__art-80", title: "نظام العمل — المادة 80" } }, file_ids: Object.keys(files) } };
    }
    if (q.table === "ai_runs" && q.op === "update") {
      saved.push(q.payload as Record<string, unknown>);
      return { data: [{ id: RUN }] };
    }
    if (q.table === "ai_fail_run") failed.push(q.payload as Record<string, unknown>);
    if (q.table === "attachments") {
      const id = JSON.stringify(q).match(/file-\d/)?.[0] ?? "";
      const f = files[id];
      return { data: f ? { file_name: f.name, storage_path: `u/${id}`, mime_type: f.mime } : null };
    }
    return {};
  });
  const library = fakeLibrary(opts.laws ?? LAWS, opts.articles ?? ARTICLES, opts.fail, opts.regulations);
  const storage = {
    from: () => ({
      download: async (path: string) => ({ data: new Blob([files[path.slice(2)]?.body ?? ""]), error: null }),
    }),
  };
  return { admin: Object.assign(client, { schema: library.schema, storage }) as never, saved, failed, library };
}
