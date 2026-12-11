/**
 * Owner package v3 (11-Dec), supplementary live test: «لوحة التحكم» from the
 * menu ended on a dead page whose address was localhost:3055. Behind nginx, a
 * route handler's req.url is built from the server's own hostname and port
 * (next-server.js: initURL = `${protocol}://${fetchHostname}:${port}${req.url}`),
 * so `new URL(path, req.url)` sent the browser to the server's inside address.
 * A redirect from a route handler therefore carries a RELATIVE Location: the
 * browser resolves it against the address it actually used.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/http/relativeRedirect.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { relativeRedirect } from "./relativeRedirect.ts";

test("a 307 whose Location is the path itself, with no host", () => {
  const res = relativeRedirect("/dashboard/lawyer");
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), "/dashboard/lawyer");
});

test("the query string is kept as given", () => {
  assert.equal(relativeRedirect("/login?from=%2Fdashboard").headers.get("location"), "/login?from=%2Fdashboard");
});

test("never an absolute or protocol-relative address: those fall back to the home page", () => {
  for (const bad of ["http://localhost:3055/dashboard", "https://evil.example/x", "//evil.example/x", "/\\evil.example", "dashboard", ""]) {
    assert.equal(relativeRedirect(bad).headers.get("location"), "/", bad);
  }
});

test("GET /dashboard never builds its redirect from req.url", () => {
  const route = readFileSync(new URL("../../app/dashboard/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(route, /req\.url|request\.url|new URL\(/);
  assert.match(route, /relativeRedirect\(/);
});
