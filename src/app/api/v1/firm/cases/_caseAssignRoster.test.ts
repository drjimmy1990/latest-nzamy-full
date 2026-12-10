/**
 * B-13 — a roster that cannot be read is an error, never «no active members».
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/firm/cases/_caseAssignRoster.test.ts
 *
 * Source assertions: the route imports next/server and the dialog is React.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const route = read("./[id]/assign/route.ts");
const dialog = read("../../../../dashboard/firm/cases/_AssignCaseDialog.tsx");

const getBody = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
const postBody = route.slice(route.indexOf("export async function POST"));

test("readAssignees answers null for a failed roster read, not an empty list", () => {
  const fn = route.slice(route.indexOf("async function readAssignees"), route.indexOf("const NOT_FIRM_CASE_AR"));
  assert.match(fn, /Promise<\{ userId: string; name: string \| null \}\[\] \| null>/);
  assert.match(fn, /if \(error\) \{\n\s*console\.error\("\[firm\/cases\/assign\] roster read failed:"[^\n]*\n\s*return null;\n\s*\}/);
  assert.match(route, /const ROSTER_UNREADABLE_AR = "تعذّر قراءة فريق المكتب\.";/);
});

test("GET and POST answer 500 with the roster message when the roster is unreadable", () => {
  const unreadable = /if \(options === null\) return NextResponse\.json\(\{ error: ROSTER_UNREADABLE_AR \}, \{ status: 500 \}\);/;
  assert.match(getBody, unreadable);
  assert.match(postBody, unreadable);
  // POST checks the roster before it says «not an active member»
  assert.ok(postBody.search(unreadable) < postBody.indexOf("المحامي المختار ليس عضواً نشطاً في المكتب."));
});

test("the dialog's read error offers a retry that reads again", () => {
  const body = dialog.slice(dialog.indexOf("export default function AssignCaseDialog"), dialog.indexOf("export function CaseAssigneePanel"));
  assert.match(body, /const \[reload, setReload\] = useState\(0\);/);
  assert.match(body, /\}, \[caseId, reload\]\);/, "the read runs again when reload changes");
  assert.match(body, /\{state === "error" && \(/);
  assert.match(body, /onClick=\{\(\) => setReload\(k => k \+ 1\)\}/);
  assert.match(body, /إعادة المحاولة/);
  // the empty-roster line stays for a roster that was read and is empty
  assert.match(body, /data\.options\.length === 0 \?/);
});
