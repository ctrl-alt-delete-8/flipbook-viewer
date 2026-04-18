import { join } from 'node:path';
import { unlink, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import sharp from 'sharp';
import db from '../db.js';
import { processPage } from '../utils/image.js';
import {
  getPdfPageCount, streamToTempFile, calculateDpi,
  extractPdfParallel, extractPdfSimple, cleanupTmpDir,
} from '../utils/pdf.js';
import { DEFAULT_INNER_COLOR } from '../defaults.js';

const DATA_DIR = join(process.cwd(), 'data');
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

// Any one of these triggers the async background-job import path.
// Small PDFs go through the fast inline path; heavy ones get a job
// row the client can poll.
const HEAVY_PDF_PAGE_COUNT = 20;
const HEAVY_PDF_TOTAL_MB = 30;
const HEAVY_PDF_PER_PAGE_MB = 3;

// Background job runner (runs outside the request lifecycle)
async function runPdfJob(jobId, notebookId, pdfPath, tmpDir, pageCount, dpi, pageRatio) {
  let orderCounter = db.prepare('SELECT MAX("order") as max_order FROM pages WHERE notebook_id = ?')
    .get(notebookId).max_order ?? -1;
  orderCounter++;

  const onBatch = async (batchPages, startIdx) => {
    for (let i = 0; i < batchPages.length; i++) {
      const id = crypto.randomUUID();
      const imageFilename = `${id}.jpg`;
      const thumbFilename = `${id}_thumb.jpg`;

      await processPage(batchPages[i], pageRatio, imageFilename, thumbFilename);

      db.prepare(`
        INSERT INTO pages (id, notebook_id, "order", image_path, original_filename, thumbnail_path)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, notebookId, orderCounter, `images/${imageFilename}`, `page ${startIdx + i + 1}`, `thumbnails/${thumbFilename}`);

      orderCounter++;
    }

    // Update job progress = total pages imported so far
    const done = db.prepare('SELECT COUNT(*) as c FROM pages WHERE notebook_id = ?').get(notebookId).c;
    db.prepare("UPDATE jobs SET progress = ?, updated_at = datetime('now') WHERE id = ?").run(done, jobId);
  };

  try {
    await extractPdfParallel(pdfPath, tmpDir, pageCount, dpi, onBatch);
    db.prepare("UPDATE jobs SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(jobId);
    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(notebookId);
  } catch (err) {
    console.error(`Job ${jobId} failed:`, err.message);
    db.prepare("UPDATE jobs SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?")
      .run(err.message, jobId);
  } finally {
    await cleanupTmpDir(tmpDir);
  }
}

export default async function pageRoutes(fastify) {
  // Upload pages (images or PDFs)
  fastify.post('/api/notebooks/:id/pages', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const maxOrder = db.prepare('SELECT MAX("order") as max_order FROM pages WHERE notebook_id = ?')
      .get(notebook.id).max_order ?? -1;

    const parts = request.files();
    const created = [];
    let orderCounter = maxOrder + 1;
    let backgroundJobId = null;

    const insertPage = async (buffer, filename) => {
      const id = crypto.randomUUID();
      const imageFilename = `${id}.jpg`;
      const thumbFilename = `${id}_thumb.jpg`;

      const { imagePath, thumbnailPath } = await processPage(
        buffer, notebook.page_ratio, imageFilename, thumbFilename
      );

      db.prepare(`
        INSERT INTO pages (id, notebook_id, "order", image_path, original_filename, thumbnail_path)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, notebook.id, orderCounter, imagePath, filename, thumbnailPath);

      created.push({ id, order: orderCounter, original_filename: filename });
      orderCounter++;
    };

    for await (const part of parts) {
      if (part.mimetype === 'application/pdf') {
        // Stream PDF to disk instead of buffering in RAM
        const { tmpDir, pdfPath } = await streamToTempFile(part.file);
        const fileStat = await stat(pdfPath);
        const sizeMB = fileStat.size / (1024 * 1024);
        const dpi = calculateDpi(sizeMB);
        const pageCount = await getPdfPageCount(pdfPath);

        // Use background processing if heavy: many pages OR large file OR high per-page weight
        const perPageMB = pageCount ? sizeMB / pageCount : sizeMB;
        const isHeavy = (pageCount && pageCount > HEAVY_PDF_PAGE_COUNT)
          || sizeMB > HEAVY_PDF_TOTAL_MB
          || perPageMB > HEAVY_PDF_PER_PAGE_MB;

        if (isHeavy && pageCount) {
          // Heavy PDF: background job with parallel batches
          const jobId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO jobs (id, notebook_id, type, status, total)
            VALUES (?, ?, 'pdf_import', 'processing', ?)
          `).run(jobId, notebook.id, pageCount);

          backgroundJobId = jobId;

          // Fire and forget — runs after response is sent
          setImmediate(() => runPdfJob(jobId, notebook.id, pdfPath, tmpDir, pageCount, dpi, notebook.page_ratio));
        } else {
          // Small PDF: process inline
          const pages = await extractPdfSimple(pdfPath, tmpDir, dpi);
          for (let i = 0; i < pages.length; i++) {
            await insertPage(pages[i], `${part.filename} — page ${i + 1}`);
          }
          await cleanupTmpDir(tmpDir);
        }
      } else if (IMAGE_MIMES.includes(part.mimetype)) {
        const buffer = await part.toBuffer();
        await insertPage(buffer, part.filename);
      }
    }

    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(notebook.id);

    reply.code(backgroundJobId ? 202 : 201);
    return {
      uploaded: created.length,
      pages: created,
      job: backgroundJobId ? { id: backgroundJobId, status: 'processing' } : undefined,
    };
  });

  // Job status (for polling during large PDF imports)
  fastify.get('/api/jobs/:id', async (request, reply) => {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(request.params.id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return job;
  });

  // Toggle spread mode on a page
  fastify.put('/api/pages/:id/spread', async (request, reply) => {
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(request.params.id);
    if (!page) return reply.code(404).send({ error: 'Page not found' });

    const { spread } = request.body || {};
    db.prepare('UPDATE pages SET spread = ? WHERE id = ?').run(spread ? 1 : 0, page.id);
    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(page.notebook_id);
    return { ok: true, spread: !!spread };
  });

  // Reorder pages
  fastify.put('/api/notebooks/:id/pages/reorder', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { order } = request.body || {};
    if (!Array.isArray(order)) return reply.code(400).send({ error: 'order must be an array of page IDs' });

    const updateOrder = db.prepare('UPDATE pages SET "order" = ? WHERE id = ? AND notebook_id = ?');
    const reorder = db.transaction((pageIds) => {
      pageIds.forEach((pageId, index) => {
        updateOrder.run(index, pageId, notebook.id);
      });
    });
    reorder(order);

    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(notebook.id);
    return { ok: true };
  });

  // Insert blank page
  fastify.post('/api/notebooks/:id/blank-page', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { before } = request.body || {}; // page ID to insert before, or null for end
    const pages = db.prepare('SELECT id FROM pages WHERE notebook_id = ? ORDER BY "order"').all(notebook.id);
    const ids = pages.map(p => p.id);

    // Create blank image (solid inner color)
    const color = notebook.inner_color || DEFAULT_INNER_COLOR;
    const [r, g, b] = color.match(/\w{2}/g)?.map(h => parseInt(h, 16)) || [248, 246, 241];
    const blankBuffer = await sharp({
      create: { width: 800, height: 1100, channels: 3, background: { r, g, b } },
    }).jpeg({ quality: 80 }).toBuffer();

    const id = crypto.randomUUID();
    const imageFilename = `${id}.jpg`;
    const thumbFilename = `${id}_thumb.jpg`;
    await processPage(blankBuffer, notebook.page_ratio, imageFilename, thumbFilename);

    // Determine insert position
    let insertAt = ids.length;
    if (before) {
      const idx = ids.indexOf(before);
      if (idx >= 0) insertAt = idx;
    }

    db.prepare(`
      INSERT INTO pages (id, notebook_id, "order", image_path, original_filename, thumbnail_path)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, notebook.id, insertAt, `images/${imageFilename}`, 'blank page', `thumbnails/${thumbFilename}`);

    // Reorder: insert at position and shift the rest
    ids.splice(insertAt, 0, id);
    const updateOrder = db.prepare('UPDATE pages SET "order" = ? WHERE id = ? AND notebook_id = ?');
    const reorder = db.transaction((pageIds) => {
      pageIds.forEach((pid, i) => updateOrder.run(i, pid, notebook.id));
    });
    reorder(ids);

    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(notebook.id);
    return { ok: true, id, position: insertAt };
  });

  // Delete single page
  fastify.delete('/api/pages/:id', async (request, reply) => {
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(request.params.id);
    if (!page) return reply.code(404).send({ error: 'Page not found' });

    await unlink(join(DATA_DIR, page.image_path)).catch(() => {});
    await unlink(join(DATA_DIR, page.thumbnail_path)).catch(() => {});

    db.prepare('DELETE FROM pages WHERE id = ?').run(page.id);
    db.prepare("UPDATE notebooks SET updated_at = datetime('now') WHERE id = ?").run(page.notebook_id);
    return { ok: true };
  });

  // Serve full-res image
  fastify.get('/api/pages/:id/image', async (request, reply) => {
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(request.params.id);
    if (!page) return reply.code(404).send({ error: 'Page not found' });
    reply.type('image/jpeg');
    reply.header('Cache-Control', 'public, max-age=86400, immutable');
    return createReadStream(join(DATA_DIR, page.image_path));
  });

  // Serve thumbnail
  fastify.get('/api/pages/:id/thumbnail', async (request, reply) => {
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(request.params.id);
    if (!page) return reply.code(404).send({ error: 'Page not found' });
    reply.type('image/jpeg');
    reply.header('Cache-Control', 'public, max-age=86400, immutable');
    return createReadStream(join(DATA_DIR, page.thumbnail_path));
  });
}
