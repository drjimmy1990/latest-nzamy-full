"use client";

/**
 * «الحملات» — the new-campaign form (when contacts were picked), the list of
 * campaigns with their counts per status, and one campaign's page.
 *   GET campaigns → { campaigns: (campaign & { counts })[], sent24h, dailyLimit }
 * (the room left today, shown before a create). After a create, the campaign's
 * page opens with a notice of who was left out (review C3: already sent this
 * template, opted out, deleted).
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, PaperPlaneTilt } from "@phosphor-icons/react";
import { callIdempotent } from "./api";
import CampaignCreate from "./CampaignCreate";
import CampaignDetail from "./CampaignDetail";
import TemplatesPreview from "./TemplatesPreview";
import { CAMPAIGN_STATUS_AR, campaignProgress, createdSkippedNote, fmtDateTime, fmtNum } from "./outreachUi";
import type { CampaignSender } from "./useCampaignSender";
import type { Campaign, OutreachSettings, PickedSet } from "./types";
import { Badge, CAMPAIGN_TONE, Loading, Notice, btnGhost, btnPrimary, card, td, th } from "./ui";

type Props = {
  picked: PickedSet | null;
  clearPicked: () => void;
  settings: OutreachSettings | null;
  settingsError: string | null;
  sender: CampaignSender;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  goToContacts: () => void;
};

export default function CampaignsTab({ picked, clearPicked, settings, settingsError, sender, openId, setOpenId, goToContacts }: Props) {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [sent24h, setSent24h] = useState<number | null>(null);
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  const [created, setCreated] = useState<{ id: string; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await callIdempotent<{ campaigns: Campaign[]; sent24h?: number; dailyLimit?: number }>("campaigns");
    if (r.ok && Array.isArray(r.body?.campaigns)) {
      setCampaigns(r.body.campaigns);
      setSent24h(typeof r.body.sent24h === "number" ? r.body.sent24h : null);
      setDailyLimit(typeof r.body.dailyLimit === "number" ? r.body.dailyLimit : null);
      setError(null);
    } else {
      setError(r.ok ? "وصلت قائمة الحملات بصيغة غير متوقعة." : r.error);
      setCampaigns((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (openId) {
    return (
      <div className="space-y-4">
        {created && created.id === openId ? <Notice tone="info">{created.note}</Notice> : null}
        <CampaignDetail
          key={openId}
          id={openId}
          sender={sender}
          onBack={() => {
            setCreated(null);
            setOpenId(null);
            void load();
          }}
          onChanged={() => void load()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {picked ? (
        <CampaignCreate
          picked={picked}
          clearPicked={clearPicked}
          settings={settings}
          sent24h={sent24h}
          dailyLimit={dailyLimit}
          goToContacts={goToContacts}
          onCreated={(c, skipped) => {
            const note = createdSkippedNote(skipped);
            setCreated(note ? { id: c.id, note } : null);
            void load();
            setOpenId(c.id);
          }}
        />
      ) : (
        <section className={`${card} flex flex-wrap items-center justify-between gap-3 p-5`}>
          <p className="text-[12px] leading-6 text-zinc-400">
            لإنشاء حملة: اختر دفعة من تبويب «جهات الاتصال» بالفلاتر (مثلاً ١٠٠ من منطقة واحدة)، ثم «إنشاء حملة لهؤلاء».
          </p>
          <button type="button" className={btnPrimary} onClick={goToContacts}>
            <PaperPlaneTilt size={14} /> اختيار المستلمين
          </button>
        </section>
      )}
      {picked ? null : <TemplatesPreview />}
      {settingsError ? <Notice tone="warn">تعذّر تحميل الإعدادات (الحد اليومي والفاصل): {settingsError}</Notice> : null}

      <section className={`${card} p-5`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-white">الحملات</h2>
          <button type="button" className={btnGhost} onClick={() => void load()}>
            <ArrowClockwise size={14} /> تحديث
          </button>
        </div>
        {campaigns === null ? <Loading /> : null}
        {error ? <p className="mb-2 text-[12px] text-red-300">تعذّر تحميل الحملات: {error}</p> : null}
        {campaigns && campaigns.length === 0 && !error ? <p className="text-[12px] text-zinc-400">لا توجد حملات بعد.</p> : null}
        {campaigns && campaigns.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  {["الحملة", "القالب", "الحالة", "الإجمالي", "في الانتظار", "أُرسلت", "وصلت", "قُرئت", "فشلت", "تُخطّيت", "أُنشئت", ""].map((h, i) => (
                    <th key={`${h}-${i}`} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {campaigns.map((c) => {
                  const p = campaignProgress(c.counts, c.total);
                  const run = sender.runs[c.id];
                  return (
                    <tr key={c.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => setOpenId(c.id)}>
                      <td className={td}>
                        <span className="font-bold text-zinc-200">{c.name}</span>
                      </td>
                      <td className={td}>
                        <span dir="ltr" className="font-mono text-[11px]">
                          {c.template_name}
                        </span>
                      </td>
                      <td className={td}>
                        <Badge tone={CAMPAIGN_TONE[c.status] ?? "zinc"}>{CAMPAIGN_STATUS_AR[c.status] ?? c.status}</Badge>
                        {run?.running ? <span className="ms-1 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-400" title="تُرسل الآن من هذه الصفحة" /> : null}
                      </td>
                      <td className={td}>{fmtNum(c.total)}</td>
                      <td className={td}>{fmtNum(p.waiting)}</td>
                      <td className={td}>{fmtNum(p.sentOk)}</td>
                      <td className={td}>{fmtNum(p.delivered)}</td>
                      <td className={td}>{fmtNum(p.read)}</td>
                      <td className={td}>{fmtNum(p.failed)}</td>
                      <td className={td}>{fmtNum(p.skipped)}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(c.created_at)}</td>
                      <td className={td}>
                        <button
                          type="button"
                          className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#C8A762] hover:bg-white/5"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenId(c.id);
                          }}
                        >
                          فتح
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
