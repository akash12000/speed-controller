import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {resolve, extname} from 'node:path';
import test from 'node:test';
import {chromium, webkit} from 'playwright';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixture = resolve(root, 'tests/fixtures');
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.svg': 'image/svg+xml'};

async function startServer() {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    let path;
    if (pathname === '/sample.mp4') path = resolve(fixture, 'sample.mp4');
    else if (pathname === '/' || pathname === '/video.html') path = resolve(fixture, 'video.html');
    else if (/^\/extension\/[a-zA-Z0-9_.\/-]+$/.test(pathname)) path = resolve(root, pathname.slice(1));
    else {response.writeHead(404); response.end(); return;}
    try {
      const body = await readFile(path);
      response.writeHead(200, {'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Content-Length': body.length});
      response.end(body);
    } catch {response.writeHead(404); response.end();}
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {server, url: `http://127.0.0.1:${server.address().port}`};
}

for (const [name, engine] of [['WebKit', webkit], ['Chromium', chromium]]) {
  test(`${name}: real video and popup integration`, {timeout: 120_000}, async (t) => {
    const {server, url} = await startServer();
    // Close the server if the browser can't start (for example, browsers not installed); otherwise the run hangs.
    const browser = await engine.launch({headless: true}).catch((error) => {server.close(); throw error;});
    t.after(async () => {await browser.close(); await new Promise((resolve) => server.close(resolve));});

    async function openVideo({beforeContent} = {}) {
      const page = await browser.newPage();
      page.setDefaultTimeout(6_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript({path: resolve(fixture, 'browser-api.js')});
      await page.goto(url);
      await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
      if (beforeContent) await page.evaluate(beforeContent);
      await page.addScriptTag({path: resolve(root, 'extension/shared.js')});
      await page.addScriptTag({path: resolve(root, 'extension/content.js')});
      await page.waitForFunction(() => window.__tempoTest.listeners.size > 0);
      return {page, errors};
    }

    await t.test('custom rates apply to real playing video with preserved pitch', async () => {
      const {page, errors} = await openVideo();
      try {
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        await page.evaluate(() => document.querySelector('video').play());
        await page.waitForFunction(() => document.querySelector('video').currentTime > 0.08);
        assert.equal(await page.$eval('video', (video) => video.preservesPitch), true);
        const query = await page.evaluate(() => window.__tempoTest.query());
        assert.equal(query.videoCount, 1);
        assert.deepEqual(Array.from(query.speeds), [1.75]);
        await page.evaluate(() => window.__tempoTest.setState({speed: 2.35, settings: {preservePitch: false}}));
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 2.35);
        assert.equal(await page.$eval('video', (video) => video.preservesPitch), false);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('new videos and open shadow roots receive the current rate', async () => {
      const {page, errors} = await openVideo({beforeContent: () => {
        const root = document.querySelector('#shadow-host').attachShadow({mode: 'open'});
        root.innerHTML = '<video id="shadow-video" muted src="/sample.mp4"></video>';
      }});
      try {
        await page.waitForFunction(() => document.querySelector('#shadow-host').shadowRoot.querySelector('video').playbackRate === 1.75);
        await page.evaluate(() => {
          const video = document.createElement('video');
          video.id = 'dynamic'; video.src = '/sample.mp4'; video.muted = true;
          document.body.append(video);
        });
        await page.waitForFunction(() => document.querySelector('#dynamic').playbackRate === 1.75);
        await page.evaluate(() => window.__tempoTest.setState({speed: 0.65}));
        await page.waitForFunction(() => document.querySelector('#primary').playbackRate === 0.65 && document.querySelector('#dynamic').playbackRate === 0.65 && document.querySelector('#shadow-host').shadowRoot.querySelector('video').playbackRate === 0.65);
        const query = await page.evaluate(() => window.__tempoTest.query());
        assert.equal(query.videoCount, 3);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('disabling restores the original playback rate', async () => {
      const {page, errors} = await openVideo({beforeContent: () => {document.querySelector('video').playbackRate = 1.2;}});
      try {
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        await page.evaluate(() => window.__tempoTest.setState({settings: {enabled: false}}));
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.2);
        await page.evaluate(() => {document.querySelector('video').playbackRate = 0.8;});
        await page.waitForTimeout(250);
        assert.equal(await page.$eval('video', (video) => video.playbackRate), 0.8);
        await page.evaluate(() => window.__tempoTest.setState({settings: {enabled: true}}));
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('floating controls change speed, reset, and disappear when disabled', async () => {
      const {page, errors} = await openVideo();
      try {
        const host = page.locator('tempo-video-controller');
        await host.waitFor({state: 'visible'});
        await page.locator('#primary').hover();
        // Playwright's Chromium locator pierces open shadow roots; WebKit does too.
        await host.getByRole('button', {name: 'Increase playback speed (D)', exact: true}).click();
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.85);
        const custom = host.getByRole('spinbutton', {name: 'Custom playback speed'});
        await custom.fill('2.37');
        await custom.press('Enter');
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 2.37);
        await host.getByRole('button', {name: /Reset playback speed/}).click();
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1);
        await page.evaluate(() => window.__tempoTest.setState({settings: {showController: false}}));
        assert.equal(await host.count(), 0);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('shortcuts show one preview for the active visible video', async () => {
      const {page, errors} = await openVideo({beforeContent: () => {
        const hidden = document.createElement('div');
        hidden.style.cssText = 'position:absolute;left:700px;top:24px;opacity:0;pointer-events:none';
        const ghost = document.querySelector('#primary').cloneNode();
        ghost.id = 'hidden-player';
        hidden.append(ghost);
        document.body.append(hidden);
        const preview = document.querySelector('#primary').cloneNode();
        preview.id = 'preview';
        preview.style.width = '240px';
        document.body.append(preview);
      }});
      try {
        await page.waitForFunction(() => document.querySelectorAll('tempo-video-controller').length === 3);
        await page.evaluate(() => document.querySelector('#primary').play());
        await page.locator('h1').click();
        await page.keyboard.press('d');
        await page.waitForFunction(() => document.querySelector('#primary').playbackRate === 1.85);
        await page.waitForFunction(() => document.querySelectorAll('tempo-video-controller[data-visible]').length === 1);
        const selected = await page.locator('tempo-video-controller[data-visible]').boundingBox();
        const primary = await page.locator('#primary').boundingBox();
        assert.ok(Math.abs(selected.y - (primary.y + 12)) <= 1, 'feedback is on the active video');
        assert.equal(await page.locator('tempo-video-controller[hidden]').count(), 1, 'transparent player has no visible control');
        await page.locator('#preview').hover({position: {x: 220, y: 100}});
        assert.equal(await page.locator('tempo-video-controller[data-visible]').count(), 1, 'hovering another video replaces the existing preview');
        await page.keyboard.press('s');
        await page.waitForFunction(() => document.querySelector('#primary').playbackRate === 1.75);
        assert.equal(await page.locator('tempo-video-controller[data-visible]').count(), 1);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('a player that rejects speed changes reaches a bounded retry limit', async () => {
      const {page, errors} = await openVideo();
      try {
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        for (let index = 0; index < 5; index += 1) {
          await page.$eval('video', (video) => {video.playbackRate = 1;});
          await page.waitForTimeout(45);
        }
        const query = await page.evaluate(() => window.__tempoTest.query());
        assert.equal(query.blockedCount, 1);
        assert.equal(await page.$eval('video', (video) => video.playbackRate), 1);
        await page.evaluate(() => window.__tempoTest.setState({speed: 2.2}));
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 2.2);
        assert.equal((await page.evaluate(() => window.__tempoTest.query())).blockedCount, 0);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('popup saves custom speeds, presets, and playback preferences', async () => {
      const page = await browser.newPage({viewport: {width: 380, height: 850}});
      page.setDefaultTimeout(6_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript({path: resolve(fixture, 'browser-api.js')});
      try {
        await page.goto(`${url}/extension/popup.html`);
        await page.waitForFunction(() => document.querySelector('#speed-value').value === '1.75');
        await page.getByRole('spinbutton', {name: 'Custom speed'}).fill('2.37');
        await page.getByRole('button', {name: 'Apply', exact: true}).click();
        await page.waitForFunction(() => document.querySelector('#speed-value').value === '2.37');
        assert.equal((await page.evaluate(() => window.__tempoTest.getState())).speed, 2.37);
        await page.getByRole('button', {name: '1.5×', exact: true}).click();
        await page.waitForFunction(() => document.querySelector('#speed-value').value === '1.50');
        assert.equal(await page.getByRole('button', {name: '1.5×', exact: true}).getAttribute('aria-pressed'), 'true');
        await page.locator('#preservePitch').uncheck({force: true});
        await page.waitForFunction(() => window.__tempoTest.getState().settings.preservePitch === false);
        await page.getByRole('button', {name: 'Make default'}).click();
        await page.waitForFunction(() => window.__tempoTest.getState().settings.defaultSpeed === 1.5);
        await page.getByRole('checkbox', {name: 'Enable Tempo', exact: true}).uncheck({force: true});
        await page.waitForFunction(() => document.querySelector('#custom-speed').disabled);
        assert.equal((await page.evaluate(() => window.__tempoTest.getState())).settings.enabled, false);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('fullscreen open-shadow players keep their floating controls', async (t) => {
      const {page, errors} = await openVideo({beforeContent: () => {
        const host = document.querySelector('#shadow-host');
        host.style.cssText = 'width:480px;height:270px;background:#243b30';
        host.attachShadow({mode: 'open'}).innerHTML = '<video style="width:480px;height:270px" muted src="/sample.mp4"></video>';
        const button = document.createElement('button');
        button.id = 'enter-fullscreen'; button.textContent = 'Enter fullscreen';
        button.onclick = () => host.requestFullscreen().catch((error) => {window.__fullscreenError = error.message;});
        document.body.append(button);
      }});
      try {
        if (!await page.evaluate(() => !!document.documentElement.requestFullscreen)) {
          t.skip('Fullscreen API is unavailable in this browser build'); return;
        }
        await page.locator('#enter-fullscreen').click();
        await page.waitForFunction(() => document.fullscreenElement || window.__fullscreenError);
        const fullscreenError = await page.evaluate(() => window.__fullscreenError);
        if (fullscreenError) {t.skip(`Headless fullscreen rejected: ${fullscreenError}`); return;}
        await page.waitForFunction(() => {
          const host = document.querySelector('#shadow-host');
          return document.fullscreenElement === host && !!host.shadowRoot.querySelector('tempo-video-controller');
        });
        await page.evaluate(() => document.exitFullscreen());
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });

    await t.test('keyboard shortcuts work while text input retains its keys', async () => {
      const {page, errors} = await openVideo();
      try {
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        await page.locator('#editable').fill('');
        await page.keyboard.press('d');
        await page.keyboard.press('s');
        assert.equal(await page.locator('#editable').inputValue(), 'ds');
        await page.keyboard.press('Alt+BracketRight');
        await page.waitForTimeout(100);
        assert.equal((await page.evaluate(() => window.__tempoTest.messages.filter((message) => message.type === 'TEMPO_SET_SPEED'))).length, 0);
        await page.locator('#rich-editable').focus();
        await page.keyboard.press('s');
        await page.keyboard.press('d');
        await page.keyboard.press('Alt+BracketLeft');
        await page.waitForTimeout(100);
        assert.equal((await page.evaluate(() => window.__tempoTest.messages.filter((message) => message.type === 'TEMPO_SET_SPEED'))).length, 0);
        await page.locator('h1').click();
        await page.keyboard.press('d');
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.85);
        await page.keyboard.press('s');
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75);
        await page.keyboard.press('Alt+BracketRight');
        await page.waitForFunction(() => window.__tempoTest.messages.some((message) => message.type === 'TEMPO_SET_SPEED'));
        assert.equal(await page.$eval('video', (video) => video.playbackRate), 1.85);
        await page.keyboard.press('Alt+Backslash');
        await page.waitForFunction(() => document.querySelector('video').playbackRate === 1);
        await page.evaluate(() => window.__tempoTest.setState({settings: {shortcutsEnabled: false}}));
        await page.keyboard.press('d');
        await page.keyboard.press('s');
        assert.equal(await page.$eval('video', video => video.playbackRate), 1);
        assert.deepEqual(errors, []);
      } finally {await page.close();}
    });
  });
}


test('Chromium: installed extension messaging, frame control, memory, and pause', {timeout: 60_000}, async (t) => {
  const {server, url} = await startServer();
  const profile = await mkdtemp(resolve(tmpdir(), 'tempo-extension-test-'));
  const extension = resolve(root, 'extension');
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  }).catch(async (error) => {server.close(); await rm(profile, {recursive: true, force: true}); throw error;});
  t.after(async () => {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
    await rm(profile, {recursive: true, force: true});
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const extensionId = new URL(worker.url()).hostname;
  const video = await context.newPage();
  video.setDefaultTimeout(10_000);
  await video.goto(url);
  await video.locator('tempo-video-controller').waitFor({state: 'attached'});
  const embeddedURL = url.replace('127.0.0.1', 'localhost') + '/video.html';
  await video.evaluate((src) => {
    const iframe = document.createElement('iframe');
    iframe.src = src; iframe.id = 'embedded'; iframe.style.cssText = 'width:640px;height:480px'; document.body.append(iframe);
  }, embeddedURL);
  // Wait for the cross-origin frame's own extension script to register.
  await video.waitForFunction(() => document.querySelector('#embedded').contentWindow !== null);
  let embedded;
  for (let attempts = 0; attempts < 50; attempts += 1) {
    embedded = video.frames().find((frame) => frame.url() === embeddedURL);
    if (embedded && await embedded.locator('tempo-video-controller').count()) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(embedded, 'cross-origin video frame loaded');
  await embedded.locator('tempo-video-controller').waitFor({state: 'attached'});
  async function toolbarPopup(activePage) {
    await activePage.bringToFront();
    const protocol = await context.newCDPSession(activePage);
    await worker.evaluate(() => chrome.action.openPopup());
    let target;
    for (let attempts = 0; attempts < 100; attempts += 1) {
      target = (await protocol.send('Target.getTargets')).targetInfos.find((target) => target.url === `chrome-extension://${extensionId}/popup.html`);
      if (target) break;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.ok(target, 'Chrome created a real toolbar popup');
    const {sessionId} = await protocol.send('Target.attachToTarget', {targetId: target.targetId, flatten: false});
    let messageId = 0;
    const waiting = new Map();
    protocol.on('Target.receivedMessageFromTarget', (event) => {
      if (event.sessionId !== sessionId) return;
      const message = JSON.parse(event.message);
      const waiter = waiting.get(message.id);
      if (!waiter) return;
      waiting.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    });
    async function evaluate(expression) {
      const id = ++messageId;
      const response = new Promise((resolve, reject) => waiting.set(id, {resolve, reject}));
      await protocol.send('Target.sendMessageToTarget', {sessionId, message: JSON.stringify({id, method: 'Runtime.evaluate', params: {expression, awaitPromise: true, returnByValue: true}})});
      const result = await response;
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      return result.result?.value;
    }
    async function waitFor(expression) {
      for (let attempts = 0; attempts < 100; attempts += 1) {
        if (await evaluate(expression)) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Popup condition timed out: ${expression}; DOM: ${await evaluate('document.body.innerText')}`);
    }
    await waitFor(`document.querySelector('#hostname')?.textContent === '127.0.0.1'`);
    return {evaluate, waitFor};
  }
  const popup = await toolbarPopup(video);
  await popup.waitFor(`document.querySelector('#video-count').textContent === '2 videos'`);
  await popup.evaluate(`document.querySelector('#custom-speed').value = '2.37'; document.querySelector('#custom-form').requestSubmit();`);
  await video.waitForFunction(() => document.querySelector('video').playbackRate === 2.37);
  await embedded.waitForFunction(() => document.querySelector('video').playbackRate === 2.37);
  await video.bringToFront();
  await video.locator('h1').click();
  await video.keyboard.press('d');
  await video.waitForFunction(() => document.querySelector('video').playbackRate === 2.47);
  await embedded.waitForFunction(() => document.querySelector('video').playbackRate === 2.47);
  await video.waitForFunction(() => document.querySelectorAll('tempo-video-controller[data-visible]').length === 1);
  assert.equal(await embedded.locator('tempo-video-controller[data-visible]').count(), 0, 'other frames do not echo the speed preview');
  await embedded.locator('h1').click();
  await video.keyboard.press('s');
  await embedded.waitForFunction(() => document.querySelector('video').playbackRate === 2.37);
  await embedded.waitForFunction(() => document.querySelectorAll('tempo-video-controller[data-visible]').length === 1);
  assert.equal(await video.locator('tempo-video-controller[data-visible]').count(), 0, 'changing speed in the embed clears the main-frame preview');
  const secondVideo = await context.newPage();
  await secondVideo.goto(url + '/video.html');
  await secondVideo.waitForFunction(() => document.querySelector('video').playbackRate === 2.37);
  const nextPopup = await toolbarPopup(secondVideo);
  await nextPopup.evaluate(`const toggle = document.querySelector('#enabled'); toggle.checked = false; toggle.dispatchEvent(new Event('change', {bubbles:true}));`);
  await video.waitForFunction(() => document.querySelector('video').playbackRate === 1);
  await embedded.waitForFunction(() => document.querySelector('video').playbackRate === 1);
  await secondVideo.waitForFunction(() => document.querySelector('video').playbackRate === 1);
  assert.equal(await video.locator('tempo-video-controller').count(), 0);
  assert.equal(await secondVideo.locator('tempo-video-controller').count(), 0);
});
