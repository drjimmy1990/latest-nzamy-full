/**
 * adminRoleGates.w3.test.ts — a write control is shown only to a staff role
 * its route accepts (profile audit 2026-12-10, Wave 3: F-09, F-22).
 * Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/adminRoleGates.w3.test.ts
 *
 * Each page reads the viewer's role with useUser() and asks staffMaySee() for
 * the exact action its route checks with requireStaff(). The routes keep
 * refusing on their own; this only stops offering a button that ends in 403.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8");
const apiGate = (rel: string, action: string) =>
  assert.match(read(`../../api/v1/admin/${rel}`), new RegExp(`requireStaff\\("${action.replace(".", "\\.")}"`), `${rel} still checks ${action}`);

test("users list: verify, suspend, plan change and bulk verify follow the route's action", () => {
  const src = read("users/page.tsx");
  assert.match(src, /const canVerify = staffMaySee\(staffAccess, "verifications\.decide"\);/);
  assert.match(src, /const canSuspend = staffMaySee\(staffAccess, "users\.suspend"\);/);
  assert.match(src, /const canChangePlan = staffMaySee\(staffAccess, "subscriptions\.write"\);/);
  assert.match(src, /\{uStatus === "pending" && canVerify && \(\s*<button onClick=\{handleVerify\}/);
  assert.match(src, /\{canSuspend && uStatus !== "suspended"/);
  assert.match(src, /\{canSuspend && uStatus === "suspended" && \(\s*<button onClick=\{handleUnsuspend\}/);
  assert.match(src, /\.\.\.\(canChangePlan\s*\? \[\{ label: "تعديل الخطة"/);
  assert.match(src, /\{canVerify && selected\.size > 0 && \(/);
  assert.match(src, /\{uStatus === "pending" && canVerify \? \(\s*<input type="checkbox"/);
  // the delete gate from Wave 1 stays
  assert.match(src, /staffMaySee\(staffAccess, "users\.delete"\)/);
});

test("users/[id]: demo, plan, verify, suspend, appeal, credits and type follow the route's action", () => {
  const src = read("users/[id]/page.tsx");
  for (const [name, action] of [
    ["canChangeType", "users.change_type"],
    ["canWritePlan", "subscriptions.write"],
    ["canAdjustCredits", "credits.adjust"],
    ["canVerify", "verifications.decide"],
    ["canSuspend", "users.suspend"],
  ]) {
    assert.ok(src.includes(`const ${name} = staffMaySee(staffAccess, "${action}");`), `${name} ← ${action}`);
  }
  assert.match(src, /\{canChangeType && U\.user_type !== "admin" && \(U\.is_demo === true \|\| staffRole === "super_admin"\) && \(\s*<button onClick=\{handleDemoToggle\}/);
  assert.match(src, /\{canWritePlan && \(\s*<button onClick=\{\(\) => \{ setTab\("subscription"\); setChangingPlan\(true\); \}\}/);
  assert.match(src, /\{canVerify && statusKey === "pending" && \(/);
  assert.match(src, /\{canSuspend && statusKey !== "suspended"/);
  assert.match(src, /\{canSuspend && statusKey === "suspended" && \(/);
  assert.match(src, /\) : !canSuspend \? null : \(\s*<div className="flex flex-wrap gap-2">\s*<button onClick=\{handleReactivate\}/);
  assert.equal((src.match(/\{!canWritePlan \? null : !changingPlan \? \(/g) ?? []).length, 2, "both plan openers");
  assert.match(src, /\{!canAdjustCredits \? null : !showCredits \? \(/);
  assert.match(src, /\{!canChangeType \? null : !changingType \? \(/);
  apiGate("users/[id]/demo/route.ts", "users.change_type");
  apiGate("users/[id]/suspension-appeal/route.ts", "users.suspend");
  apiGate("credits/route.ts", "credits.adjust");
  apiGate("subscriptions/route.ts", "subscriptions.write");
});

test("offers: create, edit, save, pause and activate need settings.write", () => {
  const src = read("offers/page.tsx");
  assert.match(src, /const canWrite = staffMaySee\(staffAccess, "settings\.write"\);/);
  assert.match(src, /\{canWrite && data && !data\.migrationMissing \? \(/);
  assert.match(src, /\{canWrite && \(\s*<button type="button" disabled=\{busy\} onClick=\{\(\) => void save\(\)\}/);
  assert.match(src, /\{!canWrite \? null : o\.status === "active" \? \(/);
  apiGate("offers/route.ts", "settings.write");
  apiGate("offers/[id]/route.ts", "settings.write");
});

test("ai-usage: tool, model and graph writes need settings.write; «التفاصيل» too (F-22)", () => {
  const src = read("ai-usage/page.tsx");
  assert.match(src, /const canWrite = staffMaySee\(staffAccess, "settings\.write"\);/);
  assert.equal((src.match(/onClick=\{\(\) => save\(tools\)\}/g) ?? []).length, 2);
  // R7-1: both tools Save buttons also wait for a good read of ai_tools (toolsSaveBlocked).
  assert.match(src, /\{canWrite \? \(\s*<button disabled=\{toolsSaveBlocked\} onClick=\{\(\) => save\(tools\)\}/);
  assert.match(src, /\{canWrite && \(\s*<button disabled=\{toolsSaveBlocked\} onClick=\{\(\) => save\(tools\)\}/);
  assert.match(src, /\{canWrite && \(\s*<button disabled=\{saving \|\| loading \|\| \(modelChoice/);
  assert.match(src, /\{canWrite && \(\s*<button\s+disabled=\{graphBusy \|\| graphStatus\.schemaMissing\}/);
  assert.match(src, /\{canWrite && \(\s*<button\s+disabled=\{graphBusy \|\| selectedModelId/);
  assert.match(src, /disabled=\{graphBusy \|\| !canWrite\}/);
  assert.match(src, /\{r\.status === "review" && canWrite && \(\s*<a href=\{`\/api\/v1\/admin\/ai-runs\//);
  apiGate("ai-runs/[id]/route.ts", "settings.write");
});

test("community moderation: the review switches need settings.write, decisions community.moderate", () => {
  const src = read("community/moderation/page.tsx");
  assert.match(src, /const canSetReview = staffMaySee\(staffAccess, "settings\.write"\);/);
  assert.match(src, /const canModerate = staffMaySee\(staffAccess, "community\.moderate"\);/);
  assert.match(src, /\{canSetReview && review !== null && \(/);
  assert.match(src, /\{canSetReview && ai !== null && ai\.enabled !== null && \(/);
  assert.match(src, /\) : !canModerate \? null : \(/);
  apiGate("community/settings/route.ts", "settings.write");
});

test("library tab: free/restricted needs settings.write, delete library.delete", () => {
  const src = read("tabs/LibraryTab.tsx");
  assert.match(src, /const canSetFree = staffMaySee\(staffAccess, "settings\.write"\);/);
  assert.match(src, /const canDelete = staffMaySee\(staffAccess, "library\.delete"\);/);
  assert.match(src, /\{!canSetFree \? \(/);
  assert.match(src, /\{canDelete && \(\s*<button\s+onClick=\{\(\) => handleDelete\(e\.id, e\.category\)\}/);
});

test("marketplace orders: the market settings are read-only without settings.write", () => {
  const src = read("marketplace/orders/page.tsx");
  assert.match(src, /const canWriteSettings = staffMaySee\(staffAccess, "settings\.write"\);/);
  assert.match(src, /<fieldset disabled=\{!canWriteSettings\}/);
  assert.match(src, /\{canWriteSettings \? \(\s*<button\s+type="button"\s+disabled=\{busy === "settings"\}/);
  apiGate("marketplace/settings/route.ts", "settings.write");
});
