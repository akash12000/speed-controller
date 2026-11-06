(() => {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;
  const T = globalThis.Tempo;
  const byId = (id) => document.getElementById(id);
  const presetButtons = [...document.querySelectorAll("[data-speed]")];
  const preferenceKeys = ["rememberSpeed", "preservePitch", "showController", "shortcutsEnabled"];
  const speedControls = ["decrease", "increase", "speed-slider", "reset", "custom-speed", "apply", "set-default"];
  let tabId;
  let state;
  let desiredSpeed = 1;
  let revision = 0;
  let work = Promise.resolve();
  let sliderTimer;
  let refreshTimer;
  let initialized = false;

  function feedback(message, error = false) {
    byId("feedback").textContent = message;
    byId("feedback").classList.toggle("error", error);
  }

  function renderSpeed(speed, updateInput = true) {
    desiredSpeed = T.normalizeSpeed(speed);
    byId("speed-value").value = desiredSpeed.toFixed(2);
    byId("speed-slider").value = desiredSpeed;
    byId("speed-slider").style.setProperty("--progress", `${((desiredSpeed - T.MIN_SPEED) / (T.MAX_SPEED - T.MIN_SPEED)) * 100}%`);
    byId("speed-slider").setAttribute("aria-valuetext", `${desiredSpeed} times normal speed`);
    if (updateInput && document.activeElement !== byId("custom-speed")) byId("custom-speed").value = desiredSpeed.toFixed(2);
    byId("speed-caption").textContent = desiredSpeed === 1 ? "Normal speed" : `${desiredSpeed}× normal speed`;
    presetButtons.forEach((button) => button.setAttribute("aria-pressed", String(Math.abs(Number(button.dataset.speed) - desiredSpeed) < 0.001)));
    const disabled = !state || !state.settings.enabled;
    byId("decrease").disabled = disabled || desiredSpeed <= T.MIN_SPEED;
    byId("increase").disabled = disabled || desiredSpeed >= T.MAX_SPEED;
  }

  function render(nextState) {
    if (!nextState || !nextState.settings) throw new Error("Tempo could not read its settings. Reload the extension and try again.");
    state = nextState;
    initialized = true;
    byId("enabled").disabled = false;
    byId("enabled").checked = state.settings.enabled;
    document.body.classList.toggle("is-disabled", !state.settings.enabled);
    preferenceKeys.forEach((key) => {
      byId(key).checked = state.settings[key];
      byId(key).disabled = false;
    });
    speedControls.forEach((id) => { byId(id).disabled = !state.settings.enabled; });
    presetButtons.forEach((button) => { button.disabled = !state.settings.enabled; });
    byId("hostname").textContent = state.hostname || "This page";
    byId("hostname").title = state.hostname || "This page";
    const count = Number(state.videoCount) || 0;
    byId("video-count").textContent = `${count} video${count === 1 ? "" : "s"}`;
    byId("site-dot").classList.toggle("active", count > 0 && state.settings.enabled);
    byId("set-default").title = `Default: ${T.formatSpeed(state.settings.defaultSpeed)}. Use the current speed on websites without a saved speed.`;
    renderSpeed(state.speed);
    if (!state.settings.enabled) {
      feedback("Tempo is paused. Turn it on to control playback.");
    } else if (state.error) {
      feedback(state.error, true);
    } else if (!state.available) {
      feedback("Allow Tempo access to this website in Safari, then reload the page.");
    } else if (state.blockedCount > 0) {
      const actualSpeeds = [...new Set((state.speeds || []).map((speed) => T.formatSpeed(speed)))];
      byId("speed-caption").textContent = actualSpeeds.length ? `Requested speed · playing at ${actualSpeeds.join(", ")}` : "This website is limiting playback speed.";
      feedback(`${state.blockedCount === 1 ? "A video is" : `${state.blockedCount} videos are`} limiting playback speed. Try another speed or the player’s own controls.`, true);
    } else if (!count) {
      feedback("No video yet — start playback. Your speed will apply when a video appears.");
    } else {
      feedback(`Ready for ${count === 1 ? "your video" : `all ${count} videos`}. Changes apply to this tab.`);
    }
  }

  function message(payload) {
    if (!api?.runtime?.sendMessage) return Promise.reject(new Error("Open Tempo from the Safari toolbar after installing the extension."));
    return api.runtime.sendMessage({ ...payload, tabId });
  }

  function mutate(payload, successMessage) {
    const ownRevision = ++revision;
    work = work.catch(() => {}).then(async () => {
      try {
        const result = await message(payload);
        if (ownRevision !== revision) return;
        render(result);
        if (successMessage && !result.error && !result.blockedCount && result.settings.enabled) feedback(successMessage);
      } catch (error) {
        if (ownRevision !== revision) return;
        feedback(error.message || "The change could not be saved. Try again.", true);
        try {
          const current = await message({ type: "TEMPO_GET_STATE" });
          if (ownRevision === revision) {
            render(current);
            feedback(error.message || "The change could not be saved. Try again.", true);
          }
        } catch { /* Keep the last visible settings when Safari is unavailable. */ }
      }
    });
    return work;
  }

  function setSpeed(speed) {
    clearTimeout(sliderTimer);
    sliderTimer = undefined;
    renderSpeed(speed);
    return mutate({ type: "TEMPO_SET_SPEED", speed: desiredSpeed });
  }

  function updateSettings(patch, successMessage) {
    if (sliderTimer) setSpeed(desiredSpeed);
    if (state) {
      state = { ...state, settings: { ...state.settings, ...patch }, speed: desiredSpeed };
      render(state);
    }
    return mutate({ type: "TEMPO_UPDATE_SETTINGS", patch }, successMessage);
  }

  byId("decrease").addEventListener("click", () => setSpeed(desiredSpeed - (state?.settings.step || 0.1)));
  byId("increase").addEventListener("click", () => setSpeed(desiredSpeed + (state?.settings.step || 0.1)));
  byId("reset").addEventListener("click", () => setSpeed(1));
  presetButtons.forEach((button) => button.addEventListener("click", () => setSpeed(Number(button.dataset.speed))));
  byId("speed-slider").addEventListener("input", (event) => {
    renderSpeed(Number(event.target.value));
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(() => setSpeed(desiredSpeed), 90);
  });
  byId("speed-slider").addEventListener("change", () => setSpeed(desiredSpeed));
  byId("custom-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const speed = Number(byId("custom-speed").value);
    if (!Number.isFinite(speed) || speed < T.MIN_SPEED || speed > T.MAX_SPEED) {
      feedback(`Enter a speed between ${T.MIN_SPEED}× and ${T.MAX_SPEED}×.`, true);
      byId("custom-speed").focus();
      return;
    }
    setSpeed(speed);
  });
  byId("enabled").addEventListener("change", (event) => updateSettings({ enabled: event.target.checked }));
  preferenceKeys.forEach((key) => byId(key).addEventListener("change", (event) => updateSettings({ [key]: event.target.checked })));
  byId("set-default").addEventListener("click", () => updateSettings({ defaultSpeed: desiredSpeed }, `Default speed set to ${T.formatSpeed(desiredSpeed)}.`));

  async function refresh() {
    const currentRevision = revision;
    try {
      const result = await message({ type: "TEMPO_GET_STATE" });
      if (currentRevision === revision) render(result);
    } catch (error) {
      feedback(error.message || "Could not connect to this tab. Reload the page and try again.", true);
    }
  }

  async function initialize() {
    byId("enabled").disabled = true;
    if (!T || !api?.tabs?.query) {
      feedback("Open Tempo from the Safari toolbar after installing the extension.", true);
      byId("hostname").textContent = "Safari extension";
      return;
    }
    try {
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id && tab?.id !== 0) throw new Error("No active Safari tab. Open a website and try again.");
      tabId = tab.id;
      await refresh();
    } catch (error) {
      feedback(error.message || "Could not connect to Safari.", true);
      byId("hostname").textContent = "Safari extension";
    }
  }

  api?.storage?.onChanged?.addListener(() => {
    if (!initialized) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => work.finally(refresh), 120);
  });
  window.addEventListener("pagehide", () => {
    if (sliderTimer) {
      clearTimeout(sliderTimer);
      message({ type: "TEMPO_SET_SPEED", speed: desiredSpeed }).catch(() => {});
    }
    clearTimeout(refreshTimer);
  });
  initialize();
})();
