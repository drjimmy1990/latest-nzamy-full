"use client";
import { useState, useEffect } from "react";
import { staffMfaUrlFor } from "@/lib/auth/staffMfa";
import { tasks } from "@/lib/admin/teamControl";

type Item = { id?: string; subject?: string; display_name?: string };
const url = "/api/v1/team-tasks";
export default function TeamTasks() {
  const [msg, say] = useState("جارٍ تحميل المهام…");
  const [assigned, set] = useState<string[]>([]);
  const [items, list] = useState<Item[]>([]);
  const [mfa, need] = useState(false);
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
      {mfa && (
        // The same page as every staff account: the app, then ten backup codes.
        <a href={staffMfaUrlFor("/team-tasks")} className={`inline-block ${button}`}>
          التحقق بخطوتين
        </a>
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
