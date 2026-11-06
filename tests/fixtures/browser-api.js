(() => {
  const listeners = new Set();
  const storageListeners = new Set();
  const settings = {
    enabled: true,
    defaultSpeed: 1,
    step: 0.1,
    rememberSpeed: true,
    preservePitch: true,
    showController: true,
    shortcutsEnabled: true,
    sites: {},
  };
  let state = {settings, speed: 1.75, hostname: 'video.test', videoCount: 1, playingCount: 0, available: true};
  const messages = [];
  const publish = async (next) => {
    state = {...state, ...next, settings: {...state.settings, ...next.settings}};
    for (const listener of listeners) await listener({type: 'TEMPO_APPLY_STATE', state}, {}, () => {});
    return state;
  };
  window.__tempoTest = {
    messages,
    listeners,
    getState: () => structuredClone(state),
    setState: publish,
    query: async () => {
      const responses = [];
      for (const listener of listeners) responses.push(await listener({type: 'TEMPO_QUERY'}, {}, () => {}));
      return responses.find(Boolean);
    },
  };
  window.browser = {
    runtime: {
      onMessage: {addListener: (listener) => listeners.add(listener), removeListener: (listener) => listeners.delete(listener)},
      async sendMessage(message) {
        messages.push(structuredClone(message));
        if (message.type === 'TEMPO_GET_STATE') return structuredClone(state);
        if (message.type === 'TEMPO_SET_SPEED') return publish({speed: message.speed});
        if (message.type === 'TEMPO_UPDATE_SETTINGS') return publish({settings: message.patch});
        return undefined;
      },
    },
    tabs: {
      async query() {return [{id: 1, url: 'https://video.test/watch', title: 'Local test video'}];},
      async sendMessage() {return {videoCount: state.videoCount, playingCount: state.playingCount, speeds: [state.speed]};},
    },
    storage: {
      onChanged: {addListener: (listener) => storageListeners.add(listener), removeListener: (listener) => storageListeners.delete(listener)},
      local: {async get() {return {tempoSettings: structuredClone(state.settings)};}},
    },
  };
})();
