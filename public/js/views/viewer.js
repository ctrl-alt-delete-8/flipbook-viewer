import api from '../api.js';
import { PageFlip } from '../components/page-flip.js';
import { getSettings, flipSpeedMultiplier, flipOriginY } from '../settings.js';
import { DEFAULT_VIDEO_BG_COLOR } from '../defaults.js';
import { notebookToFlipOpts } from '../adapters.js';
import { bindModal } from '../modal.js';

/** Book takes this fraction of viewport width (or more) → nav buttons go to bottom */
const NAV_BOTTOM_THRESHOLD = 0.80;
/** Delay after orientationchange before recomputing layout (iOS settle time). */
const ORIENTATION_SETTLE_MS = 350;
/** Luminance cutoff between "dark" and "light" viewer backgrounds. */
const LIGHT_BG_LUMINANCE = 0.5;

let activeFlip = null;

export async function openViewer(notebookId, startPage = 0) {
  closeViewer();

  const notebook = await api.get(`/api/notebooks/${notebookId}`);
  if (!notebook.pages.length) {
    window.location.hash = `#/notebook/${notebookId}`;
    return;
  }

  const viewer = document.createElement('div');
  viewer.className = 'viewer';
  viewer.id = 'viewer';

  // Apply notebook's background color and auto-detect light/dark for contrast
  const bgColor = notebook.video_bg_color || DEFAULT_VIDEO_BG_COLOR;
  viewer.style.background = bgColor;
  const lum = perceivedLuminance(bgColor);
  if (lum > LIGHT_BG_LUMINANCE) viewer.classList.add('viewer-light');

  viewer.innerHTML = `
    <div class="viewer-header">
      <button class="viewer-close" id="viewer-close" aria-label="Close viewer">&times;</button>
      <span class="title">${esc(notebook.name)}</span>
      <span class="page-indicator" id="page-indicator"></span>
    </div>
    <div class="viewer-stage" id="viewer-stage"></div>
    <button class="viewer-nav prev" id="nav-prev" aria-label="Previous page">‹</button>
    <button class="viewer-nav next" id="nav-next" aria-label="Next page">›</button>
  `;

  document.body.appendChild(viewer);

  const stage = viewer.querySelector('#viewer-stage');
  const indicator = viewer.querySelector('#page-indicator');
  const prevBtn = viewer.querySelector('#nav-prev');
  const nextBtn = viewer.querySelector('#nav-next');

  const totalPageCount = notebook.pages.length;

  activeFlip = new PageFlip(stage, notebookToFlipOpts(notebook, {
    startIndex: startPage,
    simulateFlip: getSettings().realisticFlip,
    flipSpeedMultiplier: flipSpeedMultiplier(),
    flipOriginY: flipOriginY(),
    onPageChange(leftIdx, rightIdx, viewIdx, totalViews, label) {
      if (leftIdx === -1) {
        closeViewer();
        window.location.hash = `#/notebook/${notebookId}`;
        return;
      }
      if (activeFlip) activeFlip._lastLeftIdx = leftIdx >= 0 ? leftIdx : 0;

      if (label) {
        indicator.textContent = label;
      } else if (leftIdx === null && rightIdx === null) {
        indicator.textContent = `– / ${totalPageCount}`;
      } else {
        const l = leftIdx != null ? leftIdx + 1 : null;
        const r = rightIdx != null ? rightIdx + 1 : null;
        if (l && r && l !== r) {
          indicator.textContent = `${l}–${r} / ${totalPageCount}`;
        } else {
          indicator.textContent = `${l || r || '–'} / ${totalPageCount}`;
        }
      }

      if (notebook.rtl) {
        prevBtn.disabled = viewIdx >= totalViews - 1; // left btn = forward in RTL
        nextBtn.disabled = viewIdx <= 0;              // right btn = backward in RTL
      } else {
        prevBtn.disabled = viewIdx <= 0;
        nextBtn.disabled = viewIdx >= totalViews - 1;
      }

      if (leftIdx != null && leftIdx >= 0) {
        history.replaceState(null, '', `#/notebook/${notebookId}/view/${leftIdx}`);
      }
    },
    onPageTap(pageIdx) {
      if (pageIdx != null && pageIdx >= 0) openImageViewer(notebook.pages[pageIdx]?.id, bgColor);
    },
  }));

  // Set initial page index for highlight-on-exit (before any page turn)
  activeFlip._lastLeftIdx = startPage;

  // In RTL, physical left = forward (next), physical right = backward (prev)
  if (notebook.rtl) {
    prevBtn.onclick = () => activeFlip.next();
    nextBtn.onclick = () => activeFlip.prev();
  } else {
    prevBtn.onclick = () => activeFlip.prev();
    nextBtn.onclick = () => activeFlip.next();
  }

  viewer.querySelector('#viewer-close').onclick = () => {
    const currentPage = activeFlip?._lastLeftIdx ?? 0;
    closeViewer();
    window.location.hash = `#/notebook/${notebookId}?page=${currentPage}`;
  };

  // Nav button layout: if the book fills (or nearly fills) the viewport
  // width, place buttons at the bottom (side placement would overlap the
  // book). Otherwise, keep default side placement.
  const updateNavLayout = () => {
    const bookFrac = activeFlip?.getBookWidthFrac?.();
    if (bookFrac == null) return;
    viewer.classList.toggle('nav-bottom', bookFrac > NAV_BOTTOM_THRESHOLD);
  };
  requestAnimationFrame(updateNavLayout);
  window.addEventListener('resize', updateNavLayout);
  window.addEventListener('orientationchange', () => setTimeout(updateNavLayout, ORIENTATION_SETTLE_MS));
}

/** Fullscreen image viewer — native pinch/zoom/pan on the image */
function openImageViewer(pageId, bgColor) {
  if (!pageId) return;

  const overlay = document.createElement('div');
  overlay.className = 'image-viewer-overlay';
  // Use the notebook's background with a subtle dark overlay so the
  // image stands out against any chosen bg color (light or dark).
  if (bgColor) {
    overlay.style.background = `linear-gradient(rgba(0,0,0,0.45), rgba(0,0,0,0.45)), ${bgColor}`;
  }
  overlay.innerHTML = `
    <button class="image-viewer-close" aria-label="Close image">&times;</button>
    <img src="/api/pages/${pageId}/image" alt="Page detail">
  `;

  document.body.appendChild(overlay);
  const close = bindModal(overlay);
  overlay.querySelector('.image-viewer-close').onclick = close;
}

export function closeViewer() {
  if (activeFlip) {
    activeFlip.destroy();
    activeFlip = null;
  }
  document.getElementById('viewer')?.remove();
}

function esc(str) {
  const el = document.createElement('span');
  el.textContent = str;
  return el.innerHTML;
}

function perceivedLuminance(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
