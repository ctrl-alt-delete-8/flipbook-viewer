/**
 * Adapters that bridge server snake_case records and the client's
 * camelCase component APIs. One adapter, one mapping — used by both
 * the interactive viewer and the offscreen video capture so fallbacks
 * and naming stay in lockstep.
 */

import {
  DEFAULT_COVER_BG_COLOR, DEFAULT_PAPER_TYPE, DEFAULT_COVER_PAPER_TYPE,
} from './defaults.js';

/**
 * Build the PageFlip constructor options object from a notebook record.
 * Pass `extra` to layer on call-site specific fields (startIndex,
 * interactive flag, preserveDrawingBuffer, event callbacks, etc.).
 */
export function notebookToFlipOpts(notebook, extra = {}) {
  return {
    pages: notebook.pages,
    notebookId: notebook.id,
    pageRatio: notebook.page_ratio,
    innerColor: notebook.inner_color,
    coverBgColor: notebook.cover_bg_color || DEFAULT_COVER_BG_COLOR,
    paperType: notebook.paper_type || DEFAULT_PAPER_TYPE,
    coverPaperType: notebook.cover_paper_type || DEFAULT_COVER_PAPER_TYPE,
    blankInsideCovers: !!notebook.blank_inside_covers,
    rtl: !!notebook.rtl,
    ...extra,
  };
}
