// Stacked toasts. Text is always inserted with textContent (never HTML).
import { icon } from './icons.js';

const TONES = {
  success: { icon: 'check-circle', role: 'status', time: 5000 },
  info: { icon: 'info', role: 'status', time: 6000 },
  error: { icon: 'alert-triangle', role: 'alert', time: 10000 },
  emergency: { icon: 'siren', role: 'alert', time: 14000 }
};

function region() {
  return document.querySelector('#toast');
}

export function dismissToast(item) {
  if (!item?.isConnected || item.classList.contains('is-leaving')) return;
  clearTimeout(Number(item.dataset.timer));
  item.classList.add('is-leaving');
  const done = () => item.remove();
  item.addEventListener('animationend', done, { once: true });
  setTimeout(done, 400);
}

export function clearToasts(tone) {
  region()
    ?.querySelectorAll(tone ? `.toast--${tone}` : '.toast')
    .forEach((item) => dismissToast(item));
}

/**
 * toast('Saved', { tone: 'success', title: 'Done', href: '#/x', linkLabel: 'Open' })
 */
export function toast(message, { tone = 'info', title = '', href = '', linkLabel = '' } = {}) {
  const host = region();
  if (!host || !message) return null;
  const config = TONES[tone] || TONES.info;
  // Never stack the same message twice.
  for (const existing of host.querySelectorAll('.toast')) {
    if (existing.dataset.toastKey === message) dismissToast(existing);
  }
  const item = document.createElement('div');
  item.className = `toast toast--${tone}`;
  item.dataset.toastKey = message;
  item.setAttribute('role', config.role);
  const glyph = document.createElement('span');
  glyph.className = 'toast-icon';
  glyph.innerHTML = icon(config.icon, { size: 18 });
  const body = document.createElement('div');
  body.className = 'toast-body';
  if (title) {
    const heading = document.createElement('b');
    heading.textContent = title;
    body.append(heading);
  }
  const text = document.createElement('span');
  text.textContent = message;
  body.append(text);
  if (href) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = linkLabel || 'Open';
    link.addEventListener('click', () => dismissToast(item));
    body.append(link);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss message');
  close.innerHTML = icon('x', { size: 16 });
  close.addEventListener('click', () => dismissToast(item));
  const timerBar = document.createElement('i');
  timerBar.className = 'toast-timer';
  timerBar.style.animationDuration = config.time + 'ms';
  item.append(glyph, body, close, timerBar);
  host.append(item);
  const all = host.querySelectorAll('.toast:not(.is-leaving)');
  if (all.length > 4) dismissToast(all[0]);
  let remaining = config.time;
  let started = Date.now();
  const arm = () => {
    started = Date.now();
    item.dataset.timer = String(setTimeout(() => dismissToast(item), remaining));
  };
  item.addEventListener('pointerenter', () => {
    clearTimeout(Number(item.dataset.timer));
    remaining -= Date.now() - started;
    item.classList.add('is-paused');
  });
  item.addEventListener('pointerleave', () => {
    item.classList.remove('is-paused');
    arm();
  });
  arm();
  return item;
}
