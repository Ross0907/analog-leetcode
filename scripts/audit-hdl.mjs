import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
const root=resolve('public/hdl');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const viewerPatch=JSON.parse(readFileSync(join(root,'viewer/presentation-patch.json'),'utf8'));
assert.equal(hash(gunzipSync(readFileSync(join(root,'viewer',viewerPatch.input)))),viewerPatch.inputSha256,'VCDrom upstream input drift');
assert.equal(hash(readFileSync(join(root,'viewer',viewerPatch.patch))),viewerPatch.patchSha256,'VCDrom source patch drift');
assert.equal(hash(readFileSync(join(root,'viewer/vcdrom.js'))),viewerPatch.outputSha256,'VCDrom patched output drift');
assert.equal(readFileSync('scripts/patch-vcdrom.mjs','utf8').replaceAll('\r\n','\n'),readFileSync(join(root,'viewer',viewerPatch.patch),'utf8').replaceAll('\r\n','\n'),'Record VCDrom after changing its patch');
const build=JSON.parse(readFileSync(join(root,'icarus/build-manifest.json'),'utf8'));
assert.equal(build.sourceBuild,true,'The HDL release must be built from its corresponding source.');
assert.equal(build.source.revision,'c7530dbcc186de2f21eacde14fd28061b885924c');
assert.equal(hash(readFileSync(join(root,'icarus/source/upstream-source.tar.gz'))),build.source.sha256);
for(const [path,expected] of Object.entries(build.files))assert.equal(hash(readFileSync(join(root,'icarus',path))),expected,`Icarus file drift: ${path}`);
for(const name of ['prepare-icarus-source.mjs','patch-icarus-wasm.mjs','build-icarus-wasm.sh','package-icarus-source.mjs','icarus-build-inputs.json'])assert.equal(readFileSync(join(root,'icarus/source',name),'utf8').replaceAll('\r\n','\n'),readFileSync(join('scripts',name),'utf8').replaceAll('\r\n','\n'),`Rebuild after changing ${name}`);
function inventory(directory){return readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name < b.name ? -1 : a.name > b.name ? 1 : 0).flatMap(entry=>{
  const path=join(directory,entry.name);
  if(entry.isDirectory())return inventory(path);
  if(path===join(root,'artifact-manifest.json'))return [];
  const bytes=readFileSync(path);
  assert.ok(bytes.length<25*1024*1024,`Cloudflare asset exceeds 25 MiB: ${path}`);
  return [{path:relative(root,path).replaceAll('\\','/'),bytes:bytes.length,sha256:hash(bytes)}];
});}
const yosys=JSON.parse(readFileSync(join(root,'yosys/provenance.json'),'utf8'));
const lockedYosys = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['node_modules/@yowasp/yosys'];
assert.equal(yosys.version, lockedYosys.version, 'Vendored Yosys must match the locked release');
assert.equal(yosys.archiveIntegrity, lockedYosys.integrity, 'Yosys archive integrity drift');
for (const file of yosys.files) {
  const bytes = readFileSync(join(root, 'yosys', file.path));
  assert.equal(bytes.length, file.bytes, `Yosys asset size drift: ${file.path}`);
  assert.equal(hash(bytes), file.sha256, `Yosys asset hash drift: ${file.path}`);
  assert.equal(hash(file.path.endsWith('.gz') ? gunzipSync(bytes) : bytes), file.sourceSha256, `Yosys source bytes drift: ${file.path}`);
}
const manifest = {
  schemaVersion: 1,
  engines: ['Icarus Verilog', 'VCDrom 1.6.0', `Yosys ${yosys.upstream.version}`],
  files: inventory(root),
};
const manifestPath = join(root, 'artifact-manifest.json');
if (process.argv.includes('--record')) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
else assert.deepEqual(manifest, JSON.parse(readFileSync(manifestPath, 'utf8')), 'HDL assets changed; review and record the inventory.');
console.log(`HDL: ${manifest.files.length} runtime, source and license files verified.`);
