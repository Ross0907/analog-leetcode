import { access, readFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { Plugin } from "vite";

// The published engine embeds the same ngspice binary for browser and Node.
// Emit it once for the browser worker so both loader paths obey connect-src 'self'.
export function ngspiceWorkerAsset(): Plugin {
  return {
    name: "ngspice-worker-asset",
    apply: "build",
    enforce: "pre",
    transform: {
      filter: { id: /[/\\]eecircuit-engine[/\\]dist[/\\]eecircuit-engine\.mjs$/ },
      handler(code) {
        const payload = code.match(/data:application\/wasm;base64,([A-Za-z0-9+/=]+)/);
        if (!payload) this.error("The ngspice package is missing its embedded WebAssembly module.");
        const binary = Buffer.from(payload[1], "base64");
        const digest = createHash("sha256").update(binary).digest("hex");
        const fileName = `_next/static/workers/ngspice-${digest.slice(0, 16)}.wasm`;
        this.emitFile({ type: "asset", fileName, source: binary });
        const updated = code.replaceAll(payload[0], `/${fileName}`);
        if (updated.includes("data:application/wasm;base64,")) this.error("Unexpected second ngspice binary.");
        return { code: updated, map: null };
      },
    },
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

export async function pruneMirroredBrowserWorkers(root: string) {
  const assetPath = "_next/static/workers";
  const serverAssets = resolve(root, "dist/server/ssr", assetPath);
  const browserAssets = resolve(root, "dist/client", assetPath);
  if (!await exists(serverAssets) || !await exists(browserAssets)) return;

  for (const entry of await readdir(serverAssets, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:m?js|wasm)$/.test(entry.name)) continue;
    const browserFile = resolve(browserAssets, entry.name);
    if (!await exists(browserFile)) continue;
    const serverFile = resolve(serverAssets, entry.name);
    const [serverBytes, browserBytes] = await Promise.all([readFile(serverFile), readFile(browserFile)]);
    if (serverBytes.equals(browserBytes)) {
      await rm(serverFile);
      await rm(`${serverFile}.map`, { force: true });
    }
  }
}


export function workerOutput(): Plugin {
  let root = process.cwd();

  return {
    name: "worker-output",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    buildApp: {
      order: "post",
      // Vite emits a browser-only ngspice worker from both the client and SSR
      // environments. The client copy stays public; the SSR copy takes several
      // MiB of the edge module budget and is never imported by the server.
      async handler() {
        await pruneMirroredBrowserWorkers(root);
      },
    },
  };
}
