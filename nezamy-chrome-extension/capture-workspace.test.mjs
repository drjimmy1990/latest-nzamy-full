// تشغيل: node --test nezamy-chrome-extension/capture-workspace.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyWorkspace, addItem, addNote, setNoteState, editItem, restoreVersion, undo, toSyncRecords, citationBadge, opsLog, verbatim, MAX_UNDO } from "./capture-workspace.js";

const T = "حكمت المحكمة بإلزام المدعى عليه بالسداد وفق المادة 13";
const mk = async (extra = {}) => addItem(emptyWorkspace(), { id: "i1", kind: "ruling", text: T, source: { kind: "portal", portal: "najiz" }, ...extra });

test("عنصر جديد: نسخة ١ حرفية ووسم «غير متحقق منه» بلا مرساة", async () => {
  const ws = await mk();
  assert.equal(ws.items[0].versions.length, 1);
  assert.equal(citationBadge(ws.items[0]).label, "غير متحقق منه");
});
test("مرساة الجراف ⇒ متحقق؛ ويب ⇒ مصدر خارجي", async () => {
  assert.equal(citationBadge((await mk({ anchorId: "art_13" })).items[0]).status, "verified");
  assert.equal(citationBadge((await mk({ source: { kind: "web" } })).items[0]).status, "external");
});
test("ملاحظة مرتبطة بالنص تحفظ الاقتباس والمدى ونسخته", async () => {
  const ws = addNote(await mk(), "i1", { start: 5, end: 12, text: "راجع المنطوق" });
  const n = ws.items[0].notes[0];
  assert.equal(n.anchor.quote, T.slice(5, 12));
  assert.equal(n.anchor.v, 1);
  assert.equal(n.state, "open");
});
test("مدى غير صالح يُرفض", async () => {
  const ws = await mk();
  assert.throws(() => addNote(ws, "i1", { start: 5, end: 5, text: "x" }), /bad_range/);
  assert.throws(() => addNote(ws, "i1", { start: 0, end: 9999, text: "x" }), /bad_range/);
});
test("تعديل في مكانه ينشئ نسخة ولا يمس الحرفي", async () => {
  let ws = await mk();
  ws = await editItem(ws, "i1", T + " (مصحح)");
  assert.equal(ws.items[0].versions.length, 2);
  assert.equal(verbatim(ws.items[0]).text, T);
  assert.equal(await editItem(ws, "i1", T + " (مصحح)"), ws, "نص مطابق: لا نسخة");
});
test("استعادة نسخة تضيف نسخة جديدة ولا تحذف التاريخ", async () => {
  let ws = await editItem(await mk(), "i1", "نص آخر");
  ws = await restoreVersion(ws, "i1", 1);
  assert.deepEqual(ws.items[0].versions.map((v) => v.v), [1, 2, 3]);
  assert.equal(ws.items[0].versions[2].text, T);
});
test("تراجع عن آخر إجراء ويبقى السجل مع سطر undo", async () => {
  let ws = await editItem(await mk(), "i1", "نص آخر");
  ws = undo(ws);
  assert.equal(ws.items[0].versions.length, 1);
  const ops = opsLog(ws).map((o) => o.op);
  assert.deepEqual(ops, ["add", "edit", "undo"]);
  assert.equal(undo(undo(ws)).items.length, 0, "تراجع حتى الفراغ");
  assert.equal(undo(emptyWorkspace()).ops.length, 0);
});
test("سجل العمليات بلا نص قضية", async () => {
  let ws = await editItem(await mk(), "i1", "نص سري جدًا");
  ws = addNote(ws, "i1", { start: 0, end: 3, text: "ملاحظة سرية" });
  const dump = JSON.stringify(opsLog(ws));
  for (const secret of [T, "نص سري جدًا", "ملاحظة سرية"]) assert.equal(dump.includes(secret), false);
});
test("حد التراجع", async () => {
  let ws = await mk();
  for (let i = 0; i < MAX_UNDO + 5; i++) ws = await editItem(ws, "i1", `v${i}`);
  assert.equal(ws.undo.length, MAX_UNDO);
});
test("ملاحظة العميل «review» ولا تُرسل حتى يأخذ بها المحامي؛ المتروكة لا تُرسل", async () => {
  let ws = addNote(await mk(), "i1", { start: 0, end: 5, text: "ملاحظة عميل", origin: "client" });
  assert.equal(ws.items[0].notes[0].state, "review");
  assert.equal((await toSyncRecords(ws)).length, 1);
  ws = setNoteState(ws, "i1", ws.items[0].notes[0].id, "open");
  const recs = await toSyncRecords(ws);
  assert.deepEqual(recs.map((r) => r.kind), ["ruling", "memo"]);
  ws = setNoteState(ws, "i1", ws.items[0].notes[0].id, "ign");
  assert.equal((await toSyncRecords(ws)).length, 1);
});
test("المرسَل هو الحرفي لا المعدَّل", async () => {
  const ws = await editItem(await mk(), "i1", "نص معدّل");
  const [rec] = await toSyncRecords(ws);
  assert.equal(rec.text, T);
  assert.match(rec.sha256, /^[0-9a-f]{64}$/);
});
test("الحالة قابلة للتسلسل JSON بلا فقد", async () => {
  const ws = addNote(await editItem(await mk(), "i1", "نص معدّل ثانٍ"), "i1", { start: 0, end: 3, text: "ن" });
  assert.deepEqual(JSON.parse(JSON.stringify(ws)), ws);
});
