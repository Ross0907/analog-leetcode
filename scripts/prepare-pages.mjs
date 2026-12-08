import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateDeploymentBundle } from "./prepare-deployment.mjs";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const staticDirectories = new Set(["assets", "analog-canvas", "kicad", "simulator", "spice-models"]);
const staticFiles = new Set(["favicon.ico", "favicon.png", "favicon.svg", "apple-touch-icon.png", "og.png"]);
const clientControlFiles = new Set([".vite", ".assetsignore", "wrangler.json", ".dev.vars"]);

export async function preparePagesBuild(root, { projectName, databaseId, databaseName } = {}) {
  const server = resolve(root, "dist/server");
  const client = resolve(root, "dist/client");
  const configFile = resolve(server, "wrangler.json");
  const config = JSON.parse(await readFile(configFile, "utf8"));
  const database = config.d1_databases?.find((binding) => binding.binding === "DB");
  validateDeploymentBundle(config, {
    D1_DATABASE_ID: databaseId ?? database?.database_id,
    D1_DATABASE_NAME: databaseName ?? database?.database_name,
  });
  const name = projectName ?? config.name;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    throw new Error("Set CLOUDFLARE_PAGES_PROJECT to the Cloudflare Pages project name.");
  }
  if (typeof config.main !== "string" || resolve(server, config.main) !== resolve(server, "index.js")) {
    throw new Error("The production bundle must expose its Worker entry at dist/server/index.js.");
  }
  if (!(await stat(resolve(server, "index.js"))).isFile()) {
    throw new Error("Build the production Worker before preparing Cloudflare Pages.");
  }

  const output = resolve(root, "out/pages");
  const publicOutput = resolve(output, "public");
  const workerOutput = resolve(publicOutput, "_worker.js");
  const pagesDeployConfig = resolve(output, ".wrangler/deploy");
  const entries = await readdir(client, { withFileTypes: true });
  if (entries.some(({ name }) => ["_worker.js", "_routes.json"].includes(name))) {
    throw new Error("The client bundle already contains Cloudflare Pages control files.");
  }
  const exclude = entries.flatMap((entry) => {
    if (entry.isDirectory() && entry.name === "_next") return ["/_next/static/*"];
    if (entry.isDirectory() && staticDirectories.has(entry.name)) return [`/${entry.name}/*`];
    if (entry.isFile() && staticFiles.has(entry.name)) return [`/${entry.name}`];
    return [];
  }).sort();

  // The compiled modules and Pages config must be outside the public asset manifest.
  // Wrangler recognizes _worker.js as a reserved server-only module directory.
  await rm(output, { recursive: true, force: true });
  await mkdir(pagesDeployConfig, { recursive: true });
  await cp(client, publicOutput, {
    recursive: true,
    filter: (file) => dirname(file) !== client || !clientControlFiles.has(basename(file)),
  });
  await cp(server, workerOutput, {
    recursive: true,
    filter: (file) => file !== configFile && !basename(file).endsWith(".map"),
  });
  await writeFile(resolve(publicOutput, "_routes.json"), formattedJson({ version: 1, include: ["/*"], exclude }));
  await writeFile(resolve(output, "wrangler.json"), formattedJson({
    name,
    pages_build_output_dir: "./public",
    compatibility_date: config.compatibility_date,
    compatibility_flags: config.compatibility_flags,
    d1_databases: [{
      binding: database.binding,
      database_name: database.database_name,
      database_id: database.database_id,
      migrations_dir: "../../drizzle",
    }],
  }));
  // Keep Wrangler from inheriting the parent Vite build's Workers redirect.
  await writeFile(resolve(pagesDeployConfig, "config.json"), formattedJson({ configPath: "../../wrangler.json" }));
}

function formattedJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  preparePagesBuild(repository, {
    projectName: process.env.CLOUDFLARE_PAGES_PROJECT,
    databaseId: process.env.D1_DATABASE_ID,
    databaseName: process.env.D1_DATABASE_NAME,
  }).then(() => {
    console.log("Cloudflare Pages bundle prepared in out/pages.");
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
