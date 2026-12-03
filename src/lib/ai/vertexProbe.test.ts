/**
 * vertexProbe.test.ts — batch l24 «licence»: the pure half of
 * scripts/vertex-generate-probe.mjs. The probe prints ONE line (step, status,
 * model, location) and nothing from the answer, the token or the env file.
 *
 * NEGATIVE CONTROL (noted in the l24 report): make probeLine append
 * JSON.stringify(result) → "nothing from the answer" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/vertexProbe.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import zlib from "node:zlib";

import {
  PROBE_PNG_B64,
  parseDotEnv,
  parseProbeArgs,
  planVertexProbe,
  probeExitCode,
  probeLine,
  probeRequest,
} from "./vertexProbe.ts";

function fakeServiceAccountB64(): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return Buffer.from(
    JSON.stringify({
      type: "service_account",
      project_id: "secret-project-id",
      client_email: "probe@secret-project-id.iam.gserviceaccount.com",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    }),
  ).toString("base64");
}

test("args: --kind=licence (default) | review, --dotenv=<path>; anything else refused without echoing a value", () => {
  assert.deepEqual(parseProbeArgs([]), { kind: "licence", envFile: null });
  assert.deepEqual(parseProbeArgs(["--kind=review"]), { kind: "review", envFile: null });
  assert.deepEqual(parseProbeArgs(["--dotenv=/root/x.env", "--kind=licence"]), { kind: "licence", envFile: "/root/x.env" });
  assert.ok("error" in parseProbeArgs(["--kind=other"]));
  assert.ok("error" in parseProbeArgs(["--dotenv="]));
  const err = parseProbeArgs(["GEMINI_API_KEY=secret-value"]);
  assert.ok("error" in err && !err.error.includes("secret-value"), "a stray value is never echoed");
});

test("env file: comments, blanks, export, quotes, CRLF; the first value wins", () => {
  const env = parseDotEnv('# c\r\nA=1\r\n\r\nexport B="two words"\nC=\'x=y\'\nA=again\nNOEQ\n=v\n');
  assert.deepEqual(env, { A: "1", B: "two words", C: "x=y" });
});

test("the stand-in photo is a valid 16×16 PNG", () => {
  const png = Buffer.from(PROBE_PNG_B64, "base64");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let off = 8;
  const types: string[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString("ascii");
    const data = png.subarray(off + 8, off + 8 + len);
    assert.equal(png.readUInt32BE(off + 8 + len), zlib.crc32(png.subarray(off + 4, off + 8 + len)) >>> 0, `${type} CRC`);
    if (type === "IHDR") {
      assert.equal(data.readUInt32BE(0), 16);
      assert.equal(data.readUInt32BE(4), 16);
    }
    if (type === "IDAT") assert.equal(zlib.inflateSync(data).length, 16 * (1 + 16 * 3));
    types.push(type);
    off += 12 + len;
  }
  assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
});

test("plan: Vertex from the service account whatever GEMINI_CHECKS_BACKEND says; model and location from the env", () => {
  const SA = fakeServiceAccountB64();
  const none = planVertexProbe({ GEMINI_API_KEY: "secret-key" }, "licence");
  assert.equal(none.ok, false);
  assert.ok(!none.ok && !none.line.includes("secret-key"));
  const p = planVertexProbe({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA }, "licence");
  assert.ok(p.ok);
  assert.equal(p.ok && p.model, "gemini-3.5-flash-lite");
  assert.equal(p.ok && p.location, "global");
  const r = planVertexProbe({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA, VERTEX_LOCATION: "europe-west4", GEMINI_REVIEW_MODEL: "gemini-2.5-flash-lite" }, "review");
  assert.equal(r.ok && r.location, "europe-west4");
  assert.equal(r.ok && r.model, "gemini-2.5-flash-lite");
});

test("request: the check's own shape — the licence one with the PNG inline, the review one with its enum schema", () => {
  const lic = probeRequest("licence", "gemini-2.5-flash") as { contents: Array<{ parts: Array<Record<string, unknown>> }>; generationConfig: Record<string, unknown> };
  assert.deepEqual(lic.contents[0].parts[1], { inlineData: { mimeType: "image/png", data: PROBE_PNG_B64 } });
  assert.deepEqual(lic.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  const rev = probeRequest("review", "gemini-2.5-flash") as { systemInstruction: unknown; generationConfig: { responseSchema: unknown } };
  assert.ok(rev.systemInstruction);
  assert.ok(rev.generationConfig.responseSchema);
});

test("output: one line — step, status, model, location; nothing from the answer, the token or the account", () => {
  const ok = probeLine({ ok: true, status: 200, body: { candidates: [{ content: { parts: [{ text: "secret-answer" }] } }] } }, "gemini-2.5-flash", "global");
  assert.equal(ok, "vertex probe: step=generateContent status=200 model=gemini-2.5-flash location=global");
  assert.equal(probeLine({ ok: false, stage: "login", detail: "vertex_login_http_400" }, "m", "global"), "vertex probe: step=login status=400 model=m location=global");
  assert.equal(probeLine({ ok: false, stage: "login", detail: "vertex_login" }, "m", "global"), "vertex probe: step=login status=network model=m location=global");
  assert.equal(probeLine({ ok: false, stage: "login", detail: "timeout" }, "m", "global"), "vertex probe: step=login status=timeout model=m location=global");
  assert.equal(probeLine({ ok: false, stage: "call", detail: "http_404" }, "m", "us-central1"), "vertex probe: step=generateContent status=404 model=m location=us-central1");
  assert.equal(probeLine({ ok: false, stage: "call", detail: "weird secret text" }, "m", "global"), "vertex probe: step=generateContent status=network model=m location=global");
  assert.equal(probeExitCode({ ok: true, status: 200, body: null }), 0);
  assert.equal(probeExitCode({ ok: false, stage: "call", detail: "http_500" }), 1);
});

test("the script: env read into a private object, one line printed, never the body / env / token", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "..", "scripts", "vertex-generate-probe.mjs"), "utf8");
  assert.ok(src.includes('import { geminiGenerateContent } from "../src/lib/ai/geminiChecks.ts";'), "the same call as the checks");
  assert.ok(src.includes("const env = parseDotEnv(readFileSync(envPath, \"utf8\"));"));
  assert.doesNotMatch(src, /process\.env\s*(\[|\.|=)/, "never reads or writes process.env");
  // every line it can print, exactly: the plan line, the probe line, two fixed errors
  const prints = (src.match(/console\.(?:log|error)\(.*\);/g) ?? []).sort();
  assert.deepEqual(prints, [
    'console.error("vertex probe: the env file was not found");',
    "console.error(`vertex probe: ${args.error} — use --kind=licence|review [--dotenv=<path>]`);",
    "console.log(plan.line);",
    "console.log(probeLine(result, plan.model, plan.location));",
  ].sort());
  assert.doesNotMatch(src, /--env-file/, "node itself takes --env-file, wherever it is written");
  assert.doesNotMatch(src, /supabase|createClient|writeFile/i, "no database, no file written");
});
