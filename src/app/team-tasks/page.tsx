"use client";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { tasks } from "@/lib/admin/teamControl";

type Item = { id?: string; subject?: string; display_name?: string };
const url = "/api/v1/team-tasks";
export default function TeamTasks() {
  const [msg, say] = useState("جارٍ تحميل المهام…");
  const [assigned, set] = useState<string[]>([]);
  const [items, list] = useState<Item[]>([]);
  const [mfa, need] = useState(false);
  const [{ factor, qr }, setChallenge] = useState({ factor: "", qr: "" });
  const [busy, lock] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((b) => {
        if (b.mfa) {
          need(true);
          say("أكّد الدخول بتطبيق Google Authenticator لعرض المهام.");
          return;
        }
        set(b.tasks ?? []);
        say(b.error ?? (b.tasks?.length ? "اختر المهمة" : "لا توجد مهام مفعّلة."));
      })
      .catch(() => {
        if (!ctrl.signal.aborted) say("تعذّر تحميل المهام.");
      });
    return () => ctrl.abort();
  }, []);
  async function authenticate(code?: string) {
    lock(true);
    try {
      const api = createClient().auth.mfa;
      if (code) {
        const { error } = await api.challengeAndVerify({ factorId: factor, code });
        if (error) throw error;
        location.reload();
        return;
      }
      const { data, error } = await api.listFactors();
      if (error) throw error;
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) {
        setChallenge({ factor: verified.id, qr: "" });
        say("أدخل رمز التطبيق.");
        return;
      }
      const { data: enrolled, error: failure } = await api.enroll({
        factorType: "totp",
        friendlyName: "Nezamy Team " + Date.now(),
      });
      if (failure) throw failure;
      setChallenge({ factor: enrolled.id, qr: enrolled.totp.qr_code });
      say("امسح الرمز بالتطبيق ثم أدخل الأرقام الستة.");
    } catch {
      say("تعذّر التأكيد. راجع الرمز أو أعد المحاولة.");
    } finally {
      lock(false);
    }
  }
  async function load(task: string, ticket?: string) {
    lock(true);
    list([]);
    try {
      if (ticket) {
        const r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket }),
        });
        if (!r.ok) throw Error();
      }
      const r = await fetch(url + "?task=" + task, { cache: "no-store" });
      const b = await r.json();
      if (!r.ok) throw Error();
      list(b.data);
      say(b.data.length ? "الطلبات الحالية" : "لا توجد طلبات معلّقة.");
    } catch {
      say("تعذّر تنفيذ الطلب. حدّث الصفحة للتحقق من الصلاحيات.");
    } finally {
      lock(false);
    }
  }
  const button = "rounded-lg bg-indigo-700 px-4 py-2 text-white disabled:opacity-50";
  return (
    <main dir="rtl" className="mx-auto max-w-3xl space-y-5 p-8">
      <h1 className="text-2xl font-bold">مهام فريق نظامي</h1>
      <p role="status">{msg}</p>
      {mfa && !factor && (
        <button disabled={busy} className={button} onClick={() => authenticate()}>
          التحقق بخطوتين
        </button>
      )}
      {qr && (
        <div
          className="h-56 w-56 bg-white dark:bg-white bg-contain bg-center bg-no-repeat"
          role="img"
          aria-label="رمز إعداد تطبيق المصادقة"
          style={{ backgroundImage: 'url("' + qr + '")' }}
        />
      )}
      {factor && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void authenticate(String(new FormData(e.currentTarget).get("code")));
          }}
        >
          <input
            name="code"
            aria-label="رمز التطبيق"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            inputMode="numeric"
            className="border p-2"
            required
          />
          <button disabled={busy} className={button}>
            تأكيد
          </button>
        </form>
      )}
      <div className="flex gap-3">
        {(["tickets", "licenses"] as const)
          .filter((t) => assigned.includes(t))
          .map((t) => (
            <button key={t} disabled={busy} onClick={() => load(t)} className={button}>
              {tasks[t]}
            </button>
          ))}
      </div>
      {items.map((item, i) => (
        <article key={item.id ?? i} className="flex items-center justify-between gap-4 rounded-xl border p-4">
          <p>{item.subject ?? item.display_name ?? "طلب ترخيص"}</p>
          {item.id && assigned.includes("resolve") && (
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                if (confirm("تأكيد حل طلب الدعم؟")) void load("tickets", item.id);
              }}
            >
              تم الحل
            </button>
          )}
        </article>
      ))}
      <a href="/dashboard" className="underline">
        العودة إلى لوحة التحكم
      </a>
    </main>
  );
}
