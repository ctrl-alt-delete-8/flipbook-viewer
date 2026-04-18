import db from '../db.js';
import {
  DEFAULT_INNER_COLOR, DEFAULT_COVER_BG_COLOR,
  DEFAULT_PAPER_TYPE, DEFAULT_COVER_PAPER_TYPE,
} from '../defaults.js';

const PRESET_RATIOS = ['A4_portrait', 'A4_landscape', 'A5', 'B5', 'square', 'letter_portrait', 'letter_landscape'];

function isValidRatio(r) {
  if (PRESET_RATIOS.includes(r)) return true;
  // custom_W_H format (e.g., custom_16_9)
  if (/^custom_[\d.]+_[\d.]+$/.test(r)) {
    const [, w, h] = r.split('_');
    return parseFloat(w) > 0 && parseFloat(h) > 0;
  }
  return false;
}
const VALID_MODES = ['single_page', 'spread'];

export default async function notebookRoutes(fastify) {
  // List all notebooks
  fastify.get('/api/notebooks', async () => {
    return db.prepare(`
      SELECT n.*,
        (SELECT COUNT(*) FROM pages WHERE notebook_id = n.id) AS page_count
      FROM notebooks n
      ORDER BY n.updated_at DESC
    `).all();
  });

  // Create notebook
  fastify.post('/api/notebooks', async (request, reply) => {
    const { name, page_ratio = 'A4_portrait', import_mode = 'single_page' } = request.body || {};
    if (!name?.trim()) return reply.code(400).send({ error: 'Name is required' });
    if (!isValidRatio(page_ratio)) return reply.code(400).send({ error: 'Invalid page_ratio' });
    if (!VALID_MODES.includes(import_mode)) return reply.code(400).send({ error: 'Invalid import_mode' });

    const id = crypto.randomUUID();
    db.prepare(`INSERT INTO notebooks (id, name, page_ratio, import_mode, paper_type, cover_paper_type) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, name.trim(), page_ratio, import_mode, DEFAULT_PAPER_TYPE, DEFAULT_COVER_PAPER_TYPE);

    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id);
    reply.code(201);
    return notebook;
  });

  // Get notebook with pages
  fastify.get('/api/notebooks/:id', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const pages = db.prepare('SELECT * FROM pages WHERE notebook_id = ? ORDER BY "order"').all(notebook.id);
    return { ...notebook, pages };
  });

  // Update notebook
  fastify.put('/api/notebooks/:id', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { name, page_ratio, import_mode, inner_color, show_title_on_cover, title_color, cover_bg_color, paper_type, cover_paper_type, cover_fit, title_backdrop, blank_inside_covers, rtl, video_bg_color, watermark_text, watermark_position, title_font_scale } = request.body || {};
    if (page_ratio && !isValidRatio(page_ratio)) return reply.code(400).send({ error: 'Invalid page_ratio' });
    if (import_mode && !VALID_MODES.includes(import_mode)) return reply.code(400).send({ error: 'Invalid import_mode' });
    const isColor = (c) => !c || /^#[0-9a-fA-F]{6}$/.test(c);
    if (!isColor(inner_color) || !isColor(title_color) || !isColor(cover_bg_color) || !isColor(video_bg_color)) return reply.code(400).send({ error: 'Invalid color' });

    db.prepare(`
      UPDATE notebooks SET
        name = COALESCE(?, name),
        page_ratio = COALESCE(?, page_ratio),
        import_mode = COALESCE(?, import_mode),
        inner_color = COALESCE(?, inner_color),
        show_title_on_cover = COALESCE(?, show_title_on_cover),
        title_color = COALESCE(?, title_color),
        cover_bg_color = COALESCE(?, cover_bg_color),
        paper_type = COALESCE(?, paper_type),
        cover_paper_type = COALESCE(?, cover_paper_type),
        cover_fit = COALESCE(?, cover_fit),
        title_backdrop = COALESCE(?, title_backdrop),
        blank_inside_covers = COALESCE(?, blank_inside_covers),
        rtl = COALESCE(?, rtl),
        video_bg_color = COALESCE(?, video_bg_color),
        watermark_text = COALESCE(?, watermark_text),
        watermark_position = COALESCE(?, watermark_position),
        title_font_scale = COALESCE(?, title_font_scale),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name?.trim() || null, page_ratio || null, import_mode || null, inner_color || null,
      show_title_on_cover != null ? (show_title_on_cover ? 1 : 0) : null,
      title_color || null, cover_bg_color || null, paper_type || null, cover_paper_type || null, cover_fit || null, title_backdrop || null,
      blank_inside_covers != null ? (blank_inside_covers ? 1 : 0) : null,
      rtl != null ? (rtl ? 1 : 0) : null,
      video_bg_color || null, watermark_text ?? null, watermark_position || null,
      (typeof title_font_scale === 'number' && title_font_scale > 0) ? title_font_scale : null,
      notebook.id
    );

    return db.prepare('SELECT * FROM notebooks WHERE id = ?').get(notebook.id);
  });

  // Upload cover image (front or back)
  fastify.post('/api/notebooks/:id/cover/:side', async (request, reply) => {
    const { id, side } = request.params;
    if (side !== 'front' && side !== 'back') return reply.code(400).send({ error: 'side must be front or back' });

    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { join } = await import('node:path');
    const sharp = (await import('sharp')).default;
    const dataDir = join(process.cwd(), 'data');

    const part = await request.file();
    if (!part) return reply.code(400).send({ error: 'No file' });

    const buffer = await part.toBuffer();
    const filename = `cover_${id}_${side}.jpg`;
    const filePath = join(dataDir, 'images', filename);

    try {
      await sharp(buffer)
        .resize(2400, 3400, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toFile(filePath);
    } catch (err) {
      request.log.error({ err }, 'cover upload failed');
      return reply.code(400).send({ error: 'invalid image' });
    }

    const col = side === 'front' ? 'cover_front' : 'cover_back';
    db.prepare(`UPDATE notebooks SET ${col} = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(`images/${filename}`, id);

    return { ok: true, path: `images/${filename}` };
  });

  // Delete cover image
  fastify.delete('/api/notebooks/:id/cover/:side', async (request, reply) => {
    const { id, side } = request.params;
    if (side !== 'front' && side !== 'back') return reply.code(400).send({ error: 'side must be front or back' });

    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const col = side === 'front' ? 'cover_front' : 'cover_back';
    const path = notebook[col];
    if (path) {
      const { join } = await import('node:path');
      const { unlink } = await import('node:fs/promises');
      await unlink(join(process.cwd(), 'data', path)).catch(() => {});
    }
    db.prepare(`UPDATE notebooks SET ${col} = NULL, updated_at = datetime('now') WHERE id = ?`).run(id);
    return { ok: true };
  });

  // Serve cover image
  fastify.get('/api/notebooks/:id/cover/:side', async (request, reply) => {
    const { id, side } = request.params;
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id);
    if (!notebook) return reply.code(404).send({ error: 'Not found' });

    const path = side === 'front' ? notebook.cover_front : notebook.cover_back;
    if (!path) return reply.code(404).send({ error: 'No cover' });

    const { join } = await import('node:path');
    const { createReadStream } = await import('node:fs');
    reply.type('image/jpeg');
    reply.header('Cache-Control', 'public, max-age=86400, immutable');
    return createReadStream(join(process.cwd(), 'data', path));
  });

  // Render cover (single source of truth — used by gallery, viewer, PDF)
  fastify.get('/api/notebooks/:id/cover-render/:side', async (request, reply) => {
    const { id, side } = request.params;
    if (side !== 'front' && side !== 'back') return reply.code(400).send({ error: 'side must be front or back' });
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id);
    if (!notebook) return reply.code(404).send({ error: 'Not found' });

    const { renderCover } = await import('../utils/cover.js');
    const width = parseInt(request.query.w) || 800;
    const png = await renderCover(notebook, side, width);
    reply.type('image/png');
    reply.header('Cache-Control', 'no-cache');
    return reply.send(png);
  });

  // Export as ZIP (raw images)
  fastify.get('/api/notebooks/:id/export/zip', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const pages = db.prepare('SELECT * FROM pages WHERE notebook_id = ? ORDER BY "order"').all(notebook.id);
    const { join } = await import('node:path');
    const { createReadStream } = await import('node:fs');
    const archiver = (await import('archiver')).default;
    const dataDir = join(process.cwd(), 'data');

    reply.type('application/zip');
    reply.header('Content-Disposition', `attachment; filename="${notebook.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_pages.zip"`);

    const archive = archiver('zip', { zlib: { level: 5 } });
    archive.on('error', (err) => reply.code(500).send({ error: err.message }));

    // Add cover images if they exist
    if (notebook.cover_front) {
      archive.file(join(dataDir, notebook.cover_front), { name: '00_cover_front.jpg' });
    }

    for (let i = 0; i < pages.length; i++) {
      const num = String(i + 1).padStart(3, '0');
      archive.file(join(dataDir, pages[i].image_path), { name: `${num}_${pages[i].original_filename || 'page'}.jpg` });
    }

    if (notebook.cover_back) {
      archive.file(join(dataDir, notebook.cover_back), { name: `${String(pages.length + 1).padStart(3, '0')}_cover_back.jpg` });
    }

    archive.finalize();
    return reply.send(archive);
  });

  // Export as PDF (raw — each source image as a page)
  fastify.get('/api/notebooks/:id/export/pdf', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const pages = db.prepare('SELECT * FROM pages WHERE notebook_id = ? ORDER BY "order"').all(notebook.id);
    const { join } = await import('node:path');
    const sharp = (await import('sharp')).default;
    const { PDFDocument } = await import('pdf-lib');
    const dataDir = join(process.cwd(), 'data');

    const pdfDoc = await PDFDocument.create();

    const missing = [];
    const addImage = async (imgPath, label) => {
      try {
        const imgBuf = await sharp(imgPath).jpeg({ quality: 95 }).toBuffer();
        const img = await pdfDoc.embedJpg(imgBuf);
        const pdfPage = pdfDoc.addPage([img.width, img.height]);
        pdfPage.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      } catch (err) {
        missing.push(label || imgPath);
        request.log.warn({ err, imgPath }, 'PDF export skipped broken image');
      }
    };

    if (notebook.cover_front) await addImage(join(dataDir, notebook.cover_front), 'front cover');
    for (const page of pages) {
      await addImage(join(dataDir, page.image_path), page.original_filename);
    }
    if (notebook.cover_back) await addImage(join(dataDir, notebook.cover_back), 'back cover');

    if (missing.length === pages.length + (notebook.cover_front ? 1 : 0) + (notebook.cover_back ? 1 : 0)) {
      return reply.code(500).send({ error: 'all images failed to export', missing });
    }

    const pdfBytes = await pdfDoc.save();
    reply.type('application/pdf');
    reply.header('Content-Disposition', `attachment; filename="${notebook.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`);
    return reply.send(Buffer.from(pdfBytes));
  });

  // Export as PDF (book format — covers, padding, spreads split, fillers)
  fastify.get('/api/notebooks/:id/export/pdf-book', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const pages = db.prepare('SELECT * FROM pages WHERE notebook_id = ? ORDER BY "order"').all(notebook.id);
    const { join } = await import('node:path');
    const sharp = (await import('sharp')).default;
    const { PDFDocument, rgb } = await import('pdf-lib');
    const dataDir = join(process.cwd(), 'data');

    // Parse page ratio
    const RATIOS = { A4_portrait: 210/297, A4_landscape: 297/210, A5: 148/210, B5: 176/250, square: 1, letter_portrait: 8.5/11, letter_landscape: 11/8.5 };
    let ratio = RATIOS[notebook.page_ratio];
    if (!ratio && notebook.page_ratio?.startsWith('custom_')) {
      const [, w, h] = notebook.page_ratio.split('_');
      ratio = parseFloat(w) / parseFloat(h);
    }
    ratio = ratio || RATIOS.A4_portrait;

    // PDF page size (72 DPI)
    const PAGE_H = 792; // ~11 inches
    const PAGE_W = Math.round(PAGE_H * ratio);

    const pdfDoc = await PDFDocument.create();
    const innerColor = notebook.inner_color || DEFAULT_INNER_COLOR;
    const coverColor = notebook.cover_bg_color || DEFAULT_COVER_BG_COLOR;
    const blankCovers = !!notebook.blank_inside_covers;

    const hexToRgb = (hex) => {
      const r = parseInt(hex.slice(1,3), 16) / 255;
      const g = parseInt(hex.slice(3,5), 16) / 255;
      const b = parseInt(hex.slice(5,7), 16) / 255;
      return rgb(r, g, b);
    };

    // Add a colored blank page
    const addBlankPage = (color) => {
      const p = pdfDoc.addPage([PAGE_W, PAGE_H]);
      p.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: hexToRgb(color) });
    };

    // Add an image page with contain-fit padding
    const addImagePage = async (imgPath, padColor) => {
      const meta = await sharp(imgPath).metadata();
      const imgAspect = meta.width / meta.height;
      const pageAspect = PAGE_W / PAGE_H;

      // Contain-fit: create padded image at exact page dimensions
      let resizeW, resizeH;
      if (imgAspect > pageAspect) {
        resizeW = PAGE_W * 2; // 2x for quality
        resizeH = Math.round(resizeW / imgAspect);
      } else {
        resizeH = PAGE_H * 2;
        resizeW = Math.round(resizeH * imgAspect);
      }

      const padded = await sharp(imgPath)
        .resize(resizeW, resizeH, { fit: 'inside' })
        .extend({
          top: Math.round((PAGE_H * 2 - resizeH) / 2),
          bottom: Math.ceil((PAGE_H * 2 - resizeH) / 2),
          left: Math.round((PAGE_W * 2 - resizeW) / 2),
          right: Math.ceil((PAGE_W * 2 - resizeW) / 2),
          background: padColor,
        })
        .resize(PAGE_W * 2, PAGE_H * 2)
        .jpeg({ quality: 92 })
        .toBuffer();

      const img = await pdfDoc.embedJpg(padded);
      const p = pdfDoc.addPage([PAGE_W, PAGE_H]);
      p.drawImage(img, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
    };

    // Add a half of a spread image (left or right)
    const addSpreadHalf = async (imgPath, half, padColor) => {
      const meta = await sharp(imgPath).metadata();
      const halfW = Math.floor(meta.width / 2);
      const left = half === 'left' ? 0 : halfW;

      const cropped = await sharp(imgPath)
        .extract({ left, top: 0, width: halfW, height: meta.height })
        .toBuffer();

      // Write to temp then addImagePage
      const tempPath = join(dataDir, `_tmp_spread_${Date.now()}.jpg`);
      const { writeFile, unlink } = await import('node:fs/promises');
      await sharp(cropped).jpeg({ quality: 92 }).toFile(tempPath);
      await addImagePage(tempPath, padColor);
      await unlink(tempPath).catch(() => {});
    };

    // Render cover using the shared renderer (same as gallery + viewer)
    const { renderCover } = await import('../utils/cover.js');
    const addCoverPage = async (side) => {
      const coverPng = await renderCover(notebook, side, PAGE_W * 2);
      const coverSharp = await sharp(coverPng).resize(PAGE_W * 2, PAGE_H * 2, { fit: 'fill' }).jpeg({ quality: 92 }).toBuffer();
      const img = await pdfDoc.embedJpg(coverSharp);
      const p = pdfDoc.addPage([PAGE_W, PAGE_H]);
      p.drawImage(img, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
    };

    // --- Build layout (same logic as viewer's buildLayout) ---
    // -4 = cover-colored blank, -5 = padding-colored blank
    const vp = [];
    if (blankCovers) vp.push({ idx: -4 });
    for (let j = 0; j < pages.length; j++) vp.push({ idx: j, spread: !!pages[j].spread });
    if (blankCovers) {
      const nonSpread = vp.filter(v => !v.spread).length;
      if (nonSpread % 2 === 0) vp.push({ idx: -5 });
      vp.push({ idx: -4 });
    }

    // Pair into spreads (same as viewer)
    const layout = [];
    let vi = 0;
    while (vi < vp.length) {
      if (vp[vi].spread) {
        layout.push({ type: 'spread', pageIdx: vp[vi].idx });
        vi++;
      } else if (vi + 1 < vp.length && !vp[vi + 1]?.spread) {
        layout.push({ type: 'normal', leftIdx: vp[vi].idx, rightIdx: vp[vi + 1].idx });
        vi += 2;
      } else {
        layout.push({ type: 'single', leftIdx: vp[vi].idx });
        vi++;
      }
    }

    // --- Render book pages ---
    await addCoverPage('front');

    // Helper to render a single virtual page index
    const renderPage = async (idx) => {
      if (idx === -4) addBlankPage(coverColor);
      else if (idx === -5 || idx < 0) addBlankPage(innerColor);
      else await addImagePage(join(dataDir, pages[idx].image_path), innerColor);
    };

    for (const view of layout) {
      if (view.type === 'spread') {
        const imgPath = join(dataDir, pages[view.pageIdx].image_path);
        await addSpreadHalf(imgPath, 'left', innerColor);
        await addSpreadHalf(imgPath, 'right', innerColor);
      } else if (view.type === 'normal') {
        await renderPage(view.leftIdx);
        await renderPage(view.rightIdx);
      } else { // single — left page + blank right (padding filler)
        await renderPage(view.leftIdx);
        addBlankPage(innerColor);
      }
    }

    await addCoverPage('back');

    const pdfBytes = await pdfDoc.save();
    reply.type('application/pdf');
    reply.header('Content-Disposition', `attachment; filename="${notebook.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_book.pdf"`);
    return reply.send(Buffer.from(pdfBytes));
  });

  // Delete notebook + all pages
  fastify.delete('/api/notebooks/:id', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    // Files are cleaned up via filesystem
    const pages = db.prepare('SELECT image_path, thumbnail_path FROM pages WHERE notebook_id = ?').all(notebook.id);
    const { unlink } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const dataDir = join(process.cwd(), 'data');

    for (const page of pages) {
      await unlink(join(dataDir, page.image_path)).catch(() => {});
      await unlink(join(dataDir, page.thumbnail_path)).catch(() => {});
    }

    db.prepare('DELETE FROM notebooks WHERE id = ?').run(notebook.id);
    return { ok: true };
  });
}
