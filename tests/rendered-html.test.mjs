import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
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

test("the auth proxy refreshes an expired session for the current page and browser", async (t) => {
  const user = {
    id: "b375cc7e-5d44-460d-8a57-3e047f5682c7",
    email: "proxy-test@example.com",
    aud: "authenticated",
    role: "authenticated",
    created_at: "2026-01-01T00:00:00Z",
  };
  function session(expiresIn) {
    const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = [
      encode({ alg: "HS256", typ: "JWT" }),
      encode({ sub: user.id, aud: user.aud, role: user.role, exp: expiresAt }),
      "test-signature",
    ].join(".");
    return { access_token: token, refresh_token: "test-refresh-token", token_type: "bearer", expires_in: expiresIn, expires_at: expiresAt, user };
  }
  const expired = session(-60);
  const refreshed = session(3600);
  let refreshCount = 0;
  const auth = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const grant = url.searchParams.get("grant_type");
    response.setHeader("content-type", "application/json");
    if (url.pathname === "/auth/v1/settings" && request.headers.apikey === "sb_publishable_test_key") {
      response.end(JSON.stringify({ external: { email: true, google: false } }));
    } else if (url.pathname === "/auth/v1/token" && grant === "password") response.end(JSON.stringify(expired));
    else if (url.pathname === "/auth/v1/token" && grant === "refresh_token") {
      refreshCount += 1;
      response.end(JSON.stringify(refreshed));
    } else if (url.pathname === "/auth/v1/user" && request.headers.authorization === `Bearer ${refreshed.access_token}`) {
      response.end(JSON.stringify(user));
    } else {
      response.writeHead(401).end(JSON.stringify({ code: "bad_jwt" }));
    }
  });
  auth.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => auth.close((error) => error ? reject(error) : resolve())));
  await once(auth, "listening");
  const accountApp = createTestHarness({
    workers: [{ configPath, secrets: {
      SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`,
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
      RATE_LIMIT_HMAC_SECRET: "local-test-grade-rate-secret-for-worker",
    } }],
  });
  t.after(() => accountApp.close());
  await accountApp.listen();
  await accountApp.getWorker().applyD1Migrations("DB");

  const login = await accountApp.fetch("https://anacode.example/login");
  assert.equal(login.status, 200);
  const loginHtml = await login.text();
  assert.match(loginHtml, /Google sign-in is awaiting provider setup/);
  assert.doesNotMatch(loginHtml, /Sign-in is not available yet/);

  const signedIn = await accountApp.fetch("https://anacode.example/auth/actions/signin", {
    method: "POST",
    headers: { origin: "https://anacode.example", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email: user.email, password: "test account password" }),
    redirect: "manual",
  });
  assert.equal(signedIn.headers.get("location"), "https://anacode.example/profile");
  const expiredCookie = signedIn.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]).join("; ");
  assert.ok(expiredCookie);
  assert.equal(refreshCount, 0);

  const profile = await accountApp.fetch("https://anacode.example/profile", {
    headers: { cookie: expiredCookie },
    redirect: "manual",
  });
  assert.equal(profile.status, 200);
  assert.match(await profile.text(), /proxy-test@example\.com/);
  assert.equal(refreshCount, 1);
  assert.match(profile.headers.get("cache-control"), /private.*no-store/);
  const refreshedCookies = profile.headers.getSetCookie();
  assert.equal(refreshedCookies.length, 1);
  assert.notEqual(refreshedCookies[0].split(";", 1)[0], expiredCookie);
  // Wrangler dispatches over local HTTP. The HTTPS unit fixture covers Secure.
  assert.match(refreshedCookies[0], /; HttpOnly; SameSite=Lax/i);

  const contribution = await accountApp.fetch("https://anacode.example/api/contributions", {
    method: "POST",
    headers: { ...contributionHeaders, cookie: refreshedCookies[0].split(";", 1)[0], "x-user-id": "spoofed" },
    body: JSON.stringify(questionContribution),
  });
  assert.equal(contribution.status, 201);
  const receipt = await contribution.json();
  const { DB } = await accountApp.getWorker().getEnv();
  assert.equal(await DB.prepare("SELECT user_id FROM contributions WHERE id = ?").bind(receipt.id).first("user_id"), user.id);

  const gradeRequest = {
    method: "POST",
    headers: { ...contributionHeaders, cookie: refreshedCookies[0].split(";", 1)[0] },
    body: JSON.stringify({
      problemSlug: "precision-voltage-divider",
      problemVersion: 1,
      idempotencyKey: "e5cfaf65-f060-4c53-afdc-d5c42f770538",
      circuitDocument: createCircuitPreset("precision-voltage-divider"),
    }),
  };
  const grade = await accountApp.fetch("https://anacode.example/api/grade", gradeRequest);
  assert.equal(grade.status, 200);
  const saved = await grade.json();
  assert.equal(saved.passed, true);
  assert.equal(saved.authenticated, true);
  assert.equal(saved.persisted, true);
  const repeat = await accountApp.fetch("https://anacode.example/api/grade", gradeRequest);
  assert.equal(repeat.status, 200);
  assert.deepEqual(await repeat.json(), { ...saved, replayed: true });
  assert.equal(await DB.prepare("SELECT attempt_count FROM user_problem_progress WHERE user_id = ? AND problem_slug = ?")
    .bind(user.id, "precision-voltage-divider").first("attempt_count"), 1);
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
  assert.equal(body.authenticated, false);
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

const contributionHeaders = { "content-type": "application/json", origin: "https://anacode.example", "sec-fetch-site": "same-origin" };
const questionContribution = {
  kind: "question",
  track: "analog",
  title: "Design a current mirror",
  body: "Design a circuit that mirrors a 1 mA reference current.",
  source: "* Fixture draft for review",
};

function submitContribution(body, headers = {}) {
  return app.fetch("https://anacode.example/api/contributions", {
    method: "POST",
    headers: { ...contributionHeaders, ...headers },
    body: JSON.stringify(body),
  });
}

test("community questions and solutions persist privately with retry receipts", async () => {
  const request = { ...questionContribution, submissionId: crypto.randomUUID() };
  const [first, second] = await Promise.all([submitContribution(request, { "x-user-id": "spoofed" }), submitContribution(request)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 201]);
  const receipt = await first.json();
  assert.deepEqual(await second.json(), receipt);
  assert.match(receipt.id, /^[a-f0-9-]{36}$/);
  assert.equal(receipt.status, "pending");
  assert.equal(first.headers.get("cache-control"), "no-store");

  const conflict = await submitContribution({ ...request, title: "Changed title" });
  assert.equal(conflict.status, 409);
  const unknownProblem = await submitContribution({ kind: "solution", track: "analog", problemSlug: "word-multiplexer", body: "Choose one of four inputs." });
  assert.equal(unknownProblem.status, 400);

  const solution = await submitContribution({ kind: "solution", track: "hdl", problemSlug: "word-multiplexer", body: "Choose one of four inputs." });
  assert.equal(solution.status, 201);
  const solutionReceipt = await solution.json();
  const { DB } = await app.getWorker().getEnv();
  const received = await DB.prepare("SELECT kind, track, body, source, problem_slug, user_id, status FROM contributions WHERE id = ?").bind(receipt.id).first();
  assert.deepEqual(received, {
    kind: "question", track: "analog", body: questionContribution.body, source: questionContribution.source, problem_slug: null, user_id: null, status: "pending",
  });
  const storedSolution = await DB.prepare("SELECT problem_slug FROM contributions WHERE id = ?").bind(solutionReceipt.id).first("problem_slug");
  assert.equal(storedSolution, "word-multiplexer");

  const publicRead = await app.fetch("https://anacode.example/api/contributions");
  assert.equal(publicRead.status, 405);
});

test("community contributions reject cross-origin and overlong requests and share an edge write limit", async () => {
  assert.equal((await submitContribution(questionContribution, { origin: "https://other.example" })).status, 403);
  assert.equal((await submitContribution({ ...questionContribution, source: "A".repeat(12_001) })).status, 400);
  assert.equal((await submitContribution({ ...questionContribution, source: "A".repeat(131_073) })).status, 413);

  const headers = { "cf-connecting-ip": "203.0.113.72" };
  const responses = await Promise.all(Array.from({ length: 9 }, () => submitContribution(questionContribution, headers)));
  assert.equal(responses.filter((response) => response.status === 201).length, 8);
  const blocked = responses.find((response) => response.status === 429);
  assert.ok(blocked);
  assert.match(blocked.headers.get("retry-after") ?? "", /^\d+$/);
});
