"use client";

/**
 * «الفريق» for a government body and for an association (B 5.7, owner v10,
 * 19 Dec 2026): the company team page (src/app/dashboard/business/team) over
 * /api/v1/{government,ngo}/members. The owner invites by e-mail or mobile; the
 * person accepts from his own home (PendingInvitationsBanner), and until then
 * his name is not shown. The plan's number of users is shown as the server
 * says it, and held by the database.
 *
 * Colours: zinc / slate only (globals.css turns gray-50/100/200 into dark surfaces).
 */

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { CaretDown, CheckCircle, Envelope, PauseCircle, PlayCircle, Plus, Trash, UserPlus, Users, Warning, X } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import EmptyState from "@/components/ui/EmptyState";
import LimitRefusalLink from "@/components/limits/LimitRefusalLink";
import { useUser } from "@/hooks/useUser";
import { listViewState, itemsOf } from "@/lib/services/listRead";
import { GOVERNMENT_SEATS_FULL_AR } from "@/lib/api/dbErrorCore";
import {
  getPublicEntityTeam,
  invitePublicEntityMember,
  updatePublicEntityMember,
  type PublicEntityMember,
  type PublicEntityTeamRead,
} from "@/lib/services/publicEntityMembersService";
import {
  PUBLIC_ENTITY,
  parseInviteContact,
  publicEntityRoleLabel,
  publicEntityRoles,
  usersFull,
  usersLineAr,
  type PublicEntityKind,
} from "@/lib/entityMembers/publicEntityMembers";

const STATUS: Record<PublicEntityMember["status"], { label: string; dot: string; text: string }> = {
  active: { label: "نشط", dot: "bg-emerald-400", text: "text-emerald-600 dark:text-emerald-400" },
  invited: { label: "بانتظار القبول", dot: "bg-amber-400", text: "text-amber-600 dark:text-amber-400" },
  suspended: { label: "معلَّق", dot: "bg-orange-400", text: "text-orange-600 dark:text-orange-400" },
  removed: { label: "مُزال", dot: "bg-zinc-400", text: "text-zinc-500 dark:text-zinc-400" },
};

const CARD = "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)] dark:border-white/[0.06] dark:bg-zinc-900/60 dark:shadow-none";
const FIELD = "w-full rounded-xl border px-3 py-2.5 text-sm outline-none transition-colors bg-zinc-50 border-zinc-200 text-zinc-800 placeholder:text-zinc-400 focus:border-royal/60 disabled:opacity-60 dark:bg-zinc-800 dark:border-white/[0.08] dark:text-zinc-100 dark:placeholder:text-zinc-500";
const PRIMARY = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold bg-[#0B3D2E] text-white hover:bg-[#0a3328] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed";
const QUIET = "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer bg-zinc-100 text-zinc-600 hover:bg-zinc-200 disabled:opacity-60 disabled:cursor-not-allowed dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700";
const DANGER = "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold cursor-pointer bg-red-500/10 text-red-600 hover:bg-red-500/20 disabled:opacity-60 dark:text-red-400";

function dateAr(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("ar-SA", { year: "numeric", month: "long", day: "numeric" });
}

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function RoleSelect({ kind, id, value, disabled, className, onChange, label }: {
  kind: PublicEntityKind; id?: string; value: string; disabled: boolean; className: string; onChange: (role: string) => void; label?: string;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <select id={id} aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={`${className} appearance-none cursor-pointer pl-8`}>
        {Object.entries(publicEntityRoles(kind)).map(([role, text]) => (
          <option key={role} value={role}>{text}</option>
        ))}
      </select>
      <CaretDown size={12} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
    </div>
  );
}

function InviteDialog({ kind, onClose, onSent }: { kind: PublicEntityKind; onClose: () => void; onSent: () => void }) {
  const { isDark } = useTheme();
  const ids = useId();
  const [contact, setContact] = useState("");
  const [role, setRole] = useState(Object.keys(publicEntityRoles(kind))[0]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInviteContact(contact);
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    setError("");
    try {
      await invitePublicEntityMember(kind, { contact: parsed.value, role });
      setSent(true);
      onSent();
    } catch (err) {
      setError(messageOf(err, "تعذّر إرسال الدعوة."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-sm sm:items-center" dir="rtl">
      <div role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`} className={`w-full max-w-md overflow-hidden rounded-3xl shadow-2xl ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-zinc-100"}`}>
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-6 py-5 dark:border-white/[0.07]">
          <div>
            <h2 id={`${ids}-title`} className="text-[15px] font-bold text-zinc-800 dark:text-white">دعوة عضو</h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">لمن لديه حساب فرد أو محامٍ على المنصّة.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-100 cursor-pointer dark:text-zinc-400 dark:hover:bg-white/[0.07]">
            <X size={15} />
          </button>
        </div>
        {sent ? (
          <div className="space-y-3 p-8 text-center" role="status">
            <CheckCircle size={40} weight="fill" className="mx-auto text-emerald-500" />
            <p className="text-[15px] font-bold text-zinc-800 dark:text-white">أُرسلت الدعوة</p>
            <p className="text-[12px] leading-6 text-zinc-500 dark:text-zinc-400">تظهر للمدعوّ في لوحته، ولا ينضمّ قبل أن يقبلها بنفسه.</p>
            <button type="button" autoFocus onClick={onClose} className={PRIMARY}>تم</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 p-6" noValidate>
            <div>
              <label htmlFor={`${ids}-contact`} className="mb-1 block text-[11px] font-bold text-zinc-500 dark:text-zinc-400">البريد الإلكتروني أو رقم الجوال المؤكَّد</label>
              <input id={`${ids}-contact`} autoFocus dir="ltr" autoComplete="off" value={contact} disabled={busy} onChange={(e) => setContact(e.target.value)} placeholder="name@example.sa / 05xxxxxxxx" className={FIELD} />
            </div>
            <div>
              <label htmlFor={`${ids}-role`} className="mb-1 block text-[11px] font-bold text-zinc-500 dark:text-zinc-400">الدور</label>
              <RoleSelect kind={kind} id={`${ids}-role`} value={role} disabled={busy} onChange={setRole} className={FIELD} />
            </div>
            {error && (
              <p role="alert" className="flex flex-wrap items-center gap-1 text-[12px] leading-6 text-red-600 dark:text-red-400">
                <Warning size={12} aria-hidden /> {error} <LimitRefusalLink message={error} />
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={`${PRIMARY} flex-1`}>
                <UserPlus size={15} aria-hidden /> {busy ? "جارٍ الإرسال…" : "إرسال الدعوة"}
              </button>
              <button type="button" onClick={onClose} disabled={busy} className={`${QUIET} px-4 text-[13px]`}>إلغاء</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function MemberCard({ kind, m, onChanged }: { kind: PublicEntityKind; m: PublicEntityMember; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const status = STATUS[m.status] ?? STATUS.removed;
  const who = m.displayName ?? m.contactHint ?? "الاسم غير متاح";
  const invited = m.status === "invited";

  const write = async (patch: Parameters<typeof updatePublicEntityMember>[2]) => {
    setBusy(true);
    setError("");
    try {
      await updatePublicEntityMember(kind, m.id, patch);
      setConfirming(false);
      await onChanged();
    } catch (err) {
      setError(messageOf(err, "تعذّر حفظ التعديل."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`${CARD} min-w-0 space-y-3 p-5`}>
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <div aria-hidden className="flex h-11 w-11 items-center justify-center rounded-2xl bg-royal text-sm font-bold text-white">{(m.displayName ?? "؟").charAt(0)}</div>
          <span aria-hidden className={`absolute -bottom-0.5 -left-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-zinc-900 ${status.dot}`} />
        </div>
        <div className="min-w-0">
          <p dir={m.displayName ? undefined : "ltr"} className="truncate text-right text-[14px] font-bold text-slate-800 dark:text-zinc-100">{who}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-md bg-royal/10 px-1.5 py-0.5 font-bold text-royal dark:text-blue-300">{publicEntityRoleLabel(kind, m.role)}</span>
            <span className={`font-semibold ${status.text}`}>{status.label}</span>
          </p>
        </div>
      </div>
      {m.email && (
        <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
          <Envelope size={11} aria-hidden className="shrink-0" /> <span dir="ltr" className="truncate">{m.email}</span>
        </p>
      )}
      <p className="text-[11px] leading-5 text-slate-500 dark:text-zinc-400">
        {invited
          ? `دُعي في ${dateAr(m.invitedAt)}. يظهر اسمه بعد أن يقبل.`
          : !m.acceptedAt ? "انتهت الدعوة دون قبول."
            : m.status === "removed" ? "انتهت عضويته. يعود بدعوة جديدة يقبلها." : `عضو منذ ${dateAr(m.acceptedAt)}`}
      </p>
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
          <Warning size={11} aria-hidden /> {error} <LimitRefusalLink message={error} />
        </p>
      )}
      {m.status !== "removed" && (
        <div className="flex flex-wrap items-center gap-2">
          {!invited && !confirming && (
            <>
              <RoleSelect kind={kind} label={`دور ${who}`} value={m.role} disabled={busy} onChange={(role) => { if (role !== m.role) void write({ role }); }}
                className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold outline-none bg-zinc-50 border-zinc-200 text-zinc-700 disabled:opacity-60 dark:bg-zinc-800 dark:border-white/[0.08] dark:text-zinc-200" />
              <button type="button" disabled={busy} className={QUIET} onClick={() => void write({ status: m.status === "suspended" ? "active" : "suspended" })}>
                {m.status === "suspended" ? <PlayCircle size={13} aria-hidden /> : <PauseCircle size={13} aria-hidden />} {m.status === "suspended" ? "تفعيل" : "تعليق"}
              </button>
            </>
          )}
          {confirming ? (
            <>
              <button type="button" autoFocus disabled={busy} className={`${DANGER} flex-1`} onClick={() => void write({ status: "removed" })}>{invited ? "تأكيد إلغاء الدعوة" : "تأكيد الإزالة"}</button>
              <button type="button" disabled={busy} className={QUIET} onClick={() => setConfirming(false)}>تراجع</button>
            </>
          ) : (
            <button type="button" disabled={busy} className={DANGER} onClick={() => setConfirming(true)}>
              <Trash size={12} aria-hidden /> {invited ? "إلغاء الدعوة" : "إزالة من الفريق"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function PublicEntityTeam({ kind }: { kind: PublicEntityKind }) {
  const { userType, loading: userLoading } = useUser();
  const isAdmin = !userLoading && userType === "admin";
  const the = PUBLIC_ENTITY[kind].theNameAr;
  const [loading, setLoading] = useState(true);
  const [read, setRead] = useState<PublicEntityTeamRead | null>(null);
  const [inviting, setInviting] = useState(false);

  // After an edit the list is read again in place, without the loading state.
  const refresh = useCallback(async () => setRead(await getPublicEntityTeam(kind)), [kind]);
  const load = useCallback(async () => {
    setLoading(true);
    await refresh();
    setLoading(false);
  }, [refresh]);
  useEffect(() => {
    if (!userLoading && !isAdmin) void load();
  }, [load, userLoading, isAdmin]);

  if (isAdmin) {
    return (
      <div className={`${CARD} mx-auto max-w-[1200px] px-6 py-12 text-center`} dir="rtl" role="status">
        <p className="text-base font-bold text-slate-800 dark:text-zinc-200">هذه الصفحة لحساب {the}</p>
        <p className="mt-2 text-sm text-slate-500 dark:text-zinc-400">حساب الإدارة ليس له فريق هنا. لمراجعة حساب عميل افتحه من إدارة المستخدمين.</p>
      </div>
    );
  }

  const view = listViewState(loading, read?.list ?? null);
  const members = itemsOf(read?.list ?? null);
  const users = read?.users ?? null;
  const full = usersFull(users);
  const canInvite = read?.ready === true && !full;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5" dir="rtl">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h1 className="mb-1 text-2xl font-bold text-slate-800 dark:text-white" style={{ fontFamily: "var(--font-brand)" }}>فريق {the}</h1>
          <p className="text-sm leading-6 text-slate-500 dark:text-zinc-400">
            ادعُ أعضاءكم بالبريد أو الجوال. ينضمّ العضو بعد أن يقبل، ويمكنه حينها شغل مقعد من{" "}
            <Link href={`/dashboard/${kind}/library-seats`} className="font-bold text-[#0B3D2E] underline underline-offset-2 dark:text-emerald-400">مقاعد المكتبة</Link>{" "}
            وفق شروطها. لا يطّلع الأعضاء على طلبات {the} ولا تطّلعون على طلباتهم.
          </p>
        </div>
        {view !== "unreadable" && view !== "loading" && (
          <button type="button" onClick={() => setInviting(true)} disabled={!canInvite} className={`${PRIMARY} shrink-0`}>
            <Plus size={15} weight="bold" aria-hidden /> دعوة عضو
          </button>
        )}
      </div>

      {(view === "ready" || view === "empty") && (read?.ready === false || usersLineAr(users)) && (
        <p role="status" className={`${CARD} px-4 py-3 text-[12px] leading-6 text-slate-600 dark:text-zinc-300`}>
          {read?.ready === false ? "دعوة الأعضاء غير مفعّلة بعد." : usersLineAr(users)}{" "}
          {full && <LimitRefusalLink message={GOVERNMENT_SEATS_FULL_AR} />}
        </p>
      )}

      {view === "loading" ? (
        <div className={`${CARD} space-y-2 p-4`} role="status" aria-label="جارٍ تحميل الفريق">
          {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.04]" />)}
        </div>
      ) : view === "unreadable" ? (
        <div className={`${CARD} space-y-3 p-6 text-center`} role="alert">
          <Warning size={26} weight="duotone" aria-hidden className="mx-auto text-red-500" />
          <p className="text-[14px] font-bold text-slate-700 dark:text-zinc-200">تعذّرت قراءة فريق {the}</p>
          <p className="text-[12px] text-slate-500 dark:text-zinc-400">هذه ليست قائمة فارغة، فقد يكون فيها أعضاء لم تُقرأ بياناتهم بعد.</p>
          <button type="button" onClick={() => void load()} className={PRIMARY}>إعادة المحاولة</button>
        </div>
      ) : view === "empty" ? (
        <EmptyState icon={<Users />} title="لا يوجد أعضاء بعد" description={`ادعُ زملاءك المسجّلين على المنصّة إلى فريق ${the}.`}
          action={canInvite ? { label: "دعوة عضو", onClick: () => setInviting(true) } : undefined} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => <MemberCard key={m.id} kind={kind} m={m} onChanged={refresh} />)}
        </ul>
      )}

      {inviting && <InviteDialog kind={kind} onClose={() => setInviting(false)} onSent={() => void refresh()} />}
    </div>
  );
}
