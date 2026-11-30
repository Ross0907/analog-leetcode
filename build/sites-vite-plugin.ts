import { access, cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";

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
    if (!entry.isFile() || !/\.m?js$/.test(entry.name)) continue;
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

// Packages Sites metadata and migrations after Vite finishes compiling.
export function sites(): Plugin {
  let root = process.cwd();

  return {
    name: "sites",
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
    async closeBundle() {
      const outputDirectory = resolve(root, "dist", ".openai");
      const hostingConfig = resolve(root, ".openai", "hosting.json");
      const drizzleSource = resolve(root, "drizzle");

      await rm(outputDirectory, { recursive: true, force: true });
      await mkdir(outputDirectory, { recursive: true });

      if (await exists(hostingConfig)) {
        await cp(hostingConfig, resolve(outputDirectory, "hosting.json"));
      }
      if (await exists(drizzleSource)) {
        await cp(drizzleSource, resolve(outputDirectory, "drizzle"), {
          recursive: true,
        });
      }
    },
  };
}
