/**
 * BookLayout — Pure data model for notebook page layout.
 *
 * Computes a flat list of "views" (spreads) from notebook pages + settings.
 * Each view has a left slot and right slot. Each slot describes WHAT to render,
 * not HOW. The renderer consumes this without knowing about RTL, covers, or spreads.
 *
 * Slot types:
 *   { type: 'page',   pageIdx: number }              — a content page image
 *   { type: 'spread', pageIdx: number, half: 'left'|'right' } — half of a spread image
 *   { type: 'cover',  side: 'front'|'back' }         — a cover (rendered by server)
 *   { type: 'blank',  color: string }                 — solid color blank page
 *   null                                              — empty (no page on this side)
 */

export class BookLayout {
  /**
   * @param {object} opts
   * @param {Array} opts.pages - Page records from API (with .spread flag)
   * @param {boolean} opts.rtl - Right-to-left reading direction
   * @param {boolean} opts.blankInsideCovers - Add blank cover-colored pages inside covers
   * @param {string} opts.innerColor - Padding/blank color for content pages
   * @param {string} opts.coverBgColor - Cover background color
   */
  constructor({ pages = [], rtl = false, blankInsideCovers = false, innerColor = '#f8f6f1', coverBgColor = '#e8e4dc' }) {
    this.pages = pages;
    this.rtl = rtl;
    this.blankInsideCovers = blankInsideCovers;
    this.innerColor = innerColor;
    this.coverBgColor = coverBgColor;

    this.views = this._build();
  }

  get length() { return this.views.length; }

  /** Get a view by index */
  get(idx) { return this.views[idx]; }

  /** Find the view index containing a given page index */
  findViewForPage(pageIdx) {
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i];
      if (v.left?.pageIdx === pageIdx || v.right?.pageIdx === pageIdx) return i;
    }
    return 1; // default: first content spread
  }

  /** Get the real page indices visible in a view (for page indicator) */
  getPageIndices(viewIdx) {
    const v = this.views[viewIdx];
    if (!v) return { left: null, right: null, label: null };

    const leftIdx = (v.left?.type === 'page' || v.left?.type === 'spread') ? v.left.pageIdx : null;
    const rightIdx = (v.right?.type === 'page' || v.right?.type === 'spread') ? v.right.pageIdx : null;

    // Labels for special views
    if (v.left?.type === 'cover' && v.left.side === 'front') return { left: null, right: null, label: 'Front Cover' };
    if (v.left?.type === 'cover' && v.left.side === 'back') return { left: null, right: null, label: 'Back Cover' };
    if (v.right?.type === 'cover' && v.right.side === 'front') return { left: null, right: null, label: 'Front Cover' };
    if (v.right?.type === 'cover' && v.right.side === 'back') return { left: null, right: null, label: 'Back Cover' };

    return { left: leftIdx, right: rightIdx, label: null };
  }

  /**
   * Get turn info for flipping from current view.
   * @param {number} viewIdx - Current view index
   * @param {'left'|'right'} side - Physical side being turned
   * @returns {{ nextViewIdx, turnSlot, backSlot, revealSlot, revealSide } | null}
   */
  getTurnInfo(viewIdx, side) {
    const isForward = this.rtl ? side === 'left' : side === 'right';
    const nextIdx = viewIdx + (isForward ? 1 : -1);
    if (nextIdx < 0 || nextIdx >= this.views.length) return null;

    const cur = this.views[viewIdx];
    const next = this.views[nextIdx];

    // The page being turned (from current view, on the turning side)
    const turnSlot = side === 'right' ? cur.right : cur.left;

    // The back of the turning page (from next view, opposite side)
    const backSlot = side === 'right' ? next.left : next.right;

    // The page revealed behind the turning page (from next view, same side)
    const revealSlot = side === 'right' ? next.right : next.left;

    // Is the destination a cover? (only occupies one side)
    const nextIsCover = (next.left?.type === 'cover' && !next.right) ||
                        (next.right?.type === 'cover' && !next.left);

    return {
      nextViewIdx: nextIdx,
      turnSlot,
      backSlot,
      revealSlot: nextIsCover ? null : revealSlot,
      revealSide: side,
      isToCover: nextIsCover,
    };
  }

  // ─── Internal build ───

  _build() {
    const views = [];

    // 1. Front cover
    const frontCoverSide = this.rtl ? 'left' : 'right';
    views.push(this._coverView('front', frontCoverSide));

    // 2. Build virtual page list
    const slots = [];
    if (this.blankInsideCovers) {
      slots.push({ type: 'blank', color: this.coverBgColor });
    }
    for (let i = 0; i < this.pages.length; i++) {
      if (this.pages[i].spread) {
        slots.push({ type: 'spread', pageIdx: i, half: 'left' });
        slots.push({ type: 'spread', pageIdx: i, half: 'right', _pairWithPrev: true });
      } else {
        slots.push({ type: 'page', pageIdx: i });
      }
    }

    // 3. Pair slots into views
    let si = 0;
    while (si < slots.length) {
      const s = slots[si];

      // Spread pair (always together)
      if (s.type === 'spread' && si + 1 < slots.length && slots[si + 1]._pairWithPrev) {
        const left = s;
        const right = slots[si + 1];
        delete left._pairWithPrev;
        delete right._pairWithPrev;
        views.push({ left, right });
        si += 2;
        continue;
      }

      // Normal pair
      if (si + 1 < slots.length && !slots[si + 1]._pairWithPrev) {
        const a = s;
        const b = slots[si + 1];
        // RTL: first page on right, second on left
        views.push(this.rtl ? { left: b, right: a } : { left: a, right: b });
        si += 2;
      } else {
        // Single page
        if (this.rtl) {
          views.push({ left: { type: 'blank', color: this.innerColor }, right: s });
        } else {
          views.push({ left: s, right: { type: 'blank', color: this.innerColor } });
        }
        si++;
      }
    }

    // 4. Back cover blank (inside back cover)
    if (this.blankInsideCovers) {
      const backCoverSide = this.rtl ? 'right' : 'left';
      const blankSlot = { type: 'blank', color: this.coverBgColor };
      const last = views[views.length - 1];

      if (backCoverSide === 'left') {
        // LTR: back cover is on left, so inside blank goes on RIGHT
        if (last && last.left && !last.right) {
          last.right = blankSlot;
        } else if (last && last.right?.type === 'blank' && last.right.color === this.innerColor) {
          last.right = blankSlot; // upgrade padding blank to cover blank
        } else {
          views.push({ left: { type: 'blank', color: this.innerColor }, right: blankSlot });
        }
      } else {
        // RTL: back cover is on right, so inside blank goes on LEFT
        if (last && !last.left && last.right) {
          last.left = blankSlot;
        } else if (last && last.left?.type === 'blank' && last.left.color === this.innerColor) {
          last.left = blankSlot; // upgrade padding blank to cover blank
        } else {
          views.push({ left: blankSlot, right: { type: 'blank', color: this.innerColor } });
        }
      }
    }

    // 5. Back cover
    const backCoverSide = this.rtl ? 'right' : 'left';
    views.push(this._coverView('back', backCoverSide));

    return views;
  }

  _coverView(side, physicalSide) {
    const slot = { type: 'cover', side };
    return physicalSide === 'left'
      ? { left: slot, right: null }
      : { left: null, right: slot };
  }
}
