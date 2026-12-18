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
 *   'any'             -> unchanged
 *   'auto'            -> drops codecs the device cannot decode; below/equal
 *                        1080p keeps AVC1 (hardware decode) when the video
 *                        offers it; above 1080p keeps VP9 (H.264 does not
 *                        exist there)
 *   'vp9'/'avc1'/'av01' -> explicit family, falling back to the original list
 *                        when nothing matches
 * Returns the original array when the result would be empty, so a policy can
 * never leave the player with no video format at all.
 */
export function filterAdaptiveFormats(formats, options) {
  if (!Array.isArray(formats)) return formats;
  const policy = options && options.policy;
  if (!policy || policy === 'any') return formats;
  const support = (options && options.support) || {};

  const audio = [];
  const video = [];
  const other = [];
  for (const format of formats) {
    if (!format || typeof format.mimeType !== 'string') continue;
    if (isAudioFormat(format)) audio.push(format);
    else if (isVideoFormat(format)) video.push(format);
    else other.push(format);
  }
  if (!video.length) return formats;

  if (policy !== 'auto') {
    const wanted = policy === 'vp9' ? 'vp9' : policy === 'avc1' ? 'avc1' : policy === 'av01' ? 'av01' : null;
    if (!wanted) return formats;
    const matched = video.filter((f) => codecFamily(f.mimeType) === wanted);
    if (!matched.length) return formats;
    return audio.concat(matched, other);
  }

  const supported = (family) => {
    if (family === 'avc1') return support.avc1 !== false;
    if (family === 'vp9') return support.vp9 !== false;
    if (family === 'av01') return support.av01 !== false;
    return true;
  };

  const decodable = video.filter((f) => supported(codecFamily(f.mimeType)));
  if (!decodable.length) return formats;

  const lowHasAvc1 = decodable.some((f) => formatHeight(f) > 0 && formatHeight(f) <= 1080 && codecFamily(f.mimeType) === 'avc1');
  const highHasVp9 = decodable.some((f) => formatHeight(f) > 1080 && codecFamily(f.mimeType) === 'vp9');

  const kept = [];
  for (const format of decodable) {
    const family = codecFamily(format.mimeType);
    const height = formatHeight(format);
    if (height > 1080) {
      if (highHasVp9 && family !== 'vp9') continue;
      kept.push(format);
    } else if (height > 0) {
      if (lowHasAvc1 && family !== 'avc1') continue;
      kept.push(format);
    } else {
      kept.push(format);
    }
  }
  if (!kept.length) return formats;
  return audio.concat(kept, other);
}
