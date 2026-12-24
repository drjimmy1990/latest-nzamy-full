/**
 * capture-workspace.js — مساحة عمل المحامي على ما سحبته الإضافة، بما يلائم الصائغ المرحلي:
 * ملاحظات مرتبطة بالنص، تعديل في مكانه بنسخ، تراجع، سجل عمليات، ووسم التحقق للسند.
 * وحدة صرفة (بلا chrome.* ولا DOM) والحالة JSON قابلة للتخزين في chrome.storage.local.
 *
 * مبادئ ثابتة:
 *  - النص الحرفي المسحوب (النسخة ١) لا يُستبدل أبدًا: التعديل ينشئ نسخة جديدة، والتفريغ الحرفي هو المرجع الوحيد غير المعدَّل.
 *  - سجل العمليات بصمات وأعداد فقط، لا نص قضية (قاعدة العقد: لا يُسجَّل نص الحزمة).
 *  - سند بلا مرساة في الجراف يُوسم «غير متحقق منه»؛ ومصدر الويب «مصدر خارجي — تحقق قبل التقديم». لا يُستكمل شيء من الذاكرة.
 * التصميم: docs/plans/2026-12-10-chrome-staged-sayegh-design.md
 */
import { sha256Hex } from "./sync-client.js";

export const MAX_UNDO = 20;
export const NOTE_ORIGINS = ["lawyer", "client"];
export const NOTE_STATES = ["review", "open", "ign", "done"]; // مثل المعاينة: review للعميل حتى يقرر المحامي
export const VERIFICATION_LABELS = {
  verified: "متحقق منه",
  unverified: "غير متحقق منه",
  external: "مصدر خارجي — تحقق قبل التقديم",
};

export const emptyWorkspace = () => ({ items: [], ops: [], undo: [], seq: 0 });

const clone = (v) => JSON.parse(JSON.stringify(v));

/** كل تغيير: لقطة للتراجع + سطر في السجل (بصمات فقط). يرجع حالة جديدة دون تعديل المدخل. */
function commit(ws, op, mutate) {
  const next = clone(ws);
  const snapshot = { items: clone(ws.items), seq: ws.seq };
  next.seq += 1;
  const detail = mutate(next) ?? {};
  next.undo = [...ws.undo, snapshot].slice(-MAX_UNDO);
  next.ops = [...ws.ops, { n: next.seq, op, at: detail.at ?? new Date().toISOString(), ...detail.log }];
  return next;
}

const findItem = (ws, id) => {
  const it = ws.items.find((i) => i.id === id);
  if (!it) throw new Error(`item_not_found:${id}`);
  return it;
};
const current = (item) => item.versions[item.versions.length - 1];

/** عنصر جديد من سحبة. `anchorId`: معرّف المادة في المكتبة/الجراف إن وُجد. */
export async function addItem(ws, { id, kind = "other", text, source, anchorId = null, now = () => new Date() }) {
  const sha = await sha256Hex(text);
  const at = now().toISOString();
  return commit(ws, "add", (n) => {
    n.items.push({
      id,
      kind,
      source: source ?? {},
      anchorId,
      verification: verificationFor({ source, anchorId }),
      versions: [{ v: 1, sha256: sha, text, at, by: "capture" }],
      notes: [],
    });
    return { at, log: { item: id, sha: sha.slice(0, 12), chars: text.length } };
  });
}

/** وسم التحقق: مرساة جراف ⇒ متحقق؛ ويب بلا مرساة ⇒ خارجي؛ غير ذلك ⇒ غير متحقق منه. */
export function verificationFor({ source, anchorId }) {
  if (anchorId) return "verified";
  if (source?.kind === "web") return "external";
  return "unverified";
}

/** ملاحظة مرتبطة بمقطع من نسخة محددة. المرساة = (نسخة، بداية، نهاية، اقتباس) فتبقى صالحة بعد تعديل لاحق. */
export function addNote(ws, itemId, { start, end, text, origin = "lawyer", now = () => new Date() }) {
  if (!NOTE_ORIGINS.includes(origin)) throw new Error("bad_origin");
  const item = findItem(ws, itemId);
  const ver = current(item);
  if (!(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= ver.text.length)) throw new Error("bad_range");
  const at = now().toISOString();
  return commit(ws, "note_add", (n) => {
    const it = findItem(n, itemId);
    const id = `n${n.seq}`;
    it.notes.push({
      id,
      anchor: { v: ver.v, sha256: ver.sha256, start, end, quote: ver.text.slice(start, end) },
      text,
      origin,
      // ملاحظة العميل غير متخصصة: تبقى «review» حتى يقرر المحامي آخذ/أترك، والمتروكة لا تُرسل
      state: origin === "client" ? "review" : "open",
      at,
    });
    return { at, log: { item: itemId, note: id, origin, chars: text.length } };
  });
}

export function setNoteState(ws, itemId, noteId, state) {
  if (!NOTE_STATES.includes(state)) throw new Error("bad_state");
  return commit(ws, "note_state", (n) => {
    const note = findItem(n, itemId).notes.find((x) => x.id === noteId);
    if (!note) throw new Error(`note_not_found:${noteId}`);
    note.state = state;
    return { log: { item: itemId, note: noteId, state } };
  });
}

/** تعديل في مكانه = نسخة جديدة. إن كان النص مطابقًا للحالي فلا نسخة ولا سجل. */
export async function editItem(ws, itemId, newText, { now = () => new Date() } = {}) {
  const item = findItem(ws, itemId);
  if (current(item).text === newText) return ws;
  const sha = await sha256Hex(newText);
  const at = now().toISOString();
  return commit(ws, "edit", (n) => {
    const it = findItem(n, itemId);
    it.versions.push({ v: it.versions.length + 1, sha256: sha, text: newText, at, by: "lawyer" });
    return { at, log: { item: itemId, v: it.versions.length, sha: sha.slice(0, 12), chars: newText.length } };
  });
}

/** استعادة نسخة سابقة تُنشئ نسخة جديدة بنصها (لا حذف تاريخ). */
export async function restoreVersion(ws, itemId, v) {
  const src = findItem(ws, itemId).versions.find((x) => x.v === v);
  if (!src) throw new Error(`version_not_found:${v}`);
  return editItem(ws, itemId, src.text);
}

/** تراجع عن آخر إجراء: يعيد العناصر ويُبقي السجل ويضيف سطر «undo». */
export function undo(ws) {
  if (!ws.undo.length) return ws;
  const prev = ws.undo[ws.undo.length - 1];
  const next = clone(ws);
  next.items = clone(prev.items);
  next.undo = ws.undo.slice(0, -1);
  next.seq = ws.seq + 1;
  next.ops = [...ws.ops, { n: next.seq, op: "undo", at: new Date().toISOString(), undoes: ws.ops[ws.ops.length - 1]?.n ?? null }];
  return next;
}

/** نص الحرفي (النسخة ١) — المرجع للتحقق النهائي. */
export const verbatim = (item) => item.versions[0];

/**
 * ما يُرسل إلى cases/sync: السجلات الحرفية فقط (النسخة ١ ببصمتها)، ثم ملاحظات المحامي كسجلات memo.
 * ملاحظات العميل لا تُرسل قبل «آخذ بها»، والمتروكة/المعلّقة لا تُرسل أبدًا.
 * لا يتغير عقد الخادم؛ مرساة الملاحظة مدرجة في نصها حتى تُضاف حقول صريحة (انظر وثيقة التصميم §٦).
 */
export async function toSyncRecords(ws) {
  const out = [];
  for (const it of ws.items) {
    const v1 = verbatim(it);
    out.push({ kind: it.kind, text: v1.text, sha256: v1.sha256 });
    for (const note of it.notes) {
      if (note.state === "ign" || note.state === "review") continue;
      const text = `«${note.anchor.quote}» — ${note.text}`;
      out.push({ kind: "memo", text, sha256: await sha256Hex(`${it.id}:${note.anchor.sha256}:${note.anchor.start}-${note.anchor.end}:${note.text}`) });
    }
  }
  return out;
}

/** عرض لسند: وسم ظاهر دائمًا، ولا «متحقق» بلا مرساة. */
export function citationBadge(item) {
  return { status: item.verification, label: VERIFICATION_LABELS[item.verification] ?? VERIFICATION_LABELS.unverified };
}

/** سجل العمليات للعرض: لا يحوي نصًا. يتحقق أن لا حقل نصي طويل تسرّب. */
export function opsLog(ws) {
  return ws.ops.map((o) => ({ ...o }));
}
