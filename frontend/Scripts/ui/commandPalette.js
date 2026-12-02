// Global search (Ctrl/⌘ K or "/"): jump to any page you can open, or hand a
// search term to a page that already filters by it (accounts, map city, batch).
// It only navigates; every search still runs through the existing API filters.
import { icon } from './icons.js';
import { menuFor } from './navigation.js';

export function installCommandPalette({ getUser, toggleTheme }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'palette';
  dialog.setAttribute('aria-label', 'Search LifeLink');
  dialog.innerHTML = `<div class="palette-box">
      <div class="palette-input">${icon('search', { size: 18 })}
        <input type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" placeholder="Search pages, accounts, cities or batch numbers…" autocomplete="off" spellcheck="false">
        <kbd>Esc</kbd></div>
      <ul id="palette-list" role="listbox" aria-label="Results"></ul>
      <p class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to open</span></p>
    </div>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('ul');
  let items = [];
  let active = 0;
  let opener = null;

  function commands(query) {
    const user = getUser();
    const q = query.trim();
    const lower = q.toLowerCase();
    const out = [];
    const pages = user
      ? menuFor(user.role)
      : [
          { label: 'Community home', path: 'home', icon: 'home', group: 'Pages' },
          { label: 'Log in', path: 'login', icon: 'log-in', group: 'Pages' },
          { label: 'Create an account', path: 'register', icon: 'user-plus', group: 'Pages' }
        ];
    for (const page of pages) {
      if (!q || page.label.toLowerCase().includes(lower)) {
        out.push({ label: page.label, hint: page.group, icon: page.icon, href: '#/' + page.path });
      }
    }
    if (user && q) {
      const safe = encodeURIComponent(q.slice(0, 60));
      if (user.role === 'admin') {
        out.unshift({ label: `Search accounts for “${q}”`, hint: 'Accounts', icon: 'users', href: '#/admin-users?q=' + safe });
        if (/^\d{1,10}$/.test(q)) {
          out.unshift({ label: `Look up medicine batch #${q}`, hint: 'QR lookup', icon: 'qr-code', href: '#/admin-scanner?batch=' + q });
        }
      }
      if (!/^\d+$/.test(q)) {
        out.push({ label: `Blood requests in “${q}”`, hint: 'Request map', icon: 'map-pin', href: '#/map?city=' + safe });
      }
    }
    if (!q || 'dark light mode theme'.includes(lower)) {
      out.push({ label: 'Switch light / dark mode', hint: 'Appearance', icon: 'moon', run: toggleTheme });
    }
    return out.slice(0, 12);
  }

  function paint() {
    items = commands(input.value);
    active = Math.min(active, Math.max(0, items.length - 1));
    list.innerHTML = items.length
      ? items
          .map(
            (item, i) =>
              `<li id="palette-${i}" role="option" aria-selected="${i === active}" data-index="${i}">${icon(item.icon, { size: 18 })}<span></span><small></small>${icon('arrow-right', { size: 16, className: 'palette-go' })}</li>`
          )
          .join('')
      : '<li class="palette-empty" role="option" aria-disabled="true">No matches. Try a page name.</li>';
    // Labels may contain the typed query: insert as text.
    list.querySelectorAll('[data-index]').forEach((row) => {
      const item = items[Number(row.dataset.index)];
      row.querySelector('span').textContent = item.label;
      row.querySelector('small').textContent = item.hint;
    });
    input.setAttribute('aria-activedescendant', items.length ? 'palette-' + active : '');
  }

  function choose(index) {
    const item = items[index];
    if (!item) return;
    close();
    if (item.run) item.run();
    else location.hash = item.href;
  }

  function open() {
    if (dialog.open) return;
    opener = document.activeElement;
    input.value = '';
    active = 0;
    paint();
    dialog.showModal();
    input.focus();
  }
  function close() {
    if (dialog.open) dialog.close();
  }
  dialog.addEventListener('close', () => opener?.focus?.());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
    const row = event.target.closest('[data-index]');
    if (row) choose(Number(row.dataset.index));
  });
  list.addEventListener('pointermove', (event) => {
    const row = event.target.closest('[data-index]');
    if (row && Number(row.dataset.index) !== active) {
      active = Number(row.dataset.index);
      paint();
    }
  });
  input.addEventListener('input', () => {
    active = 0;
    paint();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      paint();
      list.querySelector(`#palette-${active}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    }
  });
  document.addEventListener('keydown', (event) => {
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
    if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (dialog.open) close();
      else open();
    } else if (event.key === '/' && !typing && !dialog.open) {
      event.preventDefault();
      open();
    }
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-open-search]')) open();
  });
  return { open, close };
}
