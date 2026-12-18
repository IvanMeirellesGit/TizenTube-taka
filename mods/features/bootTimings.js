import { appendFileOnlyLog } from '../utils/log.js';

/**
 * bootTimings.js — startup diagnostics + late-injection guard.
 *
 * Imported first in userScript.js so it sees the state before any other module
 * or page script runs. Three jobs:
 *
 * 1. Record when the script started (document.readyState, whether YouTube's
 *    window._yttv already existed) and milestones (first JSON.parse through
 *    the adblock hook, first video playing, time to open the settings menu).
 *    The About screen and the debug log show them so a performance change can
 *    be compared instead of guessed.
 *
 * 2. Late-boot detection (TizenBrew path): logs when the bundle was evaluated
 *    after the page was already complete (or YouTube internals existed). This
 *    is diagnostic only; the verified SOFT_RELOAD_PAGE in ui.js refreshes the
 *    first responses without a full page reload.
 */

const perf = (typeof performance !== 'undefined' && performance.now)
    ? () => performance.now()
    : () => Date.now();
const startedAt = perf();

const info = {
    readyState: (typeof document !== 'undefined' && document.readyState) || 'unknown',
    yttvAtStart: (typeof window !== 'undefined' && !!window._yttv),
    lateBoot: false,
};

const marks = {};
let settingsOpenFirstMs = null;
let settingsOpenLastMs = null;

export function markBoot(name) {
    try {
        if (marks[name] === undefined) marks[name] = Math.round(perf() - startedAt);
    } catch (_) { }
}

export function noteSettingsOpen(ms) {
    const rounded = Math.round(Number(ms) || 0);
    settingsOpenLastMs = rounded;
    if (settingsOpenFirstMs === null) settingsOpenFirstMs = rounded;
    markBoot('firstSettingsOpen');
}

export function getBootTimings() {
    return {
        readyState: info.readyState,
        yttvAtStart: info.yttvAtStart,
        lateBoot: info.lateBoot,
        settingsOpenFirstMs,
        settingsOpenLastMs,
        marks: { ...marks },
    };
}

// Late boot is recorded for the "boot.info"/"boot.lateBoot" log, but no
// longer forces a page reload: a full reload on every launch where the CDP
// evaluation lands after page scripts made startup slow. The verified
// SOFT_RELOAD_PAGE in ui.js refreshes responses without reloading the page.
info.lateBoot = info.readyState === 'complete' || info.yttvAtStart;
if (info.lateBoot) {
    appendFileOnlyLog('boot.lateBoot', { readyState: info.readyState, yttvAtStart: info.yttvAtStart });
}
appendFileOnlyLog('boot.info', {
    readyState: info.readyState,
    yttvAtStart: info.yttvAtStart,
    lateBoot: info.lateBoot,
});

if (typeof window !== 'undefined') {
    window.__ttBootTimings = getBootTimings;
}
