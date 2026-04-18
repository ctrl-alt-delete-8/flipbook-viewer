/**
 * Global user preferences, persisted in localStorage.
 * These apply across all notebooks — notebook-specific options (watermark,
 * background color, paper type) stay on the notebook record.
 */

const KEY = 'flipbook.settings';

const DEFAULTS = {
  realisticFlip: true,          // true: corner drag + curl; false: simple swipe
  flipSpeed: 'fast',            // 'slow' | 'medium' | 'fast'
  flipOrigin: 'middle',         // 'middle' | 'bottom' — where auto-flips pivot from
};

export function getSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setSettings(patch) {
  const current = getSettings();
  const next = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

/** Duration multiplier for flip animations. Larger = slower. */
export function flipSpeedMultiplier(speed = getSettings().flipSpeed) {
  return {
    slow: 2.5,     // new slowest option
    medium: 1.6,   // what was "slow" before
    fast: 1.0,     // what was "medium" before
  }[speed] ?? 1.6;
}

/** dragYNorm for programmatic flips based on flipOrigin. */
export function flipOriginY(origin = getSettings().flipOrigin) {
  // 0 = top of page, 0.5 = middle, 1 = bottom
  return origin === 'bottom' ? 1.0 : 0.5;
}
