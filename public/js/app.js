import { renderNotebookList } from './views/notebook-list.js';
import { renderNotebookDetail } from './views/notebook-detail.js';
import { openViewer, closeViewer } from './views/viewer.js';

const root = document.getElementById('app');

function route() {
  const hash = window.location.hash || '#/';
  const parts = hash.slice(2).split('/');  // remove "#/"

  if (parts[0] === 'notebook' && parts[1] && parts[2] === 'view') {
    const pageIndex = parseInt(parts[3] || '0', 10);
    openViewer(parts[1], pageIndex);
    return;
  }

  // Any non-viewer route must tear down any lingering viewer first —
  // otherwise the viewer's fullscreen canvas stays in the DOM and eats
  // clicks on whatever view is rendered underneath.
  closeViewer();

  if (parts[0] === 'notebook' && parts[1]) {
    renderNotebookDetail(root, parts[1]);
    return;
  }

  renderNotebookList(root);
}

window.addEventListener('hashchange', route);
route();
