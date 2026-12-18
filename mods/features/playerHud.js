// playerHud.js — optional on-screen readout for tuning playback on the TV
// (Settings > Playback > Playback Performance > Playback HUD).
//
// Shows what the TV is actually decoding (video.videoHeight), the current
// playback rate, seconds buffered ahead, the dropped-frame share since the
// video started, and the ceiling applied by preferredVideoQuality.js. The
// element is created only while the setting is on and updates once a second
// (no rAF loop, no polling of the player when disabled).

import { configRead, configChangeEmitter } from '../config.js';
import { pickVideo } from '../utils/pickVideo.js';
import { bufferedAhead } from './playbackUnwedge.js';
import { getQualityState } from './preferredVideoQuality.js';

const HUD_ID = 'tt-playback-hud';
let timer = null;

function formatRate(rate) {
  const r = Math.round((Number(rate) || 1) * 100) / 100;
  return `${r}x`;
}

function droppedShare(video) {
  try {
    if (typeof video.getVideoPlaybackQuality !== 'function') return null;
    const q = video.getVideoPlaybackQuality();
    if (!q || !(q.totalVideoFrames > 0)) return null;
    return Math.round((q.droppedVideoFrames / q.totalVideoFrames) * 1000) / 10;
  } catch (_) {
    return null;
  }
}

function ensureElement() {
  let el = document.getElementById(HUD_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = HUD_ID;
    el.style.cssText = [
      'position:absolute',
      'right:2%',
      'bottom:14%',
      'z-index:9998',
      'background:rgba(0,0,0,.65)',
      'color:#fff',
      'font:500 1.4rem/1.4 monospace',
      'padding:.35rem .8rem',
      'border-radius:.6rem',
      'pointer-events:none',
      'white-space:nowrap',
    ].join(';');
    document.body.appendChild(el);
  }
  return el;
}

function removeElement() {
  const el = document.getElementById(HUD_ID);
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function update() {
  if (configRead('enablePlaybackHud') !== true) {
    removeElement();
    return;
  }
  let video = null;
  try { video = pickVideo(); } catch (_) { }
  if (!video || !(video.duration > 0)) {
    removeElement();
    return;
  }
  const el = ensureElement();
  const parts = [];
  const height = Number(video.videoHeight) || 0;
  parts.push(height > 0 ? `${height}p` : '—');
  parts.push(formatRate(video.playbackRate));
  try {
    const buf = bufferedAhead(video);
    if (typeof buf === 'number' && buf >= 0) parts.push(`buf ${buf.toFixed(1)}s`);
  } catch (_) { }
  const drop = droppedShare(video);
  if (drop !== null) parts.push(`drop ${drop}%`);
  const state = getQualityState();
  parts.push(`cap ${state.ceilingLabel || '—'}`);
  if (state.strikes) parts.push(`s${state.strikes}`);
  el.textContent = parts.join(' · ');
  el.style.display = 'block';
}

function start() {
  stop();
  update();
  timer = setInterval(update, 1000);
}

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  removeElement();
}

configChangeEmitter.addEventListener('configChange', (ev) => {
  if (ev?.detail?.key !== 'enablePlaybackHud') return;
  if (configRead('enablePlaybackHud') === true) start();
  else stop();
});

if (configRead('enablePlaybackHud') === true) start();
