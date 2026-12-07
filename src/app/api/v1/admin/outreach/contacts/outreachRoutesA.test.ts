/**
 * Source pins on builder A's outreach admin routes (import/start,
 * import/[id]/chunk, import/[id]/finish, imports, contacts POST,
 * contacts/search POST, contacts/pick, contacts/[id] PATCH, facets, settings
 * GET / PUT).
 *
 * The routes import next/server and the Supabase clients, so `node --test`
 * cannot run them; as in src/lib/auth/adminRouteGates.test.ts, the source is
 * read with comments stripped and the order of the gate, the checks, the
 * write and the audit row is pinned. Their pure halves (importInput.ts,
 * contactsInput.ts, settingsInput.ts) are executed by their own tests.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/outreach/contacts/outreachRoutesA.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const OUTREACH = join(import.meta.dirname, "..");

function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

function handler(file: string, method: string): string {
  const code = codeOnly(readFileSync(join(OUTREACH, file), "utf8"));
  const start = code.indexOf(`export async function ${method}(`);
  assert.ok(start > -1, `${file} has no ${method} handler`);
  const next = code.indexOf("\nexport ", start + 1);
  return code.slice(start, next === -1 ? code.length : next);
}

const HANDLERS: { file: string; method: string; write: string | null; audited: boolean }[] = [
  { file: "import/start/route.ts", method: "POST", write: ".insert(", audited: true },
  { file: "import/[id]/chunk/route.ts", method: "POST", write: '.rpc("outreach_merge_contacts"', audited: false },
  { file: "import/[id]/finish/route.ts", method: "POST", write: ".update(", audited: true },
  { file: "imports/route.ts", method: "GET", write: null, audited: false },
  { file: "contacts/search/route.ts", method: "POST", write: null, audited: false },
  { file: "contacts/route.ts", method: "POST", write: '.rpc("outreach_merge_contacts"', audited: true },
  { file: "contacts/pick/route.ts", method: "POST", write: null, audited: false },
  { file: "contacts/[id]/route.ts", method: "PATCH", write: ".update(", audited: true },
  { file: "facets/route.ts", method: "GET", write: null, audited: false },
  { file: "settings/route.ts", method: "GET", write: null, audited: false },
  { file: "settings/route.ts", method: "PUT", write: ".update(", audited: true },
];

for (const { file, method, write, audited } of HANDLERS) {
  test(`${file} ${method}: outreach.manage before any query; no inline admin check`, () => {
    const body = handler(file, method);
    const gateAt = body.indexOf('const gate = await requireStaff("outreach.manage");');
    assert.ok(gateAt > -1, "the outreach.manage gate is missing");
    assert.ok(body.indexOf("if (!gate.ok) return gate.response;") > gateAt, "a refusal answers the gate's response");
    const firstQuery = Math.min(
      ...["createServiceClient(", ".from(", ".rpc("].map((m) => body.indexOf(m)).filter((i) => i > -1),
    );
    assert.ok(gateAt < firstQuery, "the gate runs before the first query");
    for (const banned of ["requireAdmin(", "assertRole(", "auth.getUser(", 'from("admin_audit_events")']) {
      assert.equal(body.includes(banned), false, banned);
    }
    if (write) {
      const writeAt = body.indexOf(write);
      assert.ok(writeAt > gateAt, `${write} after the gate`);
      if (audited) assert.ok(body.indexOf("await logAdminAction(") > writeAt, "the audit row after the write it records");
    }
    if (!audited) assert.equal(body.includes("logAdminAction("), false, "no audit row on a read / an unaudited chunk");
  });
}

test("every builder A route answers a fixed Arabic error, never the database's text, and logs no name or phone", () => {
  for (const file of new Set(HANDLERS.map((h) => h.file))) {
    const code = codeOnly(readFileSync(join(OUTREACH, file), "utf8"));
    // the response BODY (the first {…}) never carries the error's fields; a status chosen by error.code is fine
    assert.equal(/NextResponse\.json\(\s*\{[^}]*\b(error|readError|countError)\.(message|details|hint|code)/.test(code), false, file);
    for (const line of code.split("\n").filter((l) => l.includes("console."))) {
      assert.equal(/phone|full_name|name|row\.|contact\./.test(line.replace(/err instanceof Error \? err\.name/, "")), false, `${file}: ${line.trim()}`);
    }
    assert.ok(code.includes('export const dynamic = "force-dynamic";'), `${file} is never cached`);
  }
});

test("import/start (review M9): the audit row has no file name — the extension and the row count only", () => {
  const body = handler("import/start/route.ts", "POST");
  const audit = body.slice(body.indexOf("await logAdminAction("));
  const after = audit.slice(audit.indexOf("after:"), audit.indexOf("});"));
  assert.equal(/file_name|fileName/.test(after.replace("auditFileExt(input.fileName)", "")), false, "no raw file name in the audit row");
  assert.ok(after.includes("file_ext: auditFileExt(input.fileName)"));
  assert.ok(after.includes("rows_total: input.rowsTotal"));
});

test("chunk: every row re-validated before the merge; a closed import is a 409", () => {
  const body = handler("import/[id]/chunk/route.ts", "POST");
  const parseAt = body.indexOf("parseChunkRows(body)");
  const rpcAt = body.indexOf('.rpc("outreach_merge_contacts"');
  assert.ok(parseAt > -1 && parseAt < rpcAt, "parseChunkRows (sanitizeContactInput per row) before the merge");
  assert.ok(body.includes("p_rows: parsed.rows"), "only the re-validated rows reach the database");
  assert.ok(body.includes("p_rejected: parsed.rejected"), "the rejected count goes to the import row");
  assert.ok(/error\.code === "P0002"[\s\S]{0,200}status: 409/.test(body), "an import that is not running → 409");
  assert.ok(body.includes("isUuid(id)"));
});

test("finish: read, then a conditional close (status = running), then the audit row", () => {
  const body = handler("import/[id]/finish/route.ts", "POST");
  const readAt = body.indexOf('.select("id, status, rows_invalid, dup_in_file")');
  const updateAt = body.indexOf(".update(");
  assert.ok(readAt > -1 && readAt < updateAt);
  assert.ok(body.slice(updateAt).includes('.eq("status", "running")'), "two finishes cannot both close it");
  assert.ok(body.includes("finishCounts(current, input)"));
  assert.ok(body.includes("status: 409"));
});

test("pick: the body through parsePick (opted-out always dropped) before the search; never random unless asked", () => {
  const body = handler("contacts/pick/route.ts", "POST");
  const parseAt = body.indexOf("parsePick(body)");
  const rpcAt = body.indexOf('.rpc("outreach_search"');
  assert.ok(parseAt > -1 && parseAt < rpcAt);
  assert.ok(body.includes("p: input.filters"));
  assert.ok(body.includes("p_random: input.random"));
  assert.ok(body.includes("p_offset: 0"));
});

test("contacts/search POST (review M2): the body through parseSearch before the search; never random", () => {
  const body = handler("contacts/search/route.ts", "POST");
  const parseAt = body.indexOf("parseSearch(body)");
  assert.ok(parseAt > -1 && parseAt < body.indexOf('.rpc("outreach_search"'));
  assert.ok(body.includes("p: input.filters"));
  assert.equal(body.includes("p_random: true"), false);
  assert.ok(/"error" in input\) return NextResponse\.json\(\{ error: input\.error \}, \{ status: 400 \}\)/.test(body), "a bad body (oversized filters, M13) is a 400");
});

test("contacts/route.ts (review M2): no GET list any more — the search text never rides in a URL", () => {
  const code = codeOnly(readFileSync(join(OUTREACH, "contacts/route.ts"), "utf8"));
  assert.equal(/export async function GET\(/.test(code), false);
  assert.ok(/export async function POST\(/.test(code), "the manual add stays");
});

test("contacts POST: source manual through parseManualAdd; the audit row carries a masked phone only", () => {
  const body = handler("contacts/route.ts", "POST");
  assert.ok(body.indexOf("parseManualAdd(body)") < body.indexOf('.rpc("outreach_merge_contacts"'));
  assert.ok(body.includes("p_import: null"));
  assert.ok(body.includes("phone: maskPhone(row.phone_e164)"));
  assert.equal(/after:[^}]*full_name/.test(body), false, "no name in the audit row");
});

test("contacts POST doc (review M7): says what the merge does — a non-blank value overwrites, a blank never does", () => {
  // the RAW source: codeOnly() strips the comment this pins
  const raw = readFileSync(join(OUTREACH, "contacts/route.ts"), "utf8");
  const doc = raw.slice(raw.indexOf("/**"), raw.indexOf("*/")).replace(/\s*\n\s*\*\s*/g, " ");
  assert.equal(/fills its blanks/.test(doc), false, "the merge overwrites with a non-blank value; it does not only fill blanks");
  assert.match(doc, /non-blank value overwrites/);
  assert.match(doc, /blank never/);
  assert.match(doc, /import_count/, "the manual add counts as an import (import_count + 1, last_imported_at)");
});

test("contacts/[id] PATCH: the current opt-out read first; optOutPatch decides; before / after audited", () => {
  const body = handler("contacts/[id]/route.ts", "PATCH");
  const readAt = body.indexOf('.select("id, phone_e164, opted_out_at, opt_out_source, opt_out_note")');
  const decideAt = body.indexOf("optOutPatch(current, input");
  const updateAt = body.indexOf(".update(");
  assert.ok(readAt > -1 && readAt < decideAt && decideAt < updateAt);
  assert.ok(body.includes("before: { opted_out_at: current.opted_out_at"));
});

test("settings PUT: parseSettingsPatch before the write; the single row (id 1); updated_by the caller", () => {
  const body = handler("settings/route.ts", "PUT");
  assert.ok(body.indexOf("parseSettingsPatch(body)") < body.indexOf(".update("));
  assert.ok(body.includes('.eq("id", 1)'));
  assert.ok(body.includes("updated_by: gate.userId"));
});
