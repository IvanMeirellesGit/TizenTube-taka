/**
 * audioEnhance.js — volume boost + equalization presets via WebAudio.
 *
 * Graph (created lazily, only while at least one audio effect is on):
 *   <video> -> MediaElementSource -> highpass -> lowshelf (bass) ->
 *   peaking (voice) -> highshelf (treble) -> gain -> [compressor] -> output
 *
 * The video keeps decoding through the normal hardware path; only the audio
 * element output goes through the graph. With every audio setting off nothing
 * is created at all (zero risk, zero overhead) — settings are off by default.
 *
 * YouTube TV rebuilds the <video> element; pickVideo() is polled once a second
 * while effects are active and the graph is rebuilt for the new element (a
 * MediaElementSource can only be created once per element). Turning every
 * effect off flattens the existing graph (gain 1, 0 dB filters, no compressor)
 * so audio keeps playing instead of muting; a closed context would silence
 * the element permanently.
 */

import { configRead, configChangeEmitter } from '../config.js';
import { pickVideo } from '../utils/pickVideo.js';
import { computeAudioParams } from '../utils/audioMath.js';
import { appendFileOnlyLog } from '../utils/log.js';

let ctx = null;
let currentEl = null;
let nodes = null;
let pollTimer = null;
let resumeBound = false;
let failedEl = null;
let failedAt = 0;

export function readAudioParams() {
  return computeAudioParams({
    volumeBoost: configRead('audioVolumeBoost'),
    eqPreset: configRead('audioEqPreset'),
    bassBoostDb: configRead('audioBassBoostDb'),
    voiceClarityDb: configRead('audioVoiceClarityDb'),
  });
}

function ensureResume() {
  if (resumeBound) return;
  resumeBound = true;
  const resume = () => {
    try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch (_) { }
  };
  document.addEventListener('keydown', resume, true);
  window.addEventListener('keydown', resume, true);
  document.addEventListener('pointerdown', resume, true);
  document.addEventListener('playing', resume, true);
}

function teardown() {
  try { if (nodes && nodes.source) nodes.source.disconnect(); } catch (_) { }
  try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (_) { }
  ctx = null;
  currentEl = null;
  nodes = null;
}

function createGraph(el) {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) throw new Error('AudioContext unavailable');
  const context = new Ctor();
  const source = context.createMediaElementSource(el);
  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 20;
  highpass.Q.value = 0.7;
  const bass = context.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 105;
  const voice = context.createBiquadFilter();
  voice.type = 'peaking';
  voice.frequency.value = 2500;
  voice.Q.value = 1.1;
  const treble = context.createBiquadFilter();
  treble.type = 'highshelf';
  treble.frequency.value = 8000;
  const gain = context.createGain();
  gain.gain.value = 1;
  const comp = context.createDynamicsCompressor();

  source.connect(highpass);
  highpass.connect(bass);
  bass.connect(voice);
  voice.connect(treble);
  treble.connect(gain);
  gain.connect(context.destination);

  ctx = context;
  currentEl = el;
  nodes = { source, highpass, bass, voice, treble, gain, comp, compConnected: false };
  try {
    ctx.onstatechange = () => appendFileOnlyLog('audioEnhance.state', { state: ctx ? ctx.state : null });
  } catch (_) { }
  ensureResume();
  try { if (ctx.state === 'suspended') ctx.resume(); } catch (_) { }
  appendFileOnlyLog('audioEnhance.attached', { state: ctx.state, videoWidth: el.videoWidth || 0 });
}

function applyParams(params) {
  if (!nodes || !ctx) return;
  const { highpass, bass, voice, treble, gain, comp } = nodes;
  highpass.frequency.value = params.highpassHz > 0 ? params.highpassHz : 20;
  bass.gain.value = params.bassGainDb;
  voice.gain.value = params.voiceGainDb;
  treble.gain.value = params.trebleGainDb;
  gain.gain.value = params.gain;

  if (params.compressor) {
    comp.threshold.value = params.compressor.threshold;
    comp.knee.value = params.compressor.knee;
    comp.ratio.value = params.compressor.ratio;
    comp.attack.value = params.compressor.attack;
    comp.release.value = params.compressor.release;
    try { gain.disconnect(); } catch (_) { }
    gain.connect(comp);
    try { comp.connect(ctx.destination); } catch (_) { }
    nodes.compConnected = true;
  } else {
    try { gain.disconnect(); } catch (_) { }
    gain.connect(ctx.destination);
    if (nodes.compConnected) {
      try { comp.disconnect(); } catch (_) { }
      nodes.compConnected = false;
    }
  }
}

export function getAudioStatus() {
  const params = readAudioParams();
  if (!params.active) {
    return { active: false, state: null, failed: false };
  }
  return {
    active: true,
    state: ctx ? ctx.state : null,
    failed: !ctx && !!failedEl,
    hasContext: !!ctx,
  };
}

export function resumeAudioNow() {
  try {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  } catch (_) { }
  try {
    if (readAudioParams().active && !ctx) sync();
  } catch (_) { }
}

function pickAudioVideo() {
  try {
    const videos = Array.from(document.querySelectorAll('video'));
    const playing = videos.filter((v) => v && !v.paused && v.readyState > 0 && isFinite(v.duration) && v.duration > 0);
    if (playing.length > 1) {
      playing.sort((a, b) => ((b.videoWidth || 0) * (b.videoHeight || 0)) - ((a.videoWidth || 0) * (a.videoHeight || 0)));
      return playing[0];
    }
    if (playing.length === 1) return playing[0];
    const main = document.querySelector('video.html5-main-video');
    if (main && isFinite(main.duration) && main.duration > 2) return main;
  } catch (_) { }
  return pickVideo();
}

function attach() {
  const el = pickAudioVideo();
  if (!el) return;
  if (el === failedEl && Date.now() - failedAt < 5000) return;
  if (el !== currentEl) {
    teardown();
    try {
      createGraph(el);
    } catch (err) {
      failedEl = el;
      failedAt = Date.now();
      teardown();
      appendFileOnlyLog('audioEnhance.failed', { msg: String(err?.message || err) });
      console.warn('[audioEnhance] failed:', err);
      return;
    }
  }
  applyParams(readAudioParams());
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    try {
      const params = readAudioParams();
      if (!params.active) {
        if (nodes) applyParams(params);
        return;
      }
      try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch (_) { }
      attach();
    } catch (_) { }
  }, 1000);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function sync() {
  const params = readAudioParams();
  appendFileOnlyLog('audioEnhance.sync', {
    preset: configRead('audioEqPreset'),
    boost: configRead('audioVolumeBoost'),
    bassDb: configRead('audioBassBoostDb'),
    voiceDb: configRead('audioVoiceClarityDb'),
    active: params.active,
  });
  if (!params.active) {
    if (nodes) applyParams(params);
    stopPolling();
    return;
  }
  try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch (_) { }
  attach();
  startPolling();
}


function onConfigChange(ev) {
  const key = ev?.detail?.key;
  if (typeof key !== 'string' || key.indexOf('audio') !== 0) return;
  sync();
}

configChangeEmitter.addEventListener('configChange', onConfigChange);

if (typeof window !== 'undefined') {
  window.__ttAudioDebug = () => ({
    active: readAudioParams().active,
    hasContext: !!ctx,
    state: ctx ? ctx.state : null,
    attachedTo: currentEl ? currentEl.tagName : null,
    failed: !!failedEl,
    gain: nodes ? nodes.gain.gain.value : null,
    bassDb: nodes ? nodes.bass.gain.value : null,
    voiceDb: nodes ? nodes.voice.gain.value : null,
    trebleDb: nodes ? nodes.treble.gain.value : null,
  });
}

if (readAudioParams().active) sync();
