"use client";

/**
 * «جهات الاتصال» — filter, browse (50 a page), opt out / back in by hand, add
 * a number by hand (a test number), and pick a batch for a campaign:
 *   POST  contacts/search { filters, limit, offset } → { rows, total }  (a POST: the search text never rides in a URL)
 *   POST  contacts { phone, name, city? }           → { contact }
 *   PATCH contacts/[id] { optedOut, note? }         → { contact }
 *   POST  contacts/pick { filters, limit, random }  → { ids, total }  (opted-out always excluded)
 *
 * pick returns ids only, and no route reads contacts by id, so the campaign
 * preview's "first 3 picked" are found like this: for «أول N» the first rows
 * of the same filters and order ARE the first picked; for «عشوائياً» the rows
 * already on screen (or one more page) that are among the picked ids. When
 * none is found the preview uses list rows and says they are examples.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, CaretLeft, CaretRight, ListNumbers, Prohibit, Shuffle, UserPlus } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import { REGION_LABELS_AR, isRegionCode } from "@/lib/outreach/saudiRegions";
import { call, jsonInit } from "./api";
import FiltersPanel from "./FiltersPanel";
import {
  MESSAGE_STATUS_AR,
  OPT_OUT_SOURCE_AR,
  REPLY_KIND_AR,
  contactsSearchBody,
  fmtDay,
  fmtNum,
  kindAr,
  pickNoteOf,
  sameFilters,
  withOptOutMode,
} from "./outreachUi";
import type { ContactRow, Facets, MessageStatus, OutreachFilters, PickedSet, ReplyKind } from "./types";
import { Badge, Loading, Notice, PhoneCell, SectionTitle, btnGhost, btnPrimary, card, inputCls, labelCls, td, th } from "./ui";

const PAGE = 50;
const PICK_MAX = 500;

type Props = {
  facets: Facets | null;
  onFacetsChanged: () => void;
  preset: { includeOptedOut: boolean; at: number } | null;
  onPicked: (p: PickedSet) => void;
};

type PickResult = { ids: string[]; total: number; random: boolean; filters: OutreachFilters; sample?: ContactRow[] };

export default function ContactsTab({ facets, onFacetsChanged, preset, onPicked }: Props) {
  const [draft, setDraft] = useState<OutreachFilters>({});
  const [applied, setApplied] = useState<OutreachFilters>({});
  const [rows, setRows] = useState<ContactRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [pickN, setPickN] = useState("100");
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState<PickResult | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState({ phone: "", name: "", city: "" });
  const [addBusy, setAddBusy] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async (filters: OutreachFilters, off: number) => {
    const my = ++reqId.current;
    setLoading(true);
    const r = await call<{ rows: ContactRow[]; total: number }>("contacts/search", jsonInit("POST", contactsSearchBody(filters, PAGE, off)));
    if (my !== reqId.current) return; // a newer request superseded this one
    setLoading(false);
    if (r.ok && Array.isArray(r.body?.rows)) {
      setRows(r.body.rows);
      setTotal(typeof r.body.total === "number" ? r.body.total : r.body.rows.length);
      setOffset(off);
      setError(null);
    } else {
      setError(r.ok ? "وصلت القائمة بصيغة غير متوقعة." : r.error);
      setRows((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    void load({}, 0);
  }, [load]);

  // «عرض من أوقفوا العرض» from the replies tab
  useEffect(() => {
    if (!preset) return;
    const f: OutreachFilters = { includeOptedOut: preset.includeOptedOut };
    setDraft(f);
    setApplied(f);
    setPick(null);
    void load(f, 0);
  }, [preset, load]);

  const apply = () => {
    setApplied(draft);
    setPick(null);
    setPickError(null);
    void load(draft, 0);
  };
  const resetFilters = () => {
    setDraft({});
    setApplied({});
    setPick(null);
    setPickError(null);
    void load({}, 0);
  };

  async function setOptOut(c: ContactRow, optedOut: boolean) {
    let note: string | undefined;
    if (optedOut) {
      const n = window.prompt(`إيقاف رسائل العرض عن ${c.full_name ?? "هذا الرقم"} نهائياً. سبب الإيقاف (اختياري):`);
      if (n === null) return;
      note = n.trim() || undefined;
    } else if (
      !window.confirm(
        `إعادة السماح بإرسال رسائل العرض إلى ${c.full_name ?? "هذا الرقم"}؟\nأعده فقط إن طلب المحامي ذلك بنفسه؛ فقد أوقفه ${OPT_OUT_SOURCE_AR[c.opt_out_source ?? ""] ?? "سابقاً"}.`,
      )
    ) {
      return;
    }
    setBusyRow(c.id);
    const r = await call<{ contact: ContactRow }>(`contacts/${encodeURIComponent(c.id)}`, jsonInit("PATCH", { optedOut, ...(note ? { note } : {}) }));
    setBusyRow(null);
    if (!r.ok) {
      adminToast(r.error);
      return;
    }
    adminToast(optedOut ? "أُوقفت رسائل العرض عن هذا الرقم." : "أُعيد السماح بالإرسال إلى هذا الرقم.", "success");
    setPick(null);
    onFacetsChanged();
    void load(applied, offset);
  }

  async function addContact() {
    const phone = addForm.phone.trim();
    const name = addForm.name.trim();
    if (!phone || !name) {
      adminToast("أدخل الرقم والاسم.");
      return;
    }
    setAddBusy(true);
    const r = await call<{ contact: ContactRow }>("contacts", jsonInit("POST", { phone, name, ...(addForm.city.trim() ? { city: addForm.city.trim() } : {}) }));
    setAddBusy(false);
    if (!r.ok) {
      adminToast(r.error);
      return;
    }
    adminToast("أُضيف الرقم (أو حُدّث إن كان موجوداً).", "success");
    setAddForm({ phone: "", name: "", city: "" });
    setAdding(false);
    onFacetsChanged();
    void load(applied, 0);
  }

  async function doPick(random: boolean) {
    const n = Math.floor(Number(pickN));
    if (!Number.isFinite(n) || n < 1 || n > PICK_MAX) {
      setPickError(`العدد بين ١ و${PICK_MAX}.`);
      return;
    }
    setPicking(true);
    setPickError(null);
    setPick(null);
    const r = await call<{ ids: string[]; total: number; sample?: ContactRow[] }>(
      "contacts/pick",
      jsonInit("POST", { filters: applied, limit: n, random }),
    );
    setPicking(false);
    if (!r.ok || !Array.isArray(r.body?.ids)) {
      setPickError(r.ok ? "وصل الاختيار بصيغة غير متوقعة." : r.error);
      return;
    }
    setPick({
      ids: r.body.ids,
      total: typeof r.body.total === "number" ? r.body.total : r.body.ids.length,
      random,
      filters: applied,
      sample: Array.isArray(r.body.sample) ? r.body.sample : undefined,
    });
  }

  async function createCampaignFromPick() {
    if (!pick || pick.ids.length === 0) return;
    const idSet = new Set(pick.ids);
    let sample: ContactRow[] = (pick.sample ?? []).filter((c) => idSet.has(c.id)).slice(0, 3);
    let sampleIsExample = false;
    // the pick never includes opted-out contacts; neither may the rows we look in
    const base: OutreachFilters = withOptOutMode(pick.filters, "hide");
    if (sample.length === 0) {
      if (!pick.random) {
        const r = await call<{ rows: ContactRow[] }>("contacts/search", jsonInit("POST", contactsSearchBody(base, 10, 0)));
        if (r.ok && Array.isArray(r.body?.rows)) sample = r.body.rows.filter((c) => idSet.has(c.id)).slice(0, 3);
      } else {
        sample = (rows ?? []).filter((c) => idSet.has(c.id)).slice(0, 3);
        if (sample.length < 3) {
          const r = await call<{ rows: ContactRow[] }>("contacts/search", jsonInit("POST", contactsSearchBody(base, PAGE, 0)));
          if (r.ok && Array.isArray(r.body?.rows)) {
            const seen = new Set(sample.map((c) => c.id));
            for (const c of r.body.rows) if (idSet.has(c.id) && !seen.has(c.id) && sample.length < 3) sample.push(c);
            if (sample.length === 0) {
              sample = r.body.rows.slice(0, 3);
              sampleIsExample = true;
            }
          }
        }
      }
    }
    onPicked({
      ids: pick.ids,
      total: pick.total,
      filters: pick.filters,
      random: pick.random,
      sample,
      sampleIsExample,
      pickedAt: Date.now(),
    });
  }

  const dirty = !sameFilters(draft, applied);
  // «هم فقط»: the server would pick nobody (20261231_20), so the buttons say why instead.
  // «طلب إيقاف العرض» with the opted-out shown: the pick still leaves them out (see pickNoteOf).
  const pickNote = pickNoteOf(applied);
  const onlyOptedOut = pickNote === "only";
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE, total);

  return (
    <div className="space-y-5">
      <section className={`${card} p-5`}>
        <SectionTitle hint="من أوقف العرض لا يظهر في القائمة إلا إن طلبت ذلك، ولا يدخل أي حملة أبداً.">الفلاتر</SectionTitle>
        <FiltersPanel value={draft} onChange={setDraft} facets={facets} onApply={apply} onReset={resetFilters} dirty={dirty} />
      </section>

      <section className={`${card} p-5`}>
        <SectionTitle
          hint={`يُختار من المطابقين للفلاتر المطبّقة فقط، بعد استبعاد من أوقف العرض، وبحد أقصى ${PICK_MAX} في الحملة الواحدة. «أول N» يتبع ترتيب القائمة.`}
        >
          اختيار دفعة للحملة
        </SectionTitle>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28">
            <label className={labelCls} htmlFor="pick-n">
              العدد
            </label>
            <input id="pick-n" type="number" min={1} max={PICK_MAX} dir="ltr" className={inputCls} value={pickN} onChange={(e) => setPickN(e.target.value)} />
          </div>
          <button type="button" className={btnGhost} disabled={picking || dirty || onlyOptedOut} onClick={() => void doPick(false)}>
            <ListNumbers size={14} /> اختيار أول {pickN || "N"}
          </button>
          <button type="button" className={btnGhost} disabled={picking || dirty || onlyOptedOut} onClick={() => void doPick(true)}>
            <Shuffle size={14} /> اختيار {pickN || "N"} عشوائياً
          </button>
          {dirty ? <span className="text-[11px] text-amber-300">طبّق الفلاتر أولاً؛ الاختيار يتبع الفلاتر المطبّقة.</span> : null}
          {onlyOptedOut && !dirty ? (
            <span className="text-[11px] text-amber-300">القائمة الآن لمن أوقفوا العرض فقط، ولا يُرسل إليهم شيء؛ غيّر «من أوقفوا العرض» لاختيار دفعة.</span>
          ) : null}
          {pickNote === "stop" && !dirty ? (
            <span className="text-[11px] text-amber-300">لا يشمل الاختيار من أوقفوا العرض؛ يُختار ممن طلبوا الإيقاف من أُعيد إلى القائمة فقط، فقد يقل العدد عن القائمة.</span>
          ) : null}
        </div>
        {picking ? <div className="mt-3"><Loading label="جارٍ الاختيار…" /></div> : null}
        {pickError ? <div className="mt-3"><Notice tone="error">{pickError}</Notice></div> : null}
        {pick ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C8A762]/30 bg-[#C8A762]/10 px-4 py-3">
            <p className="text-[13px] text-zinc-200">
              {pick.ids.length === 0 ? (
                "لا يوجد من يطابق الفلاتر ويمكن الإرسال إليه."
              ) : (
                <>
                  اختير <span className="font-bold text-white">{fmtNum(pick.ids.length)}</span> {pick.random ? "عشوائياً" : "من أول القائمة"} من أصل{" "}
                  {fmtNum(pick.total)} يمكن الإرسال إليهم.
                </>
              )}
            </p>
            {pick.ids.length > 0 ? (
              <button type="button" className={btnPrimary} onClick={() => void createCampaignFromPick()}>
                إنشاء حملة لهؤلاء
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className={`${card} p-5`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-white">
            القائمة <span className="text-[12px] font-normal text-zinc-400">({fmtNum(total)} مطابقاً)</span>
          </h2>
          <button type="button" className={btnGhost} onClick={() => setAdding((v) => !v)}>
            <UserPlus size={14} /> إضافة رقم يدوياً
          </button>
        </div>

        {adding ? (
          <div className="mb-4 grid gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/30 p-4 sm:grid-cols-4">
            <div>
              <label className={labelCls} htmlFor="add-phone">
                رقم الجوال
              </label>
              <input id="add-phone" dir="ltr" className={inputCls} placeholder="05XXXXXXXX" value={addForm.phone} onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls} htmlFor="add-name">
                الاسم
              </label>
              <input id="add-name" className={inputCls} value={addForm.name} onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls} htmlFor="add-city">
                المدينة (اختياري)
              </label>
              <input id="add-city" className={inputCls} value={addForm.city} onChange={(e) => setAddForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
            <div className="flex items-end">
              <button type="button" className={btnPrimary} disabled={addBusy} onClick={() => void addContact()}>
                {addBusy ? "جارٍ الحفظ…" : "حفظ"}
              </button>
            </div>
            <p className="text-[11px] leading-5 text-zinc-400 sm:col-span-4">
              لتجربة قالب على رقمك أو رقم المالك قبل الحملة: أضفه هنا، ثم ابحث عنه واختره وحده (العدد ١) وأنشئ له حملة.
            </p>
          </div>
        ) : null}

        {error ? <div className="mb-3"><Notice tone="error">تعذّر تحميل القائمة: {error}</Notice></div> : null}
        {rows === null || (loading && rows.length === 0) ? <Loading /> : null}
        {rows && rows.length === 0 && !loading && !error ? <p className="text-[12px] text-zinc-400">لا توجد جهات اتصال تطابق الفلاتر.</p> : null}

        {rows && rows.length > 0 ? (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[1180px]">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  {["الاسم", "الجوال", "المدينة", "المنطقة", "النوع", "العضوية", "مرات الإرسال", "آخر إرسال", "آخر حالة", "آخر رد", "مسجّل", "الحالة", ""].map((h, i) => (
                    <th key={`${h}-${i}`} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((c) => (
                  <tr key={c.id} className={c.opted_out_at ? "opacity-70" : ""}>
                    <td className={td}>
                      <span className="font-bold text-zinc-200">{c.full_name ?? "—"}</span>
                      {c.office_name ? <span className="block text-[11px] text-zinc-500">{c.office_name}</span> : null}
                    </td>
                    <td className={td}>
                      <PhoneCell phone={c.phone_e164} />
                    </td>
                    <td className={td}>{c.city ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{isRegionCode(c.region) ? REGION_LABELS_AR[c.region].replace(/^منطقة /, "") : "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{kindAr(c)}</td>
                    <td className={td}>{c.membership ?? "—"}</td>
                    <td className={td}>{fmtNum(c.send_count)}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtDay(c.last_sent_at)}
                      {c.last_template ? (
                        <span className="block text-[11px] text-zinc-500" dir="ltr">
                          {c.last_template}
                        </span>
                      ) : null}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {c.last_status ? MESSAGE_STATUS_AR[c.last_status as MessageStatus] ?? c.last_status : "—"}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {c.last_reply_kind ? (
                        <>
                          {REPLY_KIND_AR[c.last_reply_kind as ReplyKind] ?? c.last_reply_kind}
                          <span className="block text-[11px] text-zinc-500">{fmtDay(c.last_reply_at)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={td}>{c.registered ? <Badge tone="green">نعم</Badge> : <span className="text-zinc-500">لا</span>}</td>
                    <td className={td}>
                      {c.opted_out_at ? (
                        <span title={[OPT_OUT_SOURCE_AR[c.opt_out_source ?? ""], fmtDay(c.opted_out_at), c.opt_out_note].filter(Boolean).join(" — ")}>
                          <Badge tone="red">أوقف العرض</Badge>
                        </span>
                      ) : (
                        <Badge tone="zinc">يمكن الإرسال</Badge>
                      )}
                    </td>
                    <td className={td}>
                      {c.opted_out_at ? (
                        <button
                          type="button"
                          disabled={busyRow === c.id}
                          onClick={() => void setOptOut(c, false)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-bold text-zinc-300 hover:bg-white/5 disabled:opacity-50"
                        >
                          <ArrowCounterClockwise size={12} /> إعادة السماح
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyRow === c.id}
                          onClick={() => void setOptOut(c, true)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                        >
                          <Prohibit size={12} /> إيقاف العرض
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {total > 0 ? (
          <div className="mt-3 flex items-center justify-between gap-2 text-[12px] text-zinc-400">
            <span>
              {fmtNum(from)}–{fmtNum(to)} من {fmtNum(total)}
            </span>
            <div className="flex gap-2">
              <button type="button" className={btnGhost} disabled={loading || offset === 0} onClick={() => void load(applied, Math.max(0, offset - PAGE))}>
                <CaretRight size={12} /> السابق
              </button>
              <button type="button" className={btnGhost} disabled={loading || offset + PAGE >= total} onClick={() => void load(applied, offset + PAGE)}>
                التالي <CaretLeft size={12} />
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
