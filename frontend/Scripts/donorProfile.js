import { api } from './api.js';
import { watchUpdates } from './liveRefresh.js';
import { donorMilestone } from './donorMilestones.js';

// Original vector artwork: a blood-drop seal, ribbon and level-specific ornament.
function badgeArtwork(minimum) {
  const crown =
    minimum === 10
      ? '<path class="donor-medal-crown" d="m23 10-2-8 7 4 4-6 4 6 7-4-2 8Z"/>'
      : '';
  const laurel =
    minimum >= 5
      ? '<path class="donor-medal-laurel" d="M21 42c-9-5-12-15-7-24m-1 8-5-3m5 10-6-1m9 7-5 2M43 42c9-5 12-15 7-24m1 8 5-3m-5 10 6-1m-9 7 5 2"/>'
      : '';
  return `<svg class="donor-medal" viewBox="0 0 64 76" aria-hidden="true" focusable="false">
    <defs><linearGradient id="donor-metal-${minimum}" x1="0" y1="0" x2="1" y2="1"><stop class="donor-metal-light"/><stop class="donor-metal-dark" offset="1"/></linearGradient></defs>
    <path class="donor-medal-ribbon" d="m17 43-6 28 12-6 9 8 4-28Zm30 0 6 28-12-6-9 8-4-28Z"/>
    <path class="donor-medal-ribbon-fold" d="m17 43 8 5-8 17m30-22-8 5 8 17"/>
    <path class="donor-medal-edge" d="m32 3 7 4 8 1 4 7 6 6-1 8 1 8-6 6-4 7-8 1-7 4-7-4-8-1-4-7-6-6 1-8-1-8 6-6 4-7 8-1Z"/>
    <circle cx="32" cy="29" r="22" fill="url(#donor-metal-${minimum})"/>
    <circle class="donor-medal-face" cx="32" cy="29" r="17.5"/>
    <circle class="donor-medal-engraving" cx="32" cy="29" r="14.5"/>
    <path class="donor-medal-drop" d="M32 16c-3 5-10 11-10 16a10 10 0 0 0 20 0c0-5-7-11-10-16Z"/>
    <path class="donor-medal-shine" d="M27 30c-1 3 0 5 2 6"/>
    ${laurel}${crown}
  </svg>`;
}

// My account shows only the current earned badge; screening belongs to donation actions.
export function mountDonorBadge(root, badge, onSessionExpired) {
  let disposed = false;
  let completedCount = null;

  async function loadBadge() {
    try {
      const response = await api('/blood-donations?status=completed&limit=1', {
        includeMeta: true
      });
      if (disposed) return;
      const total = Number(response.meta.total);
      if (total === completedCount) return;
      completedCount = total;
      const level = donorMilestone(total);
      badge.hidden = !level.current;
      badge.dataset.level = level.current ? String(level.current.minimum) : '';
      badge.innerHTML = level.current
        ? `${badgeArtwork(level.current.minimum)}<span class="donor-badge-caption"><small>LifeLink donor</small><span>${level.current.name}</span></span>`
        : '';
      badge.title = `${level.count} completed blood donation${level.count === 1 ? '' : 's'}`;
      badge.setAttribute(
        'aria-label',
        level.current ? `${level.current.name}: ${badge.title}` : ''
      );
    } catch (error) {
      if (disposed) return;
      if (error.status === 401) return onSessionExpired();
      completedCount = null;
      badge.hidden = true;
      badge.replaceChildren();
      badge.removeAttribute('title');
      badge.removeAttribute('aria-label');
    }
  }
  const stopLive = watchUpdates(root, loadBadge);
  loadBadge();
  return () => {
    disposed = true;
    stopLive();
  };
}
