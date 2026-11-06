import { webkit } from 'playwright';
import { readFile } from 'node:fs/promises';
const browser = await webkit.launch();
try {
  for (const name of ['tempo', 'toolbar']) {
  const svg = await readFile(new URL(`../extension/icons/${name}.svg`, import.meta.url), 'utf8');
  for (const size of name === 'toolbar' ? [16, 32, 64] : [16, 32, 48, 64, 96, 128, 256, 512, 1024]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
    await page.screenshot({ path: new URL(`../extension/icons/${name}-${size}.png`, import.meta.url).pathname, omitBackground: true });
    await page.close();
  }
  }
} finally { await browser.close(); }
