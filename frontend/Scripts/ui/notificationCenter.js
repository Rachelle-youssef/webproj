// Sliding notification center + new-notification toasts.
// Uses the existing endpoints only: GET /notifications, GET /notifications/unread-count,
// PATCH /notifications/:id/read and PATCH /notifications/read-all.
import { api } from '../api.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { notificationTarget } from '../communityView.js';

const KIND = {
  sos: ['SOS alert', 'siren'],
  request: ['Blood request', 'droplet'],
  invite: ['Invitation', 'heart-handshake'],
  response: ['Response', 'inbox'],
  donation: ['Blood donation', 'droplet'],
  medicine: ['Medicine', 'pill'],
  thanks: ['Thank you', 'sparkles'],
  account: ['Account update', 'user']
};

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function timeAgo(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const steps = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [7, 'day'],
    [4.35, 'week'],
    [12, 'month'],
    [Infinity, 'year']
  ];
  let amount = seconds;
  for (const [size, unit] of steps) {
    if (Math.abs(amount) < size) return relative.format(Math.round(amount), unit);
    amount /= size;
  }
  return '';
}

export function createNotificationCenter({
  getUser,
  escapeHtml,
  onUnreadCount,
  onSessionExpired
}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'drawer';
  dialog.setAttribute('aria-labelledby', 'drawer-title');
  dialog.innerHTML = `<div class="drawer-panel">
    <header class="drawer-head"><div><p class="eyebrow">Inbox</p><h2 id="drawer-title">Notifications</h2></div>
      <button class="icon-btn" type="button" data-drawer-close aria-label="Close notifications">${icon('x')}</button></header>
    <div class="drawer-tools"><div class="seg" role="group" aria-label="Show">
      <button type="button" data-drawer-filter="" aria-pressed="true">All</button><button type="button" data-drawer-filter="false" aria-pressed="false">Unread <span data-drawer-count></span></button></div>
      <button class="btn ghost sm" type="button" data-drawer-readall>${icon('check', { size: 16 })}Mark all read</button></div>
    <p class="drawer-msg" data-drawer-msg role="status" hidden></p>
    <ol class="drawer-list" data-drawer-list aria-live="polite"></ol>
    <footer class="drawer-foot"><a class="btn ghost" href="#/notifications" data-drawer-close>Open full inbox ${icon('arrow-right', { size: 16 })}</a></footer>
  </div>`;
  document.body.append(dialog);
  const list = dialog.querySelector('[data-drawer-list]');
  const msg = dialog.querySelector('[data-drawer-msg]');
  const countBadge = dialog.querySelector('[data-drawer-count]');
  const readAll = dialog.querySelector('[data-drawer-readall]');
  let filter = '';
  let generation = 0;
  let busy = false;
  let unread = 0;
  let opener = null;

  function skeleton() {
    list.innerHTML = Array.from({ length: 4 })
      .map(
        () =>
          '<li class="drawer-item is-skeleton" aria-hidden="true"><span class="sk sk-circle"></span><div><span class="sk sk-line w60"></span><span class="sk sk-line w90"></span></div></li>'
      )
      .join('');
  }

  function paintCount(count) {
    unread = count;
    countBadge.textContent = count ? String(count > 99 ? '99+' : count) : '';
    readAll.disabled = busy || !count;
  }

  async function load() {
    const user = getUser();
    if (!user) return;
    const request = ++generation;
    if (!list.children.length) skeleton();
    const query = new URLSearchParams({ page: 1, limit: 8, sort: '-created_at' });
    if (filter) query.set('is_read', filter);
    const [rows, count] = await Promise.allSettled([
      api('/notifications?' + query),
      api('/notifications/unread-count')
    ]);
    if (request !== generation || !dialog.open) return;
    if ([rows, count].some((r) => r.status === 'rejected' && r.reason.status === 401)) {
      close();
      onSessionExpired();
      return;
    }
    if (count.status === 'fulfilled') {
      const n = Number(count.value.count);
      paintCount(n);
      onUnreadCount(n);
    }
    if (rows.status === 'rejected') {
      list.innerHTML = `<li class="drawer-empty" role="alert">${icon('wifi-off', { size: 28 })}<b>Couldn’t load notifications</b><span>${escapeHtml(rows.reason.message)}</span></li>`;
      return;
    }
    const data = rows.value;
    if (!data.length) {
      list.innerHTML = `<li class="drawer-empty">${icon('inbox', { size: 28 })}<b>${filter ? 'You’re all caught up' : 'No notifications yet'}</b><span>New requests, invitations and updates will appear here.</span></li>`;
      return;
    }
    list.innerHTML = data
      .map((row) => {
        const read = row.is_read === true || row.is_read === 1;
        const [label, glyph] = KIND[row.type] || ['Notification', 'bell'];
        const target = notificationTarget(row, user.role);
        return `<li class="drawer-item ${read ? '' : 'is-unread'} ${row.type === 'sos' ? 'is-sos' : ''}">
          <span class="drawer-icon kind-${escapeHtml(row.type)}">${icon(glyph, { size: 18 })}</span>
          <div class="drawer-body"><p class="drawer-meta"><b>${escapeHtml(label)}</b><time datetime="${escapeHtml(row.created_at)}">${escapeHtml(timeAgo(row.created_at))}</time></p>
            <p>${escapeHtml(row.message)}</p>
            <div class="drawer-actions">${target ? `<a href="#/${target.path}" data-drawer-close>${escapeHtml(target.label)}</a>` : ''}${read ? '' : `<button type="button" class="link-btn" data-drawer-read="${Number(row.id)}">Mark read</button>`}</div></div>
          ${read ? '' : '<i class="unread-dot" aria-label="Unread"></i>'}</li>`;
      })
      .join('');
  }

  async function mark(id) {
    if (busy) return;
    busy = true;
    readAll.disabled = true;
    msg.hidden = true;
    try {
      const result = await api(
        id ? `/notifications/${id}/read` : '/notifications/read-all',
        { method: 'PATCH' }
      );
      msg.textContent = id
        ? 'Marked as read.'
        : `Marked ${Number(result?.updated ?? 0)} as read.`;
      msg.hidden = false;
      onUnreadCount(null);
      await load();
    } catch (error) {
      if (error.status === 401) {
        close();
        onSessionExpired();
        return;
      }
      msg.textContent = error.message;
      msg.hidden = false;
    } finally {
      busy = false;
      readAll.disabled = !unread;
    }
  }

  function open() {
    if (!getUser()) return;
    opener = document.activeElement;
    list.replaceChildren();
    msg.hidden = true;
    dialog.showModal();
    dialog.querySelector('[data-drawer-close]').focus();
    load();
  }
  function close() {
    if (!dialog.open) return;
    dialog.classList.add('is-closing');
    setTimeout(
      () => {
        dialog.classList.remove('is-closing');
        dialog.close();
      },
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180
    );
  }
  dialog.addEventListener('close', () => opener?.focus?.());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-drawer-close]')) close();
    const read = event.target.closest('[data-drawer-read]');
    if (read) mark(Number(read.dataset.drawerRead));
    if (event.target.closest('[data-drawer-readall]')) mark(0);
    const tab = event.target.closest('[data-drawer-filter]');
    if (tab) {
      filter = tab.dataset.drawerFilter;
      dialog
        .querySelectorAll('[data-drawer-filter]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b === tab)));
      list.replaceChildren();
      load();
    }
  });
  window.addEventListener('lifelink:notifications-changed', () => {
    if (dialog.open) load();
  });
  document.addEventListener('lifelink:navigation', close);

  /** Called when the live unread count rises: toast the newest unread item. */
  async function announceNewest() {
    const user = getUser();
    if (!user || dialog.open) return;
    try {
      const [latest] = await api(
        '/notifications?page=1&limit=1&sort=-created_at&is_read=false'
      );
      if (!latest || getUser()?.id !== user.id) return;
      const target = notificationTarget(latest, user.role);
      const sos = latest.type === 'sos';
      toast(latest.message, {
        tone: sos ? 'emergency' : 'info',
        title: sos
          ? 'Emergency blood alert'
          : (KIND[latest.type] || ['New notification'])[0],
        href: target ? '#/' + target.path : '#/notifications',
        linkLabel: target ? target.label : 'Open inbox'
      });
    } catch {
      /* The badge already shows the count; a toast is optional. */
    }
  }

  return { open, close, announceNewest };
}
