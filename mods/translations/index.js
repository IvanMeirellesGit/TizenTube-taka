import i18n from 'i18next';
import resources from './i18nResources.js';

// yt.config_.HL is YouTube's own UI language, and the only reliable source —
// navigator.language on a TV reports the browser locale, which is routinely
// en-US even when the account and the app are in another language.
//
// The catch is timing. On the standalone CDP path the userscript is injected on
// Runtime.executionContextCreated, which by design happens BEFORE any of
// YouTube's own scripts run, so window.yt does not exist yet and this always
// fell through to navigator.language. That is why the settings menu came up in
// English there while the proxy path — injected later, into a page that had
// already booted — was correct.
//
// So: start with the best guess available right now, then upgrade to HL as soon
// as it appears. The settings tree is rebuilt each time it is opened, so the
// corrected language is picked up without anything else having to react.
const HL_POLL_INTERVAL_MS = 250;
const HL_POLL_TIMEOUT_MS = 20000;

function currentHl() {
  try {
    return window?.yt?.config_?.HL || '';
  } catch (_) {
    return '';
  }
}

// Resource files are registered under their full tags when a language has
// regional variants (pt-BR, pt-PT, zh-CN, zh-TW, es-419, ...). Stripping the
// region turned pt-BR into "pt", which has no resource, so i18next fell back
// to English. Keep the full tag when a matching resource exists; only fall
// back to the base language or a regional variant when it does not.
const RESOURCE_LANGUAGES = Object.keys(resources);

function normalise(lng) {
  const raw = String(lng || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  const exact = RESOURCE_LANGUAGES.find((code) => code.toLowerCase() === lower);
  if (exact) return exact;
  const base = lower.replace(/(-.*)/g, '');
  const baseMatch = RESOURCE_LANGUAGES.find((code) => code.toLowerCase() === base);
  if (baseMatch) return baseMatch;
  const regional = RESOURCE_LANGUAGES.filter((code) => code.toLowerCase().startsWith(base + '-'));
  if (regional.length) return regional[0];
  return base;
}

InitI18next(normalise(currentHl() || navigator.language));

function InitI18next(lng) {
  i18n
    .init({
      lng,
      fallbackLng: 'en',
      resources,
      debug: false,
      interpolation: {
        escapeValue: false,
      }
    });
}

// Only worth watching when HL was not available at init; if it was, the
// language is already right and nothing needs to change.
if (!currentHl()) {
  const startedAt = Date.now();
  const poll = setInterval(() => {
    try {
      const hl = normalise(currentHl());
      if (hl) {
        clearInterval(poll);
        if (hl !== i18n.language) i18n.changeLanguage(hl);
        return;
      }
      if ((Date.now() - startedAt) > HL_POLL_TIMEOUT_MS) clearInterval(poll);
    } catch (_) {
      clearInterval(poll);
    }
  }, HL_POLL_INTERVAL_MS);
}
export default i18n;