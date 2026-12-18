import { appendFileOnlyLog } from '../utils/log.js';
import { noteReload } from './reloadCoordinator.js';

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
 * 2. Late-injection guard (TizenBrew path): if the bundle is evaluated when the
 *    page is already complete (or YouTube internals exist), the adblock
 *    JSON.parse hook and every feature mirror missed the first responses. A
 *    single controlled reload gives TizenBrew's CDP injector a fresh document
 *    to evaluate into; a sessionStorage timestamp prevents any reload loop if
 *    the second injection is late as well.
 *
 * 3. Late boot is logged so an intermittent "ads appeared on open" capture can
 *    be tied to the injection timing.
 */

const RELOAD_KEY = 'ytaf-late-boot-reload';
const RELOAD_GUARD_MS = 15000;

const perf = (typeof performance !== 'undefined' && performance.now)
    ? () => performance.now()
    : () => Date.now();
const startedAt = perf();

const info = {
    readyState: (typeof document !== 'undefined' && document.readyState) || 'unknown',
    yttvAtStart: (typeof window !== 'undefined' && !!window._yttv),
    lateBoot: false,
    lateBootReloaded: false,
    lateBootReloadSkipped: false,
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
        lateBootReloaded: info.lateBootReloaded,
        lateBootReloadSkipped: info.lateBootReloadSkipped,
        settingsOpenFirstMs,
        settingsOpenLastMs,
        marks: { ...marks },
    };
}

// "complete" (or YouTube internals already present) means page scripts ran
// before this bundle was evaluated. "loading"/"interactive" with no _yttv is
// the normal CDP injection timing and must not trigger a reload.
info.lateBoot = info.readyState === 'complete' || info.yttvAtStart;

if (info.lateBoot) {
    try {
        const now = Date.now();
        const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
        if (!last || now - last > RELOAD_GUARD_MS) {
            window.sessionStorage.setItem(RELOAD_KEY, String(now));
            info.lateBootReloaded = true;
            noteReload('late_boot');
            appendFileOnlyLog('boot.lateReload', { readyState: info.readyState, yttvAtStart: info.yttvAtStart });
            window.location.reload();
        } else {
            info.lateBootReloadSkipped = true;
            appendFileOnlyLog('boot.lateReloadSkipped', { readyState: info.readyState, yttvAtStart: info.yttvAtStart });
        }
    } catch (_) { }
}

appendFileOnlyLog('boot.info', {
    readyState: info.readyState,
    yttvAtStart: info.yttvAtStart,
    lateBoot: info.lateBoot,
    lateBootReloaded: info.lateBootReloaded,
    lateBootReloadSkipped: info.lateBootReloadSkipped,
});

if (typeof window !== 'undefined') {
    window.__ttBootTimings = getBootTimings;
}
