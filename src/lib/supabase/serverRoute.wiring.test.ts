/**
 * serverRoute.wiring.test.ts — every server-side Supabase client and every
 * hand-built REST call goes through serverRoute.ts, so SUPABASE_INTERNAL_URL
 * reaches all of them. Source-level: the clients need a running Supabase.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/supabase/serverRoute.wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SRC = join(import.meta.dirname, "..", "..");
const rel = (p: string) => relative(join(SRC, ".."), p).split(sep).join("/");

function sources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
        out.push({ file: rel(p), text: readFileSync(p, "utf8").replace(/\r\n/g, "\n") });
      }
    }
  };
  walk(SRC);
  return out;
}

// Files where the public URL itself is the right one.
const PUBLIC_ON_PURPOSE: Record<string, string> = {
  "src/lib/supabase/client.ts": "the browser's client",
  "src/lib/supabase/serverRoute.ts": "the route itself",
  "src/instrumentation.ts": "the start-up probe checks the PUBLIC auth route on purpose",
  "src/lib/ai/graphWatchdogCore.ts": "the watchdog has its own GRAPH_WATCHDOG_SUPABASE_URL",
  "src/app/api/v1/admin/outreach/campaigns/route.ts":
    "not a call: the header image link must be a PUBLIC storage link (Meta fetches it), so its prefix is checked against the public URL",
};

// a cache key made of the public host is not a call
const HOST_KEY = /new URL\(process\.env\.NEXT_PUBLIC_SUPABASE_URL \?\? ""\)\.host/g;

test("every file that reads the public Supabase URL for a call routes it through serverRoute.ts", () => {
  const offenders: string[] = [];
  for (const { file, text } of sources()) {
    if (file in PUBLIC_ON_PURPOSE) continue;
    const calls = text.replace(HOST_KEY, "");
    if (!/process\.env\.NEXT_PUBLIC_SUPABASE_URL/.test(calls)) continue;
    if (!/from ["'](@\/lib\/supabase\/serverRoute|\.\.?\/[^"']*serverRoute)["']/.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test("every server-side client made with the public URL spreads supabaseServerOptions() into its options", () => {
  const offenders: string[] = [];
  let clients = 0;
  for (const { file, text } of sources()) {
    if (file in PUBLIC_ON_PURPOSE) continue;
    const made = (text.match(/create(?:Server|Supabase)?Client\(\s*process\.env\.NEXT_PUBLIC_SUPABASE_URL/g) ?? []).length;
    const routed = (text.match(/\.\.\.supabaseServerOptions\(/g) ?? []).length;
    clients += made;
    if (made > routed) offenders.push(`${file}: ${made} client(s), ${routed} routed`);
  }
  assert.deepEqual(offenders, []);
  assert.ok(clients >= 13, `expected the known server clients (server.ts 2, proxy.ts 6, callback 1, stats 2, blog 1, city 1), found ${clients}`);
});

test("no hand-built REST call takes its base from the public URL", () => {
  const offenders: string[] = [];
  for (const { file, text } of sources()) {
    if (file in PUBLIC_ON_PURPOSE) continue;
    if (/(?:const|let)\s+\w+\s*=\s*process\.env\.(?:SUPABASE_URL \?\? process\.env\.)?NEXT_PUBLIC_SUPABASE_URL\s*;/.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
  // the one that reads its env from a parameter (sendEmail.ts, the test-mail sink check)
  const mail = readFileSync(join(SRC, "lib", "email", "sendEmail.ts"), "utf8");
  assert.match(mail, /const base = \(supabaseServerUrl\(env\) \?\? ""\)/);
});

test("the server's own clients: both in server.ts and all six in the proxy", () => {
  const server = readFileSync(join(SRC, "lib", "supabase", "server.ts"), "utf8");
  assert.equal((server.match(/\.\.\.supabaseServerOptions\(/g) ?? []).length, 2);
  const proxy = readFileSync(join(SRC, "proxy.ts"), "utf8");
  assert.equal((proxy.match(/createServerClient\(/g) ?? []).length, 6);
  assert.equal((proxy.match(/\.\.\.supabaseServerOptions\(/g) ?? []).length, 6);
});
