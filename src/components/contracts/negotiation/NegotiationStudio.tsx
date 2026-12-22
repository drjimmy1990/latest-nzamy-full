"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { DealForm } from "@/components/contracts/negotiation/NegotiationForms";
import { NegotiationRoom } from "@/components/contracts/negotiation/NegotiationRoom";
import { negotiationsApi, type Reply } from "@/components/contracts/negotiation/negotiationApi";
import type { NegotiationLine, NegotiationView } from "@/lib/ai/negotiationStore";
import { BLANK_SHEET, NEGOTIATION_PAGE } from "@/lib/contracts/negotiation";

/** «مفاوض العقود»: his negotiations, or the one the address names. Nothing is offered on one before it was read: its first round is the paid one. */
export default function NegotiationStudio({ id, isDark }: { id: string | null; isDark: boolean }) {
  return id ? <One key={id} id={id} isDark={isDark} /> : <All isDark={isDark} />;
}

/** What the server answers, read once and again at his word. */
function useReply<T>(id: string | null): [Reply<T> | null, () => void] {
  const [reply, setReply] = useState<Reply<T> | null>(null);
  const read = useCallback(() => void negotiationsApi<T>("GET", id).then(setReply), [id]);
  useEffect(() => { void Promise.resolve().then(read); }, [read]);
  return [reply, () => { setReply(null); read(); }];
}

function Unread({ reply, again, isDark }: { reply: Extract<Reply<unknown>, { ok: false }> | null; again: () => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  if (!reply) return <p aria-busy="true" className={ui.muted}>جارٍ التحميل…</p>;
  return (
    <div role="alert" className={`${ui.card} space-y-2`}>
      <p className={ui.error}>{reply.status === 404 ? "لا توجد مفاوضة محفوظة بهذا العنوان" : reply.error}</p>
      {reply.status === 404
        ? <Link href={NEGOTIATION_PAGE} className={ui.button}>مفاوضاتك</Link>
        : reply.code !== "not_ready" && <button type="button" className={ui.button} onClick={again}>إعادة المحاولة</button>}
    </div>
  );
}

function One({ id, isDark }: { id: string; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const router = useRouter();
  const [reply, again] = useReply<NegotiationView>(id);
  if (!reply?.ok) return <Unread reply={reply} again={again} isDark={isDark} />;
  return (
    <div className="space-y-4">
      <Link href={NEGOTIATION_PAGE} className={`${ui.button} print:hidden`}>كل المفاوضات</Link>
      <NegotiationRoom id={id} view={reply.body} onDeleted={() => router.replace(NEGOTIATION_PAGE)} isDark={isDark} />
    </div>
  );
}

function All({ isDark }: { isDark: boolean }) {
  const ui = stagedUi(isDark);
  const router = useRouter();
  const [reply, again] = useReply<{ negotiations: NegotiationLine[] }>(null);
  if (!reply?.ok) return <Unread reply={reply} again={again} isDark={isDark} />;
  const { negotiations } = reply.body;
  return (
    <div className="space-y-4">
      {negotiations.length > 0 && (
        <section className={`${ui.card} space-y-3`}>
          <h2 className={ui.title}>مفاوضاتك</h2>
          <ul className="space-y-2">
            {negotiations.map((n) => (
              <li key={n.id}>
                <Link href={`${NEGOTIATION_PAGE}?c=${n.id}`} className={`block ${ui.inner} focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]`}>
                  <span className={`block font-bold ${ui.body}`}>{n.party}{n.other && ` — أمام ${n.other}`}</span>
                  <span className={ui.muted}>
                    {[n.contract_type, `مفتوح ${n.open.toLocaleString("ar-SA")}`, `متفق ${n.agreed.toLocaleString("ar-SA")}`, `آخر تعديل ${new Date(n.updatedAt).toLocaleDateString("ar-SA", { dateStyle: "medium" })}`].filter(Boolean).join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.title}>مفاوضة جديدة</h2>
        <DealForm
          start={BLANK_SHEET} submit="ابدأ المفاوضة" isDark={isDark}
          onSave={async (deal) => {
            const made = await negotiationsApi<{ id: string }>("POST", null, { sheet: { ...BLANK_SHEET, ...deal } });
            if (!made.ok) return made.error;
            router.push(`${NEGOTIATION_PAGE}?c=${made.body.id}`);
            return null;
          }}
        />
        <p className={ui.muted}>لا تُخصم نقاط عند إنشاء المفاوضة، بل مع جولتها الأولى. ولك أن تبدأها من تقرير مراجعة عقدك، فتنتقل بنوده الحرجة دون رفع جديد.</p>
      </section>
    </div>
  );
}
