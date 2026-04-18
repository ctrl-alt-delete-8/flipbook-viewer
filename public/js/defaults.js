/**
 * Client-side default values — single source of truth for color fallbacks
 * and paper-type defaults. Mirrors server-side /src/defaults.js (same values).
 * Use these instead of hardcoded literals at API-consumption sites so a
 * tweak only needs to happen here.
 */

export const DEFAULT_INNER_COLOR     = '#f8f6f1'; // inner padding / paper tint
export const DEFAULT_COVER_BG_COLOR  = '#c9a87a'; // warm tan cover backdrop — pops against cream bg
export const DEFAULT_TITLE_COLOR     = '#333333'; // cover title text
export const DEFAULT_VIDEO_BG_COLOR  = '#2d3a5c'; // viewer + video frame bg

export const DEFAULT_PAPER_TYPE       = 'light';  // inner pages default
export const DEFAULT_COVER_PAPER_TYPE = 'medium'; // cover default (firmer)
