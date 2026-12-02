// Admin command center (the admin's Overview). A bento grid over existing endpoints:
//   GET /admin/stats                     counts, 14-day activity, open requests by urgency, stock
//   GET /blood-requests?status=open      SOS / urgent requests to coordinate
//   GET /admin/audit-logs                live activity timeline
//   GET /notifications                   the admin's latest notifications
//   GET /medicines?status=…&limit=1      medicine totals per status (meta.total only)
// Each tile loads independently, so one failing call never blanks the page.
import { api } from './api.js';
import { watchUpdates } from './liveRefresh.js';
import { icon } from './ui/icons.js';
import { countUp, reveal } from './ui/motion.js';
import { areaChart, donut } from './ui/charts.js';
import { bloodBag, bagScale, fillBags, stockLevel } from './ui/bloodBag.js';
import { timeAgo } from './ui/notificationCenter.js';
import { notificationTarget } from './communityView.js';

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Beirut' });

const ENTITY_ICONS = {
  blood_donation: 'droplet',
  blood_request: 'heart-pulse',
  blood_stock: 'droplets',
  medicine: 'pill',
  medicine_request: 'clipboard',
  medicine_call: 'megaphone',
  user: 'user',
  auth: 'log-in',
  session: 'log-in'
};

export function humanizeAction(action) {
  const text = String(action || 'event').replace(/[._]/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function skeletonRows(n) {
  return Array.from({ length: n })
    .map(() => '<li class="is-skeleton" aria-hidden="true"><span class="sk sk-circle"></span><div><span class="sk sk-line w70"></span><span class="sk sk-line w40"></span></div></li>')
    .join('');
}

export function mountCommandCenter(root, user, types, escapeHtml, onSessionExpired) {
  const kpis = [
    ['open_requests', 'Open blood requests', 'heart-pulse', 'admin?queue=openBlood', 'Visible to donors'],
    ['pending_requests', 'Requests to review', 'clipboard', 'admin', 'Awaiting admin decision'],
    ['pending_donations', 'Offers to accept', 'heart-handshake', 'admin?queue=offers', 'Arrange collection'],
    ['accepted_donations', 'Awaiting collection', 'clock', 'admin?queue=collections', 'Confirm after collection']
  ];
  const quick = [
    ['plus', 'New blood appeal', '#/admin'],
    ['droplets', 'Adjust stock', '#/admin-stock'],
    ['scan-line', 'Scan QR', '#/admin-scanner'],
    ['megaphone', 'Medicine appeal', '#/admin-calls']
  ];
  root.innerHTML = `<header class="cc-head">
      <div><p class="eyebrow">${escapeHtml(longDate.format(new Date()))}</p><h1>Command center</h1>
        <p class="mute">Good to see you, ${escapeHtml(user.full_name.split(' ')[0])}. Here is LifeLink right now.</p></div>
      <nav class="quick-actions" aria-label="Quick actions">${quick
        .map(([glyph, label, href]) => `<a class="quick-action" href="${href}">${icon(glyph, { size: 18 })}<span>${label}</span></a>`)
        .join('')}</nav>
    </header>
    <div class="bento">
      ${kpis
        .map(
          ([key, label, glyph, route, hint], i) => `<a class="tile kpi" href="#/${route}" data-kpi="${key}" data-reveal style="--i:${i}">
          <span class="kpi-icon">${icon(glyph, { size: 20 })}</span><span class="kpi-label">${label}</span>
          <b class="kpi-value" data-kpi-value><span class="sk sk-line w40"></span></b><span class="kpi-hint">${hint}${icon('arrow-up-right', { size: 15 })}</span></a>`
        )
        .join('')}
      <section class="tile tile-chart span-8" data-reveal aria-labelledby="cc-activity"><header class="tile-head"><div><h2 id="cc-activity">Donation activity</h2><p>Blood offers and medicine batches submitted · last 14 days</p></div><div class="tile-stat" data-activity-total></div></header><div data-activity class="chart-host"><div class="sk sk-chart"></div></div></section>
      <section class="tile span-4" data-reveal style="--i:1" aria-labelledby="cc-urgency"><header class="tile-head"><div><h2 id="cc-urgency">Open requests by urgency</h2><p>Approved and visible to donors</p></div></header><div data-urgency class="chart-host"><div class="sk sk-donut"></div></div></section>
      <section class="tile tile-urgent span-5" data-reveal aria-labelledby="cc-urgent"><header class="tile-head"><div><h2 id="cc-urgent"><span class="live-dot red"></span>Urgent requests</h2><p>SOS first, then urgent</p></div><a class="tile-link" href="#/admin?queue=openBlood">All open ${icon('arrow-right', { size: 15 })}</a></header><ul class="urgent-list" data-urgent>${skeletonRows(4)}</ul></section>
      <section class="tile tile-inventory span-7" data-reveal style="--i:1" aria-labelledby="cc-stock"><header class="tile-head"><div><h2 id="cc-stock">Blood inventory</h2><p data-stock-summary>Units recorded in the blood bank</p></div><a class="tile-link" href="#/admin-stock">Manage ${icon('arrow-right', { size: 15 })}</a></header><div data-stock class="mini-bags"><div class="sk sk-chart"></div></div><ul class="stock-alerts" data-stock-alerts aria-label="Blood types below 8 units"></ul></section>
      <section class="tile span-4" data-reveal aria-labelledby="cc-medicine"><header class="tile-head"><div><h2 id="cc-medicine">Medicine</h2><p>Donated batches by status</p></div><a class="tile-link" href="#/admin-inventory">Inventory ${icon('arrow-right', { size: 15 })}</a></header><div data-medicine>${skeletonRows(3)}</div></section>
      <section class="tile span-4" data-reveal style="--i:1" aria-labelledby="cc-timeline"><header class="tile-head"><div><h2 id="cc-timeline">Live activity</h2><p>Latest recorded actions</p></div><a class="tile-link" href="#/admin-audit">Audit ${icon('arrow-right', { size: 15 })}</a></header><ol class="timeline" data-timeline>${skeletonRows(5)}</ol></section>
      <section class="tile span-4" data-reveal style="--i:2" aria-labelledby="cc-notes"><header class="tile-head"><div><h2 id="cc-notes">Notifications</h2><p>For your account</p></div><button class="tile-link" type="button" data-open-notifications>Open ${icon('arrow-right', { size: 15 })}</button></header><ul class="note-list" data-notes>${skeletonRows(4)}</ul></section>
    </div>`;

  const find = (s) => root.querySelector(s);
  let fetching = false;
  let firstLoad = true;

  const failed = (host, error) => {
    host.innerHTML = `<p class="tile-error" role="alert">${icon('wifi-off', { size: 18 })}<span>${escapeHtml(error.message)}</span></p>`;
  };

  function paintStats(stats) {
    root.querySelectorAll('[data-kpi]').forEach((tile) => {
      const value = tile.querySelector('[data-kpi-value]');
      const n = Number(stats[tile.dataset.kpi]) || 0;
      if (value.querySelector('.sk')) value.textContent = '0';
      countUp(value, n);
      tile.classList.toggle('is-hot', tile.dataset.kpi === 'pending_requests' && n > 0);
    });
    // Fill the 14-day window so quiet days show as zero.
    const byDay = new Map((stats.daily || []).map((row) => [String(row.d).slice(0, 10), Number(row.n) || 0]));
    const today = new Date();
    const series = [];
    for (let i = 13; i >= 0; i--) {
      const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
      const key = day.toISOString().slice(0, 10);
      series.push({ label: dayFormat.format(day), short: String(day.getUTCDate()), value: byDay.get(key) || 0 });
    }
    const total = series.reduce((sum, p) => sum + p.value, 0);
    find('[data-activity]').innerHTML = areaChart(series, { title: 'Donation activity, last 14 days', unit: 'submissions' });
    find('[data-activity-total]').innerHTML = `<b data-count="${total}">0</b><span>submissions</span>`;
    const urgency = Object.fromEntries((stats.urgency || []).map((r) => [r.urgency, Number(r.n) || 0]));
    find('[data-urgency]').innerHTML = donut(
      [
        { label: 'SOS', value: urgency.sos || 0, tone: 'sos' },
        { label: 'Urgent', value: urgency.urgent || 0, tone: 'urgent' },
        { label: 'Normal', value: urgency.normal || 0, tone: 'normal' }
      ],
      { title: 'Open blood requests by urgency', centerLabel: 'open' }
    );
    const stock = stats.stock || [];
    const scale = bagScale(stock);
    const short = stock.filter((s) => stockLevel(s.units_available).key === 'low');
    find('[data-stock]').innerHTML = stock.map((s) => bloodBag({ type: s.blood_type, units: s.units_available, scale, size: 'sm' })).join('');
    const totalUnits = stock.reduce((sum, s) => sum + (Number(s.units_available) || 0), 0);
    find('[data-stock-summary]').innerHTML = short.length
      ? `<span class="shortage">${icon('alert-triangle', { size: 14 })}${short.map((s) => escapeHtml(s.blood_type)).join(', ')} critically low</span> · ${totalUnits.toLocaleString()} units total`
      : `${totalUnits.toLocaleString()} units total · no critical shortages`;
    const limited = stock.filter((s) => stockLevel(s.units_available).key !== 'ok');
    const alerts = find('[data-stock-alerts]');
    alerts.innerHTML = limited.length
      ? limited
          .sort((a, b) => Number(a.units_available) - Number(b.units_available))
          .map((s) => {
            const level = stockLevel(s.units_available);
            return `<li class="level-${level.key}"><span class="type-chip">${escapeHtml(s.blood_type)}</span><span><b>${level.label}</b> · ${Number(s.units_available)} units</span><a href="#/admin?queue=openBlood">Find donors ${icon('arrow-right', { size: 14 })}</a></li>`;
          })
          .join('')
      : `<li class="tile-empty">${icon('check-circle', { size: 20 })}<span>Every blood type has 8 or more units.</span></li>`;
    fillBags(find('[data-stock]'));
    root.querySelectorAll('[data-activity-total] [data-count], [data-urgency] [data-count], [data-stock] [data-count]').forEach((el) => countUp(el, el.dataset.count));
    paintMedicineExtras(stats);
  }

  let medicineTotals = null;
  let medicineStats = null;
  function paintMedicineExtras(stats) {
    medicineStats = stats;
    paintMedicine();
  }
  function paintMedicine() {
    const host = find('[data-medicine]');
    if (!medicineTotals) return;
    const rows = [
      ['approved', 'Available (approved)', 'ok'],
      ['pending', 'Awaiting review', 'warn'],
      ['dispensed', 'Fully dispensed', 'info'],
      ['expired', 'Expired', 'muted'],
      ['rejected', 'Rejected', 'muted']
    ];
    const max = Math.max(1, ...rows.map(([key]) => medicineTotals[key] ?? 0));
    host.innerHTML = `<ul class="bar-list">${rows
      .map(([key, label, tone]) => {
        const n = medicineTotals[key];
        return `<li><span>${label}</span><b>${n === null ? '—' : Number(n).toLocaleString()}</b><span class="bar tone-${tone}"><i style="--w:${n ? Math.max(3, (n / max) * 100) : 0}%"></i></span></li>`;
      })
      .join('')}</ul>
      <div class="mini-stats"><a href="#/admin-medicines?queue=medicine"><b>${Number(medicineStats?.pending_medicine_requests ?? 0)}</b><span>requests to hand out</span></a><a href="#/admin-calls"><b>${Number(medicineStats?.open_medicine_calls ?? 0)}</b><span>open appeals</span></a></div>`;
  }

  async function loadMedicineTotals() {
    const statuses = ['approved', 'pending', 'dispensed', 'expired', 'rejected'];
    const results = await Promise.allSettled(
      statuses.map((status) => api(`/medicines?status=${status}&limit=1&page=1`, { includeMeta: true }))
    );
    if (results.some((r) => r.status === 'rejected' && r.reason.status === 401)) throw results.find((r) => r.status === 'rejected').reason;
    medicineTotals = Object.fromEntries(statuses.map((s, i) => [s, results[i].status === 'fulfilled' ? Number(results[i].value.meta.total) : null]));
  }

  function paintUrgent(rows) {
    const host = find('[data-urgent]');
    if (!rows.length) {
      host.innerHTML = `<li class="tile-empty">${icon('check-circle', { size: 22 })}<span>No SOS or urgent requests are open.</span></li>`;
      return;
    }
    host.innerHTML = rows
      .map((row) => {
        const need = Number(row.units_needed) || 0;
        const got = Number(row.units_received) || 0;
        const pct = need ? Math.min(100, Math.round((got / need) * 100)) : 0;
        return `<li class="urgent-row urgency-${escapeHtml(row.urgency)}"><span class="type-chip">${escapeHtml(row.blood_type)}</span>
          <div><b>${escapeHtml(row.hospital_name)}</b><span>${escapeHtml(row.city || 'Lebanon')} · ${escapeHtml(timeAgo(row.created_at))}</span>
          <span class="meter sm" role="img" aria-label="${got} of ${need} units received"><span style="--w:${pct}%"></span></span></div>
          <span class="urgency-badge ${escapeHtml(row.urgency)}"><i></i>${row.urgency === 'sos' ? 'SOS' : 'Urgent'}</span></li>`;
      })
      .join('');
  }

  function paintTimeline(rows) {
    const host = find('[data-timeline]');
    host.innerHTML = rows.length
      ? rows
          .map(
            (row) => `<li><span class="tl-icon">${icon(ENTITY_ICONS[row.entity] || 'activity', { size: 15 })}</span><div><b>${escapeHtml(humanizeAction(row.action))}</b>
            <span>${row.entity ? escapeHtml(String(row.entity).replace(/_/g, ' ')) + (row.entity_id ? ' #' + Number(row.entity_id) : '') + ' · ' : ''}${escapeHtml(timeAgo(row.created_at))}</span></div></li>`
          )
          .join('')
      : `<li class="tile-empty">${icon('history', { size: 22 })}<span>No recorded actions yet.</span></li>`;
  }

  function paintNotes(rows) {
    const host = find('[data-notes]');
    host.innerHTML = rows.length
      ? rows
          .map((row) => {
            const read = row.is_read === true || row.is_read === 1;
            const target = notificationTarget(row, user.role);
            return `<li class="${read ? '' : 'is-unread'} ${row.type === 'sos' ? 'is-sos' : ''}"><a href="#/${target ? target.path : 'notifications'}"><span>${escapeHtml(row.message)}</span><small>${escapeHtml(timeAgo(row.created_at))}</small></a></li>`;
          })
          .join('')
      : `<li class="tile-empty">${icon('inbox', { size: 22 })}<span>You’re all caught up.</span></li>`;
  }

  async function load() {
    fetching = true;
    try {
      const [stats, sos, urgent, audit, notes, meds] = await Promise.allSettled([
        api('/admin/stats'),
        api('/blood-requests?status=open&urgency=sos&limit=4&sort=-created_at'),
        api('/blood-requests?status=open&urgency=urgent&limit=5&sort=-created_at'),
        api('/admin/audit-logs?limit=7&sort=-created_at'),
        api('/notifications?limit=4&sort=-created_at'),
        loadMedicineTotals()
      ]);
      if (!root.isConnected) return;
      const all = [stats, sos, urgent, audit, notes, meds];
      if (all.some((r) => r.status === 'rejected' && r.reason.status === 401)) {
        onSessionExpired();
        return;
      }
      if (stats.status === 'fulfilled') paintStats(stats.value);
      else {
        failed(find('[data-activity]'), stats.reason);
        failed(find('[data-urgency]'), stats.reason);
        failed(find('[data-stock]'), stats.reason);
        root.querySelectorAll('[data-kpi-value]').forEach((v) => (v.textContent = '—'));
      }
      if (sos.status === 'fulfilled' && urgent.status === 'fulfilled') paintUrgent([...sos.value, ...urgent.value].slice(0, 4));
      else failed(find('[data-urgent]'), (sos.reason || urgent.reason));
      if (audit.status === 'fulfilled') paintTimeline(audit.value);
      else failed(find('[data-timeline]'), audit.reason);
      if (notes.status === 'fulfilled') paintNotes(notes.value);
      else failed(find('[data-notes]'), notes.reason);
      if (meds.status === 'rejected') failed(find('[data-medicine]'), meds.reason);
      else if (stats.status === 'rejected') paintMedicine();
      if (firstLoad) {
        firstLoad = false;
        reveal(root);
      }
    } finally {
      fetching = false;
    }
  }
  load();
  return watchUpdates(root, load, () => fetching);
}
