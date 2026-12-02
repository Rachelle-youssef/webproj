// Medicine inventory helpers for the admin "Medicine inventory" page.
// Server-side: status filter, sort and paging (GET /medicines). Status totals come from
// meta.total of GET /medicines?status=…&limit=1. The search/category/expiry/stock
// refinements only narrow the batches already loaded on this page, and say so.
import { api } from './api.js';
import { icon } from './ui/icons.js';
import { countUp } from './ui/motion.js';

const CATEGORY_ICONS = {
  General: 'pill',
  'Pain relief': 'thermometer',
  Antibiotics: 'syringe',
  'Chronic care': 'heart-pulse',
  Vitamins: 'sparkles',
  'First aid': 'bandage',
  Other: 'package'
};
const STATUS = [
  ['', 'All batches', 'layers'],
  ['approved', 'Approved', 'check-circle'],
  ['pending', 'In review', 'clock'],
  ['dispensed', 'Dispensed', 'package'],
  ['expired', 'Expired', 'alert-triangle'],
  ['rejected', 'Rejected', 'x']
];

function todayInBeirut() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function daysUntil(isoDate) {
  const a = Date.parse(todayInBeirut() + 'T00:00:00Z');
  const b = Date.parse(String(isoDate).slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(b) ? Math.round((b - a) / 86400000) : null;
}

export function createMedicineInventory(root, { escapeHtml, onSessionExpired, onStatus }) {
  const host = root.querySelector('[data-medicine-analytics]');
  host.innerHTML = `<div class="med-status" role="group" aria-label="Filter by status">${STATUS.map(
    ([value, label, glyph]) => `<button type="button" class="med-status-btn" data-med-status="${value}" aria-pressed="${value === ''}">${icon(glyph, { size: 17 })}<span>${label}</span><b data-med-total="${value}">—</b></button>`
  ).join('')}</div>
    <div class="med-refine" role="search" aria-label="Refine batches on this page">
      <label class="med-search">${icon('search', { size: 17 })}<span class="sr-only">Medicine name</span><input type="search" data-refine="q" placeholder="Search medicine on this page…" maxlength="120"></label>
      <label><span class="sr-only">Category</span><select data-refine="category"><option value="">All categories</option></select></label>
      <label class="toggle"><input type="checkbox" data-refine="expiring"><span>Expiring ≤ 30 days</span></label>
      <label class="toggle"><input type="checkbox" data-refine="low"><span>Low stock ≤ 20%</span></label>
      <span class="med-refine-note" data-refine-note>${icon('info', { size: 15 })}Refines the batches loaded below</span>
    </div>`;
  let categories = new Map();
  let disposed = false;
  let analyticsRequest = 0;

  api('/medicines/categories')
    .then((rows) => {
      if (disposed) return;
      categories = new Map(rows.map((c) => [Number(c.id), c.name]));
      const select = host.querySelector('[data-refine="category"]');
      select.insertAdjacentHTML('beforeend', rows.map((c) => `<option value="${Number(c.id)}">${escapeHtml(c.name)}</option>`).join(''));
      root.querySelectorAll('[data-med-category]').forEach((el) => {
        const name = categories.get(Number(el.dataset.medCategory));
        if (name) {
          el.innerHTML = `${icon(CATEGORY_ICONS[name] || 'pill', { size: 16 })}${escapeHtml(name)}`;
        }
      });
    })
    .catch(() => {});

  // ---- detail drawer --------------------------------------------------------
  const dialog = document.createElement('dialog');
  dialog.className = 'drawer drawer-wide';
  dialog.setAttribute('aria-labelledby', 'med-detail-title');
  document.body.append(dialog);
  let opener = null;
  let detailRequest = 0;
  function closeDrawer() {
    if (!dialog.open) return;
    dialog.classList.add('is-closing');
    setTimeout(() => {
      dialog.classList.remove('is-closing');
      dialog.close();
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
  }
  dialog.addEventListener('close', () => opener?.focus?.());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDrawer();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-drawer-close]')) closeDrawer();
  });

  async function openDetail(id) {
    opener = document.activeElement;
    const request = ++detailRequest;
    dialog.innerHTML = `<div class="drawer-panel"><header class="drawer-head"><div><p class="eyebrow">Batch #${Number(id)}</p><h2 id="med-detail-title">Loading…</h2></div><button class="icon-btn" type="button" data-drawer-close aria-label="Close details">${icon('x')}</button></header><div class="drawer-scroll"><div class="sk sk-chart"></div></div></div>`;
    dialog.showModal();
    try {
      const m = await api('/medicines/' + Number(id));
      if (request !== detailRequest || !dialog.open) return;
      const donated = Number(m.quantity_donated) || 0;
      const available = Number(m.quantity_available) || 0;
      const pct = donated ? Math.round((available / donated) * 100) : 0;
      const days = daysUntil(m.expiry_date);
      const category = categories.get(Number(m.category_id)) || 'Medicine';
      dialog.querySelector('#med-detail-title').textContent = m.name;
      dialog.querySelector('.drawer-scroll').innerHTML = `
        <div class="med-detail-top"><span class="med-cat-badge">${icon(CATEGORY_ICONS[category] || 'pill', { size: 22 })}</span><div><b>${escapeHtml(category)}</b><span class="pill ${escapeHtml(m.status)}">${escapeHtml(m.status)}</span></div></div>
        <div class="stock-gauge"><div class="gauge-head"><span>Available</span><b>${available.toLocaleString()} <small>of ${donated.toLocaleString()} donated</small></b></div><div class="meter lg ${pct <= 20 ? 'is-low' : ''}"><span style="--w:${pct}%"></span></div></div>
        <dl class="detail-grid">
          <div><dt>Expiry date</dt><dd>${escapeHtml(m.expiry_date)}<small class="${days !== null && days <= 30 ? 'warn' : ''}">${days === null ? '' : days < 0 ? `expired ${-days} days ago` : days === 0 ? 'expires today' : `in ${days} days`}</small></dd></div>
          <div><dt>Donor</dt><dd>Account #${Number(m.donor_id)}</dd></div>
          <div><dt>Linked appeal</dt><dd>${m.call_id ? '#' + Number(m.call_id) : 'None'}</dd></div>
          <div><dt>Submitted</dt><dd>${escapeHtml(String(m.created_at || '').slice(0, 10) || '—')}</dd></div>
        </dl>
        ${m.description ? `<h3>Donor description</h3><p>${escapeHtml(m.description)}</p>` : ''}
        ${m.admin_note ? `<h3>Admin note</h3><p>${escapeHtml(m.admin_note)}</p>` : ''}
        ${m.status === 'approved' ? `<figure class="qr-preview"><img src="/api/v1/medicines/${Number(m.id)}/qr" alt="QR label for batch ${Number(m.id)}" width="168" height="168" loading="lazy"><figcaption>Print this label and attach it to the batch.</figcaption></figure>` : ''}
        <div class="drawer-actions-row">${m.status === 'approved' ? `<a class="btn" href="/api/v1/medicines/${Number(m.id)}/qr" target="_blank" rel="noopener">${icon('qr-code', { size: 17 })}Open QR label</a>` : ''}${m.status === 'pending' ? `<a class="btn" href="#/admin-medicines" data-drawer-close>${icon('clipboard', { size: 17 })}Open medicine review</a>` : ''}<a class="btn ghost" href="#/admin-scanner?batch=${Number(m.id)}" data-drawer-close>${icon('scan-line', { size: 17 })}Verify with scanner</a></div>`;
    } catch (error) {
      if (request !== detailRequest) return;
      if (error.status === 401) {
        closeDrawer();
        onSessionExpired();
        return;
      }
      dialog.querySelector('#med-detail-title').textContent = 'Batch unavailable';
      dialog.querySelector('.drawer-scroll').innerHTML = `<p class="tile-error" role="alert">${escapeHtml(error.message)}</p>`;
    }
  }
  document.addEventListener('lifelink:navigation', closeDrawer);

  // ---- refinements -----------------------------------------------------------
  function applyRefine() {
    const q = host.querySelector('[data-refine="q"]').value.trim().toLowerCase();
    const category = host.querySelector('[data-refine="category"]').value;
    const expiring = host.querySelector('[data-refine="expiring"]').checked;
    const low = host.querySelector('[data-refine="low"]').checked;
    const cards = [...root.querySelectorAll('[data-med-card]')];
    let shown = 0;
    for (const card of cards) {
      const ok =
        (!q || card.dataset.name.includes(q)) &&
        (!category || card.dataset.category === category) &&
        (!expiring || (card.dataset.days !== '' && Number(card.dataset.days) <= 30)) &&
        (!low || Number(card.dataset.pct) <= 20);
      card.hidden = !ok;
      if (ok) shown++;
    }
    const active = q || category || expiring || low;
    const note = host.querySelector('[data-refine-note]');
    note.innerHTML = active
      ? `${icon('filter', { size: 15 })}<span>${shown} of ${cards.length} batches on this page match</span>`
      : `${icon('info', { size: 15 })}<span>Refines the batches loaded below</span>`;
    root.querySelector('[data-med-nomatch]')?.remove();
    if (active && !shown && cards.length) {
      root.querySelector('.med-grid')?.insertAdjacentHTML('afterend', `<div class="empty-state" data-med-nomatch>${icon('search', { size: 26 })}<b>No batches on this page match.</b><span>Change the refinements or move to another page.</span></div>`);
    }
  }
  host.addEventListener('input', applyRefine);
  host.addEventListener('change', applyRefine);

  function onClick(event) {
    const status = event.target.closest('[data-med-status]');
    if (status) {
      host.querySelectorAll('[data-med-status]').forEach((b) => b.setAttribute('aria-pressed', String(b === status)));
      onStatus(status.dataset.medStatus);
      return;
    }
    const detail = event.target.closest('[data-med-detail]');
    if (detail) openDetail(detail.dataset.medDetail);
  }
  root.addEventListener('click', onClick);
  // Keep the status chips in step with the select in the filter form.
  root.addEventListener('change', (event) => {
    if (event.target.matches('[data-admin-filter] [name="status"]')) {
      host.querySelectorAll('[data-med-status]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.medStatus === event.target.value)));
    }
  });

  return {
    cards(rows) {
      if (!rows.length) return '';
      return `<div class="med-grid">${rows
        .map((m) => {
          const id = Number(m.id);
          const donated = Number(m.quantity_donated) || 0;
          const available = Number(m.quantity_available) || 0;
          const pct = donated ? Math.round((available / donated) * 100) : 0;
          const days = daysUntil(m.expiry_date);
          const category = categories.get(Number(m.category_id));
          const expiry =
            days === null ? '' : days < 0 ? 'Expired' : days === 0 ? 'Expires today' : days <= 30 ? `Expires in ${days} d` : `Expires ${escapeHtml(m.expiry_date)}`;
          return `<article class="med-card status-${escapeHtml(m.status)}" data-med-card data-name="${escapeHtml(String(m.name).toLowerCase())}" data-category="${Number(m.category_id)}" data-days="${days ?? ''}" data-pct="${pct}">
            <header><span class="med-cat" data-med-category="${Number(m.category_id)}">${icon(CATEGORY_ICONS[category] || 'pill', { size: 16 })}${escapeHtml(category || 'Category')}</span><span class="pill ${escapeHtml(m.status)}">${escapeHtml(m.status)}</span></header>
            <h3>${escapeHtml(m.name)}</h3><p class="mute">Batch #${id} · Donor #${Number(m.donor_id)}${m.call_id ? ' · Appeal #' + Number(m.call_id) : ''}</p>
            <div class="stock-gauge"><div class="gauge-head"><span>${available.toLocaleString()} <small>/ ${donated.toLocaleString()} units</small></span><b>${pct}%</b></div><div class="meter ${pct <= 20 ? 'is-low' : ''}" role="img" aria-label="${available} of ${donated} units available"><span style="--w:${pct}%"></span></div></div>
            <footer><span class="expiry ${days !== null && days <= 30 ? 'warn' : ''}">${icon('calendar', { size: 15 })}${expiry}</span>
              <button class="btn ghost sm" type="button" data-med-detail="${id}">Details${icon('arrow-right', { size: 15 })}</button></footer>
          </article>`;
        })
        .join('')}</div>`;
    },
    afterRender: applyRefine,
    async loadAnalytics() {
      const request = ++analyticsRequest;
      const results = await Promise.allSettled(
        STATUS.map(([value]) => api(`/medicines?${value ? 'status=' + value + '&' : ''}limit=1&page=1`, { includeMeta: true }))
      );
      if (disposed || request !== analyticsRequest) return;
      if (results.some((r) => r.status === 'rejected' && r.reason.status === 401)) {
        onSessionExpired();
        return;
      }
      STATUS.forEach(([value], i) => {
        const el = host.querySelector(`[data-med-total="${value}"]`);
        if (results[i].status === 'fulfilled') countUp(el, Number(results[i].value.meta.total));
        else el.textContent = '—';
      });
    },
    dispose() {
      disposed = true;
      closeDrawer();
      dialog.remove();
      root.removeEventListener('click', onClick);
      document.removeEventListener('lifelink:navigation', closeDrawer);
    }
  };
}
