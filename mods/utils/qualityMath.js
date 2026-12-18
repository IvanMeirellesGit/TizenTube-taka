// Pure helpers for the adaptive quality ceiling (preferredVideoQuality.js).
// Kept free of DOM/player access so the rules can be unit-tested in Node.

export function parseQualityHeight(label) {
  if (typeof label === 'number') return label > 0 ? label : 0;
  const match = /^(\d{3,4})p$/i.exec(String(label || '').trim());
  return match ? parseInt(match[1], 10) : 0;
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

export function qualityCodeHeight(code) {
  return QUALITY_CODES[String(code || '').toLowerCase()] || 0;
}

/** Sorted descending by height: [{ height, quality, qualityLabel }]. */
export function buildLadder(available) {
  if (!Array.isArray(available)) return [];
  const seen = new Set();
  const out = [];
  for (const item of available) {
    if (!item || !item.quality) continue;
    const height = parseQualityHeight(item.qualityLabel) || qualityCodeHeight(item.quality);
    if (!height || seen.has(height)) continue;
    seen.add(height);
    out.push({
      height,
      quality: item.quality,
      qualityLabel: item.qualityLabel || `${height}p`
    });
  }
  out.sort((a, b) => b.height - a.height);
  return out;
}

/** Infinity means "auto" (let the ladder pick its own top). */
export function baseCapHeight(preference) {
  if (!preference || preference === 'auto' || preference === 'highres') return Infinity;
  const height = parseQualityHeight(preference);
  return height > 0 ? height : Infinity;
}

export function pickQualityForCap(ladder, capHeight) {
  if (!Array.isArray(ladder) || !ladder.length) return null;
  if (!Number.isFinite(capHeight)) return ladder[0];
  for (const item of ladder) {
    if (item.height <= capHeight) return item;
  }
  return ladder[ladder.length - 1];
}

export function effectiveCapHeight({ baseCap, adaptiveCap, speedCap }) {
  return Math.min(
    Number.isFinite(baseCap) ? baseCap : Infinity,
    Number.isFinite(adaptiveCap) ? adaptiveCap : Infinity,
    Number.isFinite(speedCap) ? speedCap : Infinity
  );
}

/**
 * Playback speed ceiling: >1x -> 1080p, >1.5x -> 720p, >2x -> 480p.
 * 1.0001x (the "fix stuttering" speed) stays below the first threshold.
 */
export function speedCapForRate(rate) {
  const r = Number(rate) || 1;
  if (!(r > 1.05)) return Infinity;
  if (r > 2) return 480;
  if (r > 1.5) return 720;
  return 1080;
}

export function nextLowerQuality(ladder, currentHeight) {
  if (!Array.isArray(ladder)) return null;
  for (const item of ladder) {
    if (item.height < currentHeight) return item;
  }
  return null;
}

export function nextHigherQuality(ladder, currentHeight, maxHeight) {
  if (!Array.isArray(ladder)) return null;
  let best = null;
  for (const item of ladder) {
    if (item.height > currentHeight && item.height <= maxHeight) {
      if (!best || item.height < best.height) best = item;
    }
  }
  return best;
}
