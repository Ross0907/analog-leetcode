import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const source = 'node_modules/@yowasp/yosys';
const target = 'public/hdl/yosys';
const pinnedVersion = '0.71.1284';
const archiveIntegrity = 'sha512-sEqbe2F1XgBk/pkykD8YBAF1/3BvyT6DgeJjzZEubo+piXAkFq/ih9WmXuplrpXtTQ6iHkQg6BbBxBgZYFfHWg==';
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const locked = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages[source];
if (pkg.name !== '@yowasp/yosys' || pkg.version !== pinnedVersion || pkg.license !== 'ISC'
  || locked?.version !== pinnedVersion || locked.integrity !== archiveIntegrity) {
  throw new Error('Install the locked release and review Yosys provenance before changing versions.');
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
mkdirSync(target, { recursive: true });
const files = [];
for (const filename of readdirSync(join(source, 'gen')).sort()) {
  const original = readFileSync(join(source, 'gen', filename));
  const compressed = filename === 'yosys.core.wasm';
  const output = compressed ? gzipSync(original, { level: 9 }) : original;
  const path = compressed ? `${filename}.gz` : filename;
  if (output.length >= 25 * 1024 * 1024) throw new Error(`Asset exceeds the Pages size budget: ${path}`);
  writeFileSync(join(target, path), output);
  files.push({ path, bytes: output.length, sha256: sha256(output), sourceSha256: sha256(original) });
}

copyFileSync(join(source, 'README.md'), join(target, 'README.md'));
const provenance = {
  package: pkg.name,
  version: pkg.version,
  license: pkg.license,
  archiveIntegrity,
  distributionSource: {
    repository: 'https://codeberg.org/YoWASP/yosys',
    revision: '510cadfaa408f27dfc728a278092534b69df9158',
  },
  upstream: {
    repository: 'https://github.com/YosysHQ/yosys',
    version: '0.71',
    revision: 'b4c586fd37d0ec61bb38fc1a85fd6a2fde48fcd1',
  },
  files,
};
writeFileSync(join(target, 'provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
console.log(`Packaged YoWASP Yosys ${pinnedVersion}. The worker decodes the gzip asset locally.`);
