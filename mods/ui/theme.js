import { configRead, configChangeEmitter } from '../config.js';

// Theme colors (focusContainerColor / routeColor) applied to a dedicated
// style element. updateStyle() is re-run whenever one of those settings
// changes (settings theme presets or the red-key overlay).
const STYLE_ID = 'tt-theme-style';
let styleEl = null;

function ensureStyleEl() {
    if (styleEl && styleEl.parentNode) return styleEl;
    styleEl = document.getElementById(STYLE_ID) || document.createElement('style');
    styleEl.id = STYLE_ID;
    if (!styleEl.parentNode) {
        if (document.head) document.head.appendChild(styleEl);
        else document.addEventListener('DOMContentLoaded', () => { try { if (document.head) document.head.appendChild(styleEl); } catch (_) { } }, { once: true });
    }
    return styleEl;
}

function updateStyle() {
    try {
        const el = ensureStyleEl();
        el.textContent = `
    ytlr-guide-response yt-focus-container {
        background-color: ${configRead('focusContainerColor')};
    }

    #container {
        background-color: ${configRead('routeColor')} !important;
    }

    /* Left sidebar/guide panel: YouTube paints its background on the first
       div child of ytlr-guide-response (hashed class, matched structurally).
       Without this rule the sidebar kept YouTube's default grey in every
       preset. */
    ytlr-guide-response > div:first-of-type {
        background-color: ${configRead('routeColor')} !important;
    }
`;
    } catch (_) { }
}

configChangeEmitter.addEventListener('configChange', (ev) => {
    const key = ev?.detail?.key;
    if (key === 'focusContainerColor' || key === 'routeColor') updateStyle();
});

// The script can be evaluated before YouTube's document has a <head>
// (TizenBrew's cached injection); a throw here would stop the rest of the
// bundle. Ported from reisxd/TizenTube#759.
ensureStyleEl();
updateStyle();
export default updateStyle;
