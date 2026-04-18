import * as THREE from 'three';
import { PageFlip } from './page-flip.js';
import { getSettings, flipSpeedMultiplier, flipOriginY } from '../settings.js';
import { DEFAULT_VIDEO_BG_COLOR } from '../defaults.js';
import { notebookToFlipOpts } from '../adapters.js';

const FPS = 30;
const HOLD_SECONDS = 3;
const FLIP_DURATION_BASE_MS = 600;
const BATCH_SIZE = 60;
const JPEG_QUALITY = 0.85;
const MAX_INFLIGHT_UPLOADS = 2;

/** Preset output sizes */
export const RESOLUTIONS = {
  '1920x1080': { w: 1920, h: 1080, label: '1920 × 1080 (16:9)' },
  '1080x1920': { w: 1080, h: 1920, label: '1080 × 1920 (9:16)' },
  '1080x1440': { w: 1080, h: 1440, label: '1080 × 1440 (3:4)' },
  '1080x1080': { w: 1080, h: 1080, label: '1080 × 1080 (1:1)' },
};

/** Preset background colors — varied palette for aesthetic appeal */
export const BG_PRESETS = [
  { value: '#2d3a5c', label: 'Slate Blue' },
  { value: '#000000', label: 'Black' },
  { value: '#f5f3ef', label: 'Cream' },
  { value: '#ffffff', label: 'White' },
  { value: '#e8d5c4', label: 'Latte' },
  { value: '#c9b1d0', label: 'Lavender' },
  { value: '#f4b8c1', label: 'Rose' },
  { value: '#b5c9a1', label: 'Sage' },
];

/**
 * Commit easing — copied from page-flip.js so we match exactly.
 * Slow quadratic start, fast power-curve finish, never exceeds 1.0.
 */
function commitEase(t) {
  if (t < 0.5) {
    const n = t * 2;
    return 0.5 * n * n;
  }
  const n = (t - 0.5) * 2;
  return 0.5 + 0.5 * (1 - Math.pow(1 - n, 2.5));
}

/**
 * VideoCapture — optimised frame-by-frame recorder.
 *
 * Instead of capturing 180 identical hold frames per view, we capture ONE
 * frame per hold and tag it with a duration (3 s). Flip animations are
 * captured at 60 fps as before. The server uses ffmpeg's concat demuxer
 * with a manifest that specifies the duration of each frame, so the output
 * is identical to the brute-force approach but capture is ~5× faster.
 */
export class VideoCapture {
  /**
   * @param {object} notebook - Notebook data from the API
   * @param {function} onProgress - Progress callback ({ phase, percent, message })
   * @param {object} [opts] - Optional overrides
   * @param {number} [opts.holdSeconds=3] - Seconds to hold each spread
   * @param {string} [opts.resolution='1920x1080'] - Output resolution key
   * @param {string} [opts.bgColor='#2d3a5c'] - Background color hex
   * @param {string} [opts.watermarkText=''] - Watermark text (empty = no watermark)
   * @param {string} [opts.watermarkPosition='bottom-right'] - 'bottom-left' | 'bottom-right' | 'bottom-center'
   */
  constructor(notebook, onProgress, opts = {}) {
    this.notebook = notebook;
    this.onProgress = onProgress || (() => {});
    this.holdSeconds = opts.holdSeconds ?? HOLD_SECONDS;
    const res = RESOLUTIONS[opts.resolution] || RESOLUTIONS['1920x1080'];
    this.width = res.w;
    this.height = res.h;
    this.bgColor = opts.bgColor || DEFAULT_VIDEO_BG_COLOR;
    this.watermarkText = opts.watermarkText || '';
    this.watermarkPosition = opts.watermarkPosition || 'bottom-right';
    // Global user settings — affect flip animation speed and origin point.
    const s = getSettings();
    this.flipDurationMs = FLIP_DURATION_BASE_MS * flipSpeedMultiplier(s.flipSpeed);
    this.flipFrames = Math.max(6, Math.round(this.flipDurationMs / 1000 * FPS));
    this.flipOriginY = flipOriginY(s.flipOrigin);
    this.cancelled = false;
    this.jobId = null;
    this._compositeCanvas = null;
  }

  async run() {
    const flip = this._createOffscreenFlip();
    const totalViews = flip.layout.length;
    // Total unique frames: 1 hold per view + flipFrames per transition
    const totalFrames = totalViews + (totalViews - 1) * this.flipFrames;

    this.onProgress({ phase: 'waiting', percent: 0, message: 'Loading textures...' });

    // Wait for every texture image to finish decoding. The PageFlip
    // exposes a promise that resolves once each <img> has either onload'd
    // or onerror'd — saves ~1.8s vs a fixed 2-second sleep.
    await flip.texturesReady();
    flip.renderer.render(flip.scene, flip.camera);

    this.onProgress({ phase: 'capturing', percent: 0, message: 'Capturing frames...' });

    let frameNum = 0;
    let batch = [];
    // Manifest entries: { file, duration } — sent to server for concat demuxer
    const manifest = [];
    // Bounded pool of in-flight uploads so capture doesn't block on the
    // network. We await the pool only when it's full or at the end.
    const inflight = new Set();
    const flushBatch = async (b) => {
      // The first batch creates the server-side job and returns its ID;
      // every subsequent batch must include that ID. Serialize the first
      // upload so later ones can ride the parallel pool safely.
      if (!this.jobId) {
        await this._uploadBatch(b);
        return;
      }
      const p = this._uploadBatch(b).finally(() => inflight.delete(p));
      inflight.add(p);
      if (inflight.size >= MAX_INFLIGHT_UPLOADS) await Promise.race(inflight);
    };

    for (let viewIdx = 0; viewIdx < totalViews; viewIdx++) {
      if (this.cancelled) break;

      // Render the static view
      flip.currentView = viewIdx;
      flip.showView(viewIdx);
      flip.renderer.render(flip.scene, flip.camera);

      // Capture ONE hold frame
      const holdBlob = await this._captureFrame(flip);
      const holdName = `${String(frameNum).padStart(6, '0')}.jpg`;
      batch.push({ num: frameNum, blob: holdBlob });
      manifest.push({ file: holdName, duration: this.holdSeconds });
      frameNum++;

      if (batch.length >= BATCH_SIZE) {
        await flushBatch(batch);
        batch = [];
      }
      this.onProgress({
        phase: 'capturing',
        percent: Math.round(frameNum / totalFrames * 100),
        message: `Capturing... ${frameNum} / ${totalFrames} frames`,
      });

      // Flip animation to next view (skip for last view)
      if (viewIdx < totalViews - 1 && !this.cancelled) {
        const side = flip.rtl ? 'left' : 'right';
        flip.dragSide = side;
        flip._dragYNorm = this.flipOriginY;
        flip.setupTurn(side);

        const frameDuration = 1 / FPS;
        for (let f = 0; f < this.flipFrames; f++) {
          if (this.cancelled) break;
          const t = (f + 1) / this.flipFrames;
          flip.applyTurn(commitEase(t));
          flip.renderer.render(flip.scene, flip.camera);

          const blob = await this._captureFrame(flip);
          const name = `${String(frameNum).padStart(6, '0')}.jpg`;
          batch.push({ num: frameNum, blob });
          manifest.push({ file: name, duration: frameDuration });
          frameNum++;

          if (batch.length >= BATCH_SIZE) {
            await flushBatch(batch);
            batch = [];
            this.onProgress({
              phase: 'capturing',
              percent: Math.round(frameNum / totalFrames * 100),
              message: `Capturing... ${frameNum} / ${totalFrames} frames`,
            });
          }
        }

        // Complete the turn
        flip.currentView = viewIdx + 1;
        flip.showView(viewIdx + 1);
        flip.cleanupTurn();
      }
    }

    // Flush remaining batch and drain all in-flight uploads before stitching
    if (batch.length > 0 && !this.cancelled) {
      await flushBatch(batch);
    }
    await Promise.all(inflight);

    if (this.cancelled) {
      flip.destroy();
      this._offscreenContainer?.remove();
      return null;
    }

    this.onProgress({ phase: 'encoding', percent: 100, message: 'Encoding video...' });

    // Send stitch request with the manifest
    const stitchRes = await fetch(`/api/notebooks/${this.notebook.id}/video/stitch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: this.jobId, manifest }),
    });
    if (!stitchRes.ok) throw new Error('Failed to start encoding');

    // Poll for encoding completion
    while (!this.cancelled) {
      await new Promise(r => setTimeout(r, 1000));
      const job = await fetch(`/api/jobs/${this.jobId}`).then(r => r.json());
      if (job.status === 'completed') {
        flip.destroy();
        this._offscreenContainer?.remove();
        this.onProgress({ phase: 'done', percent: 100, message: 'Video ready!' });
        return `/api/notebooks/${this.notebook.id}/video/${this.jobId}/download`;
      }
      if (job.status === 'failed') {
        flip.destroy();
        this._offscreenContainer?.remove();
        throw new Error(job.error || 'Encoding failed');
      }
      this.onProgress({
        phase: 'encoding',
        percent: 100,
        message: `Encoding video... ${job.progress || 0}%`,
      });
    }

    flip.destroy();
    this._offscreenContainer?.remove();
    return null;
  }

  cancel() {
    this.cancelled = true;
    if (this.jobId) {
      fetch(`/api/notebooks/${this.notebook.id}/video/${this.jobId}`, { method: 'DELETE' }).catch(() => {});
    }
  }

  _createOffscreenFlip() {
    const container = document.createElement('div');
    container.style.cssText = `position:fixed;top:-9999px;left:-9999px;width:${this.width}px;height:${this.height}px;overflow:hidden;`;
    document.body.appendChild(container);
    this._offscreenContainer = container;

    // NOTE: realisticFlip (from global settings) is NOT passed through.
    // It only controls interactive corner-drag; this offscreen instance
    // always uses the programmatic setupTurn/applyTurn flow (same curl
    // visual as button/swipe flips in the live viewer). The video output
    // therefore looks identical regardless of the user's preference.
    const flip = new PageFlip(container, notebookToFlipOpts(this.notebook, {
      startIndex: 0,
      preserveDrawingBuffer: true,
      interactive: false,
    }));

    // Force the offscreen buffer to the exact output size. Without this,
    // retina devices render into a 2x canvas which then gets cropped (not
    // scaled) when composited onto the 1920×1080 watermark canvas.
    flip.renderer.setPixelRatio(1);
    flip.renderer.setSize(this.width, this.height, false);

    // Set scene background so captured frames include the color
    flip.scene.background = new THREE.Color(this.bgColor);

    return flip;
  }

  _captureFrame(flip) {
    // If no watermark, capture directly from WebGL canvas
    if (!this.watermarkText) {
      return new Promise((resolve) => {
        flip.renderer.domElement.toBlob(
          (blob) => resolve(blob),
          'image/jpeg',
          0.92,
        );
      });
    }

    // Composite WebGL + watermark onto a 2D canvas
    if (!this._compositeCanvas) {
      this._compositeCanvas = document.createElement('canvas');
      this._compositeCanvas.width = this.width;
      this._compositeCanvas.height = this.height;
    }
    const ctx = this._compositeCanvas.getContext('2d');
    ctx.drawImage(flip.renderer.domElement, 0, 0);

    // Draw watermark with backdrop pill for readability on any background
    const fontSize = Math.round(this.height * 0.02);
    const font = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
    ctx.font = font;
    ctx.textBaseline = 'middle';

    const margin = Math.round(this.height * 0.03);
    const text = this.watermarkText;
    const metrics = ctx.measureText(text);
    const textW = metrics.width;
    const pillH = fontSize * 1.8;
    const pillPad = fontSize * 0.8;
    const pillW = textW + pillPad * 2;
    const pillR = pillH / 2; // fully rounded ends

    // Determine pill position
    let pillX;
    if (this.watermarkPosition === 'bottom-left') {
      pillX = margin;
    } else if (this.watermarkPosition === 'bottom-center') {
      pillX = (this.width - pillW) / 2;
    } else {
      pillX = this.width - margin - pillW;
    }
    const pillY = this.height - margin - pillH;

    // Draw backdrop pill
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillR);
    ctx.fill();

    // Draw text centered in pill
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'transparent';
    ctx.fillText(text, pillX + pillW / 2, pillY + pillH / 2);

    return new Promise((resolve) => {
      this._compositeCanvas.toBlob(
        (blob) => resolve(blob),
        'image/jpeg',
        JPEG_QUALITY,
      );
    });
  }

  async _uploadBatch(batch) {
    const formData = new FormData();
    for (const { num, blob } of batch) {
      formData.append('frames', blob, `${String(num).padStart(6, '0')}.jpg`);
    }
    if (this.jobId) {
      formData.append('jobId', this.jobId);
    }

    const res = await fetch(`/api/notebooks/${this.notebook.id}/video/frames`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) throw new Error('Frame upload failed');
    const data = await res.json();
    if (!this.jobId) this.jobId = data.jobId;
  }
}
