import * as THREE from 'three';
import { BookLayout } from '../models/book-layout.js';

/**
 * PageFlip — Three.js WebGL notebook viewer (View + Controller).
 *
 * Consumes a BookLayout model for what to render. The renderer has
 * NO knowledge of RTL, covers, spreads, or blanks — it just renders
 * slots (page/cover/blank/null) that the model provides.
 */

const CURL_SEGMENTS_X = 24;
const CURL_SEGMENTS_Y = 16;
const FOV = 38;
const PADDING = 1.15;
const SHADOW_PEAK_OPACITY = 0.15;
const SPINE_AO_WIDTH_FRAC = 0.07;
const MAX_FOLD_ANGLE = 0.45;  // radians — max diagonal tilt of fold line (~26°)

/**
 * Commit easing: gravity-biased, no overshoot.
 * Slow quadratic start (page lifts against gravity),
 * fast power-curve finish (gravity pulls it down).
 * Never exceeds 1.0 — any overshoot would push curled
 * vertices behind the static page at 180° rotation.
 */
function commitEase(t) {
  if (t < 0.5) {
    const n = t * 2;
    return 0.5 * n * n;
  }
  const n = (t - 0.5) * 2;
  return 0.5 + 0.5 * (1 - Math.pow(1 - n, 2.5));
}

/** Gentle ease-out for cancelled turns. */
function cancelEase(t) {
  return 1 - Math.pow(1 - t, 3);
}

export class PageFlip {
  static RATIOS = {
    A4_portrait: 210/297, A4_landscape: 297/210, A5: 148/210, B5: 176/250,
    square: 1, letter_portrait: 8.5/11, letter_landscape: 11/8.5, custom: 210/297,
  };
  static STIFFNESS = { soft: 0.30, light: 0.15, medium: 0.08, stiff: 0.03 };

  constructor(stage, opts) {
    this.stage = stage;
    this.pages = opts.pages;
    this.onPageChange = opts.onPageChange;
    this.onPageTap = opts.onPageTap;
    this.notebookId = opts.notebookId;
    this.paddingColor = opts.innerColor || '#f8f6f1';
    this.coverBgColor = opts.coverBgColor || '#e8e4dc';
    // Per-view curl stiffness: inner pages and covers can differ.
    this.innerCurl = PageFlip.STIFFNESS[opts.paperType] ?? PageFlip.STIFFNESS.soft;
    this.coverCurl = PageFlip.STIFFNESS[opts.coverPaperType] ?? PageFlip.STIFFNESS.medium;
    this.curlAmount = this.innerCurl;  // active value, updated per-turn in setupTurn
    this.simulateFlip = opts.simulateFlip !== false; // default true (realistic drag)
    this.flipSpeedMul = typeof opts.flipSpeedMultiplier === 'number' ? opts.flipSpeedMultiplier : 1.0;
    this.flipOriginY = typeof opts.flipOriginY === 'number' ? opts.flipOriginY : 0.5;
    this.rtl = opts.rtl || false;
    this.preserveDrawingBuffer = opts.preserveDrawingBuffer || false;
    this.interactive = opts.interactive !== false; // default true

    // Page dimensions
    this.pw = 1.0;
    let ratio = PageFlip.RATIOS[opts.pageRatio];
    if (!ratio && opts.pageRatio?.startsWith('custom_')) {
      const [, w, h] = opts.pageRatio.split('_');
      ratio = parseFloat(w) / parseFloat(h);
    }
    this.ph = this.pw / (ratio || PageFlip.RATIOS.A4_portrait);

    // Build the layout model (pure data — no rendering)
    this.layout = new BookLayout({
      pages: opts.pages,
      rtl: this.rtl,
      blankInsideCovers: opts.blankInsideCovers || false,
      innerColor: this.paddingColor,
      coverBgColor: this.coverBgColor,
    });

    this.currentView = this.layout.findViewForPage(opts.startIndex || 0);
    this.animating = false;
    this.needsRender = true;
    this.disposed = false;

    // Texture cache + ready tracking
    this.textureCache = {};
    this._pendingImages = []; // array of promises that resolve when each texture image finishes decoding

    // Drag state
    this.dragging = false;
    this.dragSide = null;
    this.startX = 0;
    this.progress = 0;
    this._rawProgress = 0;   // unsmoothed target for drag lerp
    this.startTime = 0;
    this._lastDragX = 0;
    this._lastDragTime = 0;

    // Turn meshes
    this.turnGroup = null;
    this.turnFront = null;
    this.turnBack = null;
    this.revealMesh = null;
    this.shadowMesh = null;
    this.leftMesh = null;
    this.rightMesh = null;

    this.init();
    this.frameCamera();
    this.preloadAllTextures();
    this.showView(this.currentView);
    this.emitChange();
    if (this.interactive) this.bindEvents();
    if (this.interactive) this.renderLoop();
  }

  // ─── Scene setup ───

  init() {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, w / h, 0.1, 100);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true, alpha: true, powerPreference: 'high-performance',
      preserveDrawingBuffer: this.preserveDrawingBuffer,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.stage.appendChild(this.renderer.domElement);

    this.book = new THREE.Group();
    this.scene.add(this.book);

    // Spine ambient occlusion — persistent crease shadow
    this._initSpineAO();

    if (this.interactive) {
      this._onResize = () => {
        const w = this.stage.clientWidth, h = this.stage.clientHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.frameCamera();
        this.needsRender = true;
      };
      window.addEventListener('resize', this._onResize);
      // iOS sometimes doesn't fire a proper resize on orientation change
      window.addEventListener('orientationchange', () => {
        // Wait for layout to settle after rotation animation
        setTimeout(this._onResize, 300);
      });
    }
  }

  frameCamera() {
    const fovRad = THREE.MathUtils.degToRad(FOV);
    const distH = (this.ph * PADDING) / (2 * Math.tan(fovRad / 2));
    const distW = (this.pw * 2 * PADDING) / (2 * Math.tan(fovRad / 2) * this.camera.aspect);
    const dist = Math.max(distH, distW);
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);
    this.needsRender = true;
  }

  /** Fraction of canvas width that the book occupies (0..1). */
  getBookWidthFrac() {
    if (!this.camera || !this.renderer) return null;
    this.camera.updateMatrixWorld();
    const left = new THREE.Vector3(-this.pw, 0, 0).project(this.camera);
    const right = new THREE.Vector3(this.pw, 0, 0).project(this.camera);
    // NDC x in [-1, 1], so full width = 2 in NDC. Book width fraction:
    return (right.x - left.x) / 2;
  }

  // ─── Textures ───

  get texW() { return 1024; }
  get texH() { return Math.round(1024 * this.ph / this.pw) || 1024; }

  preloadAllTextures() {
    for (let i = 0; i < this.pages.length; i++) this._getPageTexture(i);
    this._getCoverTexture('front');
    this._getCoverTexture('back');
  }

  /** Get or create a texture for a slot from the layout model */
  _getSlotTexture(slot) {
    if (!slot) return null;
    switch (slot.type) {
      case 'page':   return this._getPageTexture(slot.pageIdx);
      case 'spread': return this._getPageTexture(slot.pageIdx, slot.half);
      case 'cover':  return this._getCoverTexture(slot.side);
      case 'blank':  return this._getBlankTexture(slot.color);
      default:       return null;
    }
  }

  _getPageTexture(pageIdx, half = null) {
    if (pageIdx < 0 || pageIdx >= this.pages.length || !this.pages[pageIdx]) return null;
    const id = this.pages[pageIdx].id;
    const key = half ? `${id}_${half}` : id;
    if (this.textureCache[key]) return this.textureCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = this.texW; canvas.height = this.texH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = this.paddingColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache[key] = tex;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    this._pendingImages.push(new Promise((resolve) => {
      img.onload = () => {
        if (half) this._drawSpreadHalf(ctx, img, canvas.width, canvas.height, half);
        else this._drawContainFit(ctx, img, canvas.width, canvas.height);
        tex.needsUpdate = true;
        this.needsRender = true;
        resolve();
      };
      img.onerror = () => resolve(); // never block on a missing image
    }));
    img.src = `/api/pages/${id}/image`;
    return tex;
  }

  _getCoverTexture(side) {
    const key = `_cover_${side}`;
    if (this.textureCache[key]) return this.textureCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = this.texW; canvas.height = this.texH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = this.coverBgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache[key] = tex;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    this._pendingImages.push(new Promise((resolve) => {
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        tex.needsUpdate = true;
        this.needsRender = true;
        resolve();
      };
      img.onerror = () => resolve();
    }));
    img.src = `/api/notebooks/${this.notebookId}/cover-render/${side}?w=${this.texW}`;
    return tex;
  }

  /**
   * Resolves when every texture image the PageFlip has requested has finished
   * loading (or errored out). Used by VideoCapture to avoid rendering frames
   * before images are decoded.
   */
  texturesReady() {
    return Promise.all(this._pendingImages);
  }

  _getBlankTexture(color) {
    const key = `_blank_${color}`;
    if (this.textureCache[key]) return this.textureCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 64, 64);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache[key] = tex;
    return tex;
  }

  _drawContainFit(ctx, img, cw, ch, bgColor) {
    ctx.fillStyle = bgColor || this.paddingColor;
    ctx.fillRect(0, 0, cw, ch);
    const imgA = img.width / img.height, pageA = cw / ch;
    let dw, dh, dx, dy;
    if (imgA > pageA) { dw = cw; dh = cw / imgA; dx = 0; dy = (ch - dh) / 2; }
    else { dh = ch; dw = ch * imgA; dx = (cw - dw) / 2; dy = 0; }
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  _drawSpreadHalf(ctx, img, cw, ch, half) {
    const srcX = half === 'left' ? 0 : img.width / 2;
    const srcW = img.width / 2, srcH = img.height;
    ctx.fillStyle = this.paddingColor;
    ctx.fillRect(0, 0, cw, ch);
    const cropA = srcW / srcH, pageA = cw / ch;
    let dw, dh, dx, dy;
    if (cropA > pageA) { dw = cw; dh = cw / cropA; dx = 0; dy = (ch - dh) / 2; }
    else { dh = ch; dw = ch * cropA; dx = (cw - dw) / 2; dy = 0; }
    ctx.drawImage(img, srcX, 0, srcW, srcH, dx, dy, dw, dh);
  }

  // ─── Shadow & AO textures ───

  _getShadowTexture() {
    if (this._shadowTex) return this._shadowTex;
    const c = document.createElement('canvas');
    c.width = 128; c.height = 1;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 128, 0);
    // Softer gradient — starts lighter and fades more gradually so the
    // contrast between shadowed and unshadowed halves of the reveal is
    // less visible at the spine.
    g.addColorStop(0, 'rgba(0,0,0,0.14)');
    g.addColorStop(0.4, 'rgba(0,0,0,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 1);
    this._shadowTex = new THREE.CanvasTexture(c);
    return this._shadowTex;
  }

  _getSpineAOTexture() {
    if (this._spineAOTex) return this._spineAOTex;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 1;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.10)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.03)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 1);
    this._spineAOTex = new THREE.CanvasTexture(c);
    return this._spineAOTex;
  }

  _initSpineAO() {
    const aoW = this.pw * SPINE_AO_WIDTH_FRAC;
    const aoTex = this._getSpineAOTexture();
    const makeMat = () => new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, depthWrite: false,
    });

    // Right AO — dark edge on left (at spine), transparent toward right
    this.spineAO_R = new THREE.Mesh(new THREE.PlaneGeometry(aoW, this.ph), makeMat());
    this.spineAO_R.position.set(aoW / 2, 0, 0.0001);
    this.book.add(this.spineAO_R);

    // Left AO — flip UVs so dark edge is on right (at spine)
    this.spineAO_L = new THREE.Mesh(new THREE.PlaneGeometry(aoW, this.ph), makeMat());
    const lUvs = this.spineAO_L.geometry.attributes.uv;
    for (let i = 0; i < lUvs.count; i++) lUvs.setX(i, 1 - lUvs.getX(i));
    lUvs.needsUpdate = true;
    this.spineAO_L.position.set(-aoW / 2, 0, 0.0001);
    this.book.add(this.spineAO_L);
  }

  // ─── Mesh creation (renderer only — no layout logic) ───

  _makeMeshFromSlot(slot, subdivide = false) {
    const segsX = subdivide ? CURL_SEGMENTS_X : 1;
    const segsY = subdivide ? CURL_SEGMENTS_Y : 1;
    const geo = new THREE.PlaneGeometry(this.pw, this.ph, segsX, segsY);
    if (subdivide) geo.userData.origPos = Float32Array.from(geo.attributes.position.array);

    const tex = this._getSlotTexture(slot);
    const mat = new THREE.MeshBasicMaterial({
      color: tex ? 0xffffff : 0xcccccc,
      map: tex || null,
      side: THREE.FrontSide,
    });
    return new THREE.Mesh(geo, mat);
  }

  _positionMesh(mesh, side) {
    mesh.position.set(side === 'left' ? -this.pw / 2 : this.pw / 2, 0, 0);
  }

  // ─── Show a view (from the model) ───

  clearView() {
    for (const m of [this.leftMesh, this.rightMesh]) {
      if (m) { this.book.remove(m); m.geometry.dispose(); m.material.dispose(); }
    }
    this.leftMesh = this.rightMesh = null;
  }

  showView(viewIdx) {
    this.clearView();
    const view = this.layout.get(viewIdx);
    if (!view) return;

    if (view.left) {
      this.leftMesh = this._makeMeshFromSlot(view.left);
      this._positionMesh(this.leftMesh, 'left');
      this.book.add(this.leftMesh);
    }
    if (view.right) {
      this.rightMesh = this._makeMeshFromSlot(view.right);
      this._positionMesh(this.rightMesh, 'right');
      this.book.add(this.rightMesh);
    }
    this.needsRender = true;
  }

  // ─── Turn animation ───

  setupTurn(side) {
    this.dragSide = side;
    this.progress = 0;

    const turnInfo = this.layout.getTurnInfo(this.currentView, side);
    if (!turnInfo) return;
    this._turnInfo = turnInfo;

    // Use cover stiffness if either face of the turning leaf is a cover.
    const turningCover = turnInfo.turnSlot?.type === 'cover'
      || turnInfo.backSlot?.type === 'cover';
    this.curlAmount = turningCover ? this.coverCurl : this.innerCurl;

    // Remove only the page being turned — the non-turning side stays
    // visible during the animation and switches when showView runs at completion.
    if (side === 'right' && this.rightMesh) this.book.remove(this.rightMesh);
    if (side === 'left' && this.leftMesh) this.book.remove(this.leftMesh);

    // Reveal page (skip for cover destinations)
    if (turnInfo.revealSlot) {
      this.revealMesh = this._makeMeshFromSlot(turnInfo.revealSlot);
      this._positionMesh(this.revealMesh, turnInfo.revealSide);
      this.revealMesh.position.z = -0.0005;
      this.revealMesh.material.side = THREE.DoubleSide;
      this.revealMesh.visible = false; // hidden until turn opens enough
      this.book.add(this.revealMesh);

      // Shadow on reveal page — dark at spine, fades outward
      const shadowW = this.pw * 0.55;
      this.shadowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(shadowW, this.ph),
        new THREE.MeshBasicMaterial({
          map: this._getShadowTexture(), transparent: true,
          opacity: 0, depthWrite: false,
        }),
      );
      const shadowX = turnInfo.revealSide === 'left'
        ? -this.pw + shadowW / 2  // left page, dark edge at right (spine)
        : this.pw - shadowW / 2;  // right page, dark edge at left (spine)
      this.shadowMesh.position.set(shadowX, 0, -0.0002);
      // For left-side reveal, flip gradient so dark is on right
      if (turnInfo.revealSide === 'left') {
        const uvs = this.shadowMesh.geometry.attributes.uv;
        for (let i = 0; i < uvs.count; i++) uvs.setX(i, 1 - uvs.getX(i));
        uvs.needsUpdate = true;
      }
      this.book.add(this.shadowMesh);
    }

    // Turn group
    this.turnGroup = new THREE.Group();
    this.book.add(this.turnGroup);
    const xOff = side === 'right' ? this.pw / 2 : -this.pw / 2;

    // Front (current page content)
    this.turnFront = this._makeMeshFromSlot(turnInfo.turnSlot, true);
    this.turnFront.material.side = THREE.FrontSide;
    this.turnFront.position.set(xOff, 0, 0.001);
    this.turnGroup.add(this.turnFront);

    // Back (next page content)
    this.turnBack = this._makeMeshFromSlot(turnInfo.backSlot, true);
    this.turnBack.material.side = THREE.BackSide;
    this.turnBack.position.set(xOff, 0, 0.0005);
    const uvs = this.turnBack.geometry.attributes.uv;
    for (let i = 0; i < uvs.count; i++) uvs.setX(i, 1 - uvs.getX(i));
    uvs.needsUpdate = true;
    this.turnGroup.add(this.turnBack);
  }

  applyTurn(p) {
    if (!this.turnGroup) return;

    const rp = Math.max(0, Math.min(1, p));
    const right = this.dragSide === 'right';
    const dragY = this._dragYNorm ?? 0.5;

    this.turnGroup.rotation.y = 0;
    const sign = right ? 1 : -1;

    // ── Cylinder wrap model (Hong et al. 2004 / GMPageCurl) ──
    // The page wraps around a cylinder whose axis lies along the fold line.
    // Three zones per vertex based on distance d from the fold line:
    //   d < 0           → flat on book (unchanged)
    //   0 <= d < π·r    → wrapping on cylinder
    //   d >= π·r        → flat "roof" on the far side at z=2r

    // Cylinder radius INVERSE to curlAmount (floppier paper bends tighter).
    // Soft paper: small r → tight, visible "triangle curl" near the fold.
    // Stiff paper: large r → wide gentle arc.
    // Radius shrinks to 0 at rp=0 and rp=1 so the page lands flat.
    const rMax = this.pw * 0.025 / this.curlAmount;
    const r = rMax * Math.sqrt(Math.sin(rp * Math.PI));
    const halfCirc = Math.PI * r;

    // Stiffness blend: 0 = rigid door-hinge rotation, 1 = full cylinder wrap
    // STIFFNESS table: soft=0.13, light=0.08, medium=0.05, stiff=0.02
    // Stiffer paper → more rigid rotation (no curl), softer → more wrap.
    const S = PageFlip.STIFFNESS;
    const stiffnessBlend = Math.max(0, Math.min(1,
      (this.curlAmount - S.stiff) / (S.soft - S.stiff)
    ));

    // Rigid rotation angle (for the door-hinge component)
    const rigidTheta = -sign * rp * Math.PI;
    const cosR = Math.cos(rigidTheta);
    const sinR = Math.sin(rigidTheta);

    // ── Fold tilt (phi) decreases from initial to 0 as rp goes 0→1 ──
    // This is the key fix for spine anchoring: at rp=1, phi=0 means the
    // fold is vertical (aligned with the spine), so ALL spine vertices
    // have dOut=0 and stay anchored. During mid-animation, phi is partly
    // tilted for the visible diagonal fold.
    //
    // phi_init magnitude matches the page's diagonal angle, so a full
    // corner drag (dragY=0 or 1) produces a fold that aligns with the
    // page's true corner-to-opposite-spine diagonal.
    const maxTilt = Math.atan2(this.ph, this.pw); // full page diagonal
    const phi_init = (0.5 - dragY) * 2 * maxTilt;
    const phi = phi_init * (1 - rp);
    const outX = sign * Math.cos(phi);
    const outY = Math.sin(phi);
    const perpX = -outY;
    const perpY = outX;

    // Sweep foldPointX such that:
    //   rp=0: fold passes through the grabbed corner (dOut=0 at corner)
    //   rp=1: fold at the spine (foldPointX=0), vertical (phi=0)
    // The initial foldPointX accounts for the tilt so the corner is exactly
    // on the fold line at rp=0 (about to start curling).
    const cornerY = phi_init >= 0 ? this.ph / 2 : -this.ph / 2;
    const startX_abs = this.pw + Math.abs(cornerY * Math.tan(phi_init));
    const startX = sign * startX_abs;
    const foldPointX = startX * (1 - rp);
    const foldPointY = 0;

    const xOff = right ? this.pw / 2 : -this.pw / 2;

    for (const mesh of [this.turnFront, this.turnBack]) {
      const geo = mesh.geometry;
      const orig = geo.userData.origPos;
      if (!orig) continue;
      const pos = geo.attributes.position;

      for (let i = 0; i < pos.count; i++) {
        const ox = orig[i * 3];
        const oy = orig[i * 3 + 1];

        // World position (before deformation)
        const bx = ox + xOff;
        const by = oy;

        // Vector from fold point to vertex
        const dx = bx - foldPointX;
        const dy = by - foldPointY;

        // Project onto outward and fold-parallel axes
        const dOut = dx * outX + dy * outY;    // positive = outer side of fold
        const dPerp = dx * perpX + dy * perpY; // along the fold line

        // Determine new outward distance and z based on zone
        let newDOut, newZ;
        if (dOut <= 0) {
          // Flat floor
          newDOut = dOut;
          newZ = 0;
        } else if (dOut < halfCirc) {
          // Wrapping on cylinder
          const theta = dOut / r;
          newDOut = r * Math.sin(theta);
          newZ = r * (1 - Math.cos(theta));
        } else {
          // Flat roof on far side
          newDOut = -(dOut - halfCirc);
          newZ = 2 * r;
        }

        // Cylinder-wrap reconstructed world position
        const wrapBx = foldPointX + newDOut * outX + dPerp * perpX;
        const wrapBy = foldPointY + newDOut * outY + dPerp * perpY;
        const wrapBz = newZ;

        // Rigid-rotation world position (door hinge around Y-axis at x=0)
        const rigidBx = bx * cosR;
        const rigidBy = by;
        const rigidBz = -bx * sinR;

        // Blend based on stiffness (stiff → rigid hinge, soft → full wrap)
        const finalBx = rigidBx + (wrapBx - rigidBx) * stiffnessBlend;
        const finalBy = rigidBy + (wrapBy - rigidBy) * stiffnessBlend;
        const finalBz = rigidBz + (wrapBz - rigidBz) * stiffnessBlend;

        // Convert back to mesh-local
        pos.setXYZ(i, finalBx - xOff, finalBy, finalBz);
      }
      pos.needsUpdate = true;
    }

    if (this.revealMesh) this.revealMesh.visible = rp > 0.05;
    if (this.shadowMesh) {
      this.shadowMesh.visible = rp > 0.05;
      this.shadowMesh.material.opacity = Math.sin(rp * Math.PI) * SHADOW_PEAK_OPACITY;
    }

    this.turnGroup.position.z = 0.002;
    this.needsRender = true;
  }

  cleanupTurn() {
    if (this.turnGroup) {
      this.book.remove(this.turnGroup);
      this.turnFront?.geometry.dispose(); this.turnFront?.material.dispose();
      this.turnBack?.geometry.dispose(); this.turnBack?.material.dispose();
      this.turnGroup = null; this.turnFront = null; this.turnBack = null;
    }
    if (this.revealMesh) {
      this.book.remove(this.revealMesh);
      this.revealMesh.geometry.dispose(); this.revealMesh.material.dispose();
      this.revealMesh = null;
    }
    if (this.shadowMesh) {
      this.book.remove(this.shadowMesh);
      this.shadowMesh.geometry.dispose(); this.shadowMesh.material.dispose();
      this.shadowMesh = null;
    }
    this._turnInfo = null;
  }

  // ─── Events ───

  bindEvents() {
    const c = this.renderer.domElement;
    const MOUSE_TAP_THRESHOLD = 10;
    const TOUCH_TAP_THRESHOLD = 18; // fingers are less precise than mice
    const TAP_TIME = 300;

    c.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        this._tapThreshold = TOUCH_TAP_THRESHOLD;
        this.pointerDown(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: true });
    c.addEventListener('touchmove', (e) => {
      if (this.dragging) { e.preventDefault(); this.pointerMove(e.touches[0].clientX, e.touches[0].clientY); }
    }, { passive: false });
    c.addEventListener('touchend', () => this.pointerUp());
    c.addEventListener('touchcancel', () => this.pointerUp());

    c.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this._tapThreshold = MOUSE_TAP_THRESHOLD;
      this.pointerDown(e.clientX, e.clientY);
      this._mm = (ev) => this.pointerMove(ev.clientX, ev.clientY);
      this._mu = () => { this.pointerUp(); document.removeEventListener('mousemove', this._mm); document.removeEventListener('mouseup', this._mu); };
      document.addEventListener('mousemove', this._mm);
      document.addEventListener('mouseup', this._mu);
    });

    this._onKey = (e) => {
      // Arrow keys follow physical screen direction.
      // LTR: → physically forward = next. RTL: → physically backward = prev.
      if (e.key === 'ArrowRight') { e.preventDefault(); this.rtl ? this.prev() : this.next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.rtl ? this.next() : this.prev(); }
      else if (e.key === 'Escape') this.onPageChange?.(-1);
    };
    document.addEventListener('keydown', this._onKey);
    // _tapThreshold is set per-input (mouse/touch) in the handlers above
    this._tapThreshold = MOUSE_TAP_THRESHOLD; // default
    this._tapTime = TAP_TIME;
  }

  pointerDown(x, y) {
    if (this.animating) return;
    this._downX = x;
    this._downY = y || 0;
    this._downTime = Date.now();
    this._didDrag = false;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const mid = rect.left + rect.width / 2;

    // Determine side: in RTL, screen-left = book-right (forward)
    const clickedScreenRight = x > mid;
    const fwdSide = this.rtl ? 'left' : 'right';
    const bwdSide = this.rtl ? 'right' : 'left';
    const isForward = this.rtl ? !clickedScreenRight : clickedScreenRight;

    if (isForward && this.currentView < this.layout.length - 1) this.dragSide = fwdSide;
    else if (!isForward && this.currentView > 0) this.dragSide = bwdSide;
    else { this.dragSide = isForward ? fwdSide : bwdSide; }

    // Project the book's actual edges + corners to screen space so that
    // edge detection and dragY work relative to the BOOK, not the canvas.
    // In landscape on mobile, the canvas is much wider than the book, so
    // fractions relative to canvas miss the book's actual edges.
    const leftEdge = new THREE.Vector3(-this.pw, 0, 0).project(this.camera);
    const rightEdge = new THREE.Vector3(this.pw, 0, 0).project(this.camera);
    const topEdge = new THREE.Vector3(0, this.ph / 2, 0).project(this.camera);
    const bottomEdge = new THREE.Vector3(0, -this.ph / 2, 0).project(this.camera);
    const bookLeftPx = (leftEdge.x + 1) / 2 * rect.width + rect.left;
    const bookRightPx = (rightEdge.x + 1) / 2 * rect.width + rect.left;
    const bookTopPx = (1 - topEdge.y) / 2 * rect.height + rect.top;
    const bookBottomPx = (1 - bottomEdge.y) / 2 * rect.height + rect.top;
    const bookWidthPx = bookRightPx - bookLeftPx;
    const bookHeightPx = bookBottomPx - bookTopPx;

    // dragY normalized to book (0 = top of book, 1 = bottom)
    this._dragYNorm = Math.max(0, Math.min(1, (y - bookTopPx) / Math.max(1, bookHeightPx)));

    // Edge-only drag: only outer ~25% of each page side initiates a flip.
    // Fraction relative to the BOOK, not the canvas.
    const fracOfBook = (x - bookLeftPx) / Math.max(1, bookWidthPx);
    this._edgeStart = fracOfBook >= 0 && fracOfBook <= 1
      && (fracOfBook < 0.25 || fracOfBook > 0.75);

    // Precompute outward direction in SCREEN coords for the progress
    // projection. Screen y is flipped from world y (down = positive in screen),
    // so we negate outY when projecting the drag vector.
    const maxTilt = 0.35;
    const phi = (0.5 - this._dragYNorm) * 2 * maxTilt;
    const dragRight = this.dragSide === 'right';
    const sign = dragRight ? 1 : -1;
    this._outScreenX = sign * Math.cos(phi);
    this._outScreenY = -Math.sin(phi); // screen-space: negative world y

    this.dragging = true;
    this.startX = x;
    this.startY = y || 0;
    this.progress = 0;
    this._rawProgress = 0;
    this._lastRawP = 0;
    this._dragVelocity = 0;
    this._lastDragTime = performance.now();
    this.startTime = Date.now();
  }

  pointerMove(x, y) {
    if (!this.dragging) return;
    const dx = x - this.startX;
    const dy = (y ?? this.startY) - this.startY;
    const dragLen = Math.hypot(dx, dy);
    this._lastDx = dx;
    this._lastDy = dy;

    if (!this._didDrag && dragLen > this._tapThreshold) {
      this._didDrag = true;
      // Simple-swipe mode: skip all the drag-curl setup; just note the swipe.
      // We'll trigger next()/prev() in pointerUp based on final direction.
      if (!this.simulateFlip) {
        return;
      }
      // Realistic mode: reject drags that don't start from the outer edges
      if (!this._edgeStart) {
        this.dragging = false;
        return;
      }
      const isFwd = this.rtl ? this.dragSide === 'left' : this.dragSide === 'right';
      if ((isFwd && this.currentView >= this.layout.length - 1) ||
          (!isFwd && this.currentView <= 0)) return;
      this.setupTurn(this.dragSide);
    }
    if (!this._didDrag) return;
    // In simple-swipe mode, don't deform the page live — just wait for release
    if (!this.simulateFlip) return;

    // Progress = drag vector projected onto outward direction (fixed at
    // pointerDown from dragY). Vertical drag contributes via _outScreenY,
    // but the fold direction itself doesn't shift with the live mouse —
    // that's how we get the "constrained by paper physics" feel.
    const half = this.renderer.domElement.clientWidth / 2;
    const proj = dx * this._outScreenX + dy * this._outScreenY;
    this._rawProgress = Math.max(0, Math.min(1, -proj / half));

    // Exponential smoothing — gives the page perceived mass
    this.progress += (this._rawProgress - this.progress) * 0.35;

    const now = performance.now();
    this._dragVelocity = Math.abs(this._rawProgress - this._lastRawP) / Math.max(now - this._lastDragTime, 1) * 1000;
    this._lastRawP = this._rawProgress;
    this._lastDragTime = now;

    this.applyTurn(this.progress);
  }

  pointerUp() {
    if (!this.dragging) return;
    this.dragging = false;

    // Tap detection — open fullscreen image viewer for pages or spreads
    if (!this._didDrag && (Date.now() - this._downTime) < this._tapTime) {
      const view = this.layout.get(this.currentView);
      const slot = this.dragSide === 'right' ? view?.right : view?.left;
      const tappable = slot?.type === 'page' || slot?.type === 'spread';
      if (tappable && this.onPageTap) this.onPageTap(slot.pageIdx);
      return;
    }
    if (!this._didDrag) return;

    // Simple-swipe mode: trigger prev/next based on swipe direction
    if (!this.simulateFlip) {
      const dx = this._lastDx || 0;
      const dy = this._lastDy || 0;
      // Only count if horizontal motion is dominant and beyond a threshold
      const SWIPE_THRESHOLD = 40;
      if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) {
          // Swipe left: for LTR → next; for RTL → prev
          this.rtl ? this.prev() : this.next();
        } else {
          // Swipe right: for LTR → prev; for RTL → next
          this.rtl ? this.next() : this.prev();
        }
      }
      return;
    }

    const vel = this._dragVelocity || (Math.abs(this.progress) / Math.max(Date.now() - this.startTime, 1) * 1000);
    if (this.progress > 0.25 || (this.progress > 0.08 && vel > 0.5)) {
      this.commitTurn(this.progress, vel);
    } else {
      this.cancelTurn(this.progress);
    }
  }

  // ─── Animation ───

  animateTo(from, to, duration, onDone, ease) {
    this.animating = true;
    const start = performance.now();
    ease = ease || ((t) => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2, 3) / 2);
    const tick = (now) => {
      if (this.disposed) return;
      const t = Math.min(1, (now - start) / duration);
      this.applyTurn(from + (to - from) * ease(t));
      if (t < 1) requestAnimationFrame(tick); else onDone();
    };
    requestAnimationFrame(tick);
  }

  commitTurn(from = 0, velocity = 0) {
    // Fast flicks → short duration; slow drags → longer
    const remaining = 1 - from;
    const baseDuration = remaining * 600 * this.flipSpeedMul;
    const velScale = velocity > 2 ? 0.4 : velocity > 1 ? 0.6 : velocity > 0.5 ? 0.8 : 1;
    const duration = Math.max(180, baseDuration * velScale);

    this.animateTo(from, 1, duration, () => {
      // Show new view FIRST — turn meshes at z=0.002 cover the swap.
      // Then cleanup removes them, revealing the new static meshes already in place.
      const isFwd = this.rtl ? this.dragSide === 'left' : this.dragSide === 'right';
      this.currentView += isFwd ? 1 : -1;
      this.currentView = Math.max(0, Math.min(this.currentView, this.layout.length - 1));
      this.showView(this.currentView);
      this.cleanupTurn();
      // Force immediate render so the renderLoop can't show an intermediate state
      this.renderer.render(this.scene, this.camera);
      this.animating = false;
      this.emitChange();
    }, commitEase);
  }

  cancelTurn(from = 0) {
    this.animateTo(from, 0, Math.max(200, from * 400), () => {
      this.cleanupTurn();
      if (this.dragSide === 'right' && this.rightMesh) this.book.add(this.rightMesh);
      else if (this.dragSide === 'left' && this.leftMesh) this.book.add(this.leftMesh);
      this.animating = false;
      this.needsRender = true;
    }, cancelEase);
  }

  prev() {
    if (this.animating || this.currentView <= 0) return;
    const s = this.rtl ? 'right' : 'left';
    this.dragSide = s; this._dragYNorm = this.flipOriginY;
    this.setupTurn(s); this.commitTurn(0);
  }

  next() {
    if (this.animating || this.currentView >= this.layout.length - 1) return;
    const s = this.rtl ? 'left' : 'right';
    this.dragSide = s; this._dragYNorm = this.flipOriginY;
    this.setupTurn(s); this.commitTurn(0);
  }

  // ─── Render ───

  renderLoop() {
    if (this.disposed) return;
    if (this.needsRender || this.animating || this.dragging) {
      this.renderer.render(this.scene, this.camera);
      this.needsRender = false;
    }
    requestAnimationFrame(() => this.renderLoop());
  }

  emitChange() {
    const info = this.layout.getPageIndices(this.currentView);
    if (info.label) {
      this.onPageChange?.(null, null, this.currentView, this.layout.length, info.label);
    } else {
      this.onPageChange?.(info.left, info.right, this.currentView, this.layout.length);
    }
  }

  destroy() {
    this.disposed = true;
    if (this._onKey) document.removeEventListener('keydown', this._onKey);
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    if (this._mm) document.removeEventListener('mousemove', this._mm);
    if (this._mu) document.removeEventListener('mouseup', this._mu);
    this.cleanupTurn();
    this.clearView();
    // Spine AO
    for (const m of [this.spineAO_L, this.spineAO_R]) {
      if (m) { this.book.remove(m); m.geometry.dispose(); m.material.dispose(); }
    }
    if (this._spineAOTex) this._spineAOTex.dispose();
    if (this._shadowTex) this._shadowTex.dispose();
    for (const tex of Object.values(this.textureCache)) tex.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
