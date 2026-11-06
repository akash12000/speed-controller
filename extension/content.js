(() => {
  "use strict";

  if (globalThis.__tempoControllerLoaded || !globalThis.Tempo) return;
  globalThis.__tempoControllerLoaded = true;

  const api = globalThis.browser || globalThis.chrome;
  if (!api?.runtime?.sendMessage) return;

  const { DEFAULTS, MIN_SPEED, MAX_SPEED, normalizeSpeed, formatSpeed } = Tempo;
  const videos = new Map();
  const roots = new Map();
  let state = { settings: { ...DEFAULTS }, speed: 1, hostname: "" };
  let ready = false;
  let revision = 0;
  let layoutFrame = 0;
  let discoveryTimer = 0;
  let disposed = false;

  const near = (left, right) => Math.abs(left - right) < 0.005;
  const validOriginal = value => Number.isFinite(value) && value > 0 ? value : 1;

  function editable(event) {
    return event.composedPath().some(node => node instanceof Element && (
      node.matches("input, textarea, select, [role='textbox'], [role='combobox']") ||
      node.isContentEditable
    ));
  }

  async function send(message) {
    try {
      const response = await api.runtime.sendMessage(message);
      if (response?.error) throw new Error(response.error);
      return response;
    } catch (error) {
      for (const record of videos.values()) {
        record.notice = "Reopen this page to reconnect Tempo.";
        updateControl(record);
      }
      return null;
    }
  }

  async function setSpeed(value) {
    if (!ready || !state.settings.enabled) return;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < MIN_SPEED || parsed > MAX_SPEED) return;
    const response = await send({ type: "TEMPO_SET_SPEED", speed: normalizeSpeed(parsed) });
    // A broadcast normally arrives first. Applying the returned state also makes
    // controls responsive when the browser suppresses messages to the sender.
    if (response?.settings && Number.isFinite(response.speed)) {
      applyState(response);
      const record = preferredControl();
      if (record) show(record);
    }
  }

  function captureOriginal(record) {
    const video = record.video;
    record.original = {
      rate: validOriginal(video.playbackRate),
      defaultRate: validOriginal(video.defaultPlaybackRate),
      pitch: "preservesPitch" in video ? video.preservesPitch : undefined,
      webkitPitch: "webkitPreservesPitch" in video ? video.webkitPreservesPitch : undefined,
    };
  }

  function restore(record) {
    if (!record.original) return;
    const original = record.original;
    record.original = null;
    record.blocked = false;
    record.notice = "";
    try { record.video.defaultPlaybackRate = original.defaultRate; } catch (_) { /* Unsupported source. */ }
    try { record.video.playbackRate = original.rate; } catch (_) { /* Unsupported source. */ }
    if (original.pitch !== undefined) record.video.preservesPitch = original.pitch;
    if (original.webkitPitch !== undefined) record.video.webkitPreservesPitch = original.webkitPitch;
  }

  function applyVideo(record, resetBudget = false) {
    if (!ready || !state.settings.enabled) return;
    if (!record.original) captureOriginal(record);
    if (resetBudget) {
      record.overrides = 0;
      record.blocked = false;
      record.notice = "";
    }
    const video = record.video;
    if ("preservesPitch" in video) video.preservesPitch = state.settings.preservePitch;
    if ("webkitPreservesPitch" in video) video.webkitPreservesPitch = state.settings.preservePitch;
    if (!record.blocked) {
      try {
        if (!near(video.defaultPlaybackRate, state.speed)) video.defaultPlaybackRate = state.speed;
        if (!near(video.playbackRate, state.speed)) video.playbackRate = state.speed;
        if (!near(video.playbackRate, state.speed)) throw new Error("Playback rate rejected");
      } catch (_) {
        record.blocked = true;
        record.notice = "This player does not support the requested speed.";
      }
    }
    updateControl(record);
  }

  function onRateChange(record) {
    if (!ready || !state.settings.enabled) return;
    if (!near(record.video.playbackRate, state.speed) && !record.blocked) {
      record.overrides += 1;
      if (record.overrides > 3) {
        record.blocked = true;
        record.notice = "This player keeps overriding Tempo. Choose a speed to retry.";
      } else {
        applyVideo(record);
      }
    }
    updateControl(record);
  }

  function show(record, duration = 1800) {
    if (!record.host || !visibleVideoRect(record.video)) return;
    // Player pages may have multiple videos (ads, previews, or overlapping
    // sources). Only the control the user is interacting with should appear.
    for (const other of videos.values()) {
      if (other !== record && other.host) {
        clearTimeout(other.hideTimer);
        other.host.removeAttribute("data-visible");
      }
    }
    record.host.dataset.visible = "";
    clearTimeout(record.hideTimer);
    record.hideTimer = setTimeout(() => {
      if (!record.hovered && !record.focused) record.host?.removeAttribute("data-visible");
    }, duration);
  }

  function makeButton(text, label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      action();
    });
    return button;
  }

  function createControl(record) {
    if (record.host || !ready || !state.settings.enabled || !state.settings.showController) return;
    const host = document.createElement("tempo-video-controller");
    host.setAttribute("aria-label", "Tempo video speed controller");
    host.hidden = true;
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; position: fixed; display: block; z-index: 2147483647;
        pointer-events: none; font: 12px -apple-system, BlinkMacSystemFont, sans-serif;
        color-scheme: light dark; line-height: normal;
        --tempo-panel: rgba(248,248,250,.94); --tempo-ink: #1d1d1f;
        --tempo-line: rgba(0,0,0,.12); --tempo-hover: rgba(0,0,0,.07);
        --tempo-accent: #007aff; --tempo-muted: #636366; }
      :host([hidden]) { display: none !important; }
      .controls { display: flex; align-items: center; gap: 3px; padding: 5px;
        border-radius: 10px; border: .5px solid var(--tempo-line);
        background: var(--tempo-panel); box-shadow: 0 3px 14px rgba(0,0,0,.16);
        backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); color: var(--tempo-ink); opacity: 0;
        pointer-events: none; transition: opacity .16s ease; user-select: none; }
      :host([data-visible]) .controls { opacity: 1; pointer-events: auto; }
      button { appearance: none; border: 0; border-radius: 7px; width: 27px; height: 27px;
        background: transparent; color: inherit; cursor: pointer; font: inherit;
        font-size: 19px; display: grid; place-items: center; padding: 0; }
      button:hover { background: var(--tempo-hover); }
      button:focus-visible, input:focus-visible { outline: 2px solid var(--tempo-accent); outline-offset: 1px; }
      button.reset { font-size: 17px; color: var(--tempo-muted); }
      .speed { display: flex; align-items: center; padding-right: 3px; }
      input { appearance: textfield; box-sizing: border-box; width: 43px; height: 27px;
        color: var(--tempo-ink); text-align: right; background: transparent; border: 0;
        border-radius: 4px; padding: 0 2px; font: 600 13px -apple-system, sans-serif; }
      input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { appearance: none; margin: 0; }
      .times { color: var(--tempo-muted); font-size: 13px; }
      .notice { color: #b46a00; font-size: 13px; padding: 0 4px; }
      .notice[hidden] { display: none; }
      @media (prefers-color-scheme: dark) {
        :host { --tempo-panel: rgba(48,48,52,.94); --tempo-ink: #f5f5f7;
          --tempo-line: rgba(255,255,255,.16); --tempo-hover: rgba(255,255,255,.1);
          --tempo-accent: #0a84ff; --tempo-muted: #b4b4ba; }
        .notice { color: #ffd18b; }
      }
      @media (prefers-reduced-motion: reduce) { .controls { transition: none; } }
    `;
    const controls = document.createElement("div");
    controls.className = "controls";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Video playback speed");
    const decrease = makeButton("−", "Decrease playback speed (S)", () => setSpeed(Math.max(MIN_SPEED, state.speed - state.settings.step)));
    const speedWrap = document.createElement("span");
    speedWrap.className = "speed";
    const input = document.createElement("input");
    input.type = "number";
    input.min = String(MIN_SPEED);
    input.max = String(MAX_SPEED);
    input.step = "0.01";
    input.inputMode = "decimal";
    input.setAttribute("aria-label", "Custom playback speed");
    input.title = `Custom speed from ${MIN_SPEED}× to ${MAX_SPEED}×. Press Enter to apply.`;
    const commitInput = () => {
      const value = Number(input.value);
      if (input.value.trim() && Number.isFinite(value) && value >= MIN_SPEED && value <= MAX_SPEED) {
        input.setCustomValidity("");
        void setSpeed(value);
      } else {
        input.setCustomValidity(`Enter a speed from ${MIN_SPEED} to ${MAX_SPEED}.`);
        input.reportValidity();
      }
    };
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Enter") { event.preventDefault(); commitInput(); input.blur(); }
      if (event.key === "Escape") { input.value = String(record.video.playbackRate); input.blur(); }
    });
    input.addEventListener("change", commitInput);
    input.addEventListener("input", () => input.setCustomValidity(""));
    const times = document.createElement("span");
    times.className = "times";
    times.textContent = "×";
    speedWrap.append(input, times);
    const increase = makeButton("+", "Increase playback speed (D)", () => setSpeed(Math.min(MAX_SPEED, state.speed + state.settings.step)));
    const reset = makeButton("↺", "Reset playback speed to 1× (Option+\\)", () => setSpeed(1));
    reset.className = "reset";
    const notice = document.createElement("span");
    notice.className = "notice";
    notice.textContent = "!";
    notice.setAttribute("role", "status");
    notice.hidden = true;
    controls.append(decrease, speedWrap, increase, reset, notice);
    shadow.append(style, controls);
    record.host = host;
    record.input = input;
    record.noticeElement = notice;
    record.decrease = decrease;
    record.increase = increase;
    host.addEventListener("pointerenter", () => { record.hovered = true; show(record); });
    host.addEventListener("pointerleave", () => { record.hovered = false; show(record, 700); });
    shadow.addEventListener("focusin", () => { record.focused = true; show(record); });
    shadow.addEventListener("focusout", () => {
      record.focused = false;
      show(record, 700);
    });
    // Keep player shortcut handlers from consuming controller button/input events.
    for (const name of ["keydown", "keyup", "click", "dblclick", "pointerdown"]) {
      host.addEventListener(name, event => event.stopPropagation());
    }
    mountControl(record);
    updateControl(record);
    scheduleLayout();
  }

  function mountControl(record) {
    if (!record.host) return;
    let fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    // Fullscreen is retargeted to a shadow host at each tree boundary. Resolve
    // open shadow roots so a native video element never receives overlay nodes.
    while (fullscreen?.shadowRoot) {
      const inner = fullscreen.shadowRoot.fullscreenElement || fullscreen.shadowRoot.webkitFullscreenElement;
      if (!inner || inner === fullscreen) break;
      fullscreen = inner;
    }
    let contained = false;
    for (let ancestor = record.video; ancestor; ancestor = ancestor.parentNode || ancestor.host) {
      if (ancestor === fullscreen) { contained = true; break; }
    }
    const root = fullscreen && !(fullscreen instanceof HTMLVideoElement) && contained
      ? (fullscreen.shadowRoot || fullscreen) : document.documentElement;
    if (root && record.host.parentNode !== root) root.append(record.host);
  }

  function removeControl(record) {
    clearTimeout(record.hideTimer);
    record.host?.remove();
    record.host = null;
    record.input = null;
    record.noticeElement = null;
    record.hovered = false;
    record.focused = false;
  }

  function updateControl(record) {
    if (!record.host) return;
    if (record.host.shadowRoot.activeElement !== record.input) {
      record.input.value = String(Math.round(record.video.playbackRate * 100) / 100);
    }
    record.decrease.disabled = state.speed <= MIN_SPEED;
    record.increase.disabled = state.speed >= MAX_SPEED;
    record.noticeElement.hidden = !record.notice;
    record.noticeElement.title = record.notice;
    record.noticeElement.setAttribute("aria-label", record.notice || "");
    record.host.title = record.notice || `Tempo · ${formatSpeed(record.video.playbackRate)}`;
  }

  function visibleVideoRect(video) {
    if (!video.isConnected) return null;
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    let inFullscreen = !fullscreen;
    for (let element = video; element instanceof Element; element = element.parentElement || element.getRootNode().host) {
      if (element === fullscreen) inFullscreen = true;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return null;
    }
    if (!inFullscreen) return null;
    const rect = video.getBoundingClientRect();
    const width = document.documentElement?.clientWidth || innerWidth;
    if (rect.width < 140 || rect.height < 70 || rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= width) return null;
    return rect;
  }

  function preferredControl() {
    let best = null;
    let bestPriority = -1;
    let bestArea = -1;
    for (const record of videos.values()) {
      if (!record.host) continue;
      const rect = visibleVideoRect(record.video);
      if (!rect) continue;
      const priority = record.focused ? 3 : record.hovered ? 2 : (!record.video.paused && !record.video.ended) ? 1 : 0;
      const area = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)) *
        Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
      if (priority > bestPriority || (priority === bestPriority && area > bestArea)) {
        best = record;
        bestPriority = priority;
        bestArea = area;
      }
    }
    return best;
  }

  function layout() {
    layoutFrame = 0;
    const width = document.documentElement?.clientWidth || innerWidth;
    const height = innerHeight;
    for (const record of videos.values()) {
      if (!record.host) continue;
      mountControl(record);
      const rect = visibleVideoRect(record.video);
      record.host.hidden = !rect;
      if (!rect) record.host.removeAttribute("data-visible");
      if (rect) {
        record.host.style.left = `${Math.round(Math.min(Math.max(8, rect.left + 12), Math.max(8, width - 180)))}px`;
        record.host.style.top = `${Math.round(Math.max(8, Math.min(rect.top + 12, height - 45)))}px`;
      }
    }
  }

  function scheduleLayout() {
    if (!layoutFrame && !disposed) layoutFrame = requestAnimationFrame(layout);
  }

  function attachVideo(video) {
    if (videos.has(video)) return;
    const record = { video, original: null, host: null, overrides: 0, blocked: false, notice: "", listeners: [] };
    videos.set(video, record);
    const listen = (type, callback) => {
      video.addEventListener(type, callback);
      record.listeners.push([type, callback]);
    };
    listen("ratechange", () => onRateChange(record));
    listen("loadedmetadata", () => { applyVideo(record, true); scheduleLayout(); });
    listen("play", () => { applyVideo(record); scheduleLayout(); });
    listen("emptied", () => { record.overrides = 0; record.blocked = false; record.notice = ""; updateControl(record); });
    listen("pointerenter", () => { record.hovered = true; show(record); });
    listen("pointerleave", () => { record.hovered = false; show(record, 700); });
    listen("focus", () => show(record));
    if (globalThis.ResizeObserver) {
      record.resizeObserver = new ResizeObserver(scheduleLayout);
      record.resizeObserver.observe(video);
    }
    if (ready) {
      applyVideo(record, true);
      createControl(record);
    }
  }

  function detachVideo(record, restoreRate = true) {
    removeControl(record);
    record.resizeObserver?.disconnect();
    for (const [type, callback] of record.listeners) record.video.removeEventListener(type, callback);
    if (restoreRate) restore(record);
    videos.delete(record.video);
  }

  function scan(root) {
    if (!root || disposed) return;
    if (root instanceof Element && root.matches("tempo-video-controller")) return;
    if (root instanceof HTMLVideoElement) attachVideo(root);
    for (const video of root.querySelectorAll?.("video") || []) attachVideo(video);
    const elements = root.querySelectorAll?.("*") || [];
    if (root instanceof Element && root.shadowRoot) watchRoot(root.shadowRoot);
    for (const element of elements) {
      if (element.localName !== "tempo-video-controller" && element.shadowRoot) watchRoot(element.shadowRoot);
    }
  }

  function watchRoot(root) {
    if (roots.has(root)) return;
    const observer = new MutationObserver(mutations => {
      let changed = false;
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element && node.localName !== "tempo-video-controller") { scan(node); changed = true; }
        }
        if (mutation.removedNodes.length) changed = true;
      }
      if (changed) { prune(); scheduleLayout(); }
    });
    roots.set(root, observer);
    observer.observe(root, { childList: true, subtree: true });
    scan(root);
  }

  function prune() {
    for (const record of videos.values()) if (!record.video.isConnected) detachVideo(record);
    for (const [root, observer] of roots) {
      if (root instanceof ShadowRoot && !root.host.isConnected) { observer.disconnect(); roots.delete(root); }
    }
  }

  function applyState(next) {
    if (!next?.settings || !Number.isFinite(Number(next.speed))) return;
    revision += 1;
    const previous = state;
    state = { settings: { ...DEFAULTS, ...next.settings }, speed: normalizeSpeed(next.speed), hostname: next.hostname || "" };
    const speedChanged = !ready || !near(previous.speed, state.speed);
    ready = true;
    for (const record of videos.values()) {
      if (speedChanged && record.host) {
        clearTimeout(record.hideTimer);
        record.host.removeAttribute("data-visible");
      }
      if (!state.settings.enabled) {
        removeControl(record);
        restore(record);
      } else {
        applyVideo(record, speedChanged || !previous.settings.enabled || record.blocked);
        if (state.settings.showController) {
          createControl(record);
          // Broadcasts update playback silently. The frame that received the
          // user's key/button action shows a single preview in setSpeed().
        } else removeControl(record);
      }
    }
    scheduleLayout();
  }

  function query() {
    prune();
    return {
      videoCount: videos.size,
      playingCount: [...videos.keys()].filter(video => !video.paused && !video.ended).length,
      speeds: [...videos.keys()].map(video => video.playbackRate),
      blockedCount: [...videos.values()].filter(record => record.blocked).length,
      unsupportedCount: [...videos.values()].filter(record => record.blocked).length,
    };
  }

  function onMessage(message) {
    if (message?.type === "TEMPO_APPLY_STATE") {
      if (message.clearPreviews) {
        for (const record of videos.values()) {
          clearTimeout(record.hideTimer);
          record.host?.removeAttribute("data-visible");
        }
      }
      applyState(message.state);
      return Promise.resolve({ ok: true, ...query() });
    }
    if (message?.type === "TEMPO_QUERY") return Promise.resolve(query());
    return undefined;
  }

  function onKeyDown(event) {
    if (!ready || !videos.size || !state.settings.enabled || !state.settings.shortcutsEnabled ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing || editable(event)) return;
    // Use physical key codes because Option changes event.key on macOS layouts.
    let action;
    if (!event.altKey) {
      if (event.code === "KeyS") action = () => setSpeed(Math.max(MIN_SPEED, state.speed - 0.1));
      if (event.code === "KeyD") action = () => setSpeed(Math.min(MAX_SPEED, state.speed + 0.1));
    } else {
      if (event.code === "BracketLeft") action = () => setSpeed(Math.max(MIN_SPEED, state.speed - state.settings.step));
      if (event.code === "BracketRight") action = () => setSpeed(Math.min(MAX_SPEED, state.speed + state.settings.step));
      if (event.code === "Backslash") action = () => setSpeed(1);
      if (event.code === "KeyS") action = () => send({ type: "TEMPO_UPDATE_SETTINGS", patch: { showController: !state.settings.showController } });
    }
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      void action();
    }
  }

  function start() {
    if (disposed) return;
    watchRoot(document);
    api.runtime.onMessage.addListener(onMessage);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("scroll", scheduleLayout, true);
    document.addEventListener("fullscreenchange", scheduleLayout);
    document.addEventListener("webkitfullscreenchange", scheduleLayout);
    window.addEventListener("resize", scheduleLayout);
    // attachShadow() on an existing element does not create a document mutation.
    // A modest sweep discovers those open roots and refreshes moving players.
    discoveryTimer = setInterval(() => {
      if (document.hidden) return;
      scan(document);
      for (const root of [...roots.keys()]) {
        if (root !== document && root.host?.isConnected) scan(root);
      }
      prune();
      scheduleLayout();
    }, 3000);
    const initialRevision = revision;
    void send({ type: "TEMPO_GET_STATE" }).then(initial => {
      if (initial && revision === initialRevision) applyState(initial);
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearInterval(discoveryTimer);
    cancelAnimationFrame(layoutFrame);
    for (const observer of roots.values()) observer.disconnect();
    roots.clear();
    for (const record of videos.values()) detachVideo(record);
    api.runtime.onMessage.removeListener(onMessage);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("scroll", scheduleLayout, true);
    document.removeEventListener("fullscreenchange", scheduleLayout);
    document.removeEventListener("webkitfullscreenchange", scheduleLayout);
    window.removeEventListener("resize", scheduleLayout);
  }

  // A BFCache restore keeps this script and listeners; a real navigation tears
  // everything down. Do not unregister when the page is entering BFCache.
  window.addEventListener("pagehide", event => { if (!event.persisted) dispose(); });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      const existingRevision = revision;
      void send({ type: "TEMPO_GET_STATE" }).then(next => {
        if (next && revision === existingRevision) applyState(next);
      });
    }
  });

  start();
})();
