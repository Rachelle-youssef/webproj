// Personal dashboard for donors, patients and hospitals (admins get commandCenter.js).
// Same API calls as before; the layout is a bento grid with a role-specific hero.
import { api } from './api.js';
import { watchUpdates } from './liveRefresh.js';
import { icon } from './ui/icons.js';
import { countUp, reveal } from './ui/motion.js';
import { CAN_GIVE_TO } from './ui/bloodBag.js';

const INTERVAL_DAYS = 56; // Matches BLL/bloodRules.js DONATION_INTERVAL_DAYS.

export function mountOverview(root, user, types, escapeHtml, onSessionExpired) {
  const donor = user.role === 'donor';
  const first = escapeHtml(user.full_name.split(' ')[0]);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Beirut'
    }).format(new Date())
  );
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const actions = donor
    ? [
        [
          'droplet',
          'Give blood',
          'Find compatible requests and track your donation from offer to collection.',
          'donor',
          'Open blood donations',
          'blood'
        ],
        [
          'pill',
          'Share medicine',
          'Submit a medicine batch and follow its review.',
          'donor-medicines',
          'Open medicine donations',
          'medicine'
        ]
      ]
    : [
        [
          'droplet',
          'Request blood',
          'Send your hospital request and follow the units received.',
          'requests',
          'Open blood requests',
          'blood'
        ],
        [
          'pill',
          'Find medicine',
          'Browse available batches and follow your medicine requests.',
          'medicines',
          'Open medicines',
          'medicine'
        ]
      ];
  const bloodType = donor ? user.donor?.blood_type || '' : '';
  const heroSide = donor
    ? `<div class="donor-pass glass" data-eligibility>
        <div class="pass-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100" style="--p:0"/></svg>
          <div class="pass-type"><small>Blood type</small><strong>${escapeHtml(bloodType || '—')}</strong></div></div>
        <div class="pass-copy"><b data-eligibility-title>Checking eligibility…</b><span data-eligibility-detail>Your 56-day donation interval is tracked automatically.</span>
        ${bloodType && CAN_GIVE_TO[bloodType] ? `<span class="pass-compat">${icon('droplets', { size: 14 })}Can give to ${CAN_GIVE_TO[bloodType].map((t) => `<i class="chip">${t}</i>`).join('')}</span>` : ''}</div>
      </div>`
    : `<div class="donor-pass glass"><span class="pass-icon">${icon(user.role === 'hospital' ? 'building' : 'heart-pulse', { size: 30 })}</span>
        <div class="pass-copy"><b>${user.role === 'hospital' ? 'Hospital workspace' : 'Patient workspace'}</b><span>Requests are reviewed by an admin, then opened to compatible donors.</span>
        <a class="btn sm" href="#/requests">${icon('plus', { size: 16 })}New blood request</a></div></div>`;
  root.innerHTML = `<header class="overview-hero" data-reveal>
      <div class="overview-hero-copy"><p class="eyebrow">${greeting}</p><h1>Hello, ${first}.</h1>
        <p>${donor ? 'Your next connection could help someone move forward.' : 'Keep your blood and medicine requests together, one step at a time.'}</p></div>
      ${heroSide}
    </header>
    <section aria-labelledby="next-title" class="overview-block"><div class="section-heading"><h2 id="next-title">Your next steps</h2><span class="mute">${icon('wifi', { size: 14 })} Updates live</span></div>
      <div data-overview-tasks class="overview-tasks" aria-live="polite">${'<div class="task-card is-skeleton" aria-hidden="true"><span class="sk sk-line w60"></span><span class="sk sk-line w30 tall"></span><span class="sk sk-line w80"></span></div>'.repeat(donor ? 4 : 3)}</div></section>
    <section aria-labelledby="paths-title" class="overview-block"><h2 id="paths-title">Choose your path</h2>
      <div class="path-grid">${actions
        .map(
          (
            [glyph, title, description, route, label, kind],
            i
          ) => `<a class="path-card ${kind}" href="#/${route}" data-reveal style="--i:${i}">
        <span class="way-icon">${icon(glyph, { size: 24 })}</span><h3>${title}</h3><p>${description}</p><span class="path-link">${label}${icon('arrow-up-right', { size: 16 })}</span></a>`
        )
        .join('')}
        <a class="path-card map" href="#/map" data-reveal style="--i:2"><span class="way-icon">${icon('map', { size: 24 })}</span><h3>Request map</h3><p>See open requests at hospitals across Lebanon.</p><span class="path-link">Open the map${icon('arrow-up-right', { size: 16 })}</span></a></div></section>
    <section class="journey-note" data-reveal><div><p class="eyebrow">From connection to care</p><h2>Follow each step.</h2>
      <p>Blood offers move through admin acceptance and collection. Medicine batches are reviewed before they become available.</p></div>
      <ol class="journey-line" aria-label="Donation process"><li>${icon(donor ? 'heart-handshake' : 'clipboard', { size: 18 })}<span>${donor ? 'Offer' : 'Request'}</span></li><li>${icon('shield-check', { size: 18 })}<span>Admin review</span></li><li>${icon(donor ? 'droplet' : 'package', { size: 18 })}<span>Collection or handoff</span></li><li>${icon('sparkles', { size: 18 })}<span>Impact recorded</span></li></ol></section>`;
  const tasks = root.querySelector('[data-overview-tasks]');
  async function count(path) {
    const response = await api(path + '&limit=1&page=1', { includeMeta: true });
    return response.meta.total;
  }
  let definitions;
  if (donor) {
    definitions = [
      {
        label: 'Blood eligibility',
        icon: 'calendar',
        route: 'donor',
        read: () => api('/blood-donations/eligibility'),
        display: (v) => (v.eligible ? 'Eligible' : `${Number(v.days_remaining)} days`),
        detail: 'Until you can offer again'
      },
      {
        label: 'Invitations to answer',
        icon: 'heart-handshake',
        route: 'donor',
        read: () => count('/blood-donations?status=invited'),
        detail: 'Review your blood invitations'
      },
      {
        label: 'Accepted blood offers',
        icon: 'clock',
        route: 'donor',
        read: () => count('/blood-donations?status=accepted'),
        detail: 'Awaiting collection'
      },
      {
        label: 'Medicine batches in review',
        icon: 'pill',
        route: 'donor-medicines',
        read: () => count('/medicines?status=pending'),
        detail: 'Follow the admin decision'
      }
    ];
  } else {
    definitions = [
      {
        label: 'Blood requests in review',
        icon: 'clipboard',
        route: 'requests',
        read: () => count('/blood-requests?status=pending'),
        detail: 'Awaiting an admin decision'
      },
      {
        label: 'Open blood requests',
        icon: 'heart-pulse',
        route: 'requests',
        read: () => count('/blood-requests?status=open'),
        detail: 'Follow units received'
      },
      {
        label: 'Medicine requests in review',
        icon: 'pill',
        route: 'medicines',
        read: () => count('/medicine-requests?status=pending'),
        detail: 'Awaiting medicine handoff'
      }
    ];
  }
  function paintEligibility(value) {
    const card = root.querySelector('[data-eligibility]');
    if (!card) return;
    const remaining = Math.max(0, Number(value.days_remaining) || 0);
    const progress = value.eligible
      ? 100
      : Math.round(
          ((INTERVAL_DAYS - Math.min(INTERVAL_DAYS, remaining)) / INTERVAL_DAYS) * 100
        );
    card.querySelector('.ring-fill').style.setProperty('--p', String(progress));
    card.classList.toggle('is-eligible', Boolean(value.eligible));
    card.querySelector('[data-eligibility-title]').textContent = value.eligible
      ? 'Your donation waiting period is complete'
      : `${remaining} day${remaining === 1 ? '' : 's'} until your next donation`;
    card.querySelector('[data-eligibility-detail]').textContent = value.eligible
      ? 'Find a compatible request or offer to the blood bank. Staff will confirm eligibility before collection.'
      : `Next eligible on ${value.next_eligible_date}.`;
  }
  let fetching = false;
  let firstLoad = true;
  async function load() {
    fetching = true;
    try {
      const results = await Promise.allSettled(definitions.map((item) => item.read()));
      if (!root.isConnected) return;
      if (results.some((r) => r.status === 'rejected' && r.reason.status === 401)) {
        onSessionExpired();
        return;
      }
      tasks.innerHTML = definitions
        .map((item, index) => {
          const result = results[index];
          const loaded = result.status === 'fulfilled';
          const numeric = loaded && !item.display;
          const value = loaded
            ? item.display
              ? item.display(result.value)
              : Number(result.value)
            : 'Unavailable';
          const hot = numeric && Number(result.value) > 0;
          return `<a class="task-card${hot ? ' is-hot' : ''}" href="#/${item.route}"><span class="task-top"><span class="kpi-icon">${icon(item.icon, { size: 18 })}</span>${icon('arrow-up-right', { size: 16, className: 'task-arrow' })}</span>
            <strong ${numeric ? `data-count="${Number(value)}"` : ''}>${numeric ? '0' : escapeHtml(value)}</strong><span>${item.label}</span>
            <small>${escapeHtml(loaded ? item.detail : result.reason.message)}</small></a>`;
        })
        .join('');
      tasks
        .querySelectorAll('[data-count]')
        .forEach((el) =>
          countUp(el, el.dataset.count, { duration: firstLoad ? 900 : 300 })
        );
      if (donor && results[0].status === 'fulfilled') paintEligibility(results[0].value);
      if (firstLoad) reveal(root);
      firstLoad = false;
    } finally {
      fetching = false;
    }
  }
  load();
  return watchUpdates(root, load, () => fetching);
}
