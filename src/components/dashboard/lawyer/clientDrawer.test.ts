/**
 * Profile audit 2026-12-10 — the lawyer client drawer:
 * A-20 «الطلبات المرتبطة» of a card linked to an account = two reads merged
 *      (the list route ANDs the filters it is given together).
 * A-47 the drawer slides in from its own side; forward arrows point left.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(import.meta.dirname, "ClientDrawer.tsx"), "utf8");

test("A-20: one read per key, merged by id; never both keys in one read", () => {
  assert.match(src, /reads\.push\(\{ limit: 100, lawyer_client_id: client\.id \}\)/);
  assert.match(src, /reads\.push\(\{ limit: 100, requester_user_id: client\.clientUserId \}\)/);
  assert.match(src, /Promise\.all\(reads\.map\(/);
  assert.match(src, /results\.some\(\(res\) => !res \|\| res\.degraded \|\| !Array\.isArray\(res\.data\)\)/);
  assert.ok(!/params\.lawyer_client_id = client\.id;\s*\n\s*if \(client\.clientUserId\) params\.requester_user_id/.test(src), "no single AND-ed read");
});

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

test("A-47: the drawer slides in from the side it sits on; forward arrows point left (RTL)", () => {
  assert.match(src, /initial=\{\{ x: "-100%" \}\} animate=\{\{ x: 0 \}\} exit=\{\{ x: "-100%" \}\}/);
  assert.ok(!src.includes("<ArrowRight"), "drawer links point left");
  const consult = read("src/app/dashboard/lawyer/_components/consultations/BookingModal.tsx");
  assert.match(consult, /التالي <ArrowLeft size=\{13\} \/>/);
  assert.match(consult, /<ArrowRight size=\{13\} \/> السابق/);
  const clients = read("src/app/dashboard/lawyer/clients/page.tsx");
  assert.ok(!clients.includes("<ArrowRight"));
  const file = read("src/app/dashboard/lawyer/clients/[id]/page.tsx");
  assert.ok(!file.includes("<ArrowRight"));
  const tasks = read("src/app/dashboard/lawyer/tasks/page.tsx");
  assert.ok(!/className=\{`ml-1 /.test(tasks));
});

test("A-46: no Latin «VIP» label; A-48: e-mail runs are real LTR spans", () => {
  assert.ok(!read("src/constants/lawyerClientsData.ts").includes(`label: "VIP"`));
  const file = read("src/app/dashboard/lawyer/clients/[id]/page.tsx");
  assert.ok(!file.includes(`label: "VIP"`));
  assert.ok(!file.includes("dir-ltr"));
  assert.match(file, /<span dir="ltr">\{client\.email\}<\/span>/);
  const detail = read("src/app/dashboard/lawyer/_components/consultations/ConsultationDetail.tsx");
  assert.ok(!detail.includes("dir-ltr"));
  assert.match(detail, /dir="ltr"[^>]*>\{consultation\.clientEmail\}<\/span>/);
});
