// Animated blood bag. The liquid height is the real recorded unit count, scaled
// against the best-stocked blood type (never less than 20 units) so the bags can be
// compared at a glance. Levels use the same bands as the public homepage legend.
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

export const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

// Red-cell compatibility: the same 27 donor -> recipient pairs as
// backend/database/schema.sql (table blood_compatibility). Reference data only.
export const CAN_GIVE_TO = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+']
};
export const CAN_RECEIVE_FROM = Object.fromEntries(
  BLOOD_TYPES.map((recipient) => [
    recipient,
    BLOOD_TYPES.filter((donor) => CAN_GIVE_TO[donor].includes(recipient))
  ])
);

export function stockLevel(units) {
  const n = Math.max(0, Number(units) || 0);
  if (n < 3) return { key: 'low', label: n === 0 ? 'Out of stock' : 'Critical' };
  if (n < 8) return { key: 'limited', label: 'Limited' };
  return { key: 'ok', label: 'Available' };
}

export function bagScale(stock) {
  return Math.max(20, ...stock.map((s) => Number(s.units_available) || 0));
}

let uid = 0;
/** Returns markup for one bag. `interactive` renders a button. */
export function bloodBag({ type, units, scale, interactive = false, size = 'md' }) {
  const n = Math.max(0, Number(units) || 0);
  const level = Math.min(1, n / scale);
  const state = stockLevel(n);
  const id = 'bag' + ++uid;
  const tag = interactive ? 'button' : 'div';
  const attrs = interactive
    ? `type="button" data-bag="${esc(type)}" aria-pressed="false" aria-label="${esc(type)}: ${n} units, ${state.label}. Show details."`
    : `role="img" aria-label="${esc(type)}: ${n} units, ${state.label}"`;
  return `<${tag} class="bag bag--${state.key} bag--${size}" style="--level:${level.toFixed(3)}" ${attrs}>
    <svg class="bag-svg" viewBox="0 0 120 190" aria-hidden="true" focusable="false">
      <defs><clipPath id="${id}"><path d="M22 36h76a10 10 0 0 1 10 10v92c0 14-10 24-24 26l-14 2h-20l-14-2c-14-2-24-12-24-26V46a10 10 0 0 1 10-10Z"/></clipPath></defs>
      <path class="bag-tab" d="M46 6h28a6 6 0 0 1 6 6v24H40V12a6 6 0 0 1 6-6Z"/><circle class="bag-hole" cx="60" cy="18" r="5"/>
      <g clip-path="url(#${id})">
        <rect class="bag-back" x="0" y="30" width="120" height="150"/>
        <g class="bag-liquid"><path class="bag-wave bag-wave-b" d="M-120 40q15-7 30 0t30 0 30 0 30 0 30 0 30 0 30 0 30 0V200H-120Z"/><path class="bag-wave bag-wave-a" d="M-120 40q15 7 30 0t30 0 30 0 30 0 30 0 30 0 30 0 30 0V200H-120Z"/></g>
        <g class="bag-ticks"><path d="M92 62h8M92 90h8M92 118h8M92 146h8"/></g>
        <path class="bag-shine" d="M28 52c0 30 0 60 4 86"/>
      </g>
      <path class="bag-outline" d="M22 36h76a10 10 0 0 1 10 10v92c0 14-10 24-24 26l-14 2h-20l-14-2c-14-2-24-12-24-26V46a10 10 0 0 1 10-10Z"/>
      <path class="bag-tube" d="M60 168v16"/><rect class="bag-port" x="52" y="166" width="16" height="8" rx="2"/>
      <rect class="bag-label" x="30" y="88" width="60" height="40" rx="7"/>
      <text class="bag-type" x="60" y="115" text-anchor="middle">${esc(type)}</text>
    </svg>
    <span class="bag-meta"><b data-count="${n}">0</b><small>units</small></span>
    <span class="bag-state"><i aria-hidden="true"></i>${state.label}</span>
  </${tag}>`;
}

/** After insertion, let the liquid rise from empty to its level. */
export function fillBags(root) {
  const bags = root.querySelectorAll('.bag');
  bags.forEach((bag) => bag.classList.add('is-filling'));
  requestAnimationFrame(() =>
    requestAnimationFrame(() => bags.forEach((bag) => bag.classList.remove('is-filling')))
  );
}
