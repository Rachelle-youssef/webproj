// Blood inventory view for the admin "Blood inventory" page.
// Data: GET /blood-stock (levels) and GET /blood-stock/movements (history).
// The compatibility matrix mirrors the blood_compatibility table in schema.sql.
import { api } from './api.js';
import { icon } from './ui/icons.js';
import { countUp } from './ui/motion.js';
import { flowBars } from './ui/charts.js';
import { bloodBag, bagScale, fillBags, stockLevel, BLOOD_TYPES, CAN_GIVE_TO, CAN_RECEIVE_FROM } from './ui/bloodBag.js';
import { timeAgo } from './ui/notificationCenter.js';

const dayKey = (date) => date.toISOString().slice(0, 10);
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function compatibilityMatrix(selected, escapeHtml) {
  const head = BLOOD_TYPES.map((t) => `<th scope="col" class="${t === selected ? 'is-sel' : ''}">${t}</th>`).join('');
  const rows = BLOOD_TYPES.map((donor) => {
    const cells = BLOOD_TYPES.map((recipient) => {
      const ok = CAN_GIVE_TO[donor].includes(recipient);
      const hot = selected && (donor === selected || recipient === selected);
      return `<td class="${ok ? 'ok' : ''} ${hot ? 'hot' : ''}" data-tip="${donor} → ${recipient}: ${ok ? 'compatible' : 'not compatible'}" tabindex="-1">${ok ? '<i aria-hidden="true"></i><span class="sr-only">compatible</span>' : '<span class="sr-only">not compatible</span>'}</td>`;
    }).join('');
    return `<tr><th scope="row" class="${donor === selected ? 'is-sel' : ''}">${escapeHtml(donor)}</th>${cells}</tr>`;
  }).join('');
  return `<table class="compat-matrix"><caption class="sr-only">Red-cell compatibility: rows are donors, columns are recipients</caption><thead><tr><th scope="col"><span class="corner">Donor ↓ · Recipient →</span></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** Builds the inventory UI inside `host`. Returns { update(data), dispose() }. */
export function createBloodInventory(host, { escapeHtml, onSessionExpired }) {
  host.innerHTML = `<div class="inv-summary" data-inv-summary></div>
    <div class="inv-layout">
      <section class="tile inv-bags" aria-labelledby="inv-bags-title"><header class="tile-head"><div><h2 id="inv-bags-title">Blood bank stock</h2><p>Liquid level is relative to the best-stocked type (min. 20 units). Select a bag for details.</p></div>
        <span class="home-stock-key"><i class="k-low"></i>Critical <i class="k-limited"></i>Limited <i class="k-ok"></i>Available</span></header>
        <div class="bag-row" data-inv-bags></div></section>
      <aside class="tile inv-detail" data-inv-detail aria-live="polite"></aside>
    </div>
    <div class="inv-lower">
      <section class="tile" aria-labelledby="inv-flow-title"><header class="tile-head"><div><h2 id="inv-flow-title">Stock history</h2><p data-flow-caption>Units in and out per day</p></div>
        <div class="flow-key"><span><i class="in"></i>In</span><span><i class="out"></i>Out</span></div></header><div data-inv-flow class="chart-host"><div class="sk sk-chart"></div></div></section>
      <section class="tile" aria-labelledby="inv-compat-title"><header class="tile-head"><div><h2 id="inv-compat-title">Compatibility</h2><p>Who can give to whom (red cells)</p></div></header><div data-inv-compat class="compat-host"></div></section>
    </div>`;
  const bagsHost = host.querySelector('[data-inv-bags]');
  const detail = host.querySelector('[data-inv-detail]');
  const summary = host.querySelector('[data-inv-summary]');
  const flowHost = host.querySelector('[data-inv-flow]');
  const compatHost = host.querySelector('[data-inv-compat]');
  let stock = [];
  let selected = null;
  let detailRequest = 0;
  let disposed = false;
  let painted = false;

  function paintSummary() {
    const total = stock.reduce((sum, s) => sum + (Number(s.units_available) || 0), 0);
    const critical = stock.filter((s) => stockLevel(s.units_available).key === 'low');
    const limited = stock.filter((s) => stockLevel(s.units_available).key === 'limited');
    summary.innerHTML = `<div class="inv-stat"><span>${icon('droplets', { size: 18 })}Total units</span><b data-count="${total}">0</b></div>
      <div class="inv-stat ${critical.length ? 'is-alert' : ''}"><span>${icon('alert-triangle', { size: 18 })}Critical (0–2)</span><b data-count="${critical.length}">0</b><small>${critical.length ? critical.map((s) => escapeHtml(s.blood_type)).join(' · ') : 'None'}</small></div>
      <div class="inv-stat ${limited.length ? 'is-warn' : ''}"><span>${icon('activity', { size: 18 })}Limited (3–7)</span><b data-count="${limited.length}">0</b><small>${limited.length ? limited.map((s) => escapeHtml(s.blood_type)).join(' · ') : 'None'}</small></div>
      <div class="inv-stat"><span>${icon('clock', { size: 18 })}Last change</span><b class="sm">${escapeHtml(timeAgo(stock.map((s) => s.updated_at).filter(Boolean).sort().pop()) || '—')}</b></div>`;
    summary.querySelectorAll('[data-count]').forEach((el) => countUp(el, el.dataset.count));
  }

  function paintBags() {
    const scale = bagScale(stock);
    bagsHost.innerHTML = stock
      .map((s) => bloodBag({ type: s.blood_type, units: s.units_available, scale, interactive: true }))
      .join('');
    bagsHost.querySelectorAll('[data-count]').forEach((el) => countUp(el, el.dataset.count, { duration: painted ? 0 : 1100 }));
    if (!painted) fillBags(bagsHost);
    painted = true;
    markSelection();
  }

  function markSelection() {
    bagsHost.querySelectorAll('.bag[data-bag]').forEach((bag) => {
      const t = bag.dataset.bag;
      const isSel = t === selected;
      bag.setAttribute('aria-pressed', String(isSel));
      bag.classList.toggle('is-match', Boolean(selected) && !isSel && CAN_GIVE_TO[selected]?.includes(t));
      bag.classList.toggle('is-dim', Boolean(selected) && !isSel && !CAN_GIVE_TO[selected]?.includes(t) && !CAN_RECEIVE_FROM[selected]?.includes(t));
    });
    compatHost.innerHTML = compatibilityMatrix(selected, escapeHtml);
  }

  function paintDetailShell() {
    const row = stock.find((s) => s.blood_type === selected);
    if (!row) {
      detail.innerHTML = `<div class="inv-detail-empty">${icon('droplet', { size: 30 })}<h2>Select a blood type</h2><p>See units on hand, compatibility and the latest movements for that type.</p></div>`;
      return;
    }
    const units = Number(row.units_available) || 0;
    const state = stockLevel(units);
    const give = CAN_GIVE_TO[row.blood_type] || [];
    const receive = CAN_RECEIVE_FROM[row.blood_type] || [];
    const covering = stock.filter((s) => receive.includes(s.blood_type)).reduce((sum, s) => sum + (Number(s.units_available) || 0), 0);
    detail.innerHTML = `<header class="inv-detail-head"><span class="type-chip lg">${escapeHtml(row.blood_type)}</span><div><h2>${escapeHtml(row.blood_type)} inventory</h2><span class="level-pill ${state.key}"><i></i>${state.label}</span></div>
        <button class="icon-btn" type="button" data-inv-clear aria-label="Close details">${icon('x', { size: 18 })}</button></header>
      <dl class="inv-facts"><div><dt>On hand</dt><dd><b data-count="${units}">0</b> units</dd></div>
        <div><dt>Compatible supply</dt><dd><b data-count="${covering}">0</b> units</dd><small>All types ${escapeHtml(row.blood_type)} patients can receive</small></div>
        <div><dt>Updated</dt><dd>${escapeHtml(timeAgo(row.updated_at) || '—')}</dd></div></dl>
      <div class="inv-compat-lists"><p><b>${icon('arrow-up-right', { size: 14 })}Can give to</b>${give.map((t) => `<i class="chip">${t}</i>`).join('')}</p>
        <p><b>${icon('arrow-right', { size: 14 })}Can receive from</b>${receive.map((t) => `<i class="chip">${t}</i>`).join('')}</p></div>
      <h3>Latest movements</h3><ul class="move-list" data-inv-moves><li class="is-skeleton"><span class="sk sk-line w80"></span></li><li class="is-skeleton"><span class="sk sk-line w60"></span></li></ul>
      <a class="btn ghost sm" href="#/admin-stock" data-inv-filter="${Number(row.blood_type_id)}">${icon('filter', { size: 15 })}Filter history to ${escapeHtml(row.blood_type)}</a>`;
    detail.querySelectorAll('[data-count]').forEach((el) => countUp(el, el.dataset.count, { duration: 600 }));
    loadMoves(row);
  }

  async function loadMoves(row) {
    const request = ++detailRequest;
    try {
      const moves = await api(`/blood-stock/movements?blood_type_id=${Number(row.blood_type_id)}&limit=6&sort=-created_at`);
      if (disposed || request !== detailRequest) return;
      const list = detail.querySelector('[data-inv-moves]');
      if (!list) return;
      list.innerHTML = moves.length
        ? moves
            .map((m) => {
              const change = Number(m.change_units);
              return `<li><span class="move-delta ${change > 0 ? 'in' : 'out'}">${change > 0 ? '+' : ''}${change}</span><span><b>${escapeHtml(m.reason)}</b><small>${escapeHtml(timeAgo(m.created_at))}${m.note ? ' · ' + escapeHtml(m.note) : ''}</small></span></li>`;
            })
            .join('')
        : '<li class="tile-empty">No movements recorded for this type yet.</li>';
    } catch (error) {
      if (disposed || request !== detailRequest) return;
      if (error.status === 401) onSessionExpired();
      const list = detail.querySelector('[data-inv-moves]');
      if (list) list.innerHTML = `<li class="tile-error">${escapeHtml(error.message)}</li>`;
    }
  }

  async function loadFlow() {
    try {
      // The API allows up to 100 rows per page; the chart says what it covers.
      const { data, meta } = await api('/blood-stock/movements?limit=100&sort=-created_at', { includeMeta: true });
      if (disposed) return;
      const today = new Date();
      const days = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
        days.push({ key: dayKey(d), label: shortDay.format(d), short: shortDay.format(d), in: 0, out: 0 });
      }
      const byKey = new Map(days.map((d) => [d.key, d]));
      for (const m of data) {
        const bucket = byKey.get(String(m.created_at).slice(0, 10));
        if (!bucket) continue;
        const n = Number(m.change_units) || 0;
        if (n > 0) bucket.in += n;
        else bucket.out += -n;
      }
      flowHost.innerHTML = flowBars(days, { title: 'Blood units in and out per day, last 30 days' });
      const covered = data.length < meta.total ? `latest ${data.length} of ${Number(meta.total).toLocaleString()} movements` : `${data.length} movements`;
      host.querySelector('[data-flow-caption]').textContent = `Units in and out per day · last 30 days · ${covered}`;
    } catch (error) {
      if (disposed) return;
      if (error.status === 401) onSessionExpired();
      flowHost.innerHTML = `<p class="tile-error" role="alert">${escapeHtml(error.message)}</p>`;
    }
  }

  function onClick(event) {
    const bag = event.target.closest('.bag[data-bag]');
    if (bag) {
      selected = selected === bag.dataset.bag ? null : bag.dataset.bag;
      markSelection();
      paintDetailShell();
      if (selected && matchMedia('(max-width: 1100px)').matches) detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (event.target.closest('[data-inv-clear]')) {
      selected = null;
      markSelection();
      paintDetailShell();
    }
    const filter = event.target.closest('[data-inv-filter]');
    if (filter) {
      event.preventDefault();
      host.dispatchEvent(new CustomEvent('inventory:filter', { bubbles: true, detail: filter.dataset.invFilter }));
    }
  }
  host.addEventListener('click', onClick);

  return {
    update(data) {
      stock = data;
      paintSummary();
      paintBags();
      paintDetailShell();
      loadFlow();
    },
    dispose() {
      disposed = true;
      host.removeEventListener('click', onClick);
    }
  };
}
