// Pure codec-policy helpers (codecPolicy.js wires config and the capability
// probe). Kept DOM-free so they can be unit-tested in Node.

export function codecFamily(mimeType) {
  const m = String(mimeType || '');
  if (/avc1/i.test(m)) return 'avc1';
  if (/vp0?9/i.test(m)) return 'vp9';
  if (/av0?1/i.test(m)) return 'av01';
  return 'other';
}

const QUALITY_CODES = {
  tiny: 144,
  small: 240,
  medium: 360,
  large: 480,
  hd720: 720,
  hd1080: 1080,
  hd1440: 1440,
  hd2160: 2160,
  highres: 4320
};

export function formatHeight(format) {
  if (!format) return 0;
  const direct = Number(format.height);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const label = /^(\d{3,4})p$/i.exec(String(format.qualityLabel || '').trim());
  if (label) return parseInt(label[1], 10);
  return QUALITY_CODES[String(format.quality || '').toLowerCase()] || 0;
}

export function isAudioFormat(format) {
  return !!format && typeof format.mimeType === 'string' && format.mimeType.indexOf('audio/') === 0;
}

export function isVideoFormat(format) {
  return !!format && typeof format.mimeType === 'string' && format.mimeType.indexOf('video/') === 0;
}

/**
 * Rewrites a player response's adaptiveFormats list according to the codec
 * policy:
 *   'any'               -> unchanged
 *   'auto'              -> drops only codecs the device cannot decode (AV1 on
 *                          Chromium 63); keeps every supported format so the
 *                          player's own quality menu still lists every
 *                          resolution
 *   'vp9'/'avc1'/'av01' -> explicit family, falling back to the original list
 *                          when nothing matches
 * Returns the original array when the result would be empty, so a policy can
 * never leave the player with no video format at all.
 */
export function filterAdaptiveFormats(formats, options) {
  if (!Array.isArray(formats)) return formats;
  const policy = options && options.policy;
  if (!policy || policy === 'any') return formats;
  const support = (options && options.support) || {};

  const video = formats.filter((f) => f && isVideoFormat(f));
  if (!video.length) return formats;
  // Keep every non-video entry (audio above all) untouched and in its
  // original position/order: YouTube's native audio tracks / Voice Boost
  // depend on streamingData.adaptiveFormats audio entries being intact.
  const kept = new Set();

  if (policy !== 'auto') {
    const wanted = policy === 'vp9' ? 'vp9' : policy === 'avc1' ? 'avc1' : policy === 'av01' ? 'av01' : null;
    if (!wanted) return formats;
    const matched = video.filter((f) => codecFamily(f.mimeType) === wanted);
    if (!matched.length) return formats;
    for (const f of matched) kept.add(f);
    return formats.filter((f) => !isVideoFormat(f) || kept.has(f));
  }

  const supported = (family) => {
    if (family === 'avc1') return support.avc1 !== false;
    if (family === 'vp9') return support.vp9 !== false;
    if (family === 'av01') return support.av01 !== false;
    return true;
  };

  const decodable = video.filter((f) => supported(codecFamily(f.mimeType)));
  if (!decodable.length) return formats;
  for (const f of decodable) kept.add(f);
  return formats.filter((f) => !isVideoFormat(f) || kept.has(f));
}
