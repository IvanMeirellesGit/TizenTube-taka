/*global navigate*/
import '../spatial-navigation-polyfill.js';
import css from './ui.css';
import polishCss from './polish.css';
import { configRead, configWrite } from '../config.js';
import updateStyle from './theme.js';
import { showToast } from './ytUI.js';
import modernUI from './settings.js';
import resolveCommand, { patchResolveCommand } from '../resolveCommand.js';
import { pipToFullscreen } from '../features/pictureInPicture.js';
import { noteReload, recentReload, clearReloadNote } from '../features/reloadCoordinator.js';
import { refreshIfFirstResponseMissed } from '../features/missedFirstResponse.js';
import { reopenVideoAfterReload } from '../features/resumeOutOfVideo.js';
import { lastRememberedPosition } from '../features/resumePosition.js';
import { markBoot } from '../features/bootTimings.js';
import { openLaunchAction } from '../features/homeBarPreview.js';
import { appendFileOnlyLog } from '../utils/log.js';
import getCommandExecutor from './customCommandExecution.js';
import { ensureGuideFiltered } from '../features/guideFilterGuard.js';
import { t } from 'i18next';

// It just works, okay?
const interval = setInterval(() => {
  const videoElement = document.querySelector('video');
  if (videoElement) {
    execute_once_dom_loaded();
    patchResolveCommand();
    clearInterval(interval);
  }
}, 250);

let keyTimeout = null;

// Startup command helpers: wait for YouTube's command resolver before sending,
// and for SOFT_RELOAD_PAGE check that a new response came through the JSON.parse
// hook after it, retrying once. This replaces the single fire-and-forget
// resolveCommand that could be silently lost when the app was not ready yet
// (which left the first page unfiltered: ads on Home or before a video until
// the app was closed and reopened).
function resolverReady() {
  try {
    for (const key in window._yttv) {
      if (window._yttv[key] && window._yttv[key].instance && typeof window._yttv[key].instance.resolveCommand === 'function') return true;
    }
  } catch (_) { }
  return false;
}

function sendWhenResolverReady(command, reason) {
  const startedAt = Date.now();
  const startHash = String(location.hash || '');
  const attempt = () => {
    if (String(location.hash || '') !== startHash) {
      appendFileOnlyLog('startup.commandSkipped', { reason, detail: 'navigated' });
      return;
    }
    if (!resolverReady()) {
      if (Date.now() - startedAt >= 20000) {
        appendFileOnlyLog('startup.commandSkipped', { reason, detail: 'noResolver' });
        return;
      }
      setTimeout(attempt, 250);
      return;
    }
    try {
      if (typeof command === 'function') command();
      else resolveCommand(command);
      appendFileOnlyLog('startup.commandSent', { reason, waitedMs: Date.now() - startedAt });
    } catch (err) {
      appendFileOnlyLog('startup.commandFailed', { reason, msg: String(err?.message || err) });
    }
  };
  attempt();
}

function requestStartupRefetch(reason, attemptNo = 1) {
  const startedAt = Date.now();
  const startHash = String(location.hash || '');
  const fire = () => {
    // The user already opened a video/page: never send a startup refetch that
    // could replace what they asked for (and made video start slow).
    if (String(location.hash || '') !== startHash) {
      appendFileOnlyLog('startup.refetchSkipped', { reason, detail: 'navigated' });
      return;
    }
    const seqBefore = Number(window.__ttParseSeq || 0);
    try {
      resolveCommand({ signalAction: { signal: 'SOFT_RELOAD_PAGE' } });
      appendFileOnlyLog('startup.refetchSent', { reason, attempt: attemptNo, waitedMs: Date.now() - startedAt, seqBefore });
    } catch (err) {
      appendFileOnlyLog('startup.refetchFailed', { reason, attempt: attemptNo, msg: String(err?.message || err) });
      if (attemptNo < 2) setTimeout(() => requestStartupRefetch(reason, attemptNo + 1), 1200);
      return;
    }
    setTimeout(() => {
      if (String(location.hash || '') !== startHash) return;
      const seqAfter = Number(window.__ttParseSeq || 0);
      if (seqAfter > seqBefore) {
        appendFileOnlyLog('startup.refetchSeen', { reason, attempt: attemptNo, newParses: seqAfter - seqBefore });
        return;
      }
      if (attemptNo < 2) {
        appendFileOnlyLog('startup.refetchRetry', { reason, attempt: attemptNo });
        requestStartupRefetch(reason, attemptNo + 1);
      } else {
        appendFileOnlyLog('startup.refetchUnconfirmed', { reason, attempt: attemptNo });
      }
    }, 5000);
  };
  const wait = () => {
    if (String(location.hash || '') !== startHash) {
      appendFileOnlyLog('startup.refetchSkipped', { reason, detail: 'navigated' });
      return;
    }
    if (resolverReady()) return fire();
    if (Date.now() - startedAt >= 20000) {
      appendFileOnlyLog('startup.refetchNoResolver', { reason, attempt: attemptNo });
      return;
    }
    setTimeout(wait, 250);
  };
  wait();
}


function mapDesktopColorKey(evt) {
  const code = evt.code || '';
  const key = (evt.key || '').toLowerCase();

  // Desktop fallbacks for TV remote color keys when testing on Windows.
  if (code === 'KeyR' || key === 'r' || code === 'F1' || code === 'Digit1') return 403; // RED
  if (code === 'KeyG' || key === 'g' || code === 'F2' || code === 'Digit2') return 404; // GREEN
  if (code === 'KeyY' || key === 'y' || code === 'F3' || code === 'Digit3') return 405; // YELLOW
  if (code === 'KeyB' || key === 'b' || code === 'F4' || code === 'Digit4') return 406; // BLUE

  return evt.keyCode;
}

function execute_once_dom_loaded() {
  markBoot('uiReady');
  document.addEventListener('playing', () => markBoot('firstPlaying'), { capture: true, once: true });

  // Add CSS to head.

  const existingStyle = document.querySelector('style[nonce]');
  const bundledCss = css + polishCss;
  if (existingStyle) {
    existingStyle.textContent += bundledCss;
  } else {
    const style = document.createElement('style');
    style.textContent = bundledCss;
    document.head.appendChild(style);
  }

  // Fix UI issues. supportsLongPress stays with the layout fix; the five
  // memory/animation switches force the full YouTube TV UI (no limited-memory
  // mode, full animations). On by default again: the restricted UI looked
  // broken on this TV, and the playback bottleneck measured was the decoder,
  // not the interface. Toggle: Aparência > Animações Completas da Interface.
  const ui = configRead('enableFixedUI');
  if (ui) {
    try {
      window.tectonicConfig.featureSwitches.supportsLongPress = true;
    } catch (e) { }
    if (configRead('enableFullAnimations')) {
      try {
        window.tectonicConfig.featureSwitches.isLimitedMemory = false;
        window.tectonicConfig.clientData.legacyApplicationQuality = 'full-animation';
        window.tectonicConfig.featureSwitches.enableAnimations = true;
        window.tectonicConfig.featureSwitches.enableOnScrollLinearAnimation = true;
        window.tectonicConfig.featureSwitches.enableListAnimations = true;
      } catch (e) { }
    }
  }

  // Ask the app to remember whether captions were on, which it can do itself
  // (upstream PR 608 found the switch). Gated on the caption setting rather
  // than on enableFixedUI, since it is not a UI fix. Our own replay in
  // captionStylePersistence.js stays as the fallback for builds without it:
  // it bails out when captions are already on, so the two cannot fight.
  if (configRead('enableCaptionStylePersistence')) {
    try {
      window.tectonicConfig.featureSwitches.enableCaptionsPersistence = true;
    } catch (e) { }
  }

  // We handle key events ourselves.
  window.__spatialNavigation__.keyMode = 'NONE';

  var ARROW_KEY_CODE = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };

  var uiContainer = document.createElement('div');
  uiContainer.classList.add('ytaf-ui-container');
  uiContainer.style['display'] = 'none';
  uiContainer.setAttribute('tabindex', 0);
  uiContainer.addEventListener(
    'focus',
    () => { },
    true
  );
  uiContainer.addEventListener(
    'blur',
    () => { },
    true
  );

  uiContainer.addEventListener(
    'keydown',
    (evt) => {
      if (evt.keyCode !== 404 && evt.keyCode !== 172) {
        if (evt.keyCode in ARROW_KEY_CODE) {
          navigate(ARROW_KEY_CODE[evt.keyCode]);
        } else if (evt.keyCode === 13 || evt.keyCode === 32) {
          // "OK" button
          const focusedElement = document.querySelector(':focus');
          if (focusedElement.type === 'checkbox') {
            focusedElement.checked = !focusedElement.checked;
            focusedElement.dispatchEvent(new Event('change'));
          }
          evt.preventDefault();
          evt.stopPropagation();
          return;
        } else if (evt.keyCode === 27 && document.querySelector(':focus').type !== 'text') {
          // Back button
          uiContainer.style.display = 'none';
          uiContainer.blur();
        } else if (document.querySelector(':focus').type === 'text' && evt.keyCode === 27) {
          const focusedElement = document.querySelector(':focus');
          focusedElement.value = focusedElement.value.slice(0, -1);
        }


        if (evt.key === 'Enter' || evt.Uc?.key === 'Enter') {
          // If the focused element is a text input, emit a change event.
          if (document.querySelector(':focus').type === 'text') {
            document.querySelector(':focus').dispatchEvent(new Event('change'));
          }
        }
      }
    },
    true
  );

  try {
    uiContainer.innerHTML = `
<h1>TizenTube Theme Configuration</h1>
<label for="__barColor">Navigation Bar Color: <input type="text" id="__barColor"/></label>
<label for="__routeColor">Main Content Color: <input type="text" id="__routeColor"/></label>
<div><small>Sponsor segments skipping - https://sponsor.ajay.app</small></div>
`;
    document.querySelector('body').appendChild(uiContainer);

    uiContainer.querySelector('#__barColor').value = configRead('focusContainerColor');
    uiContainer.querySelector('#__barColor').addEventListener('change', (evt) => {
      configWrite('focusContainerColor', evt.target.value);
      updateStyle();
    });

    uiContainer.querySelector('#__routeColor').value = configRead('routeColor');
    uiContainer.querySelector('#__routeColor').addEventListener('change', (evt) => {
      configWrite('routeColor', evt.target.value);
      updateStyle();
    });

  } catch (e) { }

  var eventHandler = (evt) => {
    const mappedKeyCode = mapDesktopColorKey(evt);

    // We handle key events ourselves.
    if (configRead('enableScreenDimming')) {
      if (keyTimeout) {
        clearTimeout(keyTimeout);
      }
      document.getElementById('container').style.setProperty('opacity', '1', 'important');
      keyTimeout = setTimeout(() => {
        const videoPlayer = document.querySelector('.html5-video-player');
        const playerStateObject = videoPlayer.getPlayerStateObject();
        if (playerStateObject.isPlaying) return;
        document.getElementById('container').style.setProperty('opacity', (1 - configRead('dimmingOpacity')).toString(), 'important');
      }, configRead('dimmingTimeout') * 1000);
    }
    if (mappedKeyCode == 403) {
      evt.preventDefault();
      evt.stopPropagation();
      if (evt.type === 'keydown') {
        try {
          if (uiContainer.style.display === 'none') {
            uiContainer.style.display = 'block';
            uiContainer.focus();
          } else {
            uiContainer.style.display = 'none';
            uiContainer.blur();
          }
        } catch (e) { }
      }
      return false;
    } else if (mappedKeyCode == 404) {
      if (evt.type === 'keydown') {
        modernUI();
      }
    } else if (mappedKeyCode == 405 || mappedKeyCode == 170) {
      if (evt.type === 'keydown' && typeof window.toggleDebugConsole === 'function') {
        evt.preventDefault();
        evt.stopPropagation();
        window.toggleDebugConsole();
      }
    } else if (evt.keyCode == 39) {
      // Right key, for PiP
      if (evt.type === 'keydown') {
        if (document.querySelector('ytlr-search-text-box > .zylon-focus') && window.isPipPlaying) {
          const ytlrPlayer = document.querySelector('ytlr-player');
          ytlrPlayer.style.setProperty('background-color', 'rgb(0, 0, 0)');
          pipToFullscreen();
        }
      }
    };
    return true;
  };

  // Red, Green, Yellow, Blue
  // TV key codes: 403, 404, 405, 406
  // Alternative key codes: ---, 172, 170, 191
  // Desktop test fallbacks: R/G/Y/B, F1/F2/F3/F4, 1/2/3/4
  document.addEventListener('keydown', eventHandler, true);
  if (configRead('showWelcomeToast')) {
    setTimeout(() => {
      showToast(t('welcomeMsg.title'), t('welcomeMsg.subtitle'));
    }, 2000);
  }

  // A wake reload during a video went to Home instead; play the video again.
  // See resumeOutOfVideo.js.
  const reopenedWake = reopenVideoAfterReload(resolveCommand);
  // Started from a tile on the TV home bar: open what it asked for, and do not
  // let the startup reload below replace it. See homeBarPreview.js.
  const launchedFromTile = openLaunchAction(resolveCommand);
  if (launchedFromTile) appendFileOnlyLog('reload.startup_skipped', { reason: 'homeBarTile' });

  let resumeLastHandled = false;
  if (!launchedFromTile && !reopenedWake && configRead('resumeLastVideoOnStartup')) {
    try {
      const last = lastRememberedPosition();
      if (last && last.videoId) {
        noteReload('startup_resume_last');
        sendWhenResolverReady({
          clickTrackingParams: null,
          watchEndpoint: { videoId: last.videoId, startTimeSeconds: last.time || 0 }
        }, 'startup_resume_last');
        appendFileOnlyLog('startup.resumeLast', { videoId: last.videoId, time: last.time || 0 });
        resumeLastHandled = true;
      } else {
        appendFileOnlyLog('startup.resumeLastEmpty', {});
      }
    } catch (err) {
      appendFileOnlyLog('startup.resumeLastFailed', { msg: String(err?.message || err) });
    }
  }

  if (!launchedFromTile && !reopenedWake && !resumeLastHandled && configRead('reloadHomeOnStartup')) {
    // Not after the page has just been reloaded for waking up: the feed is as
    // fresh as this would make it, and doing it anyway is the second of the
    // three reloads reported after powering the TV on.
    const justReloaded = recentReload();
    if (justReloaded) {
      appendFileOnlyLog('reload.startup_skipped', justReloaded);
      clearReloadNote();
      // The skipped refetch is also what normally replaces a first response
      // parsed before the mod was in place; see missedFirstResponse.js.
      refreshIfFirstResponseMissed(() => requestStartupRefetch('first_response_missed'));
    } else if (configRead('launchToOnStartup')) {
      noteReload('startup_launch_to');
      sendWhenResolverReady(JSON.parse(configRead('launchToOnStartup')), 'startup_launch_to');
    } else {
      noteReload('startup_home');
      requestStartupRefetch('startup_home');
    }
  }

  const commandExecutor = getCommandExecutor();
  if (commandExecutor) {
    commandExecutor.executeFunction(new commandExecutor.commandFunction('reloadGuideAction'));
  }
  // That reload can come too early to matter; check a guide actually went
  // through the sidebar filter. See guideFilterGuard.js.
  ensureGuideFiltered(getCommandExecutor);

  // Fix UI issues, again. Love, Googol.

  if (configRead('enableFixedUI')) {
    try {
      const observer = new MutationObserver((_, _2) => {
        const body = document.body;
        if (body.classList.contains('app-quality-root')) {
          body.classList.remove('app-quality-root');
        }
      });
      observer.observe(document.body, { attributes: true, childList: false, subtree: false });
    } catch (e) { }
  }
}