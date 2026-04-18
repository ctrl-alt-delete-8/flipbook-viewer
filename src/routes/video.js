import { join } from 'node:path';
import { mkdir, rm, readdir, stat, writeFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import db from '../db.js';

const execFileAsync = promisify(execFile);
const DATA_DIR = join(process.cwd(), 'data');
const VIDEO_DIR = join(DATA_DIR, 'video-jobs');

// Strict validation: frame filenames must be exactly 6 digits + .jpg.
// This prevents path traversal (e.g. "../../db/flipbook.db") on both the
// direct writeFile path AND inside the ffmpeg concat manifest.
const FRAME_FILENAME_RE = /^\d{6}\.jpg$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function videoRoutes(fastify) {

  // ─── Upload frames ───
  fastify.post('/api/notebooks/:id/video/frames', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const parts = request.parts();
    let jobId = null;
    const frames = [];

    for await (const part of parts) {
      if (part.type === 'field' && part.fieldname === 'jobId') {
        jobId = part.value;
      } else if (part.type === 'file' && part.fieldname === 'frames') {
        // Reject anything not matching our strict 000000.jpg pattern.
        if (!FRAME_FILENAME_RE.test(part.filename)) {
          return reply.code(400).send({ error: 'invalid frame filename' });
        }
        const chunks = [];
        for await (const chunk of part.file) chunks.push(chunk);
        frames.push({ filename: part.filename, data: Buffer.concat(chunks) });
      }
    }

    // Resolve jobId: either client-provided (must belong to this notebook)
    // or we mint a new one.
    if (jobId) {
      if (!UUID_RE.test(jobId)) {
        return reply.code(400).send({ error: 'invalid jobId' });
      }
      const existing = db.prepare('SELECT notebook_id FROM jobs WHERE id = ?').get(jobId);
      if (!existing || existing.notebook_id !== notebook.id) {
        return reply.code(404).send({ error: 'job not found' });
      }
    } else {
      jobId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO jobs (id, notebook_id, type, status, total)
        VALUES (?, ?, 'video_capture', 'processing', 0)
      `).run(jobId, notebook.id);
    }

    const frameDir = join(VIDEO_DIR, jobId);

    try {
      await mkdir(frameDir, { recursive: true });
      for (const frame of frames) {
        await writeFile(join(frameDir, frame.filename), frame.data);
      }
    } catch (err) {
      console.error(`Frame write failed for job ${jobId}:`, err.message);
      return reply.code(500).send({ error: 'frame write failed' });
    }

    // Update progress (count files in directory)
    const files = await readdir(frameDir);
    const frameCount = files.filter(f => FRAME_FILENAME_RE.test(f)).length;
    db.prepare("UPDATE jobs SET progress = ?, updated_at = datetime('now') WHERE id = ?")
      .run(frameCount, jobId);

    return { jobId, received: frameCount };
  });

  // ─── Stitch frames into MP4 ───
  // Uses ffmpeg concat demuxer with a manifest so hold frames (1 JPEG held
  // for 3 s) don't need to be duplicated — ~5× fewer frames to capture/upload.
  fastify.post('/api/notebooks/:id/video/stitch', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { jobId, manifest } = request.body;
    if (!jobId || !UUID_RE.test(jobId)) return reply.code(400).send({ error: 'invalid jobId' });
    if (!manifest?.length) return reply.code(400).send({ error: 'manifest required' });

    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    if (!job || job.notebook_id !== notebook.id) {
      return reply.code(404).send({ error: 'job not found' });
    }

    // Validate every manifest entry before we write it into ffmpeg's input.
    // Filename must match our strict pattern; duration must be a finite
    // positive number within a sane range (avoids DOS via billion-second holds).
    for (const entry of manifest) {
      if (!entry || !FRAME_FILENAME_RE.test(entry.file)) {
        return reply.code(400).send({ error: 'invalid manifest entry' });
      }
      const d = Number(entry.duration);
      if (!Number.isFinite(d) || d <= 0 || d > 60) {
        return reply.code(400).send({ error: 'invalid manifest duration' });
      }
    }

    const frameDir = join(VIDEO_DIR, jobId);
    const concatFile = join(frameDir, 'concat.txt');
    const outputPath = join(VIDEO_DIR, `${jobId}.mp4`);

    // Build concat demuxer manifest
    const concatContent = manifest.map(({ file, duration }) =>
      `file '${file}'\nduration ${duration}`
    ).join('\n') + '\n';
    await writeFile(concatFile, concatContent);

    // Update job status
    db.prepare("UPDATE jobs SET status = 'encoding', total = ?, updated_at = datetime('now') WHERE id = ?")
      .run(manifest.length, jobId);

    reply.code(202).send({ jobId, status: 'encoding' });

    // Run ffmpeg in background
    setImmediate(async () => {
      try {
        await execFileAsync('ffmpeg', [
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', concatFile,
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          '-crf', '23',
          '-r', '60',              // output framerate (smooth playback)
          '-movflags', '+faststart',
          outputPath,
        ], { timeout: 300000 }); // 5 minute timeout

        db.prepare("UPDATE jobs SET status = 'completed', updated_at = datetime('now') WHERE id = ?")
          .run(jobId);

        // Clean up frame images (keep the MP4)
        await rm(frameDir, { recursive: true, force: true });
      } catch (err) {
        console.error(`Video encoding failed for job ${jobId}:`, err.message);
        db.prepare("UPDATE jobs SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(err.message, jobId);
      }
    });
  });

  // ─── Download finished video ───
  fastify.get('/api/notebooks/:id/video/:jobId/download', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });

    const { jobId } = request.params;
    if (!UUID_RE.test(jobId)) return reply.code(400).send({ error: 'invalid jobId' });
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    if (!job || job.status !== 'completed' || job.notebook_id !== notebook.id) {
      return reply.code(404).send({ error: 'Video not ready' });
    }

    const outputPath = join(VIDEO_DIR, `${jobId}.mp4`);
    if (!existsSync(outputPath)) {
      return reply.code(404).send({ error: 'Video file not found' });
    }

    const safeName = notebook.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileInfo = await stat(outputPath);

    reply.header('Content-Type', 'video/mp4');
    reply.header('Content-Disposition', `attachment; filename="${safeName}.mp4"`);
    reply.header('Content-Length', fileInfo.size);
    return reply.send(createReadStream(outputPath));
  });

  // ─── Cancel / cleanup ───
  fastify.delete('/api/notebooks/:id/video/:jobId', async (request, reply) => {
    const notebook = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(request.params.id);
    if (!notebook) return reply.code(404).send({ error: 'Notebook not found' });
    const { jobId } = request.params;
    if (!UUID_RE.test(jobId)) return reply.code(400).send({ error: 'invalid jobId' });
    const job = db.prepare('SELECT notebook_id FROM jobs WHERE id = ?').get(jobId);
    if (!job || job.notebook_id !== notebook.id) {
      return reply.code(404).send({ error: 'job not found' });
    }

    const frameDir = join(VIDEO_DIR, jobId);
    const outputPath = join(VIDEO_DIR, `${jobId}.mp4`);
    await rm(frameDir, { recursive: true, force: true });
    await rm(outputPath, { force: true });
    db.prepare('DELETE FROM jobs WHERE id = ?').run(jobId);

    return { ok: true };
  });
}
