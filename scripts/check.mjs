// Fast static checks: manifest, referenced files, JavaScript syntax, popup CSP,
// version agreement, and that the Xcode app bundles every extension file.
import { readFile, access, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const folder = new URL('extension/', root);
const read = path => readFile(new URL(path, root), 'utf8');

const manifest = JSON.parse(await read('extension/manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background.persistent, false);
assert.deepEqual(manifest.permissions, ['storage', 'activeTab']);
const resources = [manifest.action.default_popup, manifest.background.service_worker, ...manifest.background.scripts,
  ...manifest.content_scripts.flatMap(item => item.js),
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
await Promise.all(resources.map(file => access(new URL(file, folder))));

const files = (await readdir(folder)).filter(file => !file.startsWith('.'));
for (const file of files.filter(file => file.endsWith('.js'))) {
  execFileSync(process.execPath, ['--check', new URL(file, folder).pathname]);
}

const popup = await read('extension/popup.html');
assert.ok(!/<script\b[^>]*>(?!\s*<\/script>)/i.test(popup), 'Popup scripts must be external for Safari CSP.');
assert.ok(!/\son\w+=/i.test(popup), 'No inline event handlers.');

const { version } = JSON.parse(await read('package.json'));
const xcode = await read('safari-project/Tempo/Tempo.xcodeproj/project.pbxproj');
const xcodeVersions = [...new Set([...xcode.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(match => match[1]))];
assert.equal(manifest.version, version, 'package.json and manifest.json versions differ. Run: npm run bump -- <version>');
assert.deepEqual(xcodeVersions, [version], 'The Xcode MARKETING_VERSION differs from package.json. Run: npm run bump -- <version>');

const missing = files.filter(file => !xcode.includes(`../../../extension/${file}`));
assert.deepEqual(missing, [], `Add these extension files to the "Tempo Extension" target in Xcode: ${missing.join(', ')}`);

console.log(`Checks passed for version ${version}: manifest, resources, syntax, popup CSP, versions, and Xcode file references.`);
