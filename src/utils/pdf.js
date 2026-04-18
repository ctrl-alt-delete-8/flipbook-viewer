import { execFile } from 'node:child_process';
import { readFile, writeFile, readdir, unlink, rmdir, mkdtemp } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';

const execFileAsync = promisify(execFile);
const BATCH_SIZE = 10;
const MAX_CONCURRENT = 3;

/**
 * Get PDF page count using pdfinfo.
 */
export async function getPdfPageCount(pdfPath) {
  try {
    const { stdout } = await execFileAsync('pdfinfo', [pdfPath], { timeout: 10000 });
    const match = stdout.match(/Pages:\s+(\d+)/);
    return match ? parseInt(match[1]) : null;
  } catch {
    return null;
  }
}

/**
 * Save an upload stream to a temp file (avoids buffering entire PDF in RAM).
 * @param {ReadableStream} stream
 * @returns {Promise<{tmpDir: string, pdfPath: string}>}
 */
export async function streamToTempFile(stream) {
  const tmpDir = await mkdtemp(join(tmpdir(), 'flipbook-pdf-'));
  const pdfPath = join(tmpDir, 'input.pdf');
  await pipeline(stream, createWriteStream(pdfPath));
  return { tmpDir, pdfPath };
}

/**
 * Calculate DPI based on file size.
 */
export function calculateDpi(sizeMB) {
  if (sizeMB > 100) return 150;
  if (sizeMB > 50) return 200;
  if (sizeMB > 20) return 250;
  return 300;
}

/**
 * Extract a range of pages from a PDF.
 * @returns {Promise<Buffer[]>} Array of PNG buffers
 */
export async function extractRange(pdfPath, tmpDir, first, last, dpi) {
  const batchId = `b${first}_${last}`;
  const prefix = join(tmpDir, batchId);

  const args = ['-png', '-r', String(dpi), '-f', String(first), '-l', String(last), pdfPath, prefix];
  const timeout = Math.max(60000, (last - first + 1) * 30000);

  try {
    await execFileAsync('pdftoppm', args, { timeout, maxBuffer: 50 * 1024 * 1024 });
  } catch (err) {
    console.error(`PDF batch ${first}-${last} error:`, err.message);
  }

  const files = (await readdir(tmpDir))
    .filter(f => f.startsWith(batchId + '-') && f.endsWith('.png'))
    .sort();

  const pages = [];
  for (const f of files) {
    pages.push(await readFile(join(tmpDir, f)));
    await unlink(join(tmpDir, f)).catch(() => {});
  }
  return pages;
}

/**
 * Extract all PDF pages with parallel batches.
 * Calls onBatch(pngBuffers, startPageIdx) after each batch completes.
 *
 * @param {string} pdfPath - Path to PDF file on disk
 * @param {string} tmpDir - Temp directory for extraction
 * @param {number} pageCount - Total pages in PDF
 * @param {number} dpi - Render DPI
 * @param {(pages: Buffer[], startIdx: number) => Promise<void>} onBatch
 * @returns {Promise<number>} Total pages extracted
 */
export async function extractPdfParallel(pdfPath, tmpDir, pageCount, dpi, onBatch) {
  // Build batch ranges
  const batches = [];
  for (let start = 1; start <= pageCount; start += BATCH_SIZE) {
    const end = Math.min(start + BATCH_SIZE - 1, pageCount);
    batches.push({ first: start, last: end });
  }

  let totalExtracted = 0;

  // Process batches with limited concurrency
  for (let i = 0; i < batches.length; i += MAX_CONCURRENT) {
    const chunk = batches.slice(i, i + MAX_CONCURRENT);

    // Run MAX_CONCURRENT batches in parallel
    const results = await Promise.all(
      chunk.map(b => extractRange(pdfPath, tmpDir, b.first, b.last, dpi))
    );

    // Insert results in order
    for (let j = 0; j < chunk.length; j++) {
      const startIdx = chunk[j].first - 1; // 0-indexed
      if (results[j].length > 0) {
        await onBatch(results[j], startIdx);
        totalExtracted += results[j].length;
      }
    }
  }

  return totalExtracted;
}

/**
 * Simple extraction for small PDFs (≤20 pages) — single batch.
 */
export async function extractPdfSimple(pdfPath, tmpDir, dpi) {
  const prefix = join(tmpDir, 'page');
  try {
    await execFileAsync('pdftoppm', [
      '-png', '-r', String(dpi), pdfPath, prefix,
    ], { timeout: 120000, maxBuffer: 50 * 1024 * 1024 });
  } catch (err) {
    console.error('PDF extraction error:', err.message);
  }

  const files = (await readdir(tmpDir))
    .filter(f => f.startsWith('page-') && f.endsWith('.png'))
    .sort();

  const pages = [];
  for (const f of files) {
    pages.push(await readFile(join(tmpDir, f)));
    await unlink(join(tmpDir, f)).catch(() => {});
  }
  return pages;
}

/**
 * Cleanup a temp directory.
 */
export async function cleanupTmpDir(tmpDir) {
  try {
    const files = await readdir(tmpDir);
    for (const f of files) await unlink(join(tmpDir, f)).catch(() => {});
    await rmdir(tmpDir).catch(() => {});
  } catch {}
}
