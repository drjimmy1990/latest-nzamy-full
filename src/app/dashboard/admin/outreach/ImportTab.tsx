"use client";

/**
 * «الاستيراد» — the owner's lawyer lists (CSV) into outreach_contacts.
 *
 * The file is read and parsed in the browser (contactImport.ts: format
 * detection, Saudi-mobile normalisation, in-file de-duplication); only clean
 * rows go to the server, 500 per request:
 *   POST import/start {fileName, format, rowsTotal} → {importId}
 *   POST import/[id]/chunk {rows} (×N)               → {inserted, updated, rejected}
 *   POST import/[id]/finish {rowsInvalid, dupInFile, invalidSamples} → {import}
 * The server merges by phone (a blank never overwrites, opt-outs and send
 * history are kept), so uploading the same file again only updates.
 *
 * A failed chunk is retried twice; after that the upload stops and offers to
 * continue from that chunk under the same import (re-sending a chunk is safe:
 * the merge is by phone). `finish` is called only once every chunk is in, so
 * an interrupted import stays «لم يكتمل» in the list.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise, CheckCircle, DownloadSimple, FileCsv, UploadSimple, Warning } from "@phosphor-icons/react";
import {
  IMPORT_COLUMN_GUIDE,
  detectFormat,
  maskPhone,
  parseCsv,
  rowsToContacts,
  sampleImportCsv,
  type ImportFormat,
  type OutreachContactInput,
} from "@/lib/outreach/contactImport";
import { REGION_LABELS_AR } from "@/lib/outreach/saudiRegions";
import { call, jsonInit } from "./api";
import {
  IMPORT_CHUNK_SIZE,
  IMPORT_FORMAT_AR,
  IMPORT_STATUS_AR,
  chunk,
  countInvalid,
  decodeCsvBytes,
  fmtDateTime,
  fmtNum,
  isSpreadsheetFile,
  kindAr,
} from "./outreachUi";
import type { ImportRow } from "./types";
import { Badge, Loading, Notice, ProgressBar, SectionTitle, Stat, btnGhost, btnPrimary, card, inputCls, labelCls, td, th } from "./ui";

interface Parsed {
  fileName: string;
  encoding: "utf-8" | "windows-1256";
  rows: string[][];
  header: string[];
  detected: ImportFormat | null;
}

interface Upload {
  phase: "uploading" | "failed" | "done";
  importId: string | null;
  /** Chunks fully stored. */
  doneChunks: number;
  totalChunks: number;
  inserted: number;
  updated: number;
  rejected: number;
  error: string | null;
  report: ImportRow | null;
}

const isTransient = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** «تنزيل نموذج CSV»: the sample file (its example phones are placeholders, so an unchanged upload adds nobody). */
function downloadSample() {
  const url = URL.createObjectURL(new Blob([sampleImportCsv()], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "نموذج_قائمة_المحامين.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Cols({ names }: { names: readonly string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {names.map((n) => (
        <code key={n} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-zinc-200">
          {n}
        </code>
      ))}
    </span>
  );
}

/** The columns the importer reads (IMPORT_COLUMN_GUIDE), so the owner can prepare any list. */
function ColumnGuide() {
  const g = IMPORT_COLUMN_GUIDE;
  return (
    <details className="mt-3 rounded-xl border border-white/[0.06] bg-zinc-950/30 p-3 text-[12px] leading-6 text-zinc-300">
      <summary className="cursor-pointer font-bold text-[#C8A762]">الأعمدة التي تقرؤها الصفحة</summary>
      <div className="mt-2 space-y-3">
        <div>
          <p className="font-bold text-zinc-200">أي قائمة (الحد الأدنى: عمود اسم وعمود جوال)</p>
          <p className="mt-1">عمود الاسم، أحد هذه:</p>
          <Cols names={g.generic.name} />
          <p className="mt-1">عمود الجوال، أحد هذه (يُقبل الرقم بصيغة 05… أو 9665… أو رابط واتساب):</p>
          <Cols names={g.generic.phone} />
          <p className="mt-1">أعمدة اختيارية تُقرأ إن وُجدت:</p>
          <Cols names={g.generic.optional.map((o) => o.header)} />
          <p className="mt-1 text-zinc-400">أي عمود آخر يُحفظ مع جهة الاتصال كما هو تحت اسمه. ومن له رقم رخصة يُعدّ محامياً.</p>
        </div>
        <div>
          <p className="font-bold text-zinc-200">{IMPORT_FORMAT_AR.gold}</p>
          <p className="mt-1">تُعرف بوجود هذه الأعمدة كلها:</p>
          <Cols names={g.gold.required} />
        </div>
        <div>
          <p className="font-bold text-zinc-200">{IMPORT_FORMAT_AR.firms}</p>
          <p className="mt-1">تُعرف بعمود «{g.firms.name}» مع أحد أعمدة الجوال:</p>
          <Cols names={g.firms.phones} />
        </div>
      </div>
    </details>
  );
}

export default function ImportTab({ onImported }: { onImported: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [format, setFormat] = useState<ImportFormat | "">("");
  const [up, setUp] = useState<Upload | null>(null);
  const [imports, setImports] = useState<ImportRow[] | null>(null);
  const [importsError, setImportsError] = useState<string | null>(null);
  const acc = useRef({ inserted: 0, updated: 0, rejected: 0 });

  const loadImports = useCallback(async () => {
    const r = await call<{ imports: ImportRow[] }>("imports");
    if (r.ok) {
      setImports(Array.isArray(r.body?.imports) ? r.body.imports : []);
      setImportsError(null);
    } else {
      setImportsError(r.error);
      setImports((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    let live = true;
    void call<{ imports: ImportRow[] }>("imports").then((r) => {
      if (!live) return;
      if (r.ok) setImports(Array.isArray(r.body?.imports) ? r.body.imports : []);
      else {
        setImportsError(r.error);
        setImports([]);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  // closing the tab mid-upload leaves the import unfinished: warn first
  const uploading = up?.phase === "uploading";
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  async function onFile(file: File | undefined) {
    setParseError(null);
    setParsed(null);
    setUp(null);
    setFormat("");
    if (!file) return;
    if (isSpreadsheetFile(file.name)) {
      setParseError("ملفات Excel لا تُقرأ هنا مباشرة. افتح الملف في Excel ثم «حفظ باسم» واختر «CSV UTF-8 (مفصول بفواصل)»، وارفع الملف الناتج.");
      return;
    }
    setParsing(true);
    try {
      const { text, encoding } = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
      const rows = parseCsv(text);
      if (rows.length < 2) {
        setParseError("الملف فارغ أو فيه سطر العناوين وحده.");
        return;
      }
      const header = rows[0].map((h) => String(h ?? "").trim());
      const detected = detectFormat(header);
      setParsed({ fileName: file.name, encoding, rows, header, detected });
      setFormat(detected ?? "");
    } catch {
      setParseError("تعذّرت قراءة الملف. تأكد أنه ملف CSV محفوظ بترميز UTF-8.");
    } finally {
      setParsing(false);
    }
  }

  const result = useMemo(() => {
    if (!parsed || !format) return null;
    try {
      return { ok: true as const, ...rowsToContacts(parsed.rows, format) };
    } catch {
      return { ok: false as const };
    }
  }, [parsed, format]);

  const invalidCounts = result?.ok ? countInvalid(result.invalid) : null;
  const dataRows = parsed ? Math.max(0, parsed.rows.length - 1) : 0;

  async function upload(contacts: OutreachContactInput[], fromChunk: number, existingId: string | null) {
    if (!parsed || !format || !result?.ok) return;
    const parts = chunk(contacts, IMPORT_CHUNK_SIZE);
    let importId = existingId;
    // a resumed upload keeps the counts of the chunks already stored
    if (!existingId) acc.current = { inserted: 0, updated: 0, rejected: 0 };
    const counts = acc.current;
    setUp({
      phase: "uploading",
      importId,
      doneChunks: fromChunk,
      totalChunks: parts.length,
      ...counts,
      error: null,
      report: null,
    });

    if (!importId) {
      const s = await call<{ importId: string }>("import/start", jsonInit("POST", { fileName: parsed.fileName, format, rowsTotal: dataRows }));
      if (!s.ok || typeof s.body?.importId !== "string") {
        setUp((cur) => cur && { ...cur, phase: "failed", error: `تعذّر بدء الاستيراد: ${s.ok ? "رد غير متوقع" : s.error}` });
        return;
      }
      importId = s.body.importId;
      setUp((cur) => cur && { ...cur, importId });
    }

    for (let i = fromChunk; i < parts.length; i++) {
      let r = await call<{ inserted: number; updated: number; rejected: number }>(
        `import/${encodeURIComponent(importId)}/chunk`,
        jsonInit("POST", { rows: parts[i] }),
      );
      for (let attempt = 1; !r.ok && isTransient(r.status) && attempt <= 2; attempt++) {
        await pause(2000 * attempt);
        r = await call(`import/${encodeURIComponent(importId)}/chunk`, jsonInit("POST", { rows: parts[i] }));
      }
      if (!r.ok) {
        const from = i * IMPORT_CHUNK_SIZE + 1;
        const to = Math.min((i + 1) * IMPORT_CHUNK_SIZE, contacts.length);
        setUp(
          (cur) =>
            cur && {
              ...cur,
              phase: "failed",
              doneChunks: i,
              error: `توقف الرفع عند الدفعة ${i + 1} من ${parts.length} (الصفوف السليمة ${from}–${to}): ${r.error}`,
            },
        );
        return;
      }
      const b = r.body;
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      counts.inserted += n(b?.inserted);
      counts.updated += n(b?.updated);
      counts.rejected += n(b?.rejected);
      setUp((cur) => cur && { ...cur, doneChunks: i + 1, ...counts });
    }

    // Rows the server refused on re-validation count as invalid in the report.
    const totalRejected = counts.rejected;
    const f = await call<{ import: ImportRow }>(
      `import/${encodeURIComponent(importId)}/finish`,
      jsonInit("POST", {
        rowsInvalid: result.invalid.length + totalRejected,
        dupInFile: result.dupInFile,
        invalidSamples: result.invalid.slice(0, 20).map((x) => ({ line: x.line, reason: x.reason })),
      }),
    );
    if (!f.ok) {
      setUp((cur) => cur && { ...cur, phase: "failed", doneChunks: parts.length, error: `رُفعت كل الصفوف، لكن تعذّر إغلاق الاستيراد: ${f.error}` });
      return;
    }
    setUp((cur) => cur && { ...cur, phase: "done", report: f.body?.import ?? null });
    onImported();
    void loadImports();
  }

  function reset() {
    setParsed(null);
    setUp(null);
    setFormat("");
    setParseError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  const report = up?.phase === "done" ? up.report : null;

  return (
    <div className="space-y-5">
      <section className={`${card} p-5`}>
        <SectionTitle
          hint={
            <>
              يُقرأ الملف في متصفحك ولا يُرفع إلا ما فيه رقم جوال سعودي صحيح. تقبل الصفحة ملفات CSV فقط: من Excel اختر «حفظ باسم» ثم «CSV
              UTF-8 (مفصول بفواصل)». رفع القائمة نفسها مرة أخرى لا يكرر أحداً: يُدمج كل رقم مع ما سبق، ولا تمحو الخانة الفارغة قيمة محفوظة،
              ولا يعود من أوقف العرض، ولا يضيع سجل ما أُرسل.
            </>
          }
        >
          استيراد قائمة محامين
        </SectionTitle>

        <div className="flex flex-wrap items-center gap-3">
          <label className={`${btnPrimary} cursor-pointer`}>
            <FileCsv size={16} />
            اختيار ملف CSV
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={parsing || uploading}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          {parsed ? (
            <span className="text-[12px] text-zinc-300">
              <span dir="ltr">{parsed.fileName}</span> — عدد الصفوف: {fmtNum(dataRows)}
            </span>
          ) : null}
          {parsed && !uploading ? (
            <button type="button" className={btnGhost} onClick={reset}>
              ملف آخر
            </button>
          ) : null}
          <button type="button" className={btnGhost} onClick={downloadSample}>
            <DownloadSimple size={14} /> تنزيل نموذج CSV
          </button>
        </div>

        <ColumnGuide />

        {parsing ? <div className="mt-3"><Loading label="جارٍ قراءة الملف…" /></div> : null}
        {parseError ? <div className="mt-3"><Notice tone="error">{parseError}</Notice></div> : null}

        {parsed ? (
          <div className="mt-4 space-y-4">
            {parsed.encoding === "windows-1256" ? (
              <Notice tone="warn">
                الملف ليس بترميز UTF-8، فقُرئ بترميز Windows العربي (1256). راجع الأسماء في العينة أدناه: إن ظهرت رموزاً غريبة فاحفظ الملف من
                Excel باسم «CSV UTF-8» وارفعه من جديد.
              </Notice>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-[minmax(0,280px)_1fr]">
              <div>
                <label className={labelCls} htmlFor="outreach-format">
                  نوع القائمة
                </label>
                <select
                  id="outreach-format"
                  className={inputCls}
                  value={format}
                  disabled={!!up}
                  onChange={(e) => setFormat(e.target.value as ImportFormat | "")}
                >
                  <option value="">— اختر —</option>
                  {(Object.keys(IMPORT_FORMAT_AR) as ImportFormat[]).map((f) => (
                    <option key={f} value={f}>
                      {IMPORT_FORMAT_AR[f]}
                      {parsed.detected === f ? " (اكتُشف تلقائياً)" : ""}
                    </option>
                  ))}
                </select>
                {!parsed.detected ? (
                  <p className="mt-1 text-[11px] leading-5 text-amber-300">لم يُعرف نوع القائمة من عناوين أعمدتها، فاختره يدوياً.</p>
                ) : null}
              </div>
              <div>
                <p className={labelCls}>أعمدة الملف</p>
                <div className="flex flex-wrap gap-1">
                  {parsed.header.slice(0, 24).map((h, i) => (
                    <span key={`${h}-${i}`} className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[11px] text-zinc-300">
                      {h || "—"}
                    </span>
                  ))}
                  {parsed.header.length > 24 ? <span className="text-[11px] text-zinc-500">+{parsed.header.length - 24}</span> : null}
                </div>
              </div>
            </div>

            {result && !result.ok ? <Notice tone="error">تعذّر تحليل الصفوف بهذا النوع. جرّب نوعاً آخر أو راجع الملف.</Notice> : null}

            {result?.ok && invalidCounts ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="صفوف سليمة ستُرفع" value={fmtNum(result.contacts.length)} tone="green" />
                  <Stat label="بلا رقم جوال" value={fmtNum(invalidCounts.no_phone)} tone={invalidCounts.no_phone ? "red" : undefined} />
                  <Stat label="رقم غير صالح (ليس جوالاً سعودياً)" value={fmtNum(invalidCounts.bad_phone)} tone={invalidCounts.bad_phone ? "red" : undefined} />
                  <Stat label="أرقام مكررة داخل الملف (دُمجت)" value={fmtNum(result.dupInFile)} />
                </div>

                {result.contacts.length > 0 ? (
                  <div className="overflow-x-auto">
                    <p className={labelCls}>عينة من أول خمسة صفوف (الأرقام مخفية)</p>
                    <table className="w-full min-w-[640px]">
                      <thead>
                        <tr className="border-b border-white/[0.06]">
                          {["الاسم", "الجوال", "المدينة", "المنطقة", "النوع", "المكتب"].map((h) => (
                            <th key={h} className={th}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {result.contacts.slice(0, 5).map((c) => (
                          <tr key={c.phone_e164}>
                            <td className={td}>{c.full_name ?? "—"}</td>
                            <td className={td}>
                              <span dir="ltr" className="font-mono">
                                {maskPhone(c.phone_e164)}
                              </span>
                            </td>
                            <td className={td}>{c.city ?? c.city_raw ?? "—"}</td>
                            <td className={td}>{c.region ? REGION_LABELS_AR[c.region] : "—"}</td>
                            <td className={td}>{kindAr(c)}</td>
                            <td className={td}>{c.office_name ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Notice tone="warn">لا يوجد في الملف صف واحد برقم جوال سعودي صحيح، فلا شيء يُرفع.</Notice>
                )}

                {result.invalid.length > 0 ? (
                  <p className="text-[11px] leading-5 text-zinc-400">
                    أرقام أول الأسطر المرفوضة في الملف:{" "}
                    <span dir="ltr">{result.invalid.slice(0, 15).map((x) => x.line).join(", ")}</span>
                    {result.invalid.length > 15 ? " …" : ""}
                  </p>
                ) : null}

                {!up && result.contacts.length > 0 ? (
                  <button type="button" className={btnPrimary} onClick={() => void upload(result.contacts, 0, null)}>
                    <UploadSimple size={16} />
                    رفع جهات الاتصال السليمة ({fmtNum(result.contacts.length)})
                  </button>
                ) : null}
              </>
            ) : null}

            {up ? (
              <div className="space-y-3 rounded-xl border border-white/[0.06] bg-zinc-950/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-300">
                  <span>
                    {up.phase === "uploading" ? "جارٍ الرفع…" : up.phase === "done" ? "اكتمل الرفع" : "توقف الرفع"} — الدفعة{" "}
                    {fmtNum(up.doneChunks)} من {fmtNum(up.totalChunks)} (كل دفعة {IMPORT_CHUNK_SIZE} صف)
                  </span>
                  <span className="text-zinc-400">
                    جديد {fmtNum(up.inserted)} · محدَّث {fmtNum(up.updated)} · رفضه الخادم {fmtNum(up.rejected)}
                  </span>
                </div>
                <ProgressBar pct={up.totalChunks ? (up.doneChunks / up.totalChunks) * 100 : 0} tone={up.phase === "done" ? "green" : "gold"} />
                {up.phase === "uploading" ? <p className="text-[11px] text-amber-300">لا تغلق الصفحة حتى ينتهي الرفع.</p> : null}
                {up.phase === "failed" && up.error ? (
                  <>
                    <Notice tone="error">{up.error}</Notice>
                    {result?.ok ? (
                      <button
                        type="button"
                        className={btnPrimary}
                        onClick={() => void upload(result.contacts, Math.min(up.doneChunks, up.totalChunks), up.importId)}
                      >
                        <ArrowClockwise size={14} />
                        المتابعة من الدفعة المتوقفة
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}

            {up?.phase === "done" ? (
              <Notice tone="ok">
                <span className="flex items-center gap-1.5 font-bold">
                  <CheckCircle size={14} weight="fill" /> اكتمل الاستيراد
                </span>
                جديد: {fmtNum(report?.inserted ?? up.inserted)} · محدَّث: {fmtNum(report?.updated ?? up.updated)} · غير صالح:{" "}
                {fmtNum(report?.rows_invalid ?? (result?.ok ? result.invalid.length + up.rejected : up.rejected))} · مكرر داخل الملف:{" "}
                {fmtNum(report?.dup_in_file ?? (result?.ok ? result.dupInFile : 0))}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className={`${card} p-5`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-white">الاستيرادات السابقة</h2>
          <button type="button" className={btnGhost} onClick={() => void loadImports()}>
            <ArrowClockwise size={14} /> تحديث
          </button>
        </div>
        {imports === null ? <Loading /> : null}
        {importsError ? <p className="mb-2 text-[12px] text-red-300">تعذّر تحميل القائمة: {importsError}</p> : null}
        {imports && imports.length === 0 && !importsError ? <p className="text-[12px] text-zinc-400">لم تُستورد قائمة بعد.</p> : null}
        {imports && imports.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  {["الملف", "النوع", "الحالة", "بدأ", "صفوف", "جديد", "محدَّث", "غير صالح", "مكرر"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {imports.map((im) => (
                  <tr key={im.id}>
                    <td className={td}>
                      <span dir="ltr">{im.file_name ?? "—"}</span>
                    </td>
                    <td className={td}>{im.format ? IMPORT_FORMAT_AR[im.format] : "—"}</td>
                    <td className={td}>
                      <Badge tone={im.status === "done" ? "green" : im.status === "failed" ? "red" : "amber"}>
                        {IMPORT_STATUS_AR[im.status] ?? im.status}
                      </Badge>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDateTime(im.started_at)}</td>
                    <td className={td}>{fmtNum(im.rows_total)}</td>
                    <td className={td}>{fmtNum(im.inserted)}</td>
                    <td className={td}>{fmtNum(im.updated)}</td>
                    <td className={td}>{fmtNum(im.rows_invalid)}</td>
                    <td className={td}>{fmtNum(im.dup_in_file)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-5 text-zinc-500">
          <Warning size={12} className="mt-1 shrink-0" />
          «لم يكتمل» يعني أن الرفع انقطع قبل نهايته؛ ما وصل منه محفوظ، وإعادة رفع الملف نفسه تكمله دون تكرار.
        </p>
      </section>
    </div>
  );
}
