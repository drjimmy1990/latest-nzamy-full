"use client";

/**
 * «حملات واتساب للمحامين» — /dashboard/admin/outreach (2026-12-07).
 *
 * The owner uploads his Saudi lawyer lists (CSV), filters them (region, city,
 * kind, sent before, replies…), picks a batch (e.g. 100 from one region) and
 * sends them an approved WhatsApp template through Zernio — the same number as
 * the sign-up codes. Sending is manual: this page sends one message at a time
 * while it stays open; nothing is scheduled. Plan: D:\nzwt\reports\outreach-PLAN.md.
 *
 * Access: the admin layout's AdminPageGuard (adminNavAccess maps this path to
 * `outreach.manage`: super_admin and the `marketing` role); every route under
 * /api/v1/admin/outreach checks requireStaff("outreach.manage") again.
 *
 * Five tabs, each mounted on first open and then kept (so a filter, a pick or
 * a running send survives a tab switch): الاستيراد، جهات الاتصال، الحملات،
 * الردود والمتابعة، الإعدادات. ?tab=<id> opens one directly.
 */
import { useCallback, useEffect, useState } from "react";
import {
  AddressBook,
  ArrowClockwise,
  ChatCircleDots,
  GearSix,
  Megaphone,
  PaperPlaneTilt,
  UploadSimple,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { call } from "./api";
import { useCampaignSender } from "./useCampaignSender";
import { fmtNum } from "./outreachUi";
import type { Facets, OutreachSettings, PickedSet, TabId } from "./types";
import ImportTab from "./ImportTab";
import ContactsTab from "./ContactsTab";
import CampaignsTab from "./CampaignsTab";
import RepliesTab from "./RepliesTab";
import SettingsTab from "./SettingsTab";
import { Stat } from "./ui";

const TABS: { id: TabId; label: string; icon: React.ElementType }[] = [
  { id: "import", label: "الاستيراد", icon: UploadSimple },
  { id: "contacts", label: "جهات الاتصال", icon: AddressBook },
  { id: "campaigns", label: "الحملات", icon: Megaphone },
  { id: "replies", label: "الردود والمتابعة", icon: ChatCircleDots },
  { id: "settings", label: "الإعدادات", icon: GearSix },
];
const TAB_IDS = TABS.map((t) => t.id) as readonly string[];

export default function OutreachPage() {
  const [tab, setTab] = useState<TabId>("import");
  const [visited, setVisited] = useState<ReadonlySet<TabId>>(() => new Set<TabId>(["import"]));
  const [facets, setFacets] = useState<Facets | null>(null);
  const [facetsError, setFacetsError] = useState<string | null>(null);
  const [settings, setSettings] = useState<OutreachSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  /** GET settings' viewer.superAdmin (owner's note 4: the test numbers are the super admin's). */
  const [superAdmin, setSuperAdmin] = useState(false);
  const [picked, setPicked] = useState<PickedSet | null>(null);
  const [openCampaignId, setOpenCampaignId] = useState<string | null>(null);
  const [contactsPreset, setContactsPreset] = useState<{ includeOptedOut: boolean; at: number } | null>(null);
  const sender = useCampaignSender();

  const go = useCallback((t: TabId) => {
    setTab(t);
    setVisited((v) => (v.has(t) ? v : new Set([...v, t])));
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", t);
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      /* the address bar is a convenience only */
    }
  }, []);

  // ?tab=… (read after mount: no useSearchParams, so no Suspense boundary is needed)
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && TAB_IDS.includes(wanted)) go(wanted as TabId);
  }, [go]);

  const loadFacets = useCallback(async () => {
    const r = await call<Facets>("facets");
    if (r.ok) {
      setFacets(r.body);
      setFacetsError(null);
    } else setFacetsError(r.error);
  }, []);

  const loadSettings = useCallback(async () => {
    const r = await call<{ settings: OutreachSettings; viewer?: { superAdmin?: boolean } }>("settings");
    if (r.ok && r.body?.settings) {
      setSettings(r.body.settings);
      setSuperAdmin(r.body.viewer?.superAdmin === true);
      setSettingsError(null);
    } else setSettingsError(r.ok ? "وصلت الإعدادات بصيغة غير متوقعة." : r.error);
  }, []);

  // The template filter lists the templates already sent: a campaign sent
  // since the page opened must appear when the contacts tab is opened again.
  useEffect(() => {
    if (tab === "contacts") void loadFacets();
  }, [tab, loadFacets]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [f, s] = await Promise.all([
        call<Facets>("facets"),
        call<{ settings: OutreachSettings; viewer?: { superAdmin?: boolean } }>("settings"),
      ]);
      if (!live) return;
      if (f.ok) setFacets(f.body);
      else setFacetsError(f.error);
      if (s.ok && s.body?.settings) {
        setSettings(s.body.settings);
        setSuperAdmin(s.body.viewer?.superAdmin === true);
      } else setSettingsError(s.ok ? "وصلت الإعدادات بصيغة غير متوقعة." : s.error);
    })();
    return () => {
      live = false;
    };
  }, []);

  const running = Object.values(sender.runs).filter((r) => r.running);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <WhatsappLogo size={22} weight="fill" className="text-emerald-400" />
            حملات واتساب للمحامين
          </h1>
          <p className="mt-1 max-w-3xl text-[12px] leading-6 text-zinc-400">
            ارفع قوائم المحامين، واختر منها دفعة بالفلاتر (مثلاً ١٠٠ محامٍ من منطقة واحدة)، وأرسل لهم قالب واتساب معتمداً من رقم المنصة
            نفسه الذي تصل منه رموز التسجيل. الإرسال يدوي: تُرسل هذه الصفحة رسالة واحدة كل بضع ثوانٍ ما دامت مفتوحة، ولا يُرسل شيء آلياً.
            من طلب إيقاف العرض لا تصله رسالة تسويقية بعد ذلك أبداً.
          </p>
        </div>
        <button type="button" onClick={() => void loadFacets()} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[12px] text-zinc-300 hover:bg-white/5">
          <ArrowClockwise size={14} /> تحديث الأرقام
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="جهات الاتصال" value={facets ? fmtNum(facets.total) : "—"} />
        <Stat label="أوقفوا العرض" value={facets ? fmtNum(facets.optedOut) : "—"} tone="red" />
        <Stat label="الحد اليومي لأرقام جديدة" value={settings ? fmtNum(settings.daily_limit) : "—"} />
        <Stat label="الفاصل بين رسالتين" value={settings ? `${(settings.send_interval_ms / 1000).toLocaleString("en-US")} ث` : "—"} />
      </div>
      {facetsError ? <p className="text-[12px] text-red-300">تعذّر تحميل أرقام القوائم: {facetsError}</p> : null}

      {running.length > 0 ? (
        <div className="sticky top-[calc(56px+env(safe-area-inset-top))] z-20 lg:top-0 rounded-xl border border-amber-400/30 bg-amber-950/90 px-4 py-3 text-[12px] leading-6 text-amber-200 shadow-xl backdrop-blur">
          {running.map((r) => (
            <div key={r.campaignId} className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 font-bold">
                <PaperPlaneTilt size={14} weight="fill" className="animate-pulse" />
                جارٍ إرسال «{r.campaignName}»: أُرسلت {fmtNum(r.sentOk)}، فشلت {fmtNum(r.failed)}
                {r.remaining !== null ? `، بقي ${fmtNum(r.remaining)}` : ""}.
              </p>
              {tab !== "campaigns" || openCampaignId !== r.campaignId ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpenCampaignId(r.campaignId);
                    go("campaigns");
                  }}
                  className="rounded-lg border border-amber-300/30 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/10"
                >
                  عرض الحملة
                </button>
              ) : null}
            </div>
          ))}
          <p className="mt-1 text-[11px] text-amber-300/90">
            لا تغلق هذه الصفحة ولا تنتقل منها إلى صفحة أخرى في لوحة الإدارة حتى ينتهي الإرسال أو توقفه، وأبقِ التبويب ظاهراً: المتصفح يبطئ
            التبويبات المخفية. التنقل بين تبويبات هذه الصفحة لا يوقف الإرسال.
          </p>
        </div>
      ) : null}

      <nav className="flex flex-wrap gap-1 border-b border-white/[0.06] pb-0.5" role="tablist" aria-label="أقسام حملات واتساب">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => go(t.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-t-xl px-3.5 py-2 text-[12px] font-bold transition-colors ${
              tab === t.id ? "border-b-2 border-[#C8A762] text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <t.icon size={14} />
            {t.label}
          </button>
        ))}
      </nav>

      {visited.has("import") ? (
        <div hidden={tab !== "import"} role="tabpanel">
          <ImportTab onImported={() => void loadFacets()} />
        </div>
      ) : null}
      {visited.has("contacts") ? (
        <div hidden={tab !== "contacts"} role="tabpanel">
          <ContactsTab
            facets={facets}
            onFacetsChanged={() => void loadFacets()}
            preset={contactsPreset}
            onPicked={(p) => {
              setPicked(p);
              setOpenCampaignId(null);
              go("campaigns");
            }}
          />
        </div>
      ) : null}
      {visited.has("campaigns") ? (
        <div hidden={tab !== "campaigns"} role="tabpanel">
          <CampaignsTab
            picked={picked}
            clearPicked={() => setPicked(null)}
            settings={settings}
            settingsError={settingsError}
            sender={sender}
            openId={openCampaignId}
            setOpenId={setOpenCampaignId}
            goToContacts={() => go("contacts")}
          />
        </div>
      ) : null}
      {visited.has("replies") ? (
        <div hidden={tab !== "replies"} role="tabpanel">
          <RepliesTab
            facets={facets}
            onShowOptedOut={() => {
              setContactsPreset({ includeOptedOut: true, at: Date.now() });
              go("contacts");
            }}
          />
        </div>
      ) : null}
      {visited.has("settings") ? (
        <div hidden={tab !== "settings"} role="tabpanel">
          <SettingsTab
            settings={settings}
            loadError={settingsError}
            onReload={() => void loadSettings()}
            superAdmin={superAdmin}
            onSaved={(s) => {
              setSettings(s);
              setSettingsError(null);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
