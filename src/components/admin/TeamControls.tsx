"use client";
import { useState, useCallback, useEffect, useRef } from "react";
import { members, actions, tasks } from "@/lib/admin/teamControl";

type Member = keyof typeof members;
type Row = {
  user_id: string;
  member: Member;
  address: string;
  enabled: boolean;
  tasks: string[];
  updated_at: string;
};
type EventRow = { actor_id: string; created_at: string; action: string; metadata: { reason?: string } };
const url = "/api/v1/admin/team-controls";
const field = "block w-full rounded-xl border border-slate-400/40 bg-transparent p-2 my-2";
const hints = {
  phone: "رقم الجوال المسجّل",
  restore_phone: "رقم الجوال المسجّل للحساب الموقوف",
  email: "البريد الحالي المثبت ملكيته",
  license: "رقم الرخصة بعد مراجعة المستند",
  plan: "معرّف الاشتراك التجريبي الساري",
  arrears: "معرّف الاشتراك المتعثّر الساري",
};
export default function TeamControls({ id, onDone }: { id?: string; onDone?: () => void }) {
  const pending = useRef<AbortController | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [history, setHistory] = useState<EventRow[]>([]);
  const [member, choose] = useState<Member>("ashraf");
  const [op, select] = useState<keyof typeof hints>("phone");
  const [ready, enable] = useState(false);
  const [busy, lock] = useState(false);
  const [msg, notify] = useState("");
  const row = rows.find((r) => r.member === member);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const r = await fetch(url + (id ? "?id=" + encodeURIComponent(id) : ""), { cache: "no-store", signal });
        const b = await r.json();
        if (!r.ok) {
          notify(b.error);
          enable(false);
          return;
        }
        setRows(b.rows ?? []);
        setHistory(b.history ?? []);
        enable(!!id || b.required);
        if (!id && !b.required) notify("يلزم فرض التحقق بخطوتين على الإدارة قبل الربط.");
      } catch {
        if (!signal?.aborted) {
          enable(false);
          notify("تعذّر تحميل البيانات.");
        }
      }
    },
    [id],
  );
  useEffect(() => () => pending.current?.abort(), []);
  return (
    <details
      className="mt-4 rounded-2xl border border-indigo-400/40 p-4 text-sm"
      onToggle={(e) => {
        if (e.target !== e.currentTarget) return;
        pending.current?.abort();
        if (!e.currentTarget.open) return;
        pending.current = new AbortController();
        void load(pending.current.signal);
      }}
    >
      <summary className="cursor-pointer font-bold">
        {id ? "التجاوز الإداري وسجل الأسباب" : "ربط حسابات الفريق وتفويض المهام"}
      </summary>
      {!id && (
        <>
          <p className="my-3">
            اربط الحساب الرسمي بعد التحقق من البريد ونوع الحساب. إعدادات المهام تخص مساحة الفريق فقط. تعطيل الحساب
            يمنع الدخول، وسحب المهام وحده يبقي حساب المحامي.
          </p>
          <a className="underline" href="/team-tasks">
            فتح مساحة مهام الفريق
          </a>
          <select
            className={field}
            disabled={busy}
            value={member}
            aria-label="العضو"
            onChange={(e) => choose(e.target.value as Member)}
          >
            {Object.entries(members).map(([k, v]) => (
              <option key={k} value={k}>
                {v} ·{" "}
                {rows.find((r) => r.member === k)?.enabled === true
                  ? "مفعّل"
                  : rows.some((r) => r.member === k)
                    ? "معطّل"
                    : "غير مربوط"}
              </option>
            ))}
          </select>
          <p>
            {member === "ashraf"
              ? "مشرف رئيسي. لا يمكن تعطيله هنا."
              : member === "rami"
                ? "دور العمليات مستقل عن المهام الإضافية."
                : "يلزم حساب محامٍ مستقل دون دور إداري عام."}
          </p>
        </>
      )}
      {id && (
        <>
          <p className="my-3">
            {op === "license"
              ? "يلزم وجود صورة الرخصة وجوال موثّق. سيُراجع النظام عضوية المؤسس والباقات المدفوعة المعلّقة بعد الاعتماد. أي استرداد يحتاج مراجعة منفصلة."
              : "لا يمدّد التفعيل مدة الباقة ولا يسجّل دفعة. راجع الإثبات قبل أي تغيير."}
          </p>
          <select
            className={field}
            disabled={busy}
            aria-label="الإجراء"
            value={op}
            onChange={(e) => select(e.target.value as keyof typeof hints)}
          >
            {(Object.keys(hints) as (keyof typeof hints)[]).map((k) => (
              <option key={k} value={k}>
                {actions[k]}
              </option>
            ))}
          </select>
        </>
      )}
      {!id && ready && !row && (
        <details key={member} className="my-3 rounded-xl border p-3">
          <summary className="cursor-pointer">تجهيز حساب منصة جديد بعد إنشاء صندوق البريد</summary>
          <p className="my-2">
            لا يمنح هذا الإجراء صلاحيات الإدارة. بعد إنشاء الحساب، عيّن الدور من إدارة الفريق، ثم أكمل المصادقة
            والربط. للمحامي استخدم ملفه المهني ومنحه المستقلة.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const f = e.currentTarget;
              const d = new FormData(f);
              lock(true);
              notify("");
              try {
                const r = await fetch(url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    op: "prepare",
                    member,
                    address: d.get("address"),
                    password: d.get("password"),
                    reason: d.get("reason"),
                    confirmed: d.has("verified"),
                    mailboxVerified: d.has("verified"),
                  }),
                });
                const data = await r.json();
                notify(r.ok ? "تم تجهيز الحساب دون صلاحيات إدارية. معرّف الحساب " + data.id : data.error);
              } catch {
                notify("تحقق من قائمة المستخدمين قبل إعادة المحاولة.");
              } finally {
                f.reset();
                lock(false);
              }
            }}
          >
            <label>
              البريد الرسمي
              <input
                name="address"
                type="email"
                required
                dir="ltr"
                className={field}
                readOnly
                defaultValue={member + "@nezamy.sa"}
              />
            </label>
            <label>
              كلمة مرور المنصة الأولية، مختلفة عن البريد
              <input
                type="password"
                name="password"
                className={field}
                autoComplete="new-password"
                minLength={14}
                maxLength={128}
                required
              />
            </label>
            <label>
              سبب الإنشاء
              <input className={field} name="reason" minLength={10} maxLength={300} required />
            </label>
            <label className="block">
              <input name="verified" type="checkbox" required /> تحققت من عمل الصندوق وملكية صاحبه وأؤكد إنشاء حساب
              جديد
            </label>
            <button type="submit" className="mt-3 rounded-xl bg-indigo-700 px-4 py-2 text-white" disabled={busy}>
              إنشاء حساب المنصة
            </button>
          </form>
        </details>
      )}
      {ready && (
        <form
          key={member + op + (row?.updated_at ?? "")}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const f = e.currentTarget;
            const d = new FormData(f);
            lock(true);
            notify("");
            try {
              const r = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: id ?? d.get("id"),
                  op: id ? op : "member",
                  value: d.get("value"),
                  confirmed: d.has("confirm"),
                  reason: d.get("reason"),
                  member,
                  address: d.get("address"),
                  tasks: d.getAll("tasks"),
                  version: row?.updated_at ?? null,
                  enabled: member === "ashraf" || d.has("enabled"),
                }),
              });
              const b = await r.json();
              if (!r.ok) {
                notify(b.error);
                return;
              }
              f.reset();
              notify(b.message ?? "تم الحفظ وتسجيل السبب.");
              await load();
              onDone?.();
            } catch {
              notify("تعذّر تأكيد النتيجة. حدّث الصفحة قبل المحاولة مجددًا.");
            } finally {
              lock(false);
            }
          }}
        >
          <fieldset disabled={busy} className="space-y-2">
            {id ? (
              <label>
                {hints[op]}
                <input className={field} name="value" required dir="ltr" autoComplete="off" />
              </label>
            ) : (
              <>
                <label>
                  معرّف حساب المنصة
                  <input
                    className={field}
                    name="id"
                    required
                    readOnly={!!row}
                    defaultValue={row?.user_id}
                    dir="ltr"
                  />
                </label>
                <label>
                  البريد الرسمي
                  <input
                    className={field}
                    type="email"
                    name="address"
                    required
                    readOnly
                    defaultValue={member + "@nezamy.sa"}
                    dir="ltr"
                  />
                </label>
                {member !== "ashraf" && (
                  <label className="block">
                    <input type="checkbox" name="enabled" defaultChecked={row?.enabled ?? true} /> السماح بالدخول
                    للحساب
                  </label>
                )}
                {Object.entries(tasks).map(([k, v]) => (
                  <label className="block" key={k}>
                    <input type="checkbox" name="tasks" value={k} defaultChecked={row?.tasks.includes(k)} /> {v}
                  </label>
                ))}
              </>
            )}
            <label>
              سبب الإجراء
              <textarea name="reason" required minLength={10} maxLength={300} className={field} />
            </label>
            <label className="block">
              <input type="checkbox" name="confirm" required /> راجعت الهوية والإثبات وأؤكد الإجراء المحدد
            </label>
            <button type="submit" className="rounded-xl bg-indigo-700 px-4 py-2 text-white">
              {busy ? "جارٍ الحفظ…" : id ? actions[op] : "حفظ إعدادات العضو"}
            </button>
          </fieldset>
        </form>
      )}
      <p role="status" className="my-2">
        {msg}
      </p>
      {history.map((h, i) => (
        <div key={i} className="break-words border-t py-2">
          <b>
            {h.action === "team_account_prepared"
              ? "تجهيز الحساب"
              : (actions[h.action.replace(/^team_/, "") as keyof typeof actions] ?? "توثيق الجوال")}
          </b>{" "}
          · {new Date(h.created_at).toLocaleString("ar-EG")}
          <p>{h.metadata?.reason}</p>
          <small>المنفّذ {h.actor_id}</small>
        </div>
      ))}
    </details>
  );
}
