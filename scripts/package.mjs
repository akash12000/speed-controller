import { mkdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: root, stdio: 'inherit' });
const { version } = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
const output = `dist/Tempo-Safari-${version}.zip`;
// -FS removes stale entries when rebuilding an existing archive.
execFileSync('/usr/bin/zip', ['-qr', '-FS', `../${output}`, '.', '-x', '*.DS_Store'], { cwd: `${root}extension` });
console.log(`Safari extension packaged: ${root}${output}`);
