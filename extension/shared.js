/* Shared, dependency-free settings and speed helpers. */
(() => {
  'use strict';
  const MIN_SPEED = 0.25;
  const MAX_SPEED = 8;
  const DEFAULTS = Object.freeze({
    enabled: true,
    defaultSpeed: 1,
    step: 0.1,
    rememberSpeed: true,
    preservePitch: true,
    showController: true,
    shortcutsEnabled: true,
    sites: Object.freeze({})
  });

  function normalizeSpeed(value) {
    const number = typeof value === 'string' && !value.trim() ? NaN : Number(value);
    return Number.isFinite(number)
      ? Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, number)) * 100) / 100
      : 1;
  }

  function validSpeed(value) {
    return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
      && Number.isFinite(Number(value)) && Number(value) >= MIN_SPEED && Number(value) <= MAX_SPEED;
  }

  function normalizeSettings(input = {}) {
    const settings = { ...DEFAULTS, sites: Object.create(null) };
    for (const key of ['enabled', 'rememberSpeed', 'preservePitch', 'showController', 'shortcutsEnabled']) {
      if (typeof input?.[key] === 'boolean') settings[key] = input[key];
    }
    if (validSpeed(input?.defaultSpeed)) settings.defaultSpeed = normalizeSpeed(input.defaultSpeed);
    if (Number.isFinite(input?.step) && input.step >= 0.05 && input.step <= 1) settings.step = input.step;
    if (input?.sites && typeof input.sites === 'object') {
      for (const [host, value] of Object.entries(input.sites)) {
        if (host.length <= 253 && validSpeed(value)) settings.sites[host] = normalizeSpeed(value);
      }
    }
    return settings;
  }

  function hostname(url) {
    try {
      const parsed = new URL(url);
      return ['http:', 'https:'].includes(parsed.protocol) ? parsed.hostname : '';
    } catch { return ''; }
  }

  globalThis.Tempo = Object.freeze({
    MIN_SPEED, MAX_SPEED, DEFAULTS, normalizeSpeed, validSpeed, normalizeSettings, hostname,
    formatSpeed: value => `${normalizeSpeed(value)}×`
  });
})();
