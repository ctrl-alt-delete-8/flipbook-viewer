import api from '../api.js';
import { getSettings, setSettings } from '../settings.js';
import { bindModal } from '../modal.js';

export async function renderNotebookList(root) {
  root.innerHTML = `
    <div class="header">
      <h1>Flipbook</h1>
      <button class="btn-icon" id="btn-settings" title="Settings" aria-label="Settings">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      </button>
    </div>
    <div class="notebook-grid" id="grid">
      <div style="display:grid;place-items:center;padding:40px"><div class="spinner"></div></div>
    </div>
  `;

  document.getElementById('btn-settings').onclick = () => showSettingsModal();

  const notebooks = await api.get('/api/notebooks');
  const grid = document.getElementById('grid');

  grid.innerHTML = '';

  // Create new notebook card
  const createCard = document.createElement('div');
  createCard.className = 'notebook-card notebook-card-create';
  createCard.innerHTML = `
    <div class="notebook-card-cover">&nbsp;</div>
    <div class="notebook-card-info"><h3>&nbsp;</h3><div class="meta">&nbsp;</div></div>
    <span>+ New Notebook</span>
  `;
  createCard.onclick = () => showCreateModal();
  grid.appendChild(createCard);

  for (const nb of notebooks) {
    const card = document.createElement('a');
    card.className = 'notebook-card';
    card.href = `#/notebook/${nb.id}`;

    const v = encodeURIComponent(nb.updated_at || '');
    const coverHtml = `<img src="/api/notebooks/${nb.id}/cover-render/front?w=400&v=${v}" alt="" loading="lazy">`;

    card.innerHTML = `
      <div class="notebook-card-cover">${coverHtml}</div>
      <div class="notebook-card-info">
        <h3>${esc(nb.name)}</h3>
        <div class="meta">${nb.page_count || 0} pages</div>
      </div>
    `;
    grid.appendChild(card);
  }
}

function showCreateModal() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-body">
      <h2>New Notebook</h2>
      <label for="nb-name">Name</label>
      <input type="text" id="nb-name" placeholder="My Notebook" autofocus>
      <label for="nb-ratio">Page Ratio</label>
      <select id="nb-ratio">
        <option value="A4_portrait">A4 Portrait</option>
        <option value="A4_landscape">A4 Landscape</option>
        <option value="A5">A5</option>
        <option value="B5">B5</option>
        <option value="letter_portrait">US Letter Portrait</option>
        <option value="letter_landscape">US Letter Landscape</option>
        <option value="square">Square</option>
        <option value="custom">Custom...</option>
      </select>
      <div id="custom-ratio-fields" class="hidden">
        <div style="display:flex;gap:8px;align-items:center">
          <input type="number" id="nb-custom-w" placeholder="Width" min="1" style="flex:1">
          <span>:</span>
          <input type="number" id="nb-custom-h" placeholder="Height" min="1" style="flex:1">
        </div>
      </div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button class="btn btn-primary" id="modal-create">Create</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const closeModal = bindModal(overlay);

  // Show/hide custom ratio fields
  const ratioSelect = overlay.querySelector('#nb-ratio');
  const customFields = overlay.querySelector('#custom-ratio-fields');
  ratioSelect.onchange = () => {
    customFields.classList.toggle('hidden', ratioSelect.value !== 'custom');
  };

  overlay.querySelector('#modal-cancel').onclick = closeModal;
  overlay.querySelector('#modal-create').onclick = async () => {
    const name = overlay.querySelector('#nb-name').value.trim();
    if (!name) return;

    let page_ratio = ratioSelect.value;
    if (page_ratio === 'custom') {
      const w = parseFloat(overlay.querySelector('#nb-custom-w').value);
      const h = parseFloat(overlay.querySelector('#nb-custom-h').value);
      if (!w || !h || w <= 0 || h <= 0) { alert('Enter valid width and height'); return; }
      page_ratio = `custom_${w}_${h}`;
    }

    try {
      const nb = await api.post('/api/notebooks', { name, page_ratio });
      closeModal();
      window.location.hash = `#/notebook/${nb.id}`;
    } catch (err) {
      alert('Failed to create notebook: ' + err.message);
    }
  };

  // Submit on Enter
  overlay.querySelector('#nb-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') overlay.querySelector('#modal-create').click();
  });
}

function showSettingsModal() {
  const s = getSettings();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const speedOpt = (v, label) =>
    `<option value="${v}" ${s.flipSpeed === v ? 'selected' : ''}>${label}</option>`;
  const originOpt = (v, label) =>
    `<option value="${v}" ${s.flipOrigin === v ? 'selected' : ''}>${label}</option>`;

  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-body">
        <h2>Settings</h2>
        <label class="checkbox-label">
          <input type="checkbox" id="setting-realistic" ${s.realisticFlip ? 'checked' : ''}>
          Realistic page flip (corner drag)
        </label>
        <p style="font-size:var(--text-xs);color:var(--text-secondary);margin:-4px 0 16px">
          When off, swipe anywhere to flip (no corner drag simulation).
        </p>
        <label for="setting-speed">Flip speed</label>
        <select id="setting-speed">
          ${speedOpt('slow', 'Slow')}
          ${speedOpt('medium', 'Medium')}
          ${speedOpt('fast', 'Fast')}
        </select>
        <label for="setting-origin">Flip origin</label>
        <select id="setting-origin">
          ${originOpt('middle', 'Middle of page')}
          ${originOpt('bottom', 'Bottom corner')}
        </select>
        <p style="font-size:var(--text-xs);color:var(--text-secondary);margin-top:-8px">
          Where automatic flips (swipe, arrow keys, buttons, video) pivot from.
        </p>
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="settings-cancel">Close</button>
        <button class="btn btn-primary" id="settings-save">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const closeModal = bindModal(overlay);

  overlay.querySelector('#settings-cancel').onclick = closeModal;
  overlay.querySelector('#settings-save').onclick = () => {
    setSettings({
      realisticFlip: overlay.querySelector('#setting-realistic').checked,
      flipSpeed: overlay.querySelector('#setting-speed').value,
      flipOrigin: overlay.querySelector('#setting-origin').value,
    });
    closeModal();
  };
}

function esc(str) {
  const el = document.createElement('span');
  el.textContent = str;
  return el.innerHTML;
}
