// Community home. Every number on this page comes from the API:
//   public:     GET /feed/stats   (totals + blood bank stock)
//   signed in:  GET /feed/map     (open, mapped blood requests) and GET /feed (recent activity)
// Nothing is invented: when data needs a sign-in, the section says so instead.
import { api } from './api.js';
import { icon } from './ui/icons.js';
import { tilt, countUp, reducedMotion, pauseOffscreen, reveal } from './ui/motion.js';
import { bloodBag, bagScale, fillBags, BLOOD_TYPES, CAN_GIVE_TO, CAN_RECEIVE_FROM } from './ui/bloodBag.js';
import { getLebanonBoundary } from './lebanonMap.js';
import { timeAgo } from './ui/notificationCenter.js';

const number = (value) => Math.max(0, Number(value) || 0);
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]
  );

function stockBags(stock) {
  if (!Array.isArray(stock) || !stock.length) {
    return '<p class="home-unavailable">Blood stock is temporarily unavailable. You can still sign in to donate or request support.</p>';
  }
  const scale = bagScale(stock);
  return `<div class="home-stock-grid bag-row">${stock
    .map((item) => bloodBag({ type: item.blood_type, units: item.units_available, scale, interactive: true, size: 'sm' }))
    .join('')}</div>`;
}

function totalUnits(stock) {
  return Array.isArray(stock) ? stock.reduce((sum, s) => sum + number(s.units_available), 0) : null;
}

function impactStats(stats) {
  const items = [
    ['blood_donations', 'Blood donations completed', 'droplet'],
    ['medicines', 'Medicine units donated', 'pill'],
    ['donors', 'Registered donors', 'users'],
    ['fulfilled', 'Blood requests fulfilled', 'check-circle']
  ];
  return items
    .map(
      ([key, label, glyph], i) =>
        `<div class="home-impact-item" data-reveal style="--i:${i}"><span class="impact-icon">${icon(glyph, { size: 20 })}</span><b ${stats ? `data-count="${number(stats[key])}"` : ''}>${stats ? '0' : '—'}</b><span>${label}</span></div>`
    )
    .join('');
}

function workspaceLinks(user) {
  if (!user) return { blood: '#/register', medicine: '#/register', map: '#/login' };
  if (user.role === 'donor') return { blood: '#/donor', medicine: '#/donor-medicines', map: '#/map' };
  if (user.role === 'admin') return { blood: '#/admin', medicine: '#/admin-medicines', map: '#/map' };
  return { blood: '#/requests', medicine: '#/medicines', map: '#/map' };
}

function heroVisual(stats) {
  const units = stats ? totalUnits(stats.stock) : null;
  return `<div class="hero-visual" data-hero-visual>
    <div class="hero-orbit" aria-hidden="true"><span></span><span></span><span></span></div>
    <svg class="hero-ecg" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">
      <path class="ecg-base" d="M0 60h170l14-22 16 44 18-74 20 92 14-40h60l10-12 12 12h246"/>
      <path class="ecg-trace" pathLength="1" d="M0 60h170l14-22 16 44 18-74 20 92 14-40h60l10-12 12 12h246"/>
    </svg>
    <button class="hero-drop" type="button" data-hero-drop aria-label="Blood drop. Press for a heartbeat.">
      <svg viewBox="0 0 200 260" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id="drop-clip"><path d="M100 8C100 8 22 104 22 160a78 78 0 0 0 156 0C178 104 100 8 100 8Z"/></clipPath>
          <radialGradient id="drop-shade" cx="38%" cy="58%" r="70%"><stop offset="0" stop-color="#ff5468"/><stop offset=".6" stop-color="#e0112f"/><stop offset="1" stop-color="#8e0a1e"/></radialGradient>
          <linearGradient id="drop-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
        </defs>
        <path class="drop-glass" d="M100 8C100 8 22 104 22 160a78 78 0 0 0 156 0C178 104 100 8 100 8Z" fill="url(#drop-glass)"/>
        <g clip-path="url(#drop-clip)">
          <g class="drop-liquid">
            <path class="drop-wave drop-wave-b" d="M-200 96q25-10 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0V300H-200Z" fill="#b80d27"/>
            <path class="drop-wave drop-wave-a" d="M-200 100q25 10 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0V300H-200Z" fill="url(#drop-shade)"/>
          </g>
          <g class="drop-bubbles"><circle cx="70" cy="220" r="4"/><circle cx="120" cy="236" r="3"/><circle cx="96" cy="250" r="5"/><circle cx="140" cy="214" r="2.5"/></g>
        </g>
        <path class="drop-rim" d="M100 8C100 8 22 104 22 160a78 78 0 0 0 156 0C178 104 100 8 100 8Z"/>
        <path class="drop-highlight" d="M58 150c-2-22 10-46 24-66"/>
        <path class="drop-heart" d="M100 196c-18-12-30-22-30-36a14 14 0 0 1 30-6 14 14 0 0 1 30 6c0 14-12 24-30 36Z"/>
      </svg>
      <span class="drop-ripple" aria-hidden="true"></span>
    </button>
    <div class="hero-chip chip-a glass" aria-hidden="true">${icon('heart-pulse', { size: 18 })}<div><b>${units === null ? '—' : units.toLocaleString()}</b><span>units in the blood bank</span></div></div>
    <div class="hero-chip chip-b glass" aria-hidden="true">${icon('users', { size: 18 })}<div><b>${stats ? number(stats.donors).toLocaleString() : '—'}</b><span>registered donors</span></div></div>
    <div class="hero-chip chip-c glass" aria-hidden="true">${icon('shield-check', { size: 18 })}<div><b>Admin-verified</b><span>every donation reviewed</span></div></div>
  </div>`;
}

function processSteps() {
  const steps = [
    ['user-plus', 'Join', 'Sign up as a donor, patient or hospital. Your workspace shows only what fits your role.'],
    ['heart-handshake', 'Connect', 'Offer blood to a compatible request, submit medicine, or publish what you need.'],
    ['shield-check', 'Review', 'An admin accepts offers, checks batches and arranges collection or handoff.'],
    ['activity', 'Impact', 'Collection and dispensing are recorded. Stock and the community feed update live.']
  ];
  return `<ol class="process-track" data-process>${steps
    .map(
      ([glyph, title, text], i) =>
        `<li data-reveal style="--i:${i}"><span class="process-node">${icon(glyph, { size: 22 })}<i>${String(i + 1).padStart(2, '0')}</i></span><h3>${title}</h3><p>${text}</p></li>`
    )
    .join('')}<span class="process-line" aria-hidden="true"><span></span></span></ol>`;
}

export function landing(stats, user) {
  const links = workspaceLinks(user);
  const joinLink = user ? '#/overview' : '#/register';
  const firstName = user ? escapeHtml(user.full_name.split(' ')[0]) : '';
  return `<div class="community-home">
    <section class="home-hero" aria-labelledby="home-title">
      <div class="hero-bg" aria-hidden="true"><span class="hero-grid"></span><span class="hero-glow g1"></span><span class="hero-glow g2"></span></div>
      <div class="home-hero-copy">
        <p class="home-kicker hero-kicker"><span class="live-dot"></span>${user ? `Welcome back, ${firstName}` : 'Lebanon’s blood &amp; medicine network'}</p>
        <h1 id="home-title">Every drop<br>finds its <em>way home.</em></h1>
        <p class="home-intro">LifeLink connects blood donors, patients and hospitals across Lebanon — and gives unused medicine a second life. Every donation is reviewed, every unit is tracked.</p>
        <div class="home-actions">
          <a class="btn btn-lg" href="${joinLink}">${user ? 'Open my workspace' : 'Become a donor'}${icon('arrow-right', { size: 18 })}</a>
          <button class="btn btn-lg ghost" type="button" data-home-target="home-how">How it works</button>
        </div>
        <ul class="hero-trust"><li>${icon('shield-check', { size: 16 })}Admin-verified donations</li><li>${icon('map-pin', { size: 16 })}Hospital-pinned requests</li><li>${icon('eye', { size: 16 })}Donor identities stay private</li></ul>
      </div>
      ${heroVisual(stats)}
    </section>

    <section class="home-impact" aria-label="LifeLink community impact">${impactStats(stats)}${stats ? '' : '<p class="home-impact-unavailable" role="status">Community totals are temporarily unavailable.</p>'}</section>

    <section class="home-section home-urgent" aria-labelledby="home-urgent-title">
      <div class="home-section-heading" data-reveal><div><p class="home-kicker"><span class="live-dot red"></span>Live needs</p><h2 id="home-urgent-title">Urgent blood requests</h2></div>
        <p>Open requests marked SOS or urgent by hospitals and patients, approved by an admin.</p></div>
      <div class="urgent-rail" data-urgent aria-live="polite">${
        user
          ? Array.from({ length: 3 }).map(() => '<article class="urgent-card is-skeleton" aria-hidden="true"><span class="sk sk-line w40"></span><span class="sk sk-line w80"></span><span class="sk sk-line w60"></span><span class="sk sk-bar"></span></article>').join('')
          : `<article class="urgent-locked glass" data-reveal>${icon('siren', { size: 26 })}<div><h3>Live requests are shown to members</h3><p>To protect patients, open request details are only visible after you sign in. Create a free account to see urgent needs near you and offer to help.</p></div><a class="btn" href="#/register">Join to see requests${icon('arrow-right', { size: 16 })}</a></article>`
      }</div>
    </section>

    <section class="home-stock-section home-section" id="home-stock" aria-labelledby="home-stock-title">
      <div class="home-section-heading" data-reveal><div><p class="home-kicker">From the LifeLink blood bank</p><h2 id="home-stock-title">Every type matters. <em>Including yours.</em></h2></div>
        <div><p>Units currently recorded in our blood bank. Select a bag to see who it can help.</p><span class="home-stock-key"><i class="k-low"></i>Critical 0–2 <i class="k-limited"></i>Limited 3–7 <i class="k-ok"></i>Available 8+</span></div></div>
      <div data-stock-bags>${stockBags(stats?.stock)}</div>
      <div class="compat-explorer glass" data-compat data-reveal aria-live="polite">
        <div class="compat-intro">${icon('droplets', { size: 22 })}<div><b>Blood compatibility</b><span>Select a blood type to see which types it can give to and receive from.</span></div></div>
        <div class="compat-types" role="group" aria-label="Choose a blood type">${BLOOD_TYPES.map((t) => `<button type="button" data-compat-type="${t}" aria-pressed="false">${t}</button>`).join('')}</div>
        <p class="compat-result" data-compat-result>Red-cell compatibility, as used by LifeLink matching.</p>
      </div>
      <div class="home-stock-footer"><span>Stock reflects recorded units. Requests are reviewed by an admin.</span><a class="home-inline-link" href="${links.blood}">${user ? 'Go to blood workspace' : 'Join as a donor'}${icon('arrow-right', { size: 16 })}</a></div>
    </section>

    <section class="home-process home-section" id="home-how" aria-labelledby="home-how-title">
      <div class="home-section-heading" data-reveal><div><p class="home-kicker">From kindness to care</p><h2 id="home-how-title">How a donation <em>travels.</em></h2></div>
        <a class="home-inline-link" href="${joinLink}">${user ? 'Back to my workspace' : 'Create your account'}${icon('arrow-right', { size: 16 })}</a></div>
      ${processSteps()}
    </section>

    <section class="home-section home-ways" aria-labelledby="home-ways-title">
      <div class="home-section-heading" data-reveal><div><p class="home-kicker">More than one way to help</p><h2 id="home-ways-title">Your kindness. <em>Their next chapter.</em></h2></div><p>Something you can give could mean everything to someone else.</p></div>
      <div class="home-ways-grid">
        <article class="home-way home-way-blood" data-reveal><span class="way-icon">${icon('droplet', { size: 26 })}</span><h3>Give blood</h3><p>Offer to donate to an open request or the blood bank. LifeLink checks compatibility and your 56-day waiting period.</p><a class="home-card-link" href="${links.blood}">${user ? 'Open blood workspace' : 'Start with a blood donation'}${icon('arrow-up-right', { size: 18 })}</a></article>
        <article class="home-way home-way-medicine" data-reveal style="--i:1"><span class="way-icon">${icon('pill', { size: 26 })}</span><h3>Share medicine</h3><p>Submit sealed, in-date medicine for review. Approved batches get a QR label and become available to patients and hospitals.</p><a class="home-card-link" href="${links.medicine}">${user ? 'Open medicine workspace' : 'Give medicine a new purpose'}${icon('arrow-up-right', { size: 18 })}</a></article>
      </div>
    </section>

    <section class="home-section home-map-preview" aria-labelledby="home-map-title">
      <div class="map-preview-copy" data-reveal><p class="home-kicker">Across Lebanon</p><h2 id="home-map-title">See where help <em>is needed.</em></h2>
        <p>The request map shows open blood requests at treating hospitals — never a donor’s or patient’s home. Filter by blood type, urgency or city.</p>
        <div data-map-summary class="map-preview-stats"></div>
        <a class="btn" href="${links.map}">${user ? 'Open the live map' : 'Log in to explore the map'}${icon('map', { size: 18 })}</a></div>
      <div class="map-preview-frame glass" data-reveal style="--i:1"><div class="map-preview-canvas" data-map-preview role="img" aria-label="${user ? 'Preview of mapped open blood requests in Lebanon' : 'Outline of Lebanon'}"></div><span class="map-scan" aria-hidden="true"></span></div>
    </section>

    <section class="home-section home-community" aria-labelledby="home-community-title">
      <div class="home-section-heading" data-reveal><div><p class="home-kicker">Community impact</p><h2 id="home-community-title">Different needs. <em>One community.</em></h2></div><p>From the person offering a donation to the hospital coordinating care, everyone has a place here.</p></div>
      <div class="community-grid">
        <div class="home-roles">${[
          ['heart-handshake', 'Here to give?', 'Find compatible blood requests and share medicine for review.'],
          ['user', 'Here for support?', 'Create blood or medicine requests and follow their progress.'],
          ['building', 'Coordinating care?', 'Hospitals manage requests and pin their location once.']
        ]
          .map(([glyph, title, text], i) => `<article data-reveal style="--i:${i}"><span class="way-icon">${icon(glyph, { size: 22 })}</span><div><h3>${title}</h3><p>${text}</p></div></article>`)
          .join('')}</div>
        <div class="home-activity glass" data-reveal style="--i:1"><div class="home-activity-head"><b>${icon('activity', { size: 18 })}Recent community activity</b><span class="live-dot"></span></div>
          <ol data-home-activity>${user ? '<li class="is-skeleton" aria-hidden="true"><span class="sk sk-line w80"></span></li>'.repeat(4) : `<li class="home-activity-locked">${icon('eye', { size: 18 })}<span>The anonymous donation feed is visible to members. Donor names are never shown.</span></li>`}</ol>
          ${user ? '<a class="home-inline-link" href="#/feed">Open the community feed' + icon('arrow-right', { size: 16 }) + '</a>' : ''}</div>
      </div>
    </section>

    <section class="home-section home-faq" aria-labelledby="home-faq-title"><div data-reveal><p class="home-kicker">A few things to know</p><h2 id="home-faq-title">Care starts with <em>clarity.</em></h2><p>Know what to expect before you take the first step.</p></div><div class="home-questions" data-reveal style="--i:1"><details><summary>Does an accepted blood offer mean I have donated?${icon('plus', { size: 18 })}</summary><p>No. Acceptance is the first step. An admin records completion after the blood has actually been collected.</p></details><details><summary>Can I donate any medicine?${icon('plus', { size: 18 })}</summary><p>You can submit a batch with its quantity and expiry date. An admin reviews it before it becomes available. Expired batches cannot be dispensed.</p></details><details><summary>How do I know when I can give blood again?${icon('plus', { size: 18 })}</summary><p>Your donor workspace shows your eligibility. LifeLink enforces a 56-day waiting period after a completed blood donation.</p></details><details><summary>Will my personal information be shown publicly?${icon('plus', { size: 18 })}</summary><p>Community totals do not show donor names. The request map shows hospital locations attached to open requests, not donors’ home locations.</p></details></div></section>

    <section class="home-closing" data-reveal><div class="closing-glow" aria-hidden="true"></div><span class="closing-mark" aria-hidden="true">${icon('heart-pulse', { size: 28 })}</span><p class="home-kicker">The next connection could be you</p><h2>A little kindness.<br><em>A lasting difference.</em></h2><a class="btn btn-lg" href="${joinLink}">${user ? 'Continue in my workspace' : 'Join the LifeLink community'}${icon('arrow-right', { size: 18 })}</a></section>
  </div>`;
}

export function refreshHome(root, stats) {
  root.querySelectorAll('.home-impact-item b').forEach((el, i) => {
    const key = ['blood_donations', 'medicines', 'donors', 'fulfilled'][i];
    if (stats && key in stats) countUp(el, number(stats[key]));
  });
  root.querySelector('.home-impact-unavailable')?.remove();
  const holder = root.querySelector('[data-stock-bags]');
  if (holder) {
    holder.innerHTML = stockBags(stats.stock);
    holder.querySelectorAll('[data-count]').forEach((el) => countUp(el, el.dataset.count, { duration: 500 }));
    fillBags(holder);
  }
}

// ---- interactive behaviour -------------------------------------------------

function urgentCard(row) {
  const needed = number(row.units_needed);
  const got = number(row.units_received);
  const pct = needed ? Math.min(100, Math.round((got / needed) * 100)) : 0;
  return `<article class="urgent-card urgency-${escapeHtml(row.urgency)}" data-reveal>
    <header><span class="urgency-badge ${escapeHtml(row.urgency)}"><i></i>${row.urgency === 'sos' ? 'SOS' : 'Urgent'}</span><span class="type-chip">${escapeHtml(row.blood_type)}</span></header>
    <h3>${escapeHtml(row.hospital_name)}</h3>
    <p class="urgent-where">${icon('map-pin', { size: 15 })}${escapeHtml(row.city || 'Lebanon')}</p>
    <div class="meter" role="img" aria-label="${got} of ${needed} units received"><span style="--w:${pct}%"></span></div>
    <p class="urgent-units"><b>${got}</b> of ${needed} units received</p>
  </article>`;
}

async function loadUrgent(home, user) {
  const rail = home.querySelector('[data-urgent]');
  if (!user || !rail) return;
  try {
    const [sos, urgent] = await Promise.all([
      api('/feed/map?urgency=sos&limit=6&sort=-created_at'),
      api('/feed/map?urgency=urgent&limit=6&sort=-created_at')
    ]);
    if (!rail.isConnected) return;
    const rows = [...sos, ...urgent].slice(0, 6);
    rail.innerHTML = rows.length
      ? rows.map(urgentCard).join('')
      : `<article class="urgent-locked glass">${icon('check-circle', { size: 26 })}<div><h3>No SOS or urgent requests right now</h3><p>Open requests with normal priority are still on the map.</p></div><a class="btn ghost" href="#/map">Open the map</a></article>`;
    reveal(rail);
  } catch (error) {
    if (rail.isConnected) rail.innerHTML = `<p class="empty" role="alert">${escapeHtml(error.message)}</p>`;
  }
}

async function loadActivity(home, user) {
  const list = home.querySelector('[data-home-activity]');
  if (!user || !list) return;
  try {
    const rows = await api('/feed?limit=5&sort=-at');
    if (!list.isConnected) return;
    list.innerHTML = rows.length
      ? rows
          .map((item) => {
            const medicine = item.kind === 'medicine';
            return `<li><span class="dot ${medicine ? 'med' : 'blood'}">${icon(medicine ? 'pill' : 'droplet', { size: 14 })}</span><div><b>${medicine ? escapeHtml(item.title) : 'Blood donation completed'}</b><span>${medicine ? `${number(item.quantity).toLocaleString()} units reviewed · ` : ''}${escapeHtml(timeAgo(item.at))}</span></div></li>`;
          })
          .join('')
      : '<li class="home-activity-locked">No recorded activity yet.</li>';
  } catch {
    list.innerHTML = '<li class="home-activity-locked">Activity is unavailable right now.</li>';
  }
}

// Draw Lebanon from the real boundary; signed-in users also get real request dots.
async function loadMapPreview(home, user) {
  const host = home.querySelector('[data-map-preview]');
  const summary = home.querySelector('[data-map-summary]');
  if (!host) return;
  try {
    const [boundary, rows] = await Promise.all([
      getLebanonBoundary(),
      user ? api('/feed/map?limit=100&sort=-created_at', { includeMeta: true }) : Promise.resolve(null)
    ]);
    if (!host.isConnected) return;
    const ring = boundary.geometry.coordinates[0];
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const W = 300;
    const H = 380;
    const k = Math.min((W - 40) / (maxX - minX), (H - 40) / (maxY - minY));
    const ox = (W - (maxX - minX) * k) / 2;
    const oy = (H - (maxY - minY) * k) / 2;
    const px = (lon) => (ox + (lon - minX) * k).toFixed(1);
    const py = (lat) => (oy + (maxY - lat) * k).toFixed(1);
    const outline = 'M' + ring.map(([lon, lat]) => `${px(lon)},${py(lat)}`).join('L') + 'Z';
    const points = rows?.data || [];
    const dots = points
      .map(
        (r, i) =>
          `<g class="pv-dot ${escapeHtml(r.urgency)}" style="--d:${(i % 12) * 0.25}s"><circle class="pv-ring" cx="${px(Number(r.longitude))}" cy="${py(Number(r.latitude))}" r="9"/><circle cx="${px(Number(r.longitude))}" cy="${py(Number(r.latitude))}" r="4"/></g>`
      )
      .join('');
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs><pattern id="pv-grid" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1"/></pattern></defs>
      <path class="pv-land" d="${outline}"/><path class="pv-grid" d="${outline}" fill="url(#pv-grid)"/><path class="pv-outline" pathLength="1" d="${outline}"/>${dots}</svg>`;
    if (summary && rows) {
      const by = (u) => points.filter((r) => r.urgency === u).length;
      summary.innerHTML = `<span><b>${Number(rows.meta.total).toLocaleString()}</b> mapped open requests</span><span class="u-sos"><i></i>${by('sos')} SOS</span><span class="u-urgent"><i></i>${by('urgent')} urgent</span>`;
    }
  } catch {
    host.innerHTML = `<div class="map-preview-fallback">${icon('map', { size: 32 })}<span>Map preview unavailable</span></div>`;
  }
}

function compatText(type) {
  const give = CAN_GIVE_TO[type];
  const receive = CAN_RECEIVE_FROM[type];
  return { give, receive };
}

export function mountHome(home, user) {
  const stops = [];
  const visual = home.querySelector('[data-hero-visual]');
  const drop = home.querySelector('[data-hero-drop]');
  if (visual) {
    stops.push(tilt(visual));
    stops.push(pauseOffscreen(visual));
  }
  function beat() {
    if (reducedMotion()) return;
    drop.classList.remove('is-beating');
    void drop.offsetWidth;
    drop.classList.add('is-beating');
  }
  drop?.addEventListener('click', beat);

  const bagsHolder = home.querySelector('[data-stock-bags]');
  if (bagsHolder) {
    fillBags(bagsHolder);
  }

  // Compatibility explorer, linked to the bags above it.
  const compat = home.querySelector('[data-compat]');
  const result = home.querySelector('[data-compat-result]');
  function select(type) {
    const { give, receive } = compatText(type);
    compat.querySelectorAll('[data-compat-type]').forEach((b) => {
      const t = b.dataset.compatType;
      b.setAttribute('aria-pressed', String(t === type));
      b.classList.toggle('gives', t !== type && give.includes(t));
    });
    home.querySelectorAll('.bag[data-bag]').forEach((bag) => {
      const t = bag.dataset.bag;
      bag.setAttribute('aria-pressed', String(t === type));
      bag.classList.toggle('is-match', t !== type && give.includes(t));
      bag.classList.toggle('is-dim', t !== type && !give.includes(t));
    });
    result.innerHTML = `<span><b>${escapeHtml(type)} can give to</b> ${give.map((t) => `<i class="chip">${t}</i>`).join('')}</span><span><b>${escapeHtml(type)} can receive from</b> ${receive.map((t) => `<i class="chip">${t}</i>`).join('')}</span>`;
  }
  function onClick(event) {
    const pick = event.target.closest('[data-compat-type], .bag[data-bag]');
    if (pick && home.contains(pick)) select(pick.dataset.compatType || pick.dataset.bag);
  }
  home.addEventListener('click', onClick);

  // Draw the process line as the steps scroll into view.
  const process = home.querySelector('[data-process]');
  if (process && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        process.classList.add('is-drawn');
        observer.disconnect();
      }
    }, { threshold: 0.35 });
    observer.observe(process);
    stops.push(() => observer.disconnect());
  } else process?.classList.add('is-drawn');

  loadUrgent(home, user);
  loadActivity(home, user);
  loadMapPreview(home, user);

  return () => {
    stops.forEach((stop) => stop());
    home.removeEventListener('click', onClick);
    drop?.removeEventListener('click', beat);
  };
}
