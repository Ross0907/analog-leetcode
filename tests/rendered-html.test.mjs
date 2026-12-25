import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import test, { after, before } from "node:test";
import { createTestHarness } from "wrangler";
import { createCircuitPreset } from "../lib/circuit-presets.ts";
import { getChallenge } from "../lib/challenges.ts";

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
  assert.equal(html.match(/<title>([^<]*)<\/title>/i)?.[1], "AnaCode - Practice electronics by designing circuits");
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

test("publishes a crawler-readable site logo and preview image", async () => {
  const homepage = await app.fetch("https://anacode.example/", { headers: { "user-agent": "Googlebot" } });
  assert.equal(homepage.status, 200);
  const html = await homepage.text();
  assert.match(html, /<link\b[^>]*rel="icon"[^>]*href="\/favicon\.png"[^>]*>/u);
  assert.match(html, /<meta\b[^>]*property="og:image"[^>]*content="https:\/\/anacode\.pages\.dev\/og\.png"/u);
  const schema = html.match(/<script\b[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/su)?.[1];
  assert.ok(schema, "the homepage must include server-rendered structured data");
  const graph = JSON.parse(schema)["@graph"];
  const site = graph.find(entity => entity["@type"] === "WebSite");
  const publisher = graph.find(entity => entity["@id"] === site.publisher["@id"]);
  assert.equal(site.name, "AnaCode");
  assert.equal(publisher["@type"], "Organization");
  assert.equal(publisher.logo.url, "https://anacode.pages.dev/favicon.png");
  assert.equal(publisher.logo.width, 192);
  assert.equal(publisher.logo.height, 192);

  for (const [path, width, height] of [["favicon.png", 192, 192], ["apple-touch-icon.png", 180, 180], ["og.png", 1536, 1024]]) {
    const response = await app.fetch(`https://anacode.example/${path}`, { headers: { "user-agent": "Googlebot-Image" } });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type") ?? "", /^image\/png\b/u, path);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", path);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], path);
  }

  const fallback = await app.fetch("https://anacode.example/favicon.ico");
  assert.equal(fallback.status, 200);
  assert.match(fallback.headers.get("content-type") ?? "", /^image\//u);
  const ico = Buffer.from(await fallback.arrayBuffer());
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);

  const robots = await app.fetch("https://anacode.example/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /^User-Agent: \*\r?\nAllow: \//imu);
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
  assert.match(response.headers.get("permissions-policy"), /camera=\(\), microphone=\(\)/);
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
  for (const path of ["/embedded/hdl/viewer/index.html", "/hdl/runner.worker.js", "/hdl/elaborate.worker.js", "/hdl/yosys/bundle.js"]) {
    const response = await app.fetch(`https://anacode.example${path}`);
    assert.equal(response.status, 200);
    const csp = response.headers.get("content-security-policy");
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-(?:inline|eval)'/);
    assert.match(csp, /connect-src 'self' blob:/);
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(response.headers.get("origin-agent-cluster"), "?1");
  }
});

test("built SPICE workers receive their own static content security policy", async () => {
  const files = await readdir(new URL("../dist/client/_next/static/workers/", import.meta.url));
  const script = files.find(path => path.endsWith(".js"));
  assert.ok(script, "the production build must include the SPICE worker");
  const response = await app.fetch(`https://anacode.example/_next/static/workers/${script}`);
  assert.equal(response.status, 200);
  const policy = response.headers.get("content-security-policy");
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(policy, /connect-src 'self';/);
  const scriptText = await response.text();
  assert.ok(!scriptText.includes("data:application/wasm;base64,"));
  const wasmPath = scriptText.match(/\/_next\/static\/workers\/ngspice-[0-9a-f]{16}\.wasm/)?.[0];
  assert.ok(wasmPath, "the production worker must reference the same-origin solver");
  const wasm = await app.fetch(new URL(wasmPath, "https://anacode.example"));
  assert.equal(wasm.status, 200);
  assert.match(wasm.headers.get("content-type") ?? "", /^application\/wasm\b/);
  const manifest = JSON.parse(await readFile(new URL("../docs/simulator-artifact-manifest.json", import.meta.url), "utf8"));
  const bytes = new Uint8Array(await wasm.arrayBuffer());
  assert.equal(bytes.length, manifest.embeddedWasm.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest.embeddedWasm.sha256);
});

test("auth callbacks preserve no-referrer through the Worker response wrapper", async () => {
  const response = await app.fetch("https://anacode.example/auth/callback?error=access_denied", { redirect: "manual" });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("email auth actions share a visitor limit before contacting the provider", async () => {
  const origin = "https://anacode.example";
  const requestAction = async (action, address) => {
    const response = await app.fetch(`${origin}/auth/actions/${action}`, {
      method: "POST",
      redirect: "manual",
      headers: { origin, "cf-connecting-ip": address, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email: "test@example.test" }),
    });
    assert.equal(response.status, 303);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return new URL(response.headers.get("location")).searchParams.get("error");
  };
  const address = "203.0.113.44";
  const results = [];
  for (let index = 0; index < 13; index++) {
    results.push(await requestAction(index % 2 === 0 ? "signup" : "reset-password", address));
  }
  assert.equal(results[0], "configuration");
  assert.ok(results.includes("rate_limit"));
  assert.equal(await requestAction("signin", address), "configuration");
  assert.equal(await requestAction("reset-password", "203.0.113.45"), "configuration");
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

  const rankingUrl = "https://anacode.example/api/solution-rankings/precision-voltage-divider?metric=power";
  const originalBoard = await accountApp.fetch(rankingUrl, { headers: gradeRequest.headers });
  assert.equal(originalBoard.status, 200);
  assert.match(originalBoard.headers.get("cache-control"), /private.*no-store/);
  let board = await originalBoard.json();
  assert.equal(board.total, 1);
  assert.deepEqual(board.personalBest, { rank: 1, value: saved.ranking.power, percentile: null, tied: 1 });
  assert.deepEqual(board.histogram, [{ lower: saved.ranking.power, upper: saved.ranking.power, count: 1 }]);
  assert.equal(board.entries[0].isYou, true);
  assert.match(board.entries[0].alias, /^Builder [0-9a-f]{10}$/);
  assert.doesNotMatch(JSON.stringify(board), /proxy-test|b375cc7e|e5cfaf65|circuitDocument/);

  async function resubmitDivider(resistance) {
    const input = JSON.parse(gradeRequest.body);
    input.idempotencyKey = crypto.randomUUID();
    for (const component of input.circuitDocument.components) {
      if (component.kind === "resistor") component.parameters.resistanceOhm = resistance;
    }
    const result = await accountApp.fetch("https://anacode.example/api/grade", { ...gradeRequest, body: JSON.stringify(input) });
    assert.equal(result.status, 200);
    return result.json();
  }
  const improved = await resubmitDivider(20_000);
  assert.equal(improved.passed, true);
  assert.ok(improved.ranking.power < saved.ranking.power);
  const worse = await resubmitDivider(4_700);
  assert.equal(worse.passed, true);
  assert.ok(worse.ranking.power > improved.ranking.power);
  const rejected = await resubmitDivider(1_000);
  assert.equal(rejected.passed, false);
  assert.equal(rejected.ranking, undefined);
  board = await (await accountApp.fetch(rankingUrl, { headers: gradeRequest.headers })).json();
  assert.equal(board.total, 1);
  assert.equal(board.personalBest.value, improved.ranking.power);
  assert.equal(await DB.prepare("SELECT COUNT(*) AS total FROM ranked_solution_bests WHERE user_id = ?").bind(user.id).first("total"), 3);

  const compared = await accountApp.fetch(`${rankingUrl}&value=${worse.ranking.power}`, { headers: gradeRequest.headers });
  assert.equal(compared.status, 200);
  assert.deepEqual(await compared.json(), { ...board, comparison: { rank: 1, percentile: null, tied: 0, others: 0 } });

  const publicBoard = await (await accountApp.fetch(rankingUrl)).json();
  assert.equal(publicBoard.personalBest, null);
  assert.deepEqual(publicBoard.entries, board.entries.map(entry => ({ ...entry, isYou: false })));

  function submitPractice(input) {
    return accountApp.fetch("https://anacode.example/api/grade", {
      ...gradeRequest,
      body: JSON.stringify({ problemVersion: 1, idempotencyKey: crypto.randomUUID(), ...input }),
    });
  }

  const problemSlug = "adc-acquisition-settling";
  const numerical = { problemSlug, idempotencyKey: crypto.randomUUID(), answer: 149.82e-6 };
  const wrongAnswer = await submitPractice({ problemSlug, answer: 100e-6 });
  assert.equal(wrongAnswer.status, 200);
  assert.deepEqual(await wrongAnswer.json().then(({ passed, persisted }) => ({ passed, persisted })), { passed: false, persisted: true });
  const rightAnswer = await submitPractice(numerical);
  assert.equal(rightAnswer.status, 200);
  const savedAnswer = await rightAnswer.json();
  assert.equal(savedAnswer.passed, true);
  assert.equal(savedAnswer.persisted, true);
  assert.equal(savedAnswer.graderVersion, "numerical-answer-v1");
  assert.equal(savedAnswer.ranking, undefined);
  assert.deepEqual(await (await submitPractice(numerical)).json(), { ...savedAnswer, replayed: true });
  assert.equal((await submitPractice({ ...numerical, answer: 100e-6 })).status, 409);
  const answerProgress = await DB.prepare("SELECT attempt_count, best_score, solved_at FROM user_problem_progress WHERE user_id = ? AND problem_slug = ?")
    .bind(user.id, problemSlug).first();
  assert.equal(answerProgress.attempt_count, 2);
  assert.equal(answerProgress.best_score, 100);
  assert.ok(answerProgress.solved_at);

  const circuit = getChallenge("bjt-bias-across-beta").nativeCircuit;
  const simulation = { circuit, checks: [{ id: "vce", value: 5 }] };
  const measured = await submitPractice({ problemSlug: "bjt-bias-across-beta", simulation });
  assert.equal(measured.status, 200);
  assert.deepEqual(await measured.json().then(({ passed, persisted, graderVersion, ranking }) => ({ passed, persisted, graderVersion, ranking })), {
    passed: true, persisted: true, graderVersion: "browser-circuit-v1", ranking: undefined,
  });
  const unavailable = await submitPractice({ problemSlug: "bjt-bias-across-beta", simulation: { circuit, checks: [{ id: "vce", value: null }] } });
  assert.equal(unavailable.status, 200);
  assert.deepEqual(await unavailable.json().then(({ passed, persisted }) => ({ passed, persisted })), { passed: false, persisted: true });
  assert.equal((await submitPractice({ problemSlug: "precision-voltage-divider", simulation })).status, 400);
  assert.equal((await submitPractice({ problemSlug: "bjt-bias-across-beta", simulation: { circuit, checks: [{ id: "unknown", value: 5 }] } })).status, 400);
  assert.deepEqual(await DB.prepare("SELECT attempt_count, best_score, solved_at FROM user_problem_progress WHERE user_id = ? AND problem_slug = ?")
    .bind(user.id, "bjt-bias-across-beta").first(), { attempt_count: 2, best_score: 0, solved_at: null });

  const answerHistory = await DB.prepare("SELECT status, solution_json FROM submissions WHERE user_id = ? AND problem_slug = ? ORDER BY status")
    .bind(user.id, problemSlug).all();
  assert.deepEqual(answerHistory.results.map(row => ({ status: row.status, ...JSON.parse(row.solution_json) })), [
    { status: "accepted", answer: 149.82e-6 },
    { status: "rejected", answer: 100e-6 },
  ]);
  const simulationHistory = await DB.prepare("SELECT status, solution_json FROM submissions WHERE user_id = ? AND problem_slug = ? ORDER BY status")
    .bind(user.id, "bjt-bias-across-beta").all();
  assert.deepEqual(simulationHistory.results.map(row => ({ status: row.status, ...JSON.parse(row.solution_json) })), [
    { status: "accepted", simulation },
    { status: "rejected", simulation: { circuit, checks: [{ id: "vce", value: null }] } },
  ]);
  assert.equal(await DB.prepare("SELECT COUNT(*) AS total FROM ranked_solution_bests WHERE user_id = ?").bind(user.id).first("total"), 3);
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

test("public solution distributions use one personal best, tied places and the current grading version", async () => {
  const rankingUrl = "https://anacode.example/api/solution-rankings/precision-voltage-divider";
  const empty = await app.fetch(rankingUrl);
  assert.equal(empty.status, 200);
  const emptyBoard = await empty.json();
  assert.equal(emptyBoard.total, 0);
  assert.deepEqual(emptyBoard.entries, []);
  assert.deepEqual(emptyBoard.histogram, []);
  assert.equal(emptyBoard.comparison, undefined);
  for (const invalid of ["", "Infinity", "1e999", "0x20", "1 kΩ"]) {
    assert.equal((await app.fetch(`${rankingUrl}?value=${encodeURIComponent(invalid)}`)).status, 400);
  }
  assert.equal((await app.fetch(`${rankingUrl}?metric=absent`)).status, 404);
  assert.equal((await app.fetch("https://anacode.example/api/solution-rankings/rc-high-pass")).status, 404);

  const { DB } = await app.getWorker().getEnv();
  const boardFixtures = [
    { userId: "fixture-ranked-a", power: 0.2, version: 1, grader: "divider-fixed-topology-v2.0.0" },
    { userId: "fixture-ranked-b", power: 0.2, version: 1, grader: "divider-fixed-topology-v2.0.0" },
    { userId: "fixture-ranked-c", power: 0.7, version: 1, grader: "divider-fixed-topology-v2.0.0" },
    { userId: "fixture-previous-grader", power: 0.1, version: 1, grader: "divider-fixed-topology-v1.0.0" },
    { userId: "fixture-newer-problem", power: 0.3, version: 2, grader: "divider-fixed-topology-v2.0.0" },
  ];
  await DB.batch(boardFixtures.flatMap(({ userId, power, version, grader }) => {
    const submissionId = `${userId}-submission`;
    return [
      DB.prepare("INSERT INTO users (id, email, display_name) VALUES (?, ?, ?)").bind(userId, `${userId}@private.example`, "Private name"),
      DB.prepare("INSERT INTO submissions (id, user_id, problem_slug, problem_version, status, solution_json, score, runtime_ms, grader_version, idempotency_key) VALUES (?, ?, 'precision-voltage-divider', ?, 'accepted', '{}', 100, 0, ?, ?)")
        .bind(submissionId, userId, version, grader, submissionId),
      DB.prepare("INSERT INTO ranked_solution_bests (problem_slug, problem_version, ranking_version, grader_version, metric_id, user_id, submission_id, value, sort_value) VALUES ('precision-voltage-divider', ?, 1, ?, 'power', ?, ?, ?, ?)")
        .bind(version, grader, userId, submissionId, power, power),
      DB.prepare("INSERT INTO ranked_solution_bests (problem_slug, problem_version, ranking_version, grader_version, metric_id, user_id, submission_id, value, sort_value) VALUES ('precision-voltage-divider', ?, 1, ?, 'margin', ?, ?, ?, ?)")
        .bind(version, grader, userId, submissionId, power, -power),
    ];
  }));

  const current = await app.fetch(rankingUrl, { headers: { "x-user-id": "fixture-ranked-a" } });
  assert.equal(current.status, 200);
  const board = await current.json();
  assert.equal(board.total, 3);
  assert.deepEqual(board.entries.map(({ rank, value }) => [rank, value]), [[1, 0.2], [1, 0.2], [3, 0.7]]);
  assert.equal(board.personalBest, null);
  assert.equal(board.entries.some(entry => entry.isYou), false);
  assert.doesNotMatch(JSON.stringify(board), /Private name|private\.example|fixture-ranked/);
  assert.equal(board.histogram.reduce((count, bucket) => count + bucket.count, 0), board.total);
  assert.equal(board.histogram[0].lower, 0.2);
  assert.equal(board.histogram[0].count, 2);
  assert.equal(board.histogram.at(-1).upper, 0.7);
  assert.equal(board.histogram.at(-1).count, 1);

  const tiedResponse = await app.fetch(`${rankingUrl}?value=0.20000001`);
  assert.equal(tiedResponse.status, 200);
  assert.deepEqual(await tiedResponse.json(), { ...board, comparison: { rank: 1, percentile: 100 / 3, tied: 2, others: 3 } });
  const compared = await app.fetch(`${rankingUrl}?metric=margin&value=0.2`);
  assert.equal(compared.status, 200);
  assert.deepEqual((await compared.json()).comparison, { rank: 2, percentile: 0, tied: 2, others: 3 });
});

test("only content-hashed editor files are cached permanently", async () => {
  const editor = await readdir(new URL("../public/circuitjs/circuitjs1/", import.meta.url));
  const hashed = editor.find((name) => name.endsWith(".cache.js"));
  const get = (path) => app.fetch(`https://anacode.example/embedded/circuitjs/${path}`);
  assert.match((await get(`circuitjs1/${hashed}`)).headers.get("cache-control"), /immutable/);
  assert.doesNotMatch((await get("circuitjs1/circuitjs1.nocache.js")).headers.get("cache-control") ?? "", /immutable/);
});
