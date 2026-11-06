// Sets one version everywhere it lives and increments the Xcode build number.
// Usage: npm run bump -- 1.2.3
import { readFile, writeFile } from 'node:fs/promises';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('Usage: npm run bump -- <major.minor.patch>');
  process.exit(1);
}

const root = new URL('../', import.meta.url);
async function edit(path, change) {
  const url = new URL(path, root);
  await writeFile(url, change(await readFile(url, 'utf8')));
}
function setJsonVersion(text) {
  const data = JSON.parse(text);
  data.version = version;
  if (data.packages?.['']) data.packages[''].version = version;
  return `${JSON.stringify(data, null, 2)}\n`;
}

await edit('package.json', setJsonVersion);
await edit('package-lock.json', setJsonVersion);
await edit('extension/manifest.json', setJsonVersion);

let build;
await edit('safari-project/Tempo/Tempo.xcodeproj/project.pbxproj', text => {
  build = Math.max(...[...text.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map(match => Number(match[1]))) + 1;
  return text
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${build};`);
});

console.log(`Version ${version} (build ${build}) set in package.json, package-lock.json, manifest.json, and the Xcode project.`);
