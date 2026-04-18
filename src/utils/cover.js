import { createCanvas } from 'canvas';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { DEFAULT_COVER_BG_COLOR, DEFAULT_TITLE_COLOR } from '../defaults.js';

const DATA_DIR = join(process.cwd(), 'data');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Render a cover image to a PNG buffer. Single source of truth for all cover rendering
 * (gallery thumbnails, viewer textures, PDF export).
 *
 * @param {object} notebook - notebook record from DB
 * @param {'front'|'back'} side
 * @param {number} width - output width in pixels
 * @returns {Promise<Buffer>} PNG buffer
 */
export async function renderCover(notebook, side, width = 800) {
  // Parse page ratio
  const RATIOS = { A4_portrait: 210/297, A4_landscape: 297/210, A5: 148/210, B5: 176/250, square: 1, letter_portrait: 8.5/11, letter_landscape: 11/8.5 };
  let ratio = RATIOS[notebook.page_ratio];
  if (!ratio && notebook.page_ratio?.startsWith('custom_')) {
    const [, w, h] = notebook.page_ratio.split('_');
    ratio = parseFloat(w) / parseFloat(h);
  }
  ratio = ratio || RATIOS.A4_portrait;

  const cw = width;
  const ch = Math.round(cw / ratio);
  const canvas = createCanvas(cw, ch);
  const ctx = canvas.getContext('2d');

  const coverColor = notebook.cover_bg_color || DEFAULT_COVER_BG_COLOR;
  const coverFit = notebook.cover_fit || 'crop';

  // Step 1: background
  ctx.fillStyle = coverColor;
  ctx.fillRect(0, 0, cw, ch);

  // Step 2: cover image (if uploaded)
  const coverPath = side === 'front' ? notebook.cover_front : notebook.cover_back;
  if (coverPath) {
    try {
      const imgBuf = readFileSync(join(DATA_DIR, coverPath));
      const meta = await sharp(imgBuf).metadata();
      const imgAspect = meta.width / meta.height;
      const canvasAspect = cw / ch;

      // Resize to fit canvas
      let resized;
      if (coverFit === 'crop') {
        // Center-crop
        let sw, sh, sx, sy;
        if (imgAspect > canvasAspect) {
          sh = meta.height; sw = Math.round(sh * canvasAspect);
          sx = Math.round((meta.width - sw) / 2); sy = 0;
        } else {
          sw = meta.width; sh = Math.round(sw / canvasAspect);
          sx = 0; sy = Math.round((meta.height - sh) / 2);
        }
        resized = await sharp(imgBuf).extract({ left: sx, top: sy, width: sw, height: sh }).resize(cw, ch).png().toBuffer();
      } else {
        // Contain-fit (padding already drawn as background)
        let dw, dh;
        if (imgAspect > canvasAspect) { dw = cw; dh = Math.round(cw / imgAspect); }
        else { dh = ch; dw = Math.round(ch * imgAspect); }
        resized = await sharp(imgBuf).resize(dw, dh, { fit: 'inside' }).png().toBuffer();
      }

      const { createCanvas: cc, loadImage } = await import('canvas');
      const img = await loadImage(resized);
      if (coverFit === 'crop') {
        ctx.drawImage(img, 0, 0, cw, ch);
      } else {
        const dw = img.width, dh = img.height;
        ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      }
    } catch (e) {
      // Ignore missing cover image
    }
  }

  // Step 3: title (front cover only, if enabled)
  if (side === 'front' && notebook.show_title_on_cover && notebook.name) {
    const titleColor = notebook.title_color || DEFAULT_TITLE_COLOR;
    const titleBackdrop = notebook.title_backdrop || 'rgba(0,0,0,0)';
    const maxWidth = cw * 0.7;   // wrap boundary
    const fontScale = clamp(notebook.title_font_scale || 1, 0.5, 2.5);
    const minFontSize = Math.round(cw * 0.025);
    const defaultFontSize = Math.round(cw * 0.05 * fontScale); // 5% of width × user scale
    const fontFamily = 'sans-serif';

    // Start at default size, only shrink if a single word is wider than maxWidth
    let fontSize = defaultFontSize;
    ctx.font = `bold ${fontSize}px ${fontFamily}`;
    const longestWord = notebook.name.split(/\s+/).reduce((a, w) => {
      const ww = ctx.measureText(w).width;
      return ww > a ? ww : a;
    }, 0);
    while (fontSize > minFontSize && longestWord > maxWidth) {
      fontSize--;
      ctx.font = `bold ${fontSize}px ${fontFamily}`;
    }
    fontSize = Math.max(minFontSize, fontSize);
    ctx.font = `bold ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Word wrap
    const words = notebook.name.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
      else { line = test; }
    }
    if (line) lines.push(line);

    const lineHeight = fontSize * 1.35;
    const blockHeight = (lines.length - 1) * lineHeight;
    const centerY = ch * 0.25;
    const startY = centerY - blockHeight / 2;

    // Backdrop
    if (titleBackdrop && titleBackdrop !== 'rgba(0,0,0,0)') {
      const pad = fontSize * 0.6;
      const maxLineWidth = Math.max(...lines.map(l => ctx.measureText(l).width));
      ctx.fillStyle = titleBackdrop;
      const bdX = (cw - maxLineWidth) / 2 - pad;
      const bdY = startY - fontSize / 2 - pad;
      ctx.beginPath();
      ctx.roundRect(bdX, bdY, maxLineWidth + pad * 2, blockHeight + fontSize + pad * 2, pad * 0.5);
      ctx.fill();
    }

    // Title text
    ctx.fillStyle = titleColor;
    lines.forEach((l, i) => ctx.fillText(l, cw / 2, startY + i * lineHeight));
  }

  return canvas.toBuffer('image/png');
}
