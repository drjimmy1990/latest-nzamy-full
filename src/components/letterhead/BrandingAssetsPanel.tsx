"use client";

/**
 * BrandingAssetsPanel — «مطبوعات المكتب الجاهزة» inside the vault's branding
 * tab (owner note 09 §٢-أ, NOTE-09-C01, LIVE-F08): upload, replace, download
 * and delete the office's Word letterhead template, full-page PDF letterhead,
 * stamp and signature. Backed by /api/v1/branding/assets (20261030_14).
 *
 * Honest about its reach: the Word template is used when the AI tools export a
 * document (q345). W-11 (owner v9 decision 4, 16 Dec 2026): the PDF letterhead
 * opens the margins form at upload (PdfMarginsEditor), and the PDF export
 * writes on it between those margins; one with no margins says it is not used.
 * The stamp and signature are placed on no output: the note under the list
 * says so. Before 20261030_14 runs the server answers `available: false` and
 * the panel says «يتطلب تحديث قاعدة البيانات» with every button disabled;
 * before 20270119_40 (`marginsActive: false`) the PDF is stored as it was,
 * with no margins. Nothing is pretended.
 */
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { CloudArrowUp, DownloadSimple, Trash, SpinnerGap, Warning, FileDoc, FilePdf, Stamp, Signature, Ruler } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { BRANDING_ASSET_KINDS, BRANDING_ASSET_SPEC, type BrandingAssetKind } from "@/lib/branding/brandingAssets";
import type { BrandingScope } from "@/lib/branding/brandingVault";
import type { LetterheadPermissions } from "@/lib/branding/firmLetterheadPermissions";
import { marginsAr, PDF_MARGINS_NOT_ACTIVE_AR, type PdfMargins } from "@/lib/branding/letterheadMargins";
import PdfMarginsEditor from "./PdfMarginsEditor";

interface AssetView {
  kind: BrandingAssetKind;
  name: string;
  size: number;
  uploadedAt: string;
  downloadUrl: string | null;
  /** The PDF letterhead's; null = not set. */
  margins?: PdfMargins | null;
}

type PanelState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; available: boolean; marginsActive: boolean; message?: string; assets: AssetView[]; permissions: LetterheadPermissions };

const ICON: Record<BrandingAssetKind, typeof FileDoc> = {
  letterhead_docx: FileDoc,
  letterhead_pdf: FilePdf,
  stamp: Stamp,
  signature: Signature,
};

function sizeAr(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} ميجابايت`;
  return `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;
}

export default function BrandingAssetsPanel({ scope }: { scope: BrandingScope }) {
  const { isDark } = useTheme();
  const [state, setState] = useState<PanelState>({ status: "loading" });
  const [busy, setBusy] = useState<BrandingAssetKind | null>(null);
  const [errors, setErrors] = useState<Partial<Record<BrandingAssetKind, string>>>({});
  /** The margins form: for the PDF just picked, or (file: null) for the one in the vault. */
  const [marginsFor, setMarginsFor] = useState<{ file: File | null } | null>(null);
  const inputs = useRef<Partial<Record<BrandingAssetKind, HTMLInputElement | null>>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/branding/assets?scope=${scope}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: "error", message: (body as { error?: string }).error ?? "تعذّر تحميل مطبوعات المكتب" });
        return;
      }
      const b = body as { available: boolean; marginsActive?: boolean; message?: string; assets: AssetView[]; permissions?: LetterheadPermissions };
      setState({ status: "ready", available: b.available, marginsActive: b.marginsActive === true, message: b.message, assets: b.assets ?? [], permissions: b.permissions ?? { print: true, manage: true } });
    } catch {
      setState({ status: "error", message: "تعذّر الاتصال بالخادم" });
    }
  }, [scope]);

  useEffect(() => { void load(); }, [load]);

  const card = isDark ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60" : "rounded-2xl border border-slate-200 bg-white shadow-sm";
  const tp = isDark ? "text-white" : "text-slate-800";
  const ts = isDark ? "text-zinc-400" : "text-slate-500";
  const row = isDark ? "border-white/[0.06]" : "border-slate-200";

  const pick = (kind: BrandingAssetKind, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const spec = BRANDING_ASSET_SPEC[kind];
    if (file.size > spec.maxBytes) {
      setErrors((x) => ({ ...x, [kind]: `حجم الملف يتجاوز ${spec.maxLabel}` }));
      return;
    }
    if (kind === "letterhead_pdf" && state.status === "ready" && state.marginsActive) {
      setErrors((x) => ({ ...x, [kind]: undefined }));
      setMarginsFor({ file });
      return;
    }
    void upload(kind, file);
  };

  const upload = async (kind: BrandingAssetKind, file: File, margins?: PdfMargins) => {
    const spec = BRANDING_ASSET_SPEC[kind];
    setBusy(kind);
    setErrors((x) => ({ ...x, [kind]: undefined }));
    try {
      const form = new FormData();
      form.append("kind", kind);
      form.append("file", file);
      if (margins) {
        form.append("marginTopMm", String(margins.topMm));
        form.append("marginBottomMm", String(margins.bottomMm));
      }
      const res = await fetch(`/api/v1/branding/assets?scope=${scope}`, { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fallback = res.status === 413 ? `حجم الملف يتجاوز ${spec.maxLabel}` : "تعذّر رفع الملف";
        setErrors((x) => ({ ...x, [kind]: (body as { error?: string }).error ?? fallback }));
        return;
      }
      setState((s) => (s.status === "ready" ? { ...s, assets: (body as { assets: AssetView[] }).assets ?? s.assets } : s));
      if (margins) setMarginsFor(null);
    } catch {
      setErrors((x) => ({ ...x, [kind]: "تعذّر الاتصال بالخادم" }));
    } finally {
      setBusy(null);
    }
  };

  const saveMargins = async (margins: PdfMargins) => {
    const kind = "letterhead_pdf";
    setBusy(kind);
    setErrors((x) => ({ ...x, [kind]: undefined }));
    try {
      const res = await fetch(`/api/v1/branding/assets?scope=${scope}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, marginTopMm: margins.topMm, marginBottomMm: margins.bottomMm }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors((x) => ({ ...x, [kind]: (body as { error?: string }).error ?? "تعذّر حفظ الهوامش" }));
        return;
      }
      setState((s) => (s.status === "ready" ? { ...s, assets: (body as { assets: AssetView[] }).assets ?? s.assets } : s));
      setMarginsFor(null);
    } catch {
      setErrors((x) => ({ ...x, [kind]: "تعذّر الاتصال بالخادم" }));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (kind: BrandingAssetKind) => {
    setBusy(kind);
    setErrors((x) => ({ ...x, [kind]: undefined }));
    try {
      const res = await fetch(`/api/v1/branding/assets?scope=${scope}&kind=${kind}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors((x) => ({ ...x, [kind]: (body as { error?: string }).error ?? "تعذّر حذف الملف" }));
        return;
      }
      setState((s) => (s.status === "ready" ? { ...s, assets: (body as { assets: AssetView[] }).assets ?? [] } : s));
      if (kind === "letterhead_pdf") setMarginsFor(null);
    } catch {
      setErrors((x) => ({ ...x, [kind]: "تعذّر الاتصال بالخادم" }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={`${card} space-y-3 p-5`}>
      <div>
        <h3 className={`text-[14px] font-bold ${tp}`}>مطبوعات {scope === "firm" ? "المكتب" : "مكتبك"} الجاهزة</h3>
        <p className={`mt-1 text-[12px] ${ts}`}>ارفع ورقك المروّس الجاهز وختمك وتوقيعك لتُحفظ في الخزنة وتنزّلها متى شئت.</p>
      </div>

      {state.status === "loading" && (
        <p className={`flex items-center gap-2 text-[12px] ${ts}`}><SpinnerGap size={14} className="animate-spin" /> جارٍ التحميل…</p>
      )}
      {state.status === "error" && (
        <div className="flex items-start gap-2 text-[12px] text-red-500">
          <Warning size={14} className="mt-0.5 flex-shrink-0" /> {state.message}
          <button onClick={() => void load()} className={`underline ${ts}`}>إعادة المحاولة</button>
        </div>
      )}
      {state.status === "ready" && !state.available && (
        <div className={`flex items-start gap-2 rounded-xl border p-3 text-[12px] ${isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
          <Warning size={16} className="mt-0.5 flex-shrink-0" />
          <span>{state.message ?? "رفع مطبوعات المكتب غير مفعّل بعد على هذا الخادم."}</span>
        </div>
      )}

      {state.status === "ready" && (
        <ul className="space-y-2">
          {BRANDING_ASSET_KINDS.map((kind) => {
            const spec = BRANDING_ASSET_SPEC[kind];
            const asset = state.assets.find((a) => a.kind === kind) ?? null;
            const Icon = ICON[kind];
            const disabled = !state.available || !state.permissions.manage || busy !== null;
            return (
              <li key={kind} className={`rounded-xl border p-3 ${row}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Icon size={18} weight="duotone" className="mt-0.5 flex-shrink-0 text-[#C8A762]" />
                    <div className="min-w-0">
                      <p className={`text-[12px] font-semibold ${tp}`}>{spec.label}</p>
                      {asset ? (
                        <p className={`truncate text-[11px] ${ts}`} dir="auto">{asset.name} — {sizeAr(asset.size)}</p>
                      ) : (
                        <p className={`text-[11px] ${ts}`}>{spec.hint} حتى {spec.maxLabel}.</p>
                      )}
                      {asset && kind === "letterhead_pdf" && (
                        <p className={`text-[11px] leading-5 ${ts}`}>
                          {asset.margins
                            ? `الهوامش: ${marginsAr(asset.margins)}.`
                            : state.marginsActive ? "لم تُحدَّد هوامشه بعد: لا يُستخدم في التصدير حتى تحدّدها." : PDF_MARGINS_NOT_ACTIVE_AR}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={(el) => { inputs.current[kind] = el; }}
                      type="file"
                      accept={spec.accept}
                      className="hidden"
                      onChange={(e) => pick(kind, e)}
                    />
                    {asset?.downloadUrl && (
                      <a
                        href={asset.downloadUrl}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${isDark ? "border-white/[0.08] text-zinc-300" : "border-slate-200 text-slate-600"}`}
                      >
                        <DownloadSimple size={13} /> تنزيل
                      </a>
                    )}
                    {asset && kind === "letterhead_pdf" && state.marginsActive && state.permissions.manage && (
                      <button
                        onClick={() => setMarginsFor({ file: null })}
                        disabled={disabled}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50 ${isDark ? "border-white/[0.08] text-zinc-300" : "border-slate-200 text-slate-600"}`}
                      >
                        <Ruler size={13} /> ضبط الهوامش
                      </button>
                    )}
                    {state.permissions.manage && (
                      <button
                        onClick={() => inputs.current[kind]?.click()}
                        disabled={disabled}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50 ${isDark ? "border-white/[0.08] text-zinc-300" : "border-slate-200 text-slate-600"}`}
                      >
                        {busy === kind ? <SpinnerGap size={13} className="animate-spin" /> : <CloudArrowUp size={13} />}
                        {asset ? "استبدال" : "رفع"}
                      </button>
                    )}
                    {asset && state.permissions.manage && (
                      <button
                        onClick={() => void remove(kind)}
                        disabled={disabled}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-red-500 disabled:opacity-50"
                        aria-label={`حذف ${spec.label}`}
                      >
                        <Trash size={13} />
                      </button>
                    )}
                  </div>
                </div>
                {kind === "letterhead_pdf" && marginsFor && state.permissions.manage && (
                  <PdfMarginsEditor
                    key={marginsFor.file ? `${marginsFor.file.name}-${marginsFor.file.lastModified}` : "stored"}
                    scope={scope}
                    file={marginsFor.file}
                    initial={asset?.margins ?? null}
                    busy={busy === kind}
                    saveLabel={marginsFor.file ? "رفع الملف بهذه الهوامش" : "حفظ الهوامش"}
                    onSave={(m) => void (marginsFor.file ? upload(kind, marginsFor.file, m) : saveMargins(m))}
                    onCancel={() => { setMarginsFor(null); setErrors((x) => ({ ...x, [kind]: undefined })); }}
                  />
                )}
                {errors[kind] && <p role="alert" className="mt-1 text-[11px] text-red-500">{errors[kind]}</p>}
              </li>
            );
          })}
        </ul>
      )}

      <p className={`text-[11px] leading-5 ${ts}`}>
        تُحفظ الملفات في خزنتك الخاصة ولا يراها غيرك{scope === "firm" ? " ومن يدير هوية المكتب" : ""}. يُستخدم قالب Word المرفوع عند تصدير
        ما تكتبه أدوات الذكاء الاصطناعي إلى ملف Word، ويُستخدم ورق PDF المرفوع عند حفظ المستند بصيغة PDF بعد تحديد هوامشه. لا يحمل
        ملف Word خلفية PDF، ولا تضع المنصة الختم والتوقيع على المخرجات تلقائياً.
      </p>
    </section>
  );
}
