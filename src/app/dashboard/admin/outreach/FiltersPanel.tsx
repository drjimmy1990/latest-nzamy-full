"use client";

/**
 * The contacts filter panel: every key of OutreachFilters (filters.ts). The
 * panel edits a draft; «تطبيق» hands it to the list, and the pick («اختيار
 * أول N» / «عشوائياً») always uses the filters the list shows, never the draft.
 */
import { useState } from "react";
import { Funnel, Plus, X } from "@phosphor-icons/react";
import { REGION_CODES, REGION_LABELS_AR, type RegionCode } from "@/lib/outreach/saudiRegions";
import {
  REPLY_KIND_AR,
  SOURCE_AR,
  activeFilterCount,
  extraFiltersLabel,
  fmtNum,
  optOutModeOf,
  withOptOutMode,
  withReplied,
  type OptOutMode,
} from "./outreachUi";
import type { Facets, OutreachFilters } from "./types";
import { btnGhost, btnPrimary, inputCls, labelCls } from "./ui";

type Props = {
  value: OutreachFilters;
  onChange: (f: OutreachFilters) => void;
  facets: Facets | null;
  onApply: () => void;
  onReset: () => void;
  dirty: boolean;
};

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
        on ? "border-[#C8A762]/60 bg-[#C8A762]/15 text-[#E2C98F]" : "border-white/10 text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

function toggle<T>(list: T[] | undefined, v: T): T[] {
  const cur = list ?? [];
  return cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
}

const numOrUndef = (s: string): number | undefined => {
  if (s.trim() === "") return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

export default function FiltersPanel({ value: f, onChange, facets, onApply, onReset, dirty }: Props) {
  const [cityDraft, setCityDraft] = useState("");
  const [more, setMore] = useState(false);
  const set = (patch: Partial<OutreachFilters>) => onChange({ ...f, ...patch });
  const regionCount = new Map((facets?.regions ?? []).map((r) => [r.code, r.count]));
  const addCity = () => {
    const c = cityDraft.trim();
    if (!c) return;
    if (!(f.cities ?? []).includes(c)) set({ cities: [...(f.cities ?? []), c] });
    setCityDraft("");
  };
  const n = activeFilterCount(f);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <label className={labelCls} htmlFor="of-q">
            بحث
          </label>
          <input
            id="of-q"
            className={inputCls}
            value={f.q ?? ""}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="الاسم أو المكتب أو الرقم"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="of-kind">
            النوع
          </label>
          <select id="of-kind" className={inputCls} value={f.kind ?? "any"} onChange={(e) => set({ kind: e.target.value as OutreachFilters["kind"] })}>
            <option value="any">الكل</option>
            <option value="lawyer">محامون</option>
            <option value="firm">مكاتب وشركات</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="of-order">
            الترتيب
          </label>
          <select id="of-order" className={inputCls} value={f.order ?? "created_desc"} onChange={(e) => set({ order: e.target.value as OutreachFilters["order"] })}>
            <option value="created_desc">الأحدث إضافة</option>
            <option value="name">الاسم</option>
            <option value="last_sent_desc">آخر إرسال</option>
          </select>
        </div>
      </div>

      <div>
        <p className={labelCls}>المنطقة</p>
        <div className="flex flex-wrap gap-1.5">
          {REGION_CODES.map((code: RegionCode) => (
            <Chip key={code} on={(f.regions ?? []).includes(code)} onClick={() => set({ regions: toggle(f.regions, code) })}>
              {REGION_LABELS_AR[code].replace(/^منطقة /, "")}
              {facets ? <span className="ms-1 font-normal text-zinc-500">{fmtNum(regionCount.get(code) ?? 0)}</span> : null}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <label className={labelCls} htmlFor="of-city">
          المدينة
        </label>
        <div className="flex max-w-md gap-2">
          <input
            id="of-city"
            className={inputCls}
            list="outreach-city-list"
            value={cityDraft}
            onChange={(e) => setCityDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCity();
              }
            }}
            placeholder="اكتب اسم مدينة ثم «إضافة»"
          />
          <button type="button" className={btnGhost} onClick={addCity}>
            <Plus size={12} /> إضافة
          </button>
        </div>
        <datalist id="outreach-city-list">
          {(facets?.cities ?? []).map((c) => (
            <option key={c.city} value={c.city}>{`${c.city} (${c.count})`}</option>
          ))}
        </datalist>
        {(f.cities ?? []).length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(f.cities ?? []).map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-lg bg-[#C8A762]/15 px-2 py-0.5 text-[11px] font-bold text-[#E2C98F]">
                {c}
                <button type="button" aria-label={`حذف ${c}`} onClick={() => set({ cities: (f.cities ?? []).filter((x) => x !== c) })}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className={labelCls} htmlFor="of-sent">
            الإرسال السابق
          </label>
          <select id="of-sent" className={inputCls} value={f.sent ?? "any"} onChange={(e) => set({ sent: e.target.value as OutreachFilters["sent"] })}>
            <option value="any">الكل</option>
            <option value="never">لم يُرسل لهم شيء</option>
            <option value="ever">أُرسل لهم من قبل</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="of-replied">
            الردود
          </label>
          <select
            id="of-replied"
            className={inputCls}
            value={f.replied ?? "any"}
            onChange={(e) => onChange(withReplied(f, e.target.value as NonNullable<OutreachFilters["replied"]>))}
          >
            <option value="any">الكل</option>
            <option value="none">لم يردّوا</option>
            <option value="any_reply">ردّوا بأي شيء</option>
            <option value="video_brochure">{REPLY_KIND_AR.video_brochure}</option>
            <option value="call_request">{REPLY_KIND_AR.call_request}</option>
            <option value="text">{REPLY_KIND_AR.text}</option>
            <option value="stop">{REPLY_KIND_AR.stop}</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="of-registered">
            التسجيل في المنصة
          </label>
          <select
            id="of-registered"
            className={inputCls}
            value={f.registered ?? "any"}
            onChange={(e) => set({ registered: e.target.value as OutreachFilters["registered"] })}
          >
            <option value="any">الكل</option>
            <option value="no">غير مسجّلين</option>
            <option value="yes">مسجّلون (رقمهم في حساب على المنصة)</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="of-optout">
            من أوقفوا العرض
          </label>
          <select
            id="of-optout"
            className={inputCls}
            value={optOutModeOf(f)}
            onChange={(e) => onChange(withOptOutMode(f, e.target.value as OptOutMode))}
          >
            <option value="hide">إخفاؤهم</option>
            <option value="show">إظهارهم مع غيرهم</option>
            <option value="only">هم فقط</option>
          </select>
          <p className="mt-1 text-[10px] leading-4 text-zinc-500">لا يدخل في أي دفعة إرسال مهما كان الاختيار.</p>
        </div>
      </div>

      <button type="button" onClick={() => setMore((v) => !v)} className="text-[12px] font-bold text-[#C8A762] hover:underline">
        {more ? "إخفاء الفلاتر الإضافية" : extraFiltersLabel(facets)}
      </button>

      {more ? (
        <div className="space-y-4 rounded-xl border border-white/[0.06] bg-zinc-950/30 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelCls} htmlFor="of-template">
                القالب
              </label>
              <select id="of-template" className={inputCls} value={f.template ?? ""} onChange={(e) => set({ template: e.target.value || undefined })}>
                <option value="">أي قالب</option>
                {(facets?.templates ?? []).map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({fmtNum(t.count)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="of-template-mode">
                بالنسبة لهذا القالب
              </label>
              <select
                id="of-template-mode"
                className={inputCls}
                disabled={!f.template}
                value={f.templateMode ?? "not_sent"}
                onChange={(e) => set({ templateMode: e.target.value as OutreachFilters["templateMode"] })}
              >
                <option value="not_sent">لم يُرسل لهم</option>
                <option value="sent">أُرسل لهم</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="of-min">
                مرات الإرسال (من)
              </label>
              <input id="of-min" type="number" min={0} dir="ltr" className={inputCls} value={f.sentCountMin ?? ""} onChange={(e) => set({ sentCountMin: numOrUndef(e.target.value) })} />
            </div>
            <div>
              <label className={labelCls} htmlFor="of-max">
                مرات الإرسال (إلى)
              </label>
              <input id="of-max" type="number" min={0} dir="ltr" className={inputCls} value={f.sentCountMax ?? ""} onChange={(e) => set({ sentCountMax: numOrUndef(e.target.value) })} />
            </div>
            <div>
              <label className={labelCls} htmlFor="of-after">
                آخر إرسال بعد
              </label>
              <input id="of-after" type="date" dir="ltr" className={inputCls} value={f.lastSentAfter ?? ""} onChange={(e) => set({ lastSentAfter: e.target.value || undefined })} />
            </div>
            <div>
              <label className={labelCls} htmlFor="of-before">
                آخر إرسال قبل
              </label>
              <input id="of-before" type="date" dir="ltr" className={inputCls} value={f.lastSentBefore ?? ""} onChange={(e) => set({ lastSentBefore: e.target.value || undefined })} />
            </div>
          </div>

          <div>
            <p className={labelCls}>المصدر</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(SOURCE_AR).map((s) => (
                <Chip key={s} on={(f.sources ?? []).includes(s)} onClick={() => set({ sources: toggle(f.sources, s) })}>
                  {SOURCE_AR[s]}
                </Chip>
              ))}
            </div>
          </div>

          {(facets?.memberships ?? []).length > 0 ? (
            <div>
              <p className={labelCls}>العضوية</p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {(facets?.memberships ?? []).map((m) => (
                  <Chip key={m.value} on={(f.membership ?? []).includes(m.value)} onClick={() => set({ membership: toggle(f.membership, m.value) })}>
                    {m.value} <span className="font-normal text-zinc-500">{fmtNum(m.count)}</span>
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}

          {(facets?.verifications ?? []).length > 0 ? (
            <div>
              <p className={labelCls}>التوثيق</p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {(facets?.verifications ?? []).map((v) => (
                  <Chip key={v.value} on={(f.verification ?? []).includes(v.value)} onClick={() => set({ verification: toggle(f.verification, v.value) })}>
                    {v.value} <span className="font-normal text-zinc-500">{fmtNum(v.count)}</span>
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={btnPrimary}>
          <Funnel size={14} /> تطبيق الفلاتر{n > 0 ? ` (${n})` : ""}
        </button>
        <button type="button" className={btnGhost} onClick={onReset}>
          مسح الفلاتر
        </button>
        {dirty ? <span className="text-[11px] text-amber-300">غيّرت فلاتر لم تُطبَّق بعد.</span> : null}
      </div>
    </form>
  );
}
