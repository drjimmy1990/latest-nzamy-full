"use client";

/**
 * OfficialProfilesCard — the platform's official accounts (owner ٢٥٨, batch
 * seo3): one platform_settings row, official_profiles, written through PATCH
 * /api/v1/admin/settings (validated + audited there). Per platform an
 * address and an «مفعّل» switch; only switched-on entries reach the home
 * page's search-engine data (Organization sameAs) and the «تابعنا على» icons
 * of /contact, within about five minutes. Nothing is on until the admin
 * switches it on.
 */

import { useEffect, useState } from "react";
import { FloppyDisk, ShareNetwork, SpinnerGap } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import {
  OFFICIAL_PROFILE_PLATFORMS,
  OFFICIAL_PROFILES_KEY,
  officialProfilesSettingIssue,
  type OfficialProfilePlatform,
} from "@/lib/publicSeo/officialProfiles";

type Entry = { url: string; active: boolean };
type Form = Record<OfficialProfilePlatform, Entry>;
type Status = { ok: boolean; text: string } | null;

function emptyForm(): Form {
  const out = {} as Form;
  for (const p of OFFICIAL_PROFILE_PLATFORMS) out[p.id] = { url: "", active: false };
  return out;
}

function formFromStored(value: unknown): Form {
  const form = emptyForm();
  if (typeof value !== "object" || value === null || Array.isArray(value)) return form;
  for (const p of OFFICIAL_PROFILE_PLATFORMS) {
    const e = (value as Record<string, unknown>)[p.id];
    if (typeof e !== "object" || e === null) continue;
    const { url, active } = e as { url?: unknown; active?: unknown };
    form[p.id] = { url: typeof url === "string" ? url : "", active: active === true };
  }
  return form;
}

export function OfficialProfilesCard() {
  const { isDark } = useTheme();
  const [form, setForm] = useState<Form>(emptyForm);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/admin/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: Record<string, unknown> } | null) => {
        if (!alive) return;
        setForm(formFromStored(body?.data?.[OFFICIAL_PROFILES_KEY]));
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  function update(id: OfficialProfilePlatform, patch: Partial<Entry>) {
    setForm((f) => ({ ...f, [id]: { ...f[id], ...patch } }));
    setStatus(null);
  }

  async function save() {
    const value: Form = emptyForm();
    for (const p of OFFICIAL_PROFILE_PLATFORMS) value[p.id] = { url: form[p.id].url.trim(), active: form[p.id].active };
    const issue = officialProfilesSettingIssue(value);
    if (issue) {
      setStatus({ ok: false, text: issue });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: OFFICIAL_PROFILES_KEY, value }),
      });
      if (res.ok) {
        setStatus({ ok: true, text: "حُفظ، وتظهر الحسابات المفعّلة في الموقع خلال نحو خمس دقائق." });
      } else {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        setStatus({ ok: false, text: typeof body?.error === "string" && body.error ? body.error : "تعذّر الحفظ، حاول مرة أخرى." });
      }
    } catch {
      setStatus({ ok: false, text: "تعذّر الحفظ، حاول مرة أخرى." });
    }
    setSaving(false);
  }

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const input = `w-full px-4 py-2.5 rounded-xl border text-sm outline-none font-mono ${
    isDark ? "bg-[#0d1117] border-white/10 text-white focus:border-[#C8A762]/40" : "bg-white border-slate-200 text-gray-900 focus:border-[#0B3D2E]/40"
  }`;

  return (
    <div className={`rounded-2xl border p-6 ${isDark ? "bg-zinc-900/60 border-white/[0.06]" : "bg-white border-slate-100 shadow-sm"}`}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <ShareNetwork size={22} weight="duotone" className={isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"} />
          <div>
            <p className={`text-sm font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>الحسابات الرسمية للمنصة</p>
            <p className={`text-xs mt-0.5 ${muted}`}>
              لا تفعّل أي حساب إلا بعد فتح رابطه بنفسك والتأكد أنه يعمل وأنه حساب المنصة الرسمي (NEZAMY.SA). الحسابات المفعّلة وحدها تظهر في «تواصل معنا» وفي بيانات المنصة لمحركات البحث؛ وما لم يُفعَّل لا يظهر أبداً. خانة «ويكي بيانات» لرابط عنصر المنصة بعد إنشائه هناك.
            </p>
          </div>
        </div>
        <button
          onClick={save}
          disabled={!loaded || saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
        >
          {saving ? <SpinnerGap size={16} className="animate-spin" /> : <FloppyDisk size={16} />}
          حفظ
        </button>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {OFFICIAL_PROFILE_PLATFORMS.map((p) => (
          <div key={p.id}>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor={`official-profile-${p.id}`} className={`text-xs font-bold ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
                {p.labelAr}
              </label>
              <label className={`inline-flex items-center gap-1.5 text-xs ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
                <input
                  type="checkbox"
                  checked={form[p.id].active}
                  onChange={(e) => update(p.id, { active: e.target.checked })}
                  className="h-4 w-4 accent-[#0B3D2E]"
                />
                مفعّل
              </label>
            </div>
            <input
              id={`official-profile-${p.id}`}
              type="url"
              dir="ltr"
              maxLength={200}
              value={form[p.id].url}
              onChange={(e) => update(p.id, { url: e.target.value })}
              className={input}
            />
            <p className={`text-[11px] mt-1 ${muted}`}>{p.hintAr}</p>
          </div>
        ))}
      </div>
      {status && (
        <p className={`text-xs mt-3 font-bold ${status.ok ? "text-emerald-500" : isDark ? "text-red-400" : "text-red-600"}`}>{status.text}</p>
      )}
    </div>
  );
}
