import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { Page } from '@playwright/test';

// These tests call the application's analysis helpers against a live CircuitJS
// frame. Serve the real module for this page even when testing a production build.
export async function serveCircuitModule(page: Page, name: 'circuitjs' | 'circuitjs-analysis') {
  const entry = fileURLToPath(new URL(`../../lib/${name}.ts`, import.meta.url));
  const bundle = await build({
    configFile: false, publicDir: false, logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry, formats: ['es'] } },
  });
  const [output] = Array.isArray(bundle) ? bundle : [bundle];
  if (!('output' in output)) throw new Error('Expected a browser module build.');
  const chunks = output.output;
  if (chunks.length !== 1 || chunks[0].type !== 'chunk') throw new Error(`Expected one self-contained ${name} module.`);
  const body = chunks[0].code;
  const path = `/__test__/${name}.mjs`;
  await page.route(`**${path}`, route => route.fulfill({ contentType: 'text/javascript', body }));
  return path;
}
