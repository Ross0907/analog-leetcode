import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { pruneMirroredBrowserWorkers } from "../build/worker-output.ts";
import { preparePagesBuild } from "../scripts/prepare-pages.mjs";
import { requiredWorkerSecrets } from "../scripts/prepare-deployment.mjs";

const database = {
  binding: "DB",
  database_name: "anacode-test-db",
  database_id: "7f4ab82f-51cf-4027-ae43-c32686dac55e",
};

async function createBuildFixture(t) {
  const root = await mkdtemp(resolve(tmpdir(), "anacode-pages-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    "dist/server/wrangler.json": JSON.stringify({
      name: "anacode",
      main: "index.js",
      compatibility_date: "2026-08-29",
      compatibility_flags: ["nodejs_compat"],
      d1_databases: [database],
      secrets: { required: requiredWorkerSecrets },
      assets: { binding: "ASSETS", run_worker_first: ["/circuitjs/*", "/hdl/*"] },
    }),
    "dist/server/index.js": "import app from './assets/app.js'; export default app;",
    "dist/server/assets/app.js": "export default { fetch: () => new Response('ok') };",
    "dist/server/index.js.map": "{}",
    "dist/client/assets/client.js": "export {};",
    "dist/client/apple-touch-icon.png": "Apple icon",
    "dist/client/favicon.ico": "Fallback icon",
    "dist/client/favicon.png": "Search icon",
    "dist/client/favicon.svg": "Vector icon",
    "dist/client/og.png": "Preview image",
    "dist/client/circuitjs/circuitjs.html": "<p>Simulator</p>",
    "dist/client/hdl/viewer/index.html": "<p>Waveforms</p>",
    "dist/client/simulator/NOTICE.html": "<p>Simulator source</p>",
  };
  await Promise.all([
    "dist/server/assets", "dist/client/assets", "dist/client/circuitjs", "dist/client/hdl/viewer", "dist/client/simulator",
  ].map((path) => mkdir(resolve(root, path), { recursive: true })));
  await Promise.all(Object.entries(files).map(([path, content]) => writeFile(resolve(root, path), content)));
  return { root, files };
}

test("packages the existing Worker and assets for Cloudflare Pages", async (t) => {
  const { root, files } = await createBuildFixture(t);
  await preparePagesBuild(root, { projectName: "anacode-public" });

  const output = resolve(root, "out/pages");
  const fromOutput = (path) => readFile(resolve(output, path), "utf8");
  const config = JSON.parse(await fromOutput("wrangler.json"));
  assert.deepEqual(config, {
    name: "anacode-public",
    pages_build_output_dir: "./public",
    compatibility_date: "2026-08-29",
    compatibility_flags: ["nodejs_compat"],
    d1_databases: [{ ...database, migrations_dir: "../../drizzle" }],
  });
  assert.deepEqual(JSON.parse(await fromOutput(".wrangler/deploy/config.json")), {
    configPath: "../../wrangler.json",
  });
  assert.deepEqual(JSON.parse(await fromOutput("public/_routes.json")), {
    version: 1,
    include: ["/*"],
    exclude: ["/apple-touch-icon.png", "/assets/*", "/favicon.ico", "/favicon.png", "/favicon.svg", "/og.png", "/simulator/*"],
  });
  for (const file of ["apple-touch-icon.png", "favicon.ico", "favicon.png", "favicon.svg", "og.png"]) {
    assert.equal(await fromOutput(`public/${file}`), files[`dist/client/${file}`]);
  }
  assert.equal(await fromOutput("public/circuitjs/circuitjs.html"), files["dist/client/circuitjs/circuitjs.html"]);
  assert.equal(await fromOutput("public/hdl/viewer/index.html"), files["dist/client/hdl/viewer/index.html"]);
  assert.equal(await fromOutput("public/simulator/NOTICE.html"), files["dist/client/simulator/NOTICE.html"]);
  assert.equal(await fromOutput("public/_worker.js/index.js"), files["dist/server/index.js"]);
  assert.equal(await fromOutput("public/_worker.js/assets/app.js"), files["dist/server/assets/app.js"]);
  await assert.rejects(fromOutput("public/_worker.js/index.js.map"), { code: "ENOENT" });
  await assert.rejects(fromOutput("public/_worker.js/wrangler.json"), { code: "ENOENT" });
  assert.equal(await readFile(resolve(root, "dist/server/wrangler.json"), "utf8"), files["dist/server/wrangler.json"]);
});

test("rejects a Pages package when the chosen production database differs from the build", async (t) => {
  const { root } = await createBuildFixture(t);
  await assert.rejects(preparePagesBuild(root, { databaseName: "wrong-db" }), /DB binding does not match/);
});

test("drops only exact browser worker mirrors from the SSR bundle", async (t) => {
  const { root } = await createBuildFixture(t);
  const browser = resolve(root, "dist/client/_next/static/workers");
  const server = resolve(root, "dist/server/ssr/_next/static/workers");
  await mkdir(browser, { recursive: true });
  await mkdir(server, { recursive: true });
  await Promise.all([
    writeFile(resolve(browser, "spice.js"), "browser solver"),
    writeFile(resolve(server, "spice.js"), "browser solver"),
    writeFile(resolve(server, "spice.js.map"), "SSR source map"),
    writeFile(resolve(server, "server-only.js"), "other module"),
    writeFile(resolve(browser, "distinct.js"), "browser module"),
    writeFile(resolve(server, "distinct.js"), "server module"),
  ]);

  await pruneMirroredBrowserWorkers(root);

  assert.equal(await readFile(resolve(browser, "spice.js"), "utf8"), "browser solver");
  await assert.rejects(readFile(resolve(server, "spice.js")), { code: "ENOENT" });
  await assert.rejects(readFile(resolve(server, "spice.js.map")), { code: "ENOENT" });
  assert.equal(await readFile(resolve(server, "server-only.js"), "utf8"), "other module");
  assert.equal(await readFile(resolve(server, "distinct.js"), "utf8"), "server module");
});
