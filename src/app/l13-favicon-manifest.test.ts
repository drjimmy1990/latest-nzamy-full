/**
 * L-13 (owner package 12-10): /favicon.ico and /manifest.webmanifest
 * answered 404.
 *
 *   - /favicon.ico: a real icon file, public/favicon.ico (PNG-in-ICO, 16, 32
 *     and 48 px, drawn from public/icon.png). Next serves it as a static
 *     file; the <head>'s icon links are unchanged.
 *   - /manifest.webmanifest: src/app/manifest.ts, Next's manifest route
 *     (application/manifest+json). It is public/manifest.json word for word;
 *     that file stays for the service worker's offline shell (public/sw.js).
 *     Next links the route from every page, so the root layout no longer
 *     names /manifest.json.
 *   - src/proxy.ts lets both through: the matcher skips favicon.ico, and
 *     /manifest.webmanifest is in no redirect, protected or private list.
 *   - The CSP's manifest-src names the site's own origin as well as 'self'
 *     (a report showed it blocked: securityHeaders.test.ts).
 *
 * Negative control (ac25579a): public/favicon.ico and src/app/manifest.ts did
 * not exist (the file does not load), and the layout named /manifest.json.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l13-favicon-manifest.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import manifest from "./manifest.ts";
import { deadPageRedirectFor } from "../constants/navigation.deadRoutes.ts";
import { isPrivatePath } from "../lib/publicSeo/privatePages.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("L-13: /manifest.webmanifest serves public/manifest.json word for word", () => {
  const json = JSON.parse(read("../../public/manifest.json"));
  assert.deepEqual(manifest(), json);
  assert.equal(manifest().start_url, "/");
  assert.ok((manifest().icons ?? []).length >= 5);
});

test("L-13: the root layout leaves the manifest link to src/app/manifest.ts", () => {
  const layout = read("./layout.tsx");
  assert.doesNotMatch(layout, /manifest:\s*"\/manifest\.json"/);
  // the offline shell still caches the JSON file, which stays in public/
  assert.match(read("../../public/sw.js"), /"\/manifest\.json"/);
});

/** The icons of an .ico: each entry's size and the PNG it holds. */
function icoEntries(buf: Buffer): Array<{ w: number; h: number; png: { width: number; height: number } }> {
  assert.equal(buf.readUInt16LE(0), 0, "reserved");
  assert.equal(buf.readUInt16LE(2), 1, "type 1: an icon");
  const count = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const w = buf[at] || 256;
    const h = buf[at + 1] || 256;
    const size = buf.readUInt32LE(at + 8);
    const offset = buf.readUInt32LE(at + 12);
    const data = buf.subarray(offset, offset + size);
    assert.equal(data.length, size, `entry ${i} lies inside the file`);
    assert.deepEqual([...data.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `entry ${i} is a PNG`);
    out.push({ w, h, png: { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } });
  }
  return out;
}

test("L-13: public/favicon.ico is a real icon (16, 32 and 48 px PNGs)", () => {
  const buf = readFileSync(new URL("../../public/favicon.ico", import.meta.url));
  const entries = icoEntries(buf);
  assert.deepEqual(entries.map((e) => e.w), [16, 32, 48]);
  for (const e of entries) assert.deepEqual(e.png, { width: e.w, height: e.h });
  assert.ok(buf.length < 20_000, `${buf.length} bytes`);
});

test("L-13: src/proxy.ts neither blocks nor redirects either address", () => {
  const proxy = read("../proxy.ts");
  // the matcher skips favicon.ico (and every .ico)
  const matcher = proxy.slice(proxy.indexOf("export const config"));
  assert.match(matcher, /\(\?!_next\/static\|_next\/image\|word-addin\/\|favicon\.ico\|/);
  // /manifest.webmanifest reaches NextResponse.next(): no redirect, protected or private entry names it
  const redirects = proxy.slice(proxy.indexOf("const REDIRECTS"), proxy.indexOf("};", proxy.indexOf("const REDIRECTS")));
  const prot = proxy.slice(proxy.indexOf("const PROTECTED = ["), proxy.indexOf("];", proxy.indexOf("const PROTECTED = [")));
  const prefixes = [...prot.matchAll(/^\s*"([^"]+)",/gm)].map((m) => m[1]);
  assert.ok(prefixes.includes("/dashboard"), "read the PROTECTED list");
  for (const path of ["/manifest.webmanifest", "/favicon.ico"]) {
    assert.ok(!redirects.includes(`"${path}"`), path);
    assert.ok(!prefixes.some((p) => path.startsWith(p)), path);
    assert.equal(deadPageRedirectFor(path), null, path);
    assert.equal(isPrivatePath(path), false, path);
  }
});
