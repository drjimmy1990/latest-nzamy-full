"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { ShieldCheck, LockSimple, BookOpenText, Devices, ShieldWarning } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import LibraryLocksPanel from "./LibraryLocksPanel";
import LibraryActivityPanel from "./LibraryActivityPanel";
import LibraryDevicesPanel from "./LibraryDevicesPanel";
import LibraryProtectionPanel from "./LibraryProtectionPanel";
import TwoFactorPanel from "./TwoFactorPanel";
import RestrictedCasesPanel from "./RestrictedCasesPanel";
import AdminMfaOffBanner from "@/components/admin/AdminMfaOffBanner";

// "library_activity" (20261031_10) and "library_locks" (owner note ١٣ C09,
// public.library_security_locks) are real and read the database. Owner v9
// (OWN16-06, 16 Dec 2026): only sections that read real data are listed. The
// four placeholder tabs S6-T19 had emptied were dropped, because nothing in
// the system collects that data; a section returns here once it is built.
// "library_devices" — the device limit: owner ٤٢٧ (20261108_20), the whole account since l19 (owner ٢٣٣, 20261209_40).
// "library_protection" — batch l11 (20261201_30): the non-subscriber view
// cap, the verified crawlers, the sequential / parallel reading alerts.
type SecTab = "library_activity"|"library_locks"|"library_devices"|"library_protection"|"two_factor"|"restricted_cases";
const SEC_TABS: readonly SecTab[] = ["library_activity","library_locks","library_devices","library_protection","two_factor","restricted_cases"];

export default function SecurityPage() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<SecTab>("library_activity");
  // ?tab=… — the admins' notifications link straight to a tab. Read after
  // mount (no useSearchParams, so the page needs no Suspense boundary).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && (SEC_TABS as readonly string[]).includes(wanted)) setTab(wanted as SecTab);
  }, []);

  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  const TABS:{id:SecTab;label:string;icon:React.ElementType}[] = [
    { id:"library_activity", label:"نشاط المكتبة", icon:BookOpenText },
    { id:"library_locks", label:"قفل المكتبة", icon:LockSimple },
    { id:"library_devices", label:"حد الأجهزة", icon:Devices },
    { id:"library_protection", label:"حماية المكتبة من السحب", icon:ShieldWarning },
    // Owner item 18 (batch l7): the staff member's own two-step state.
    { id:"two_factor", label:"التحقق بخطوتين", icon:ShieldCheck },
    // l16 (owner س٢١٦): restricted firm cases — metadata only + emergency access.
    { id:"restricted_cases", label:"القضايا المقيّدة", icon:LockSimple },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-5" dir="rtl">
      <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}>
        <h1 className={`text-xl font-bold mb-1 ${isDark?"text-white":"text-slate-800"}`}>الأمان والحماية</h1>
        <p className={`text-[12px] ${isDark?"text-zinc-500":"text-slate-400"}`}>نشاط المكتبة وأقفالها، وحدّ الأجهزة، والتحقق بخطوتين، والقضايا المقيّدة</p>
      </motion.div>

      {/* l14: admin two-step sign-in not enforced — shown above every tab */}
      <AdminMfaOffBanner showLink={tab !== "two_factor"} />

      {/* Tabs */}
      <div className={`flex gap-1 overflow-x-auto border-b pb-0.5 ${isDark?"border-white/[0.06]":"border-slate-100"}`}>
        {TABS.map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)}
            className={`flex shrink-0 items-center gap-1.5 px-3 py-2 text-[11px] font-bold rounded-t-xl transition-all ${
              tab===t.id?isDark?"text-white border-b-2 border-[#C8A762]":"text-slate-800 border-b-2 border-[#0B3D2E]"
              :isDark?"text-zinc-500":"text-slate-400"
            }`}>
            <t.icon size={13}/>{t.label}
          </button>
        ))}
      </div>

      {tab==="library_activity" && <LibraryActivityPanel isDark={isDark} card={card} />}
      {tab==="library_locks" && <LibraryLocksPanel isDark={isDark} card={card} />}
      {tab==="library_devices" && <LibraryDevicesPanel isDark={isDark} card={card} />}
      {tab==="library_protection" && <LibraryProtectionPanel isDark={isDark} card={card} />}
      {tab==="two_factor" && <TwoFactorPanel isDark={isDark} card={card} />}
      {tab==="restricted_cases" && <RestrictedCasesPanel isDark={isDark} card={card} />}
    </div>
  );
}
