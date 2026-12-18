import { configRead } from '../config.js';
import { appendFileOnlyLog } from '../utils/log.js';

/**
 * feedFilters.js — extra feed filters: hide long videos, live, upcoming and
 * vertical/Shorts-style tiles. Everything is off by default and the common
 * case costs four config reads plus one early return.
 */

function rendererOf(item) {
  return item?.tileRenderer || item?.videoRenderer || item?.playlistVideoRenderer
    || item?.playlistPanelVideoRenderer || item?.gridVideoRenderer || item?.compactVideoRenderer
    || item?.richItemRenderer?.content?.videoRenderer || item?.richItemRenderer?.content?.playlistVideoRenderer
    || item?.richItemRenderer?.content?.compactVideoRenderer || item?.richItemRenderer?.content?.gridVideoRenderer
    || item?.richItemRenderer?.content?.videoWithContextRenderer || item?.richItemRenderer?.content?.lockupViewModel
    || item?.lockupViewModel || null;
}

function overlaysOf(item, renderer) {
  const out = [];
  const push = (arr) => { if (Array.isArray(arr)) out.push(...arr); };
  push(renderer?.thumbnailOverlays);
  push(renderer?.header?.tileHeaderRenderer?.thumbnailOverlays);
  push(item?.tileRenderer?.thumbnailOverlays);
  push(item?.tileRenderer?.header?.tileHeaderRenderer?.thumbnailOverlays);
  push(item?.videoRenderer?.thumbnailOverlays);
  return out;
}

export function parseLengthText(text) {
  const raw = String(text || '').trim();
  if (!/^\d+(?::\d+){1,2}$/.test(raw)) return null;
  const parts = raw.split(':').map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function getTileDurationSeconds(item) {
  const renderer = rendererOf(item);
  for (const overlay of overlaysOf(item, renderer)) {
    const tsr = overlay?.thumbnailOverlayTimeStatusRenderer;
    if (!tsr) continue;
    const text = tsr.text?.simpleText || (Array.isArray(tsr.text?.runs) ? tsr.text.runs.map(r => r?.text || '').join('') : '');
    const sec = parseLengthText(text);
    if (sec !== null) return sec;
  }
  const lengthText = renderer?.lengthText;
  const text = lengthText?.simpleText || (Array.isArray(lengthText?.runs) ? lengthText.runs.map(r => r?.text || '').join('') : '');
  return parseLengthText(text);
}

const LIVE_WORDS = new Set(['live', 'ao vivo', 'en directo', 'en vivo']);

export function isLiveTile(item) {
  const renderer = rendererOf(item);
  for (const overlay of overlaysOf(item, renderer)) {
    const tsr = overlay?.thumbnailOverlayTimeStatusRenderer;
    if (!tsr) continue;
    const style = String(tsr.style || '').toUpperCase();
    if (style.includes('LIVE') && !style.includes('UPCOMING')) return true;
    const text = String(tsr.text?.simpleText || '').trim().toLowerCase();
    if (LIVE_WORDS.has(text)) return true;
  }
  return false;
}

const UPCOMING_WORDS = new Set(['em breve', 'upcoming', 'estreia', 'estréia', 'agendado', 'scheduled', 'premiere', 'próximo']);

export function isUpcomingTile(item) {
  const renderer = rendererOf(item);
  if (renderer && (renderer.upcomingEventData || renderer.upcomingEventRenderer)) return true;
  if (item?.upcomingEventData || item?.upcomingEventRenderer) return true;
  for (const overlay of overlaysOf(item, renderer)) {
    const tsr = overlay?.thumbnailOverlayTimeStatusRenderer;
    if (!tsr) continue;
    const style = String(tsr.style || '').toUpperCase();
    if (style.includes('UPCOMING')) return true;
    const text = String(tsr.text?.simpleText || '').trim().toLowerCase();
    if (UPCOMING_WORDS.has(text)) return true;
  }
  return false;
}

function thumbnailCandidates(item, renderer) {
  return [
    ...(renderer?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || []),
    ...(renderer?.thumbnail?.thumbnails || []),
    ...(item?.tileRenderer?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || []),
    ...(item?.tileRenderer?.thumbnail?.thumbnails || []),
  ];
}

export function isVerticalTile(item) {
  const renderer = rendererOf(item);
  if (!renderer) return false;
  if (item?.reelItemRenderer || item?.richItemRenderer?.content?.reelItemRenderer) return true;
  if (renderer.onSelectCommand?.reelWatchEndpoint) return true;
  if (renderer.contentType === 'LOCKUP_CONTENT_TYPE_SHORT') return true;
  if (renderer.tvhtml5ShelfRendererType === 'TVHTML5_TILE_RENDERER_TYPE_SHORTS') return true;
  for (const overlay of overlaysOf(item, renderer)) {
    const tsr = overlay?.thumbnailOverlayTimeStatusRenderer;
    if (!tsr) continue;
    const style = String(tsr.style || '').toUpperCase();
    if (style === 'SHORTS' || style === 'SHORTS_TIME_STATUS_STYLE') return true;
  }
  for (const thumb of thumbnailCandidates(item, renderer)) {
    if (thumb && Number(thumb.width) > 0 && Number(thumb.height) > 0 && Number(thumb.width) < Number(thumb.height)) return true;
  }
  return false;
}

export function filterFeedItems(items, pageName = null) {
  if (!Array.isArray(items) || !items.length) return items;
  const longerThanMin = Number(configRead('hideVideosLongerThanMin')) || 0;
  const hideLive = configRead('hideLiveVideos') === true;
  const hideUpcoming = configRead('hideUpcomingVideos') === true;
  const hideVertical = configRead('hideVerticalVideos') === true;
  if (!longerThanMin && !hideLive && !hideUpcoming && !hideVertical) return items;

  const maxSeconds = longerThanMin > 0 ? longerThanMin * 60 : 0;
  let removed = 0;
  const kept = items.filter((item) => {
    if (!item || typeof item !== 'object') return true;
    if (item.adSlotRenderer) return true;
    if (hideLive && isLiveTile(item)) { removed++; return false; }
    if (hideUpcoming && isUpcomingTile(item)) { removed++; return false; }
    if (hideVertical && isVerticalTile(item)) { removed++; return false; }
    if (maxSeconds > 0) {
      const seconds = getTileDurationSeconds(item);
      if (seconds !== null && seconds > maxSeconds) { removed++; return false; }
    }
    return true;
  });
  if (removed) {
    appendFileOnlyLog('feedFilters.removed', {
      page: pageName,
      removed,
      longerThanMin: longerThanMin || null,
      live: hideLive || null,
      upcoming: hideUpcoming || null,
      vertical: hideVertical || null,
    });
  }
  return kept;
}
