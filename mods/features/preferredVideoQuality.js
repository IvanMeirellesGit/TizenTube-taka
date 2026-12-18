/**
 * preferredVideoQuality.js — quality ceiling controller for Tizen 5.0.
 *
 * Owns the ceiling passed to the YouTube TV player's
 * setPlaybackQualityRange('tiny', ceiling). Three caps are composed, and the
 * lowest one wins:
 *
 *   baseCap    — the "Preferred Video Quality" setting ('auto' = no cap)
 *   adaptiveCap — steps down on stalls / dropped frames / stutter and steps
 *                 back up after a clean stretch (enableAdaptiveQuality)
 *   speedCap   — lowers the ceiling while playback is sped up, so 2x does not
 *                 ask the old TV for more pixels per second than it can decode
 *                 (reduceQualityOnSpeed)
 *
 * The beef was taken from the old file's comments: the range is passed as
 * ('tiny', ceiling), never pinning the exact value, so the player can still
 * drop below the ceiling instead of starving when the network dips. The old
 * #determineQuality fallback ('highres' when the preference label was not
 * offered) is fixed here: the ladder helper picks the highest available
 * quality at or below the preference.
 *
 * Signals: video 'waiting' (a stall >= 2.5s is a strike, >= 5s counts as two),
 * dropped-frame share per 10s beat (>= 8% is a strike, >= 20% counts as two)
 * and played-vs-expected ratio per beat (< 0.6 is a stutter strike). Two
 * strikes within 60s step down one rung, at most one step per 15s; 180s of
 * clean playback steps back up, with the clean time doubling up to 10 min when
 * a step-up is followed by a quick step-down. The adaptive cap is kept for the
 * session (across videos) so a video does not have to stutter again to adapt.
 *
 * Heavy work stays off the player thread: all listeners are passive video
 * events plus one 10s beat. Logging goes through appendFileOnlyLog under the
 * 'player.' prefix ('player.qualityGuard.*'), so it costs nothing while no log
 * sink is on.
 */

import { configRead, configChangeEmitter } from "../config.js";
import { pickVideo } from "../utils/pickVideo.js";
import { appendFileOnlyLog } from "../utils/log.js";
import {
  buildLadder,
  baseCapHeight,
  pickQualityForCap,
  effectiveCapHeight,
  speedCapForRate,
  nextLowerQuality,
  nextHigherQuality,
} from "../utils/qualityMath.js";

const PLAYER_SELECTOR = '.html5-video-player';
const BEAT_MS = 10000;
const STRIKE_WINDOW_MS = 60000;
const STRIKES_TO_STEP_DOWN = 2;
const MIN_MS_BETWEEN_STEPS = 15000;
const CLEAN_MS_TO_STEP_UP = 180000;
const MAX_CLEAN_MS = 600000;
const STALL_STRIKE_MS = 2500;
const SEVERE_STALL_MS = 5000;
const DROP_RATIO_STRIKE = 0.08;
const DROP_RATIO_SEVERE = 0.2;
const MIN_FRAMES_FOR_DROP = 30;
const STUTTER_RATIO = 0.6;

let player = null;
let attachTimeout = null;
let lastVideoId = null;

let ladder = [];
let adaptiveCap = Infinity;
let speedCap = Infinity;
let lastApplied = null;
let ceilingLabel = '—';

let strikes = [];
let cleanAccumMs = 0;
let cleanTargetMs = CLEAN_MS_TO_STEP_UP;
let lastStepDownAt = 0;
let lastStepUpAt = 0;

let boundVideo = null;
let stallStartedAt = 0;
let lastBeatPos = null;
let lastBeatAt = 0;
let skipNextBeat = false;
let prevFrames = null;
let prevDropped = null;
let hasPlayedVideo = false;
let lastBeatPaused = false;

function adaptiveEnabled() {
  return configRead('enableAdaptiveQuality') !== false;
}

function speedEnabled() {
  return configRead('reduceQualityOnSpeed') !== false;
}

function currentBaseCap() {
  try {
    return baseCapHeight(configRead('preferredVideoQuality'));
  } catch (_) {
    return Infinity;
  }
}

function refreshLadder() {
  try {
    if (!player || typeof player.getAvailableQualityData !== 'function') return ladder;
    const next = buildLadder(player.getAvailableQualityData());
    if (next.length) ladder = next;
  } catch (_) { }
  return ladder;
}

function describeCap(value) {
  return Number.isFinite(value) ? value : 'max';
}

function applyCeiling(force, reason) {
  if (!player) return;
  refreshLadder();
  if (!ladder.length) return;
  const baseCap = currentBaseCap();
  const cap = effectiveCapHeight({ baseCap, adaptiveCap, speedCap });
  const choice = pickQualityForCap(ladder, cap);
  if (!choice) return;
  ceilingLabel = choice.qualityLabel;
  if (!force && choice.quality === lastApplied) return;
  try {
    const changed = lastApplied !== choice.quality;
    player.setPlaybackQualityRange('tiny', choice.quality);
    lastApplied = choice.quality;
    if (changed) {
      appendFileOnlyLog('player.qualityGuard.ceiling', {
        ceiling: choice.qualityLabel,
        reason: reason || 'apply',
        baseCap: describeCap(baseCap),
        adaptiveCap: describeCap(adaptiveCap),
        speedCap: describeCap(speedCap),
      });
    }
  } catch (e) {
    console.warn('[QualityGuard] Failed to apply quality:', e);
  }
}

export function getQualityState() {
  const baseCap = currentBaseCap();
  return {
    ceilingLabel,
    ceilingQuality: lastApplied,
    adaptiveCap: Number.isFinite(adaptiveCap) ? adaptiveCap : null,
    speedCap: Number.isFinite(speedCap) ? speedCap : null,
    baseCap: Number.isFinite(baseCap) ? baseCap : null,
    strikes: strikes.length,
    adaptiveEnabled: adaptiveEnabled(),
    speedEnabled: speedEnabled(),
  };
}

function pruneStrikes(now) {
  strikes = strikes.filter((s) => now - s.at <= STRIKE_WINDOW_MS);
}

function stepDown(now, reason) {
  if (!adaptiveEnabled()) return;
  refreshLadder();
  if (!ladder.length) return;
  const beforeCap = effectiveCapHeight({ baseCap: currentBaseCap(), adaptiveCap, speedCap });
  const current = pickQualityForCap(ladder, beforeCap);
  if (!current) return;
  const lower = nextLowerQuality(ladder, current.height);
  if (!lower) {
    strikes = [];
    return;
  }
  adaptiveCap = lower.height;
  cleanAccumMs = 0;
  if (lastStepUpAt && now - lastStepUpAt < 120000) {
    cleanTargetMs = Math.min(cleanTargetMs * 2, MAX_CLEAN_MS);
  } else {
    cleanTargetMs = CLEAN_MS_TO_STEP_UP;
  }
  lastStepDownAt = now;
  strikes = [];
  appendFileOnlyLog('player.qualityGuard.stepDown', {
    from: current.qualityLabel,
    to: lower.qualityLabel,
    reason,
    cleanTargetMs,
  });
  applyCeiling(true, 'stepDown');
}

function stepUp(now) {
  refreshLadder();
  if (!ladder.length) return;
  const baseCap = currentBaseCap();
  const cap = effectiveCapHeight({ baseCap, adaptiveCap, speedCap });
  const current = pickQualityForCap(ladder, cap);
  if (!current) return;
  // While the speed ceiling is itself the binding cap, stepping the adaptive
  // cap up would not change the picture; wait until playback is back to 1x.
  if (Number.isFinite(speedCap) && speedCap <= current.height) return;
  const higher = nextHigherQuality(ladder, current.height, baseCap);
  if (!higher) return;
  adaptiveCap = higher.height;
  cleanAccumMs = 0;
  lastStepUpAt = now;
  appendFileOnlyLog('player.qualityGuard.stepUp', {
    from: current.qualityLabel,
    to: higher.qualityLabel,
  });
  applyCeiling(true, 'stepUp');
}

function addStrike(points, reason, extra) {
  if (!adaptiveEnabled()) return;
  refreshLadder();
  if (!ladder.length) return;
  const now = Date.now();
  for (let i = 0; i < points; i++) strikes.push({ at: now, reason });
  pruneStrikes(now);
  cleanAccumMs = 0;
  appendFileOnlyLog('player.qualityGuard.strike', Object.assign({
    reason,
    points,
    strikes: strikes.length,
    ceiling: ceilingLabel,
  }, extra || {}));
  if (strikes.length >= STRIKES_TO_STEP_DOWN && now - lastStepDownAt >= MIN_MS_BETWEEN_STEPS) {
    stepDown(now, reason);
  }
}

function updateSpeedCap() {
  let next = Infinity;
  if (speedEnabled() && boundVideo) {
    next = speedCapForRate(Number(boundVideo.playbackRate) || 1);
  }
  if (next !== speedCap) {
    speedCap = next;
    applyCeiling(false, 'speed');
  }
}

function onRateChange() {
  updateSpeedCap();
}

function onSeeking() {
  skipNextBeat = true;
  stallStartedAt = 0;
  prevFrames = null;
  prevDropped = null;
}

function onSeeked() {
  skipNextBeat = true;
  lastBeatAt = 0;
  lastBeatPos = null;
  stallStartedAt = 0;
  prevFrames = null;
  prevDropped = null;
}

function onWaiting() {
  const el = boundVideo;
  if (!el || el.paused || el.seeking) return;
  if (Number(el.playbackRate) === 0) return;
  if (!stallStartedAt) stallStartedAt = Date.now();
}

function onPlaying() {
  const el = boundVideo;
  const firstPlay = !hasPlayedVideo;
  hasPlayedVideo = true;
  if (!stallStartedAt) return;
  const ms = Date.now() - stallStartedAt;
  stallStartedAt = 0;
  // Initial buffering when a video starts is not the decoder struggling;
  // changing the ceiling before a single frame played would be wrong.
  if (firstPlay) return;
  if (ms >= STALL_STRIKE_MS && el && !el.paused && !el.seeking) {
    addStrike(ms >= SEVERE_STALL_MS ? 2 : 1, 'stall', { ms: Math.round(ms) });
  }
}

const VIDEO_EVENTS = [
  ['ratechange', onRateChange],
  ['waiting', onWaiting],
  ['playing', onPlaying],
  ['seeking', onSeeking],
  ['seeked', onSeeked],
];

function bindVideo(el) {
  if (boundVideo === el) return;
  if (boundVideo) {
    for (const [name, fn] of VIDEO_EVENTS) {
      try { boundVideo.removeEventListener(name, fn); } catch (_) { }
    }
  }
  boundVideo = el || null;
  prevFrames = null;
  prevDropped = null;
  lastBeatPos = null;
  lastBeatAt = 0;
  stallStartedAt = 0;
  hasPlayedVideo = false;
  lastBeatPaused = false;
  skipNextBeat = true;
  if (!boundVideo) return;
  for (const [name, fn] of VIDEO_EVENTS) {
    try { boundVideo.addEventListener(name, fn); } catch (_) { }
  }
  updateSpeedCap();
}

function ensureVideoBound() {
  let picked = null;
  try {
    picked = pickVideo();
  } catch (_) { }
  if (picked !== boundVideo) bindVideo(picked);
}

function beat() {
  ensureVideoBound();
  const el = boundVideo;
  const now = Date.now();
  const elapsedMs = lastBeatAt ? now - lastBeatAt : 0;
  let strikeThisBeat = false;

  if (el) {
    const paused = !!el.paused;
    const rate = Number(el.playbackRate) || 1;

    if (!paused && !el.seeking && !skipNextBeat && !lastBeatPaused && elapsedMs > 1000 && lastBeatPos !== null) {
      const moved = (Number(el.currentTime) || 0) - lastBeatPos;
      const expected = (elapsedMs / 1000) * rate;
      if (expected > 1 && moved >= 0 && moved < expected * STUTTER_RATIO) {
        addStrike(1, 'stutter', { ratio: Math.round((moved / expected) * 100) / 100 });
        strikeThisBeat = true;
      }
    }

    try {
      if (typeof el.getVideoPlaybackQuality === 'function') {
        const q = el.getVideoPlaybackQuality();
        if (q && typeof q.totalVideoFrames === 'number' && typeof q.droppedVideoFrames === 'number') {
          if (prevFrames !== null && !paused) {
            const total = q.totalVideoFrames - prevFrames;
            const dropped = q.droppedVideoFrames - prevDropped;
            if (total >= MIN_FRAMES_FOR_DROP) {
              const ratio = dropped / total;
              if (ratio >= DROP_RATIO_STRIKE) {
                addStrike(ratio >= DROP_RATIO_SEVERE ? 2 : 1, 'drops', {
                  ratio: Math.round(ratio * 1000) / 1000,
                  total,
                  dropped,
                });
                strikeThisBeat = true;
              }
            }
          }
          prevFrames = q.totalVideoFrames;
          prevDropped = q.droppedVideoFrames;
        }
      }
    } catch (_) { }

    updateSpeedCap();

    if (!paused && !el.seeking && !strikeThisBeat && stallStartedAt === 0) {
      cleanAccumMs += elapsedMs;
    }
    if (adaptiveEnabled() && !strikeThisBeat && cleanAccumMs >= cleanTargetMs) {
      stepUp(now);
    }

    lastBeatPos = Number(el.currentTime) || 0;
    lastBeatAt = now;
    lastBeatPaused = paused;
    skipNextBeat = false;
    if (!lastApplied) applyCeiling(true, 'ready');
  } else {
    lastBeatPos = null;
    lastBeatAt = 0;
    lastBeatPaused = false;
  }
}

function onPlayerStateChange() {
  try {
    const state = player?.getPlayerStateObject?.();
    const videoData = player?.getVideoData?.();
    const videoId = videoData?.video_id;
    if (videoId && videoId !== lastVideoId) {
      lastVideoId = videoId;
      strikes = [];
      cleanAccumMs = 0;
      stallStartedAt = 0;
      prevFrames = null;
      prevDropped = null;
      refreshLadder();
      updateSpeedCap();
      applyCeiling(true, 'video');
      return;
    }
    if (state?.isPlaying) {
      refreshLadder();
      applyCeiling(false, 'play');
    }
  } catch (_) { }
}

function pollForPlayer() {
  clearTimeout(attachTimeout);
  const playerElement = document.querySelector(PLAYER_SELECTOR);
  if (!playerElement) {
    attachTimeout = setTimeout(pollForPlayer, 100);
    return;
  }
  player = playerElement;
  player.addEventListener('onStateChange', onPlayerStateChange);
  onPlayerStateChange();
}

configChangeEmitter.addEventListener('configChange', (ev) => {
  const key = ev?.detail?.key;
  if (key === 'preferredVideoQuality') {
    adaptiveCap = Infinity;
    strikes = [];
    cleanAccumMs = 0;
    cleanTargetMs = CLEAN_MS_TO_STEP_UP;
    applyCeiling(true, 'preference');
  } else if (key === 'enableAdaptiveQuality') {
    if (!adaptiveEnabled()) {
      adaptiveCap = Infinity;
      strikes = [];
    }
    cleanAccumMs = 0;
    applyCeiling(true, 'adaptive');
  } else if (key === 'reduceQualityOnSpeed') {
    updateSpeedCap();
    applyCeiling(true, 'speed');
  }
});

pollForPlayer();
window.addEventListener('hashchange', ensureVideoBound, false);
setInterval(beat, BEAT_MS);
window.__ttQualityState = getQualityState;
