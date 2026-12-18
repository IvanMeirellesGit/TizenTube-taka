import { configRead } from '../config.js';
import { filterAdaptiveFormats } from '../utils/codecMath.js';

/**
 * codecPolicy.js — codec capability probe + config wiring for the codec
 * policy in utils/codecMath.js.
 *
 * Chromium 63 (Tizen 5.0) has no AV1 decoder; advertising it from the settings
 * menu and letting the player pick it produces a black/stalling video. The
 * probe reads MediaSource.isTypeSupported once and the menu hides what the TV
 * cannot decode. The 'auto' policy prefers AVC1 (hardware decode) at 1080p
 * and below and VP9 above 1080p, where H.264 does not exist on YouTube.
 */

const PROBES = {
  avc1: ['video/mp4; codecs="avc1.640028"', 'video/mp4; codecs="avc1.42E01E"'],
  vp9: ['video/webm; codecs="vp09.00.51.08"', 'video/webm; codecs="vp9"'],
  av01: ['video/mp4; codecs="av01.0.08M.08"', 'video/webm; codecs="av01.0.08M.08"']
};

let cached = null;

function canPlay(types) {
  try {
    if (typeof MediaSource === 'undefined' || typeof MediaSource.isTypeSupported !== 'function') return false;
    for (const type of types) {
      if (MediaSource.isTypeSupported(type)) return true;
    }
  } catch (_) { }
  return false;
}

export function getCodecSupport(force) {
  if (!cached || force) {
    cached = {
      avc1: canPlay(PROBES.avc1),
      vp9: canPlay(PROBES.vp9),
      av01: canPlay(PROBES.av01)
    };
  }
  return cached;
}

export function filterAdaptiveFormatsForConfig(adaptiveFormats) {
  const policy = configRead('preferredVideoCodec') || 'any';
  if (policy === 'any') return adaptiveFormats;
  const support = policy === 'auto' ? getCodecSupport() : null;
  return filterAdaptiveFormats(adaptiveFormats, { policy, support });
}
