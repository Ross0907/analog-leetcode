import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createTestHarness } from "wrangler";
import { createCircuitPreset } from "../lib/circuit-presets.ts";

const configPath = new URL("../dist/server/wrangler.json", import.meta.url);
const testSecrets = { SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" };
const app = createTestHarness({
  workers: [{ configPath, secrets: { ...testSecrets, RATE_LIMIT_HMAC_SECRET: "local-test-grade-rate-secret-for-worker" } }],
});

before(async () => {
  await app.listen();
  await app.getWorker().applyD1Migrations("DB");
});
after(() => app.close());

test("renders the finished AnaCode landing page with security headers", async () => {
  const response = await app.fetch("https://anacode.example/", { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const csp = response.headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /frame-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-eval'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src-attr 'none'/);
  assert.doesNotMatch(csp, /(?:^|;\s*)style-src\s[^;]*'unsafe-inline'/);
  assert.doesNotMatch(csp, /(?:^|;\s*)style-src-elem\s[^;]*'unsafe-inline'/);
  const nonce = csp.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, "the HTML response must carry a per-response script nonce");
  const html = await response.text();
  assert.match(html, /<title>AnaCode — Practice electronics by designing circuits<\/title>/i);
  assert.match(html, /Learn circuit design by/);
  assert.match(html, /Specifications, not multiple choice/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
  const scriptTags = [...html.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
  const styleTags = [...html.matchAll(/<style\b[^>]*>/gi)].map((match) => match[0]);
  assert.ok(scriptTags.length > 0, "the rendered app should include its hydration scripts");
  assert.ok(scriptTags.every((tag) => tag.includes(`nonce="${nonce}"`)), "every script must carry the CSP nonce");
  assert.ok(styleTags.every((tag) => tag.includes(`nonce="${nonce}"`)), "every inline stylesheet must carry the CSP nonce");

  const secondResponse = await app.fetch("https://anacode.example/", { headers: { accept: "text/html" } });
  const secondNonce = secondResponse.headers.get("content-security-policy")?.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
  assert.ok(secondNonce);
  assert.notEqual(secondNonce, nonce, "HTML CSP nonces must be unique per response");
});

test("renders a real challenge workspace", async () => {
  const response = await app.fetch("https://anacode.example/problems/precision-voltage-divider", { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Precision voltage divider/);
  assert.match(html, /Schematic/);
  assert.match(html, /SPICE/);
  assert.match(html, /Automated checks available/);
  assert.match(html, /CircuitJS schematic editor/);
  assert.match(html, /\/embedded\/circuitjs\/circuitjs\.html/);
});

test("only the native editor runtime receives the GWT scripting policy", async () => {
  const response = await app.fetch("https://anacode.example/embedded/circuitjs/circuitjs.html?running=false");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  const csp = response.headers.get("content-security-policy");
  assert.match(csp, /frame-ancestors 'self'/);
  assert.match(csp, /script-src 'self' 'unsafe-inline' 'unsafe-eval'/);
  assert.match(await response.text(), /CircuitJS1 · AnaCode schematic editor/);
});

test("HDL routes retain app security while local tools receive a bounded same-origin policy", async () => {
  const page = await app.fetch("https://anacode.example/hdl/playground");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(await page.text(), /HDL workbench/);
  for (const path of ["/embedded/hdl/viewer/index.html", "/hdl/runner.worker.js"]) {
    const response = await app.fetch(`https://anacode.example${path}`);
    assert.equal(response.status, 200);
    const csp = response.headers.get("content-security-policy");
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-(?:inline|eval)'/);
    assert.match(csp, /connect-src 'self' blob:/);
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  }
});

test("auth callbacks preserve no-referrer through the Worker response wrapper", async () => {
  const response = await app.fetch("https://anacode.example/auth/callback?error=access_denied", { redirect: "manual" });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("grades a constrained anonymous practice submission", async () => {
  const response = await app.fetch("https://anacode.example/api/grade", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://anacode.example", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({
      problemSlug: "precision-voltage-divider",
      problemVersion: 1,
      idempotencyKey: "c886b6b0-302e-44b9-843f-ae98a272ea82",
      circuitDocument: createCircuitPreset("precision-voltage-divider"),
    }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.passed, true);
  assert.equal(body.score, 100);
  assert.equal(body.persisted, false);
  assert.equal(body.graderVersion, "divider-fixed-topology-v2.0.0");
});

test("rejects cross-origin and malformed grade requests", async () => {
  const crossOrigin = await app.fetch("https://anacode.example/api/grade", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://attacker.example", "sec-fetch-site": "cross-site" },
    body: "{}",
  });
  assert.equal(crossOrigin.status, 403);

  const malformed = await app.fetch("https://anacode.example/api/grade", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://anacode.example", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ problemSlug: "precision-voltage-divider", problemVersion: 1, idempotencyKey: "not-a-uuid", solution: { r1: -1 } }),
  });
  assert.equal(malformed.status, 400);
});

test("trusted edge traffic fails closed when shared rate-limit configuration is unavailable", async (t) => {
  const misconfigured = createTestHarness({
    workers: [{ configPath, secrets: { ...testSecrets, RATE_LIMIT_HMAC_SECRET: "" } }],
  });
  t.after(() => misconfigured.close());
  await misconfigured.listen();
  const response = await misconfigured.fetch("https://anacode.example/api/grade", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://anacode.example",
      "sec-fetch-site": "same-origin",
      "cf-connecting-ip": "203.0.113.8",
    },
    body: "{}",
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Grading is temporarily unavailable. Try again shortly." });
});
