import { readFile, access, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const folder = new URL('../extension/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', folder), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background.persistent, false);
const resources = [manifest.action.default_popup, manifest.background.service_worker, ...manifest.background.scripts,
  ...manifest.content_scripts.flatMap(item => item.js),
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
await Promise.all(resources.map(file => access(new URL(file, folder))));
for (const file of await readdir(folder)) {
  if (file.endsWith('.js')) execFileSync(process.execPath, ['--check', new URL(file, folder).pathname]);
}
const popup = await readFile(new URL('popup.html', folder), 'utf8');
assert.ok(!/<script\b[^>]*>(?!\s*<\/script>)/i.test(popup), 'Popup scripts must be external for Safari CSP.');
assert.ok(!/\son\w+=/i.test(popup), 'No inline event handlers.');
assert.deepEqual(manifest.permissions, ['storage', 'activeTab']);
console.log('Manifest, resources, JavaScript syntax, and popup CSP checks passed.');
