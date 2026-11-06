/* Safari's nonpersistent background page owns settings and per-tab session state. */
(() => {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  const T = globalThis.Tempo;
  const SETTINGS_KEY = 'tempoSettings';
  const memory = new Map();
  let pending = Promise.resolve();

  // Every read/modify/write runs in order, including requests from different frames.
  function serialize(work) {
    const result = pending.then(work);
    pending = result.catch(() => {});
    return result;
  }

  async function readSettings() {
    const saved = await api.storage.local.get(SETTINGS_KEY);
    return T.normalizeSettings(saved[SETTINGS_KEY]);
  }

  async function readTab(id, host) {
    let state = memory.get(id);
    if (!state && api.storage.session) {
      const key = `tempoTab:${id}`;
      const saved = await api.storage.session.get(key);
      state = saved[key];
    }
    return state?.hostname === host ? state : { hostname: host, frames: [] };
  }

  async function saveTab(id, state) {
    memory.set(id, state);
    if (api.storage.session) await api.storage.session.set({ [`tempoTab:${id}`]: state });
  }

  async function tabContext(message, sender) {
    const id = sender.tab?.id ?? message.tabId;
    if (!Number.isInteger(id) || id < 0) return null;
    const tab = await api.tabs.get(id);
    return { id, host: T.hostname(tab.url || sender.tab?.url) };
  }

  function resolvedState(settings, tabState, host) {
    const remembered = settings.rememberSpeed && Object.hasOwn(settings.sites, host)
      ? settings.sites[host] : settings.defaultSpeed;
    return { settings, speed: T.validSpeed(tabState.speed) ? tabState.speed : remembered, hostname: host };
  }

  async function queryFrames(id, tabState) {
    const frames = tabState.frames.length ? tabState.frames : [0];
    const results = await Promise.allSettled(frames.map(frameId =>
      api.tabs.sendMessage(id, { type: 'TEMPO_QUERY' }, { frameId })
    ));
    const successful = results.filter(item => item.status === 'fulfilled' && Number.isFinite(item.value?.videoCount));
    return {
      available: successful.length > 0,
      videoCount: successful.reduce((sum, item) => sum + item.value.videoCount, 0),
      playingCount: successful.reduce((sum, item) => sum + (item.value.playingCount || 0), 0),
      speeds: successful.flatMap(item => item.value.speeds || []),
      blockedCount: successful.reduce((sum, item) => sum + (item.value.blockedCount || 0), 0)
    };
  }

  async function response(context, settings, includeVideos = true) {
    if (!context) return {
      settings, speed: settings.defaultSpeed, hostname: '', available: false, videoCount: 0, playingCount: 0,
      error: 'Open a video on a website to use Tempo.'
    };
    const tabState = await readTab(context.id, context.host);
    const state = resolvedState(settings, tabState, context.host);
    if (!includeVideos) return state;
    const status = context.host ? await queryFrames(context.id, tabState)
      : { available: false, videoCount: 0, playingCount: 0, speeds: [], blockedCount: 0 };
    return {
      ...state, ...status,
      ...(!status.available ? {
        error: context.host
          ? 'Allow Tempo on this website in Safari, then reload the page.'
          : 'Open a video on an http or https website to use Tempo.'
      } : {})
    };
  }

  async function broadcast(context, settings, clearPreviews = false) {
    const tabState = await readTab(context.id, context.host);
    const state = resolvedState(settings, tabState, context.host);
    try { await api.tabs.sendMessage(context.id, { type: 'TEMPO_APPLY_STATE', state, clearPreviews }); }
    catch { /* The page may have navigated or its website permission was revoked. */ }
  }

  async function handle(message, sender) {
    const settings = await readSettings();
    const context = await tabContext(message, sender).catch(() => null);

    if (message.type === 'TEMPO_GET_STATE') {
      if (context && sender.tab && Number.isInteger(sender.frameId)) {
        const tabState = await readTab(context.id, context.host);
        if (!tabState.frames.includes(sender.frameId)) {
          tabState.frames.push(sender.frameId);
          await saveTab(context.id, tabState);
        }
      }
      return response(context, settings, !sender.tab);
    }

    if (message.type === 'TEMPO_SET_SPEED') {
      if (!T.validSpeed(message.speed)) throw new Error('Enter a speed between 0.25 and 8.');
      if (!context?.host) throw new Error('Open a video on a website first.');
      const speed = T.normalizeSpeed(message.speed);
      const tabState = await readTab(context.id, context.host);
      tabState.speed = speed;
      await saveTab(context.id, tabState);
      if (settings.rememberSpeed) {
        settings.sites[context.host] = speed;
        await api.storage.local.set({ [SETTINGS_KEY]: settings });
      }
      await broadcast(context, settings, true);
      return response(context, settings, !sender.tab);
    }

    if (message.type === 'TEMPO_UPDATE_SETTINGS') {
      const patch = message.patch || {};
      if (Object.hasOwn(patch, 'defaultSpeed') && !T.validSpeed(patch.defaultSpeed)) {
        throw new Error('Enter a default speed between 0.25 and 8.');
      }
      const next = T.normalizeSettings({ ...settings, ...patch, sites: settings.sites });
      await api.storage.local.set({ [SETTINGS_KEY]: next });
      const tabs = await api.tabs.query({});
      await Promise.allSettled(tabs.map(tab => Number.isInteger(tab.id)
        ? broadcast({ id: tab.id, host: T.hostname(tab.url) }, next) : Promise.resolve()));
      return response(context, next, !sender.tab);
    }
    return undefined;
  }

  api.runtime.onMessage.addListener((message, sender) => {
    if (!message || !['TEMPO_GET_STATE', 'TEMPO_SET_SPEED', 'TEMPO_UPDATE_SETTINGS'].includes(message.type)) return undefined;
    // Do not expose extension APIs to other extensions or page content.
    if (sender.id && sender.id !== api.runtime.id) return undefined;
    return serialize(() => handle(message, sender));
  });

  api.tabs.onRemoved.addListener(id => serialize(async () => {
    memory.delete(id);
    if (api.storage.session) await api.storage.session.remove(`tempoTab:${id}`);
  }));

  api.tabs.onUpdated.addListener((id, change) => {
    if (change.status === 'loading') return serialize(async () => {
      const tab = await api.tabs.get(id).catch(() => null);
      if (!tab) return;
      const state = await readTab(id, T.hostname(tab.url));
      state.frames = [];
      await saveTab(id, state);
    });
  });
})();
