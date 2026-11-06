import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function harness(seed = {}) {
  const local = structuredClone(seed);
  const session = {};
  const tabs = new Map([[1, { id: 1, url: 'https://video.test/watch' }], [2, { id: 2, url: 'https://other.test/watch' }]]);
  const calls = [];
  let handler, removed, updated;
  const store = object => ({
    async get(key) { return structuredClone({ [key]: object[key] }); },
    async set(items) { Object.assign(object, structuredClone(items)); },
    async remove(key) { delete object[key]; }
  });
  const api = {
    runtime: { id: 'tempo', onMessage: { addListener(fn) { handler = fn; } } },
    storage: { local: store(local), session: store(session) },
    tabs: {
      async get(id) { if (!tabs.has(id)) throw new Error('No tab'); return tabs.get(id); },
      async query() { return [...tabs.values()]; },
      async sendMessage(id, message, options) {
        calls.push({ id, message: structuredClone(message), options });
        return { videoCount: 1, playingCount: 1, speeds: [1.5] };
      },
      onRemoved: { addListener(fn) { removed = fn; } },
      onUpdated: { addListener(fn) { updated = fn; } }
    }
  };
  function boot() {
    const context = vm.createContext({ browser: api, URL, console });
    for (const name of ['shared.js', 'background.js']) vm.runInContext(readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8'), context);
    return context.Tempo;
  }
  const T = boot();
  return { T, local, session, tabs, calls, boot, removed: (...args) => removed(...args), updated: (...args) => updated(...args),
    send: (message, sender = { id: 'tempo' }) => handler({ tabId: 1, ...message }, sender) };
}

test('speed helpers reject corrupt input and normalize finite values', () => {
  const { T } = harness();
  for (const value of ['', NaN, Infinity, null, {}, true, 0.1, 9]) assert.equal(T.validSpeed(value), false);
  assert.equal(T.normalizeSpeed(1.237), 1.24);
  assert.equal(T.normalizeSpeed(20), 8);
  assert.equal(T.normalizeSpeed(-1), 0.25);
  assert.equal(T.normalizeSpeed('broken'), 1);
});

test('default state reports video status without a saved site', async () => {
  const h = harness();
  const state = await h.send({ type: 'TEMPO_GET_STATE' });
  assert.equal(state.speed, 1);
  assert.equal(state.hostname, 'video.test');
  assert.equal(state.available, true);
  assert.equal(state.videoCount, 1);
});

test('custom speed persists per site and does not change another website', async () => {
  const h = harness();
  await h.send({ type: 'TEMPO_SET_SPEED', speed: 1.73 });
  assert.equal(h.local.tempoSettings.sites['video.test'], 1.73);
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE', tabId: 2 })).speed, 1);
  h.tabs.set(3, { id: 3, url: 'https://video.test/another' });
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE', tabId: 3 })).speed, 1.73);
  assert.equal(h.calls.filter(call => call.message.type === 'TEMPO_APPLY_STATE').length, 1);
});

test('remember disabled keeps speed in the tab session without saving the host', async () => {
  const h = harness({ tempoSettings: { rememberSpeed: false } });
  await h.send({ type: 'TEMPO_SET_SPEED', speed: 2.4 });
  assert.equal(h.local.tempoSettings.sites, undefined);
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE' })).speed, 2.4);
  h.boot(); // Background unload/restart must retain tab speed.
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE' })).speed, 2.4);
});

test('navigation to a different host drops the previous tab speed', async () => {
  const h = harness();
  await h.send({ type: 'TEMPO_SET_SPEED', speed: 2 });
  h.tabs.set(1, { id: 1, url: 'https://new.test/watch' });
  await h.updated(1, { status: 'loading' });
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE' })).speed, 1);
});

test('cross-origin frame controls use the top-level website and cannot select another tab', async () => {
  const h = harness();
  const sender = { id: 'tempo', tab: { id: 1, url: 'https://video.test/watch' }, frameId: 7, url: 'https://embed.test/player' };
  await h.send({ type: 'TEMPO_GET_STATE' }, sender);
  await h.send({ type: 'TEMPO_SET_SPEED', tabId: 2, speed: 1.6 }, sender);
  assert.equal(h.local.tempoSettings.sites['video.test'], 1.6);
  assert.equal(h.local.tempoSettings.sites['embed.test'], undefined);
  assert.equal((await h.send({ type: 'TEMPO_GET_STATE', tabId: 2 })).speed, 1);
});

test('all registered frames are counted once', async () => {
  const h = harness();
  for (const frameId of [0, 7, 7]) await h.send({ type: 'TEMPO_GET_STATE' }, { id: 'tempo', tab: { id: 1 }, frameId });
  const state = await h.send({ type: 'TEMPO_GET_STATE' });
  assert.equal(state.videoCount, 2);
  assert.equal(state.playingCount, 2);
});

test('concurrent settings updates preserve each patch and broadcast to open tabs', async () => {
  const h = harness();
  await Promise.all([
    h.send({ type: 'TEMPO_UPDATE_SETTINGS', patch: { preservePitch: false } }),
    h.send({ type: 'TEMPO_UPDATE_SETTINGS', patch: { enabled: false } })
  ]);
  assert.equal(h.local.tempoSettings.enabled, false);
  assert.equal(h.local.tempoSettings.preservePitch, false);
  assert.equal(h.calls.filter(call => call.message.type === 'TEMPO_APPLY_STATE').length, 4);
});

test('invalid or external requests cannot mutate settings', async () => {
  const h = harness();
  await assert.rejects(h.send({ type: 'TEMPO_SET_SPEED', speed: 9 }), /between/);
  await assert.rejects(h.send({ type: 'TEMPO_UPDATE_SETTINGS', patch: { defaultSpeed: '' } }), /between/);
  assert.equal(h.send({ type: 'TEMPO_SET_SPEED', speed: 2 }, { id: 'other-extension' }), undefined);
  assert.deepEqual(h.local, {});
});

test('closed tabs are removed from session storage', async () => {
  const h = harness();
  await h.send({ type: 'TEMPO_SET_SPEED', speed: 2 });
  await h.removed(1);
  assert.equal(h.session['tempoTab:1'], undefined);
});

test('Safari internal pages return a clear unavailable state', async () => {
  const h = harness();
  h.tabs.set(1, { id: 1, url: 'safari://startpage' });
  const state = await h.send({ type: 'TEMPO_GET_STATE' });
  assert.equal(state.available, false);
  assert.match(state.error, /website/);
});
