export const members = { ashraf: "أشرف", rami: "رامي", fawzan: "فوزان", bassam: "بسام", majed: "ماجد" } as const;
/** What handle_new_user() writes on a profile whose account came without `full_name`. */
export const PLACEHOLDER_NAME_AR = "مستخدم جديد";
export const tasks = {
  tickets: "عرض طلبات الدعم",
  resolve: "حل طلبات الدعم",
  licenses: "متابعة طلبات الرخص",
} as const;
export const actions = {
  phone: "توثيق الجوال",
  restore_phone: "فك الإيقاف وتوثيق الجوال معًا",
  email: "توثيق البريد بعد إثبات الملكية",
  license: "اعتماد رخصة المحامي المعلّقة",
  plan: "تفعيل الباقة التجريبية للفترة المتبقية",
  arrears: "رفع التعثّر للفترة المتبقية",
  member: "إدارة عضو الفريق",
} as const;
// A new account starts without staff privileges. Existing identities are never reset.
export function readNewMember(input: unknown) {
  if (!input || typeof input !== "object") return null;
  const b = input as Record<string, unknown>;
  const parsed = parseControl({ ...b, op: "member", version: null, enabled: true, tasks: [] });
  if (
    !parsed ||
    parsed.payload.op !== "member" ||
    typeof b.password !== "string" ||
    b.password.trim().length < 14 ||
    b.password.length > 128 ||
    b.mailboxVerified !== true ||
    typeof b.member !== "string" ||
    !Object.hasOwn(members, b.member)
  )
    return null;
  const address = parsed.payload.address;
  if (!address) return null;
  return { address, member: b.member as keyof typeof members, reason: parsed.reason, password: b.password };
}

export function parseControl(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const b = input as Record<string, unknown>;
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (
    reason.length < 10 ||
    reason.length > 300 ||
    b.confirmed !== true ||
    typeof b.op !== "string" ||
    !Object.hasOwn(actions, b.op)
  )
    return null;
  const op = b.op;
  if (op === "member") {
    const { member, enabled, version } = b;
    const address = typeof b.address === "string" ? b.address.toLowerCase().trim() : "";
    if (
      typeof member !== "string" ||
      !Object.hasOwn(members, member) ||
      !/^[a-z][a-z0-9._-]{0,63}@nezamy\.sa$/.test(address) ||
      address !== member + "@nezamy.sa" ||
      typeof enabled !== "boolean" ||
      (member === "ashraf" && !enabled) ||
      !(version === null || (typeof version === "string" && Number.isFinite(Date.parse(version)))) ||
      !Array.isArray(b.tasks) ||
      b.tasks.some((t) => typeof t !== "string" || !Object.hasOwn(tasks, t)) ||
      (b.tasks.includes("resolve") && !b.tasks.includes("tickets"))
    )
      return null;
    return { reason, payload: { op, member, address, enabled, tasks: b.tasks, version } };
  }
  const value = typeof b.value === "string" ? b.value.trim() : "";
  if (!value || value.length > 254) return null;
  return { reason, payload: { op, value } };
}
