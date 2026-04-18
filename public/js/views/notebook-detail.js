import api from '../api.js';
import { BG_PRESETS } from '../components/video-capture.js';
import {
  DEFAULT_INNER_COLOR, DEFAULT_COVER_BG_COLOR,
  DEFAULT_TITLE_COLOR, DEFAULT_VIDEO_BG_COLOR,
} from '../defaults.js';
import { bindModal } from '../modal.js';

export async function renderNotebookDetail(root, notebookId) {
  root.innerHTML = `
    <div class="header">
      <a href="#/" class="header-back">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M12 4L6 10L12 16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Notebooks
      </a>
      <div class="detail-actions" id="actions"></div>
    </div>
    <div id="detail-body" style="display:grid;place-items:center;padding:40px;flex:1"><div class="spinner"></div></div>
  `;

  let notebook;
  try {
    notebook = await api.get(`/api/notebooks/${notebookId}`);
  } catch {
    root.innerHTML = '<div class="empty-state"><p>Notebook not found.</p></div>';
    return;
  }

  // Header actions
  const actions = document.getElementById('actions');
  actions.innerHTML = `
    <button class="btn btn-secondary btn-sm" id="btn-record" title="Record Video">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
    </button>
    <div style="position:relative;display:inline-block">
      <button class="btn btn-secondary btn-sm" id="btn-export" title="Export" aria-haspopup="true" aria-expanded="false">
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
</button>
      <div id="export-menu" class="hidden" role="menu" aria-label="Export options" style="position:absolute;right:0;top:100%;margin-top:4px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow-lg);z-index:50;min-width:200px;white-space:nowrap">
        <button class="export-option" id="btn-export-zip" role="menuitem" style="display:block;width:100%;text-align:left;padding:10px 14px;border:none;background:none;cursor:pointer;font-size:0.85rem"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/></svg>Raw Images (ZIP)</button>
        <button class="export-option" id="btn-export-pdf" role="menuitem" style="display:block;width:100%;text-align:left;padding:10px 14px;border:none;background:none;cursor:pointer;font-size:0.85rem;border-top:1px solid var(--border)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>Raw Pages (PDF)</button>
        <button class="export-option" id="btn-export-book" role="menuitem" style="display:block;width:100%;text-align:left;padding:10px 14px;border:none;background:none;cursor:pointer;font-size:0.85rem;border-top:1px solid var(--border)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>Book Format (PDF)</button>
      </div>
    </div>
    <button class="btn btn-secondary btn-sm" id="btn-edit" title="Settings">
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
</button>
    <button class="btn btn-danger btn-sm" id="btn-delete" title="Delete notebook">
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
</button>
  `;

  actions.querySelector('#btn-edit').onclick = () => showEditModal(notebook);
  actions.querySelector('#btn-delete').onclick = () => confirmDelete(notebook);

  const exportBtn = actions.querySelector('#btn-export');
  const exportMenu = actions.querySelector('#export-menu');
  exportBtn.onclick = (e) => {
    e.stopPropagation();
    const isHidden = exportMenu.classList.toggle('hidden');
    exportBtn.setAttribute('aria-expanded', !isHidden);
  };
  document.addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    exportBtn.setAttribute('aria-expanded', 'false');
  }, { once: false });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !exportMenu.classList.contains('hidden')) {
      exportMenu.classList.add('hidden');
      exportBtn.setAttribute('aria-expanded', 'false');
      exportBtn.focus();
    }
  });
  actions.querySelector('#btn-export-zip').onclick = () => {
    exportMenu.classList.add('hidden');
    window.open(`/api/notebooks/${notebook.id}/export/zip`, '_blank');
  };
  actions.querySelector('#btn-export-pdf').onclick = () => {
    exportMenu.classList.add('hidden');
    window.open(`/api/notebooks/${notebook.id}/export/pdf`, '_blank');
  };
  actions.querySelector('#btn-export-book').onclick = () => {
    exportMenu.classList.add('hidden');
    window.open(`/api/notebooks/${notebook.id}/export/pdf-book`, '_blank');
  };

  actions.querySelector('#btn-record').onclick = () => startVideoRecording(notebook);

  renderPages(notebook);
}

function renderPages(notebook) {
  const body = document.getElementById('detail-body');
  body.style.cssText = 'flex:1;overflow:hidden;'; // clear spinner styles

  body.innerHTML = `
    <div class="detail-page-header">
      <div style="flex:1;min-width:0;">
        <h2>${esc(notebook.name)}</h2>
        <p>${notebook.pages.length} page${notebook.pages.length !== 1 ? 's' : ''}</p>
      </div>
      <button class="btn btn-secondary btn-sm" id="btn-edit-pages" title="Edit pages">Edit</button>
    </div>
    <div class="page-grid" id="page-grid"></div>
  `;

  const editBtn = document.getElementById('btn-edit-pages');
  editBtn.onclick = () => {
    const grid = document.getElementById('page-grid');
    const editing = grid.classList.toggle('edit-mode');
    editBtn.textContent = editing ? 'Done' : 'Edit';
  };

  const grid = document.getElementById('page-grid');

  // Upload zone — first item in the grid
  const uploadZone = document.createElement('div');
  uploadZone.className = 'upload-zone';
  uploadZone.innerHTML = `<span>+ Add Pages</span>`;
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/jpeg,image/png,image/webp,application/pdf';
  fileInput.multiple = true;
  fileInput.className = 'hidden';
  body.appendChild(fileInput);

  uploadZone.onclick = () => fileInput.click();
  uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('dragover'); });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files, notebook);
  });
  grid.appendChild(uploadZone);

  fileInput.onchange = () => { if (fileInput.files.length) handleFiles(fileInput.files, notebook); };

  // Render existing pages
  let dragSrcId = null;

  for (const page of notebook.pages) {
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    thumb.draggable = true;
    thumb.dataset.pageId = page.id;

    const idx = notebook.pages.indexOf(page);
    if (page.spread) thumb.classList.add('spread');
    thumb.innerHTML = `
      <img src="/api/pages/${page.id}/thumbnail" alt="Page ${idx + 1}" loading="lazy">
      <div class="page-number">${page.spread ? '2-up · ' : ''}${idx + 1}</div>
      <button class="insert-blank" title="Insert blank page before">+</button>
      <button class="spread-toggle" title="Toggle 2-page spread">${page.spread ? '1x' : '2x'}</button>
      <button class="move-left" title="Move earlier">◀</button>
      <button class="move-right" title="Move later">▶</button>
      <button class="delete-page" title="Delete page">&times;</button>
    `;

    // Click to open viewer (fires on the thumb itself; child buttons
    // call e.stopPropagation() so they don't bubble up to this handler).
    thumb.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      window.location.hash = `#/notebook/${notebook.id}/view/${idx}`;
    });

    // Insert blank page before this page
    thumb.querySelector('.insert-blank').onclick = async (e) => {
      e.stopPropagation();
      await api.post(`/api/notebooks/${notebook.id}/blank-page`, { before: page.id });
      renderNotebookDetailRefresh(notebook.id);
    };

    // Toggle spread
    thumb.querySelector('.spread-toggle').onclick = async (e) => {
      e.stopPropagation();
      await api.put(`/api/pages/${page.id}/spread`, { spread: !page.spread });
      renderNotebookDetailRefresh(notebook.id);
    };

    // Move page — ◀/▶ follow physical direction, not logical.
    // In LTR: ◀ = earlier, ▶ = later.  In RTL: ◀ = later, ▶ = earlier.
    const isRtl = !!notebook.rtl;
    thumb.querySelector('.move-left').onclick = async (e) => {
      e.stopPropagation();
      const moveEarlier = !isRtl;
      if (moveEarlier && idx === 0) return;
      if (!moveEarlier && idx >= notebook.pages.length - 1) return;
      const ids = notebook.pages.map(p => p.id);
      const swapIdx = moveEarlier ? idx - 1 : idx + 1;
      [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
      await api.put(`/api/notebooks/${notebook.id}/pages/reorder`, { order: ids });
      renderNotebookDetailRefresh(notebook.id);
    };
    thumb.querySelector('.move-right').onclick = async (e) => {
      e.stopPropagation();
      const moveEarlier = isRtl;
      if (moveEarlier && idx === 0) return;
      if (!moveEarlier && idx >= notebook.pages.length - 1) return;
      const ids = notebook.pages.map(p => p.id);
      const swapIdx = moveEarlier ? idx - 1 : idx + 1;
      [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
      await api.put(`/api/notebooks/${notebook.id}/pages/reorder`, { order: ids });
      renderNotebookDetailRefresh(notebook.id);
    };

    // Delete page
    thumb.querySelector('.delete-page').onclick = async (e) => {
      e.stopPropagation();
      const ok = await showConfirm(`Delete page ${idx + 1}?`);
      if (!ok) return;
      await api.del(`/api/pages/${page.id}`);
      renderNotebookDetailRefresh(notebook.id);
    };

    // Drag reorder
    thumb.addEventListener('dragstart', (e) => {
      dragSrcId = page.id;
      thumb.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    thumb.addEventListener('dragend', () => {
      thumb.classList.remove('dragging');
      dragSrcId = null;
      grid.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
    });
    thumb.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (dragSrcId && dragSrcId !== page.id) {
        thumb.classList.add('drag-over');
      }
    });
    thumb.addEventListener('dragleave', () => thumb.classList.remove('drag-over'));
    thumb.addEventListener('drop', async (e) => {
      e.preventDefault();
      thumb.classList.remove('drag-over');
      if (!dragSrcId || dragSrcId === page.id) return;

      // Compute new order
      const ids = notebook.pages.map(p => p.id);
      const fromIdx = ids.indexOf(dragSrcId);
      const toIdx = ids.indexOf(page.id);
      ids.splice(fromIdx, 1);
      ids.splice(toIdx, 0, dragSrcId);

      await api.put(`/api/notebooks/${notebook.id}/pages/reorder`, { order: ids });
      renderNotebookDetailRefresh(notebook.id);
    });

    grid.appendChild(thumb);
  }

  // Scroll to page from viewer exit (e.g., ?page=5)
  const hashQuery = window.location.hash.split('?')[1];
  if (hashQuery) {
    const params = new URLSearchParams(hashQuery);
    const pageNum = parseInt(params.get('page'));
    if (!isNaN(pageNum)) {
      const target = grid.children[pageNum + 1]; // +1 for upload zone at index 0
      if (target) {
        requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('page-highlight');
          target.addEventListener('animationend', () => target.classList.remove('page-highlight'), { once: true });
        });
      }
    }
  }
}

async function handleFiles(files, notebook) {
  const uploadZone = document.querySelector('.upload-zone');
  const originalHtml = uploadZone.innerHTML;
  uploadZone.innerHTML = `
    <div class="spinner" style="margin:auto"></div>
    <span style="font-size:0.75rem;color:var(--text-secondary);text-align:center;display:block;margin-top:4px" id="upload-status">Uploading...</span>
    <div style="width:80%;height:4px;background:var(--border);border-radius:2px;margin:6px auto 0;overflow:hidden" id="upload-bar-bg">
      <div id="upload-bar" style="width:0%;height:100%;background:var(--accent);border-radius:2px;transition:width 0.3s"></div>
    </div>
  `;

  try {
    const result = await api.upload(`/api/notebooks/${notebook.id}/pages`, files);

    // If a background job was created, poll for progress
    if (result.job) {
      const jobId = result.job.id;
      const status = document.getElementById('upload-status');
      const bar = document.getElementById('upload-bar');

      while (true) {
        await new Promise(r => setTimeout(r, 2000));
        try {
          const job = await api.get(`/api/jobs/${jobId}`);
          const pct = job.total > 0 ? Math.round((job.progress / job.total) * 100) : 0;
          if (status) status.textContent = `Processing PDF: ${job.progress} / ${job.total} pages`;
          if (bar) bar.style.width = `${pct}%`;

          if (job.status === 'completed' || job.status === 'failed') {
            if (job.status === 'failed') alert(`PDF import failed: ${job.error}`);
            break;
          }
        } catch { break; }
      }
    }
  } catch (err) {
    alert('Upload failed: ' + err.message);
  }

  renderNotebookDetailRefresh(notebook.id);
}

function renderNotebookDetailRefresh(id) {
  renderNotebookDetail(document.getElementById('app'), id);
}

function showEditModal(notebook) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const isCustom = notebook.page_ratio?.startsWith('custom_');
  const presets = [
    ['A4_portrait', 'A4 Portrait'],
    ['A4_landscape', 'A4 Landscape'],
    ['A5', 'A5'],
    ['B5', 'B5'],
    ['square', 'Square'],
    ['letter_portrait', 'US Letter Portrait'],
    ['letter_landscape', 'US Letter Landscape'],
    ['custom', 'Custom...'],
  ];
  const ratioOptions = presets.map(([v, l]) => {
    const selected = isCustom ? v === 'custom' : notebook.page_ratio === v;
    return `<option value="${v}" ${selected ? 'selected' : ''}>${l}</option>`;
  }).join('');

  let customW = '', customH = '';
  if (isCustom) {
    const parts = notebook.page_ratio.split('_');
    customW = parts[1] || '';
    customH = parts[2] || '';
  }

  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-body">
      <h2>Edit Notebook</h2>

      <div class="modal-section">
        <div class="modal-section-title">Basic</div>
        <label for="edit-name">Name</label>
        <input type="text" id="edit-name" value="${esc(notebook.name)}">
        <label for="edit-ratio">Page Ratio</label>
        <select id="edit-ratio">${ratioOptions}</select>
        <div id="edit-custom-fields" class="${isCustom ? '' : 'hidden'}">
          <div class="custom-ratio-row">
            <input type="number" id="edit-custom-w" placeholder="Width" min="1" value="${customW}">
            <span>:</span>
            <input type="number" id="edit-custom-h" placeholder="Height" min="1" value="${customH}">
          </div>
        </div>
      </div>

      <div class="modal-section">
        <div class="modal-section-title">Appearance</div>
        <label for="edit-color">Inner/Padding Color</label>
        <div class="color-field">
          <input type="color" id="edit-color" value="${notebook.inner_color || DEFAULT_INNER_COLOR}">
          <input type="text" id="edit-color-hex" value="${notebook.inner_color || DEFAULT_INNER_COLOR}" maxlength="7">
        </div>
        <label for="edit-cover-bg">Cover Background</label>
        <div class="color-field">
          <input type="color" id="edit-cover-bg" value="${notebook.cover_bg_color || DEFAULT_COVER_BG_COLOR}">
          <input type="text" id="edit-cover-bg-hex" value="${notebook.cover_bg_color || DEFAULT_COVER_BG_COLOR}" maxlength="7">
        </div>
        <label for="edit-paper-type">Inner Paper</label>
        <select id="edit-paper-type">
          <option value="soft" ${(notebook.paper_type || 'soft') === 'soft' ? 'selected' : ''}>Soft</option>
          <option value="light" ${notebook.paper_type === 'light' ? 'selected' : ''}>Light</option>
          <option value="medium" ${notebook.paper_type === 'medium' ? 'selected' : ''}>Medium</option>
          <option value="stiff" ${notebook.paper_type === 'stiff' ? 'selected' : ''}>Stiff</option>
        </select>
        <label for="edit-cover-paper-type">Cover Paper</label>
        <select id="edit-cover-paper-type">
          <option value="soft" ${notebook.cover_paper_type === 'soft' ? 'selected' : ''}>Soft</option>
          <option value="light" ${notebook.cover_paper_type === 'light' ? 'selected' : ''}>Light</option>
          <option value="medium" ${(notebook.cover_paper_type || 'medium') === 'medium' ? 'selected' : ''}>Medium</option>
          <option value="stiff" ${notebook.cover_paper_type === 'stiff' ? 'selected' : ''}>Stiff</option>
        </select>
        <label>Viewer / Video Background</label>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px;flex-wrap:wrap" id="edit-bg-swatches"></div>
      </div>

      <div class="modal-section">
        <div class="modal-section-title">Covers</div>
        <label>Cover Image Fit</label>
        <select id="edit-cover-fit">
          <option value="crop" ${notebook.cover_fit !== 'pad' ? 'selected' : ''}>Crop to fill</option>
          <option value="pad" ${notebook.cover_fit === 'pad' ? 'selected' : ''}>Pad (show full image)</option>
        </select>
        <label>Cover Images</label>
        <div class="cover-grid">
          <div class="cover-slot">
            <div class="cover-preview" id="cover-front-preview" tabindex="0" role="button" aria-label="Upload front cover" title="Click to upload front cover">
              ${notebook.cover_front ? `<img src="/api/notebooks/${notebook.id}/cover/front" alt="Front cover">` : '<span class="cover-placeholder">+ Front</span>'}
            </div>
            <input type="file" id="cover-front-input" accept="image/*" class="hidden">
            ${notebook.cover_front ? '<button class="btn btn-secondary btn-xs" id="del-cover-front">Remove</button>' : ''}
          </div>
          <div class="cover-slot">
            <div class="cover-preview" id="cover-back-preview" tabindex="0" role="button" aria-label="Upload back cover" title="Click to upload back cover">
              ${notebook.cover_back ? `<img src="/api/notebooks/${notebook.id}/cover/back" alt="Back cover">` : '<span class="cover-placeholder">+ Back</span>'}
            </div>
            <input type="file" id="cover-back-input" accept="image/*" class="hidden">
            ${notebook.cover_back ? '<button class="btn btn-secondary btn-xs" id="del-cover-back">Remove</button>' : ''}
          </div>
        </div>
      </div>

      <div class="modal-section">
        <div class="modal-section-title">Title & Behavior</div>
        <label class="checkbox-label">
          <input type="checkbox" id="edit-show-title" ${notebook.show_title_on_cover !== 0 ? 'checked' : ''}>
          Show title on front cover
        </label>
        <div id="title-options" class="${notebook.show_title_on_cover !== 0 ? '' : 'hidden'}">
          <label for="edit-title-color">Title Color</label>
          <div class="color-field">
            <input type="color" id="edit-title-color" value="${notebook.title_color || DEFAULT_TITLE_COLOR}">
            <input type="text" id="edit-title-color-hex" value="${notebook.title_color || DEFAULT_TITLE_COLOR}" maxlength="7">
          </div>
          <label for="edit-backdrop">Title Backdrop</label>
          <div class="backdrop-field">
            <input type="color" id="edit-backdrop-color" value="${(notebook.title_backdrop || 'rgba(0,0,0,0)').startsWith('rgba') ? '#000000' : notebook.title_backdrop}">
            <input type="range" id="edit-backdrop-alpha" min="0" max="100" value="${parseBackdropAlpha(notebook.title_backdrop)}">
            <span id="backdrop-alpha-label">${parseBackdropAlpha(notebook.title_backdrop)}%</span>
          </div>
          <label for="edit-title-size">Title Size</label>
          <div class="backdrop-field">
            <input type="range" id="edit-title-size" min="50" max="250" step="5" value="${Math.round((notebook.title_font_scale || 1) * 100)}">
            <span id="title-size-label">${Math.round((notebook.title_font_scale || 1) * 100)}%</span>
          </div>
        </div>
        <label class="checkbox-label">
          <input type="checkbox" id="edit-blank-inside" ${notebook.blank_inside_covers ? 'checked' : ''}>
          Blank inside covers (like a real book)
        </label>
        <label class="checkbox-label">
          <input type="checkbox" id="edit-rtl" ${notebook.rtl ? 'checked' : ''}>
          Right-to-left (RTL) reading direction
        </label>
      </div>

      </div>

      <div class="modal-actions">
        <button class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button class="btn btn-primary" id="modal-save">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const closeModal = bindModal(overlay);
  overlay.querySelector('#edit-name').select();

  const editRatioSelect = overlay.querySelector('#edit-ratio');
  const editCustomFields = overlay.querySelector('#edit-custom-fields');
  editRatioSelect.onchange = () => {
    editCustomFields.classList.toggle('hidden', editRatioSelect.value !== 'custom');
  };

  // Show/hide title options based on checkbox
  const showTitleCheckbox = overlay.querySelector('#edit-show-title');
  const titleOptions = overlay.querySelector('#title-options');
  showTitleCheckbox.onchange = () => {
    titleOptions.classList.toggle('hidden', !showTitleCheckbox.checked);
  };

  // Color picker sync
  const colorPicker = overlay.querySelector('#edit-color');
  const colorHex = overlay.querySelector('#edit-color-hex');
  colorPicker.oninput = () => { colorHex.value = colorPicker.value; };
  colorHex.oninput = () => { if (/^#[0-9a-fA-F]{6}$/.test(colorHex.value)) colorPicker.value = colorHex.value; };

  // Cover BG color sync
  const coverBgPicker = overlay.querySelector('#edit-cover-bg');
  const coverBgHex = overlay.querySelector('#edit-cover-bg-hex');
  coverBgPicker.oninput = () => { coverBgHex.value = coverBgPicker.value; };
  coverBgHex.oninput = () => { if (/^#[0-9a-fA-F]{6}$/.test(coverBgHex.value)) coverBgPicker.value = coverBgHex.value; };

  // Title color sync
  const titleColorPicker = overlay.querySelector('#edit-title-color');
  const titleColorHex = overlay.querySelector('#edit-title-color-hex');
  titleColorPicker.oninput = () => { titleColorHex.value = titleColorPicker.value; };
  titleColorHex.oninput = () => { if (/^#[0-9a-fA-F]{6}$/.test(titleColorHex.value)) titleColorPicker.value = titleColorHex.value; };

  // Cover uploads
  for (const side of ['front', 'back']) {
    const preview = overlay.querySelector(`#cover-${side}-preview`);
    const input = overlay.querySelector(`#cover-${side}-input`);
    preview.onclick = () => input.click();
    preview.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    input.onchange = async () => {
      if (!input.files.length) return;
      const form = new FormData();
      form.append('file', input.files[0]);
      const res = await fetch(`/api/notebooks/${notebook.id}/cover/${side}`, { method: 'POST', body: form });
      if (res.ok) {
        preview.innerHTML = `<img src="/api/notebooks/${notebook.id}/cover/${side}?t=${Date.now()}" alt="${side} cover">`;
      }
    };
  }

  // Delete cover buttons
  for (const side of ['front', 'back']) {
    const delBtn = overlay.querySelector(`#del-cover-${side}`);
    if (delBtn) {
      delBtn.onclick = async () => {
        await api.del(`/api/notebooks/${notebook.id}/cover/${side}`);
        const preview = overlay.querySelector(`#cover-${side}-preview`);
        preview.innerHTML = `<span class="cover-placeholder">+ ${side.charAt(0).toUpperCase() + side.slice(1)}</span>`;
        delBtn.remove();
      };
    }
  }

  // Backdrop alpha slider sync
  const backdropAlpha = overlay.querySelector('#edit-backdrop-alpha');
  const backdropLabel = overlay.querySelector('#backdrop-alpha-label');
  if (backdropAlpha) {
    backdropAlpha.oninput = () => { backdropLabel.textContent = backdropAlpha.value + '%'; };
  }

  // Title size slider sync
  const titleSizeSlider = overlay.querySelector('#edit-title-size');
  const titleSizeLabel = overlay.querySelector('#title-size-label');
  if (titleSizeSlider) {
    titleSizeSlider.oninput = () => { titleSizeLabel.textContent = titleSizeSlider.value + '%'; };
  }

  // Video background swatches
  const bgSwatchContainer = overlay.querySelector('#edit-bg-swatches');
  if (bgSwatchContainer) {
    const currentBg = notebook.video_bg_color || DEFAULT_VIDEO_BG_COLOR;
    let selectedBg = currentBg;
    const isPreset = BG_PRESETS.some(p => p.value === currentBg);

    bgSwatchContainer.innerHTML = BG_PRESETS.map(({ value, label }) =>
      `<button type="button" class="bg-swatch${value === currentBg ? ' active' : ''}" data-color="${value}" title="${label}" style="width:36px;height:36px;border-radius:50%;border:none;cursor:pointer;background:${value};flex-shrink:0;box-shadow:inset 0 0 0 2px rgba(255,255,255,0.7), inset 0 0 0 3px rgba(0,0,0,0.1), 0 0 0 2px transparent;transition:box-shadow 0.15s"></button>`
    ).join('') + `
      <div class="color-wheel-swatch" style="width:36px;height:36px;border-radius:50%;background:conic-gradient(red,magenta,blue,cyan,lime,yellow,red);flex-shrink:0;position:relative;cursor:pointer;box-shadow:0 0 0 2px transparent;transition:box-shadow 0.15s" title="Custom color">
        <div style="position:absolute;inset:7px;border-radius:50%;background:var(--surface)"></div>
        <input type="color" id="edit-bg-custom" value="${currentBg}" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;border:none;padding:0">
      </div>`;

    const customWheel = bgSwatchContainer.querySelector('.color-wheel-swatch');
    const customInput = bgSwatchContainer.querySelector('#edit-bg-custom');

    const clearRings = () => {
      bgSwatchContainer.querySelectorAll('.bg-swatch').forEach(s =>
        s.style.boxShadow = 'inset 0 0 0 2px rgba(255,255,255,0.7), inset 0 0 0 3px rgba(0,0,0,0.1), 0 0 0 2px transparent'
      );
      customWheel.style.boxShadow = '0 0 0 2px transparent';
    };
    const activateRing = (el) => {
      if (el === customWheel) el.style.boxShadow = '0 0 0 2px var(--accent)';
      else el.style.boxShadow = 'inset 0 0 0 2px rgba(255,255,255,0.7), inset 0 0 0 3px rgba(0,0,0,0.1), 0 0 0 2px var(--accent)';
    };

    bgSwatchContainer.addEventListener('click', (e) => {
      const swatch = e.target.closest('.bg-swatch');
      if (!swatch) return;
      selectedBg = swatch.dataset.color;
      clearRings();
      activateRing(swatch);
    });
    customInput.oninput = () => {
      selectedBg = customInput.value;
      clearRings();
      activateRing(customWheel);
    };
    // Activate default
    const defaultSwatch = bgSwatchContainer.querySelector('.bg-swatch.active');
    if (defaultSwatch) activateRing(defaultSwatch);
    else if (!isPreset) activateRing(customWheel);

    // Expose selectedBg for the save handler via a getter on the container
    bgSwatchContainer.getSelectedBg = () => selectedBg;
  }

  overlay.querySelector('#modal-cancel').onclick = closeModal;
  overlay.querySelector('#modal-save').onclick = async () => {
    const saveBtn = overlay.querySelector('#modal-save');
    const name = overlay.querySelector('#edit-name').value.trim();
    if (!name) return;
    let page_ratio = editRatioSelect.value;
    if (page_ratio === 'custom') {
      const w = parseFloat(overlay.querySelector('#edit-custom-w').value);
      const h = parseFloat(overlay.querySelector('#edit-custom-h').value);
      if (!w || !h || w <= 0 || h <= 0) { alert('Enter valid width and height'); return; }
      page_ratio = `custom_${w}_${h}`;
    }
    const inner_color = overlay.querySelector('#edit-color-hex').value;
    const show_title_on_cover = overlay.querySelector('#edit-show-title').checked;
    const title_color = overlay.querySelector('#edit-title-color-hex').value;
    const cover_bg_color = overlay.querySelector('#edit-cover-bg-hex').value;
    const paper_type = overlay.querySelector('#edit-paper-type').value;
    const cover_paper_type = overlay.querySelector('#edit-cover-paper-type').value;
    const cover_fit = overlay.querySelector('#edit-cover-fit').value;
    const bdColor = overlay.querySelector('#edit-backdrop-color').value;
    const bdAlpha = parseInt(overlay.querySelector('#edit-backdrop-alpha').value) / 100;
    const r = parseInt(bdColor.slice(1, 3), 16), g = parseInt(bdColor.slice(3, 5), 16), b = parseInt(bdColor.slice(5, 7), 16);
    const title_backdrop = `rgba(${r},${g},${b},${bdAlpha})`;
    const blank_inside_covers = overlay.querySelector('#edit-blank-inside').checked;
    const rtl = overlay.querySelector('#edit-rtl').checked;
    const video_bg_color = bgSwatchContainer?.getSelectedBg?.() || notebook.video_bg_color || DEFAULT_VIDEO_BG_COLOR;
    const title_font_scale = parseInt(overlay.querySelector('#edit-title-size').value) / 100;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      await api.put(`/api/notebooks/${notebook.id}`, { name, page_ratio, inner_color, show_title_on_cover, title_color, cover_bg_color, paper_type, cover_paper_type, cover_fit, title_backdrop, blank_inside_covers, rtl, video_bg_color, title_font_scale });
      closeModal();
      renderNotebookDetailRefresh(notebook.id);
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
      alert('Failed to save: ' + err.message);
    }
  };
  overlay.querySelector('#edit-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') overlay.querySelector('#modal-save').click();
  });
}

function parseBackdropAlpha(val) {
  if (!val) return 0;
  const m = val.match(/rgba?\([\d,\s]+,\s*([\d.]+)\)/);
  return m ? Math.round(parseFloat(m[1]) * 100) : 0;
}

async function startVideoRecording(notebook) {
  const { VideoCapture, RESOLUTIONS } = await import('../components/video-capture.js');

  const resOptions = Object.entries(RESOLUTIONS).map(([key, { label }]) =>
    `<option value="${key}">${label}</option>`
  ).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-body">
        <h2>Record Video</h2>
        <label for="vid-hold">Seconds per page</label>
        <input type="number" id="vid-hold" value="3" min="1" max="30" step="0.5">
        <label for="vid-resolution">Aspect ratio</label>
        <select id="vid-resolution">${resOptions}</select>
        <label for="vid-watermark">Watermark <span style="font-weight:400;text-transform:none">(optional)</span></label>
        <input type="text" id="vid-watermark" value="${esc(notebook.watermark_text || '')}" placeholder="e.g. @myhandle" maxlength="60">
        <label for="vid-watermark-pos">Watermark position</label>
        <select id="vid-watermark-pos">
          <option value="bottom-right" ${notebook.watermark_position !== 'bottom-left' && notebook.watermark_position !== 'bottom-center' ? 'selected' : ''}>Bottom-right</option>
          <option value="bottom-left" ${notebook.watermark_position === 'bottom-left' ? 'selected' : ''}>Bottom-left</option>
          <option value="bottom-center" ${notebook.watermark_position === 'bottom-center' ? 'selected' : ''}>Bottom-center</option>
        </select>
        <label>Range</label>
        <p style="color:var(--text-secondary);margin-bottom:16px">Cover to cover (${notebook.pages.length} pages)</p>
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="video-cancel">Cancel</button>
        <button class="btn btn-primary" id="video-start">Record</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  let closeModal = bindModal(overlay);

  overlay.querySelector('#video-cancel').onclick = () => closeModal();

  overlay.querySelector('#video-start').onclick = async () => {
    const holdSeconds = parseFloat(overlay.querySelector('#vid-hold').value) || 3;
    const resolution = overlay.querySelector('#vid-resolution').value;
    const watermarkText = overlay.querySelector('#vid-watermark').value.trim();
    const watermarkPosition = overlay.querySelector('#vid-watermark-pos').value;

    // ── Switch to progress phase ──
    const modalBody = overlay.querySelector('.modal-body');
    modalBody.innerHTML = `
      <h2>Recording Video</h2>
      <div style="margin:20px 0">
        <div class="video-progress-track">
          <div class="video-progress-bar" id="video-progress-bar"></div>
        </div>
        <p class="video-progress-text" id="video-progress-text">Preparing...</p>
      </div>
    `;
    const actions = overlay.querySelector('.modal-actions');
    actions.innerHTML = `
      <button class="btn btn-secondary" id="video-cancel">Cancel</button>
      <a class="btn btn-primary hidden" id="video-download" style="text-decoration:none">Download</a>
      <button class="btn btn-secondary hidden" id="video-close">Close</button>
    `;
    // Prevent backdrop close during recording
    overlay.onclick = null;

    const progressBar = overlay.querySelector('#video-progress-bar');
    const progressText = overlay.querySelector('#video-progress-text');
    const cancelBtn = overlay.querySelector('#video-cancel');
    const downloadBtn = overlay.querySelector('#video-download');
    const closeBtn = overlay.querySelector('#video-close');

    const capture = new VideoCapture(notebook, ({ phase, percent, message }) => {
      progressBar.style.width = `${percent}%`;
      progressText.textContent = message;
    }, {
      holdSeconds,
      resolution,
      bgColor: notebook.video_bg_color || DEFAULT_VIDEO_BG_COLOR,
      watermarkText,
      watermarkPosition,
    });

    cancelBtn.onclick = () => {
      capture.cancel();
      closeModal();
    };

    closeBtn.onclick = () => closeModal();

    try {
      const downloadUrl = await capture.run();
      if (downloadUrl) {
        cancelBtn.classList.add('hidden');
        downloadBtn.href = downloadUrl;
        downloadBtn.download = `${notebook.name}.mp4`;
        downloadBtn.classList.remove('hidden');
        closeBtn.classList.remove('hidden');
        progressText.textContent = 'Video ready!';
        progressBar.style.width = '100%';
      }
    } catch (err) {
      progressText.textContent = `Error: ${err.message}`;
      cancelBtn.textContent = 'Close';
      cancelBtn.onclick = () => closeModal();
    }
  };
}

function showConfirm(message, { confirmLabel = 'Delete', danger = true } = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal">
        <div class="modal-body">
          <h2>Confirm</h2>
          <p style="color:var(--text-secondary);line-height:1.5">${message}</p>
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" id="confirm-cancel">Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${confirmLabel}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    let resolved = false;
    const closeModal = bindModal(overlay, { onClose: () => { if (!resolved) { resolved = true; resolve(false); } } });
    overlay.querySelector('#confirm-cancel').onclick = () => { resolved = true; resolve(false); closeModal(); };
    overlay.querySelector('#confirm-ok').onclick = () => { resolved = true; resolve(true); closeModal(); };
  });
}

async function confirmDelete(notebook) {
  const ok = await showConfirm(
    `Delete "${esc(notebook.name)}" and all its pages?<br>This cannot be undone.`,
  );
  if (!ok) return;
  await api.del(`/api/notebooks/${notebook.id}`);
  window.location.hash = '#/';
}

function esc(str) {
  const el = document.createElement('span');
  el.textContent = str;
  return el.innerHTML;
}
