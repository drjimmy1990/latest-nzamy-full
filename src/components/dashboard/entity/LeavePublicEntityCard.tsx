"use client";

/**
 * The member's own way out of a government body or an association (B 5.7,
 * owner v10, 19 Dec 2026), beside «مغادرة المكتب» in the settings. Drawn only
 * for who is a member, active or suspended; a failed read is said, not hidden.
 */

import { useCallback, useEffect, useState } from "react";
import { SignOut, Spinner } from "@phosphor-icons/react";
import { getMyPublicEntities, leavePublicEntity, type MyPublicEntity } from "@/lib/services/publicEntityMembersService";
import { PUBLIC_ENTITY } from "@/lib/entityMembers/publicEntityMembers";
import { itemsOf, type ListRead } from "@/lib/services/listRead";

export default function LeavePublicEntityCard({ card }: { card: string }) {
  const [read, setRead] = useState<ListRead<MyPublicEntity> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setRead(await getMyPublicEntities()), []);
  useEffect(() => { void load(); }, [load]);

  if (!read) return null;
  const mine = itemsOf(read);
  if (read.ok && mine.length === 0) return null;

  async function leave(entity: MyPublicEntity) {
    const name = entity.name ?? PUBLIC_ENTITY[entity.kind].nameAr;
    if (!window.confirm(
      `إنهاء عضويتك في «${name}»:\n\n` +
      "• تُزال من فريقها، ولا تعود إلا بدعوة جديدة تقبلها.\n" +
      "• يتوقف مقعد المكتبة الذي أسندته إليك الجهة، إن وُجد.\n" +
      "• طلباتك وملفاتك في حسابك تبقى لك.\n\n" +
      "هل تريد المتابعة؟",
    )) return;
    setBusy(entity.entityId);
    setError(null);
    try {
      await leavePublicEntity(entity.kind, entity.entityId);
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "تعذّر إنهاء العضوية.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={`${card} p-5 space-y-3`} dir="rtl" aria-labelledby="leave-entity-title">
      <h2 id="leave-entity-title" className="text-base font-black text-slate-700 dark:text-zinc-200">عضوياتك في الجهات والجمعيات</h2>
      {!read.ok ? (
        <p role="alert" className="text-xs text-slate-500 dark:text-zinc-400">
          تعذّرت قراءة عضوياتك الآن.{" "}
          <button type="button" onClick={() => void load()} className="font-bold underline underline-offset-2">إعادة المحاولة</button>
        </p>
      ) : (
        <ul className="space-y-2">
          {mine.map((entity) => (
            <li key={`${entity.kind}:${entity.entityId}`} className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-sm text-slate-700 dark:text-zinc-300">
                <span className="font-bold">{entity.name ?? (entity.suspended ? PUBLIC_ENTITY[entity.kind].nameAr : `${PUBLIC_ENTITY[entity.kind].nameAr} (تعذّرت قراءة الاسم)`)}</span>{" "}
                <span className="text-xs text-slate-500 dark:text-zinc-400">{entity.roleLabel}{entity.suspended ? " · عضويتك موقوفة" : ""}</span>
              </p>
              <button type="button" disabled={busy !== null} onClick={() => void leave(entity)} aria-label={`إنهاء عضويتي في ${entity.name ?? PUBLIC_ENTITY[entity.kind].nameAr}`}
                className="flex items-center gap-1.5 rounded-xl border border-red-200 px-4 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10">
                {busy === entity.entityId ? <Spinner size={14} className="animate-spin" aria-hidden /> : <SignOut size={14} aria-hidden />} إنهاء العضوية
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs font-semibold text-red-500">{error}</p>}
    </section>
  );
}
