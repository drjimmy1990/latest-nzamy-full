import assert from "node:assert/strict";
import test from "node:test";
import {createSearchActivity} from "./searchActivity.ts";
import {stagedCspHeaders} from "./security/cspRollout.ts";

test("memory windows preserve overlapping requests and separate graph from library", () => {
  const meter = createSearchActivity();
  const a = meter.start("library", 0, 0);
  const b = meter.start("library", 10, 3);
  const c = meter.start("graph", 5, 0);
  a(true,20,2097152); a(false,90,1);
  assert.deepEqual(meter.sample().library,{active:1,peak:2,completed:1,failed:0,longestMs:20,maxRssRiseMiB:2});
  b(false,42,0); c(true,50,0);
  const next=meter.sample();
  assert.deepEqual(next.library,{active:0,peak:1,completed:1,failed:1,longestMs:32,maxRssRiseMiB:0});
  assert.equal(next.graph.completed,1);
  assert.equal(next.graph.failed,0);
  assert.equal(meter.sample().library.peak,0);
});
test("CSP stages stay off by default and never enforce script, checkout or image sources", () => {
  const policy = "script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; report-uri /api/v1/security/csp-report";
  for (const mode of [undefined,"","full","1"]) assert.deepEqual(stagedCspHeaders(mode,policy),[]);
  assert.deepEqual(stagedCspHeaders("structure","object-src 'none'"),[]);
  const first=stagedCspHeaders("objects",policy)[0];
  assert.equal(first.key,"Content-Security-Policy");
  assert.equal(first.value,"object-src 'none'; report-uri /api/v1/security/csp-report");
  assert.equal(stagedCspHeaders("structure",policy)[0].value,policy.slice(policy.indexOf("object-src")));
});
