// Frontend entry point. It reads the session, chooses a page and connects the forms.
import { api } from './api.js';
import { mountEmailAuth } from './emailAuth.js';
import { createLiveUpdates } from './live.js';
import { watchUpdates } from './liveRefresh.js';
import { installFeedback } from './feedback.js';
import { mountLocationPicker } from './locationPicker.js';
import { landing, refreshHome, mountHome } from './landing.js';
import { mountDonor } from './donor.js';
import { mountRequester } from './requester.js';
import { mountAdmin } from './admin.js';
import { mountMedicineDonations } from './medicineDonations.js';
import { mountOverview } from './overview.js';
import { mountAdminManagement } from './adminManagement.js';
import { mountRequestMap } from './requestMap.js';
import { mountNotifications } from './notifications.js';
import { mountFeed } from './feed.js';
import { mountProfile } from './profile.js';
import { mountMedicineScanner } from './medicineScanner.js';
import { mountCommandCenter } from './commandCenter.js';
import { passwordField, handlePasswordToggle } from './passwordFields.js';
import { icon } from './ui/icons.js';
import { enhance, reducedMotion } from './ui/motion.js';
import { toast } from './ui/toast.js';
import { installTooltips } from './ui/tooltip.js';
import { installCommandPalette } from './ui/commandPalette.js';
import { createNotificationCenter } from './ui/notificationCenter.js';
import { menuFor } from './ui/navigation.js';
import { installFormValidation } from './ui/formValidation.js';
installFeedback();
installTooltips();

function getElement(selector) {
  return document.querySelector(selector);
}
const roles = {
  donor: 'Donor',
  recipient: 'Patient',
  hospital: 'Hospital',
  admin: 'Admin'
};
// Escape user/database text before inserting it into HTML.
const htmlCharacters = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};
function escapeHtml(value) {
  const text = String(value ?? '');
  return text.replace(/[&<>"']/g, function (character) {
    return htmlCharacters[character];
  });
}
const field = (label, name, attrs) =>
  `<label>${label}<input name="${name}" ${attrs}></label>`;
const routes = [
  'home',
  'login',
  'register',
  'forgot-password',
  'reset-password',
  'verify-email',
  'account',
  'overview',
  'map',
  'notifications',
  'feed',
  'donor',
  'donor-medicines',
  'requests',
  'medicines',
  'admin',
  'admin-medicines',
  'admin-scanner'
];
const adminSections = {
  'admin-users': 'users',
  'admin-stock': 'stock',
  'admin-calls': 'calls',
  'admin-inventory': 'inventory',
  'admin-audit': 'audit'
};
routes.push(...Object.keys(adminSections));
let user = null;
let stats;
let types = [];
let submitting = false;
let startupError;
let cleanupPage = () => {};
let unreadCount = null;
let unreadUserId = null;
let unreadRequest = 0;
let passwordUpdatePending = false;
const liveUpdates = createLiveUpdates(
  (message) => {
    if (!user || passwordUpdatePending) return;
    const previous = unreadUserId === user.id ? unreadCount : null;
    updateUnreadCount(message.count);
    if (previous !== null && message.count > previous)
      notificationCenter.announceNewest();
    window.dispatchEvent(new Event('lifelink:notifications-changed'));
  },
  async () => {
    const previousOwner = user?.id;
    try {
      // Another tab may have renewed the shared cookie. Recheck before logging out.
      const current = await api('/auth/me');
      if (user?.id !== previousOwner) return;
      user = current;
      if (current.id === previousOwner) liveUpdates.sync(current.id);
      else {
        unreadCount = null;
        go('overview');
      }
    } catch (error) {
      if (user?.id !== previousOwner) return;
      if (error.status === 401) {
        user = null;
        unreadCount = null;
        startupError = 'Your session ended. Log in again to continue.';
        go('login');
      } else {
        setTimeout(() => {
          if (user?.id === previousOwner) liveUpdates.sync(previousOwner);
        }, 3000);
      }
    }
  },
  () => window.dispatchEvent(new Event('lifelink:data-changed'))
);

const notificationCenter = createNotificationCenter({
  getUser: () => user,
  escapeHtml,
  onUnreadCount: (count) => {
    if (count === null) {
      unreadRequest++;
      return;
    }
    updateUnreadCount(count);
  },
  onSessionExpired: () => {
    user = null;
    unreadCount = null;
    startupError = 'Your session ended. Log in again to continue.';
    go('login');
  }
});

function setPasswordUpdatePending(value) {
  // The password endpoint renews the session cookie. Avoid stale count checks during renewal.
  passwordUpdatePending = value;
  liveUpdates.pause(value);
  unreadRequest++;
  const logout = getElement('[data-act="logout"]');
  if (logout) {
    logout.disabled = value;
  }
  const refresh = getElement('[data-act="refresh"]');
  if (refresh) {
    refresh.disabled = value;
  }
  if (!value) {
    refreshUnreadCount();
  }
}

function paintUnreadCount() {
  const link = getElement('[data-unread-link]');
  if (!link) {
    return;
  }
  const badge = link.querySelector('[data-unread-badge]');
  const text = unreadCount > 99 ? '99+' : String(unreadCount ?? '');
  const changed = badge.textContent !== text && !badge.hidden && unreadCount > 0;
  badge.hidden = unreadCount === null || unreadCount === 0;
  badge.textContent = text;
  if (changed && !reducedMotion()) {
    badge.classList.remove('bump');
    void badge.offsetWidth;
    badge.classList.add('bump');
  }
  link.classList.toggle('has-unread', Boolean(unreadCount));
  const navCount = getElement('[data-nav-unread]');
  if (navCount) {
    navCount.hidden = !unreadCount;
    navCount.textContent = text;
  }
  link.setAttribute(
    'aria-label',
    unreadCount === null
      ? 'Notifications, unread count unavailable'
      : `Notifications, ${unreadCount} unread`
  );
  // Keep an open inbox's total in sync with the header's background checks.
  window.dispatchEvent(new CustomEvent('lifelink:unread-count', { detail: unreadCount }));
}

function updateUnreadCount(count) {
  // A committed read action invalidates count requests started before it.
  unreadRequest++;
  unreadCount = count;
  unreadUserId = user?.id ?? null;
  paintUnreadCount();
}

async function refreshUnreadCount() {
  if (!user || document.hidden || passwordUpdatePending) {
    return;
  }
  const owner = user.id;
  const request = ++unreadRequest;
  try {
    const result = await api('/notifications/unread-count');
    if (user?.id !== owner || request !== unreadRequest) {
      return;
    }
    unreadCount = Number(result.count);
    unreadUserId = owner;
    paintUnreadCount();
  } catch (error) {
    if (user?.id !== owner || request !== unreadRequest) {
      return;
    }
    if (error.status === 401) {
      user = null;
      unreadCount = null;
      startupError = 'Your session ended. Log in again to continue.';
      go('login');
    } else {
      unreadCount = null;
      paintUnreadCount();
    }
  }
}

let checkingSession = false;
async function refreshBrowserSession() {
  if (
    document.hidden ||
    !navigator.onLine ||
    submitting ||
    passwordUpdatePending ||
    checkingSession
  )
    return;
  checkingSession = true;
  const previous = user;
  try {
    let current;
    try {
      current = await api('/auth/me');
    } catch (error) {
      if (error.status !== 401) return; // A network failure does not mean logout.
      current = null;
    }
    // A login or profile update may have finished while this request was pending.
    if (user !== previous || submitting || passwordUpdatePending) return;
    if (current?.id !== previous?.id || current?.role !== previous?.role) {
      user = current;
      unreadCount = null;
      unreadUserId = null;
      unreadRequest++;
      startupError = undefined;
      go(current ? 'overview' : 'login');
    }
    await refreshUnreadCount();
  } finally {
    checkingSession = false;
  }
}

function route() {
  const path = location.hash.slice(2).split('?')[0];
  return routes.includes(path) ? path : 'home';
}

function go(path) {
  const hash = '#/' + path;
  if (location.hash === hash) {
    render();
  } else {
    location.hash = hash;
  }
}

function authAside(kind) {
  const lines =
    kind === 'register'
      ? [
          'Donors find compatible requests near them.',
          'Patients and hospitals track every unit received.',
          'Admins verify every donation before it counts.'
        ]
      : [
          'Live request map across Lebanon.',
          'Real-time notifications for urgent needs.',
          'Every donation reviewed by an admin.'
        ];
  return `<aside class="auth-aside" aria-hidden="true">
    <div class="auth-aside-glow"></div>
    <a class="brand" href="#/home" tabindex="-1"><span class="brand-mark"></span><span class="brand-word">LifeLink</span></a>
    <div class="auth-pulse"><svg viewBox="0 0 400 80" preserveAspectRatio="none"><path class="ecg-line" pathLength="1" d="M0 40h120l12-18 14 36 16-62 16 70 12-26h210"/></svg></div>
    <h2>${kind === 'register' ? 'One account.<br>Many lives touched.' : 'Every connection<br>can save a life.'}</h2>
    <ul>${lines.map((line) => `<li>${icon('check-circle', { size: 18 })}<span>${line}</span></li>`).join('')}</ul>
    <p class="auth-aside-foot">${icon('shield-check', { size: 16 })} Sessions are server-side and protected by CSRF checks.</p>
  </aside>`;
}

function loginForm() {
  return `<div class="auth-main"><p class="eyebrow auth-kicker">Welcome back</p><h1>Log in to LifeLink</h1><p class="auth-intro">A little care starts with a connection.</p><form class="card auth-card" data-form="login" novalidate>
      ${field('Email', 'email', 'type="email" autocomplete="username" required')}
      ${passwordField('Password', 'password', 'autocomplete="current-password" required maxlength="128"')}
      <a href="#/forgot-password" class="email-forgot-link">Forgot password?</a>
      <button class="btn btn-block">${icon('log-in', { size: 18 })}<span>Log in</span></button>
      <p data-error role="alert" hidden></p>
      <p class="auth-switch">New to LifeLink? <a href="#/register">Create an account</a></p>
    </form></div>`;
}

let registrationPicker;
function configureRegistrationLocation(form) {
  registrationPicker?.dispose();
  registrationPicker = undefined;
  const container = form.querySelector('[data-register-location]');
  container.replaceChildren();
  container.hidden = form.elements.role.value !== 'hospital';
  form.elements.full_name.closest('label').firstChild.textContent = container.hidden
    ? 'Full name'
    : 'Hospital or clinic name';
  if (!container.hidden)
    registrationPicker = mountLocationPicker(container, form, {
      title: 'Pin your hospital',
      description:
        'Save your hospital location once. New blood requests will use this pin.',
      showCoordinates: false
    });
}
function registerForm() {
  const options = types
    .map(
      (type) => `<option value="${Number(type.id)}">${escapeHtml(type.label)}</option>`
    )
    .join('');
  const roleCard = (value, title, text, glyph, checked = '') =>
    `<label class="role-option"><input type="radio" name="role" value="${value}" ${checked}><span class="role-option-body">${icon(glyph, { size: 22 })}<b>${title}</b><small>${text}</small></span></label>`;
  return `<div class="auth-main"><p class="eyebrow auth-kicker">A place for everyone</p><h1>Create your account</h1><p class="auth-intro">Join as a donor, patient or hospital. Find your place in LifeLink.</p><form class="card auth-card" data-form="register" novalidate>
      <fieldset class="role-picker"><legend>I am joining as</legend>
        ${roleCard('donor', 'Donor', 'Give blood or medicine', 'heart-handshake', 'checked')}
        ${roleCard('recipient', 'Patient', 'Request support', 'user')}
        ${roleCard('hospital', 'Hospital', 'Coordinate care', 'building')}
      </fieldset>
      ${field('Full name', 'full_name', 'autocomplete="name" required minlength="2" maxlength="100"')}
      ${field('Email', 'email', 'type="email" autocomplete="email" required')}
      <div class="form-row">${passwordField('Password (8+ characters)', 'password', 'autocomplete="new-password" required minlength="8" maxlength="128"')}
      ${passwordField('Confirm password', 'confirm_password', 'autocomplete="new-password" required minlength="8" maxlength="128"')}</div>
      <div class="password-meter" data-password-meter aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="form-row">${field('City', 'city', 'autocomplete="address-level2" required')}
      ${field('Phone (optional)', 'phone', 'type="tel" autocomplete="tel" maxlength="20"')}</div>
      <label id="bt">Blood type<select name="blood_type_id" required><option value="">${options ? 'Choose your blood type' : 'Blood types unavailable'}</option>${options}</select></label>
      <div data-register-location hidden></div>
      <p class="mute form-note">${icon('info', { size: 16 })}We will send a verification email. You can choose notification emails in My account.</p>
      <button class="btn btn-block">${icon('user-plus', { size: 18 })}<span>Create account</span></button>
      <p data-error role="alert" hidden></p>
      <p class="auth-switch">Already have an account? <a href="#/login">Log in</a></p>
    </form></div>`;
}
const canRequest = () => ['recipient', 'hospital'].includes(user?.role);

function paintNav(current) {
  if (unreadUserId !== user?.id) {
    unreadCount = null;
    unreadRequest++;
  }
  document.body.dataset.screen = current;
  document.body.dataset.workspace = user ? 'signed-in' : 'public';
  const publicLink = (label, path) =>
    `<a class="${current === path ? 'on' : ''}" href="#/${path}"${current === path ? ' aria-current="page"' : ''}>${label}</a>`;
  getElement('#workspace-nav').hidden = !user;
  getElement('[data-sidebar-open]').hidden = !user;
  getElement('#workspace-role').innerHTML = user
    ? `<span class="role-dot role-${escapeHtml(user.role)}"></span>${escapeHtml(roles[user.role])} workspace`
    : '';
  getElement('#public-nav').innerHTML = user
    ? ''
    : publicLink('Home', 'home') +
      (current === 'home'
        ? '<button class="home-nav-link" type="button" data-home-target="home-how">How it works</button><button class="home-nav-link" type="button" data-home-target="home-stock">Blood stock</button>'
        : '') +
      publicLink('Log in', 'login') +
      `<a class="btn sm nav-cta${current === 'register' ? ' on' : ''}" href="#/register">Join LifeLink</a>`;
  const items = user ? menuFor(user.role) : [];
  const groups = [...new Set(items.map((item) => item.group))];
  const groupIcons = {
    Workspace: 'layout',
    Operations: 'heart-pulse',
    Inventory: 'package',
    Governance: 'users',
    Community: 'map',
    Give: 'droplet',
    Care: 'heart-pulse'
  };
  const link = (item) =>
    `<a class="nav-item${current === item.path ? ' on' : ''}" href="#/${item.path}"${current === item.path ? ' aria-current="page"' : ''}>${icon(item.icon, { size: 19 })}<span class="nav-label">${escapeHtml(item.label)}</span>${item.path === 'notifications' ? '<span class="nav-count" data-nav-unread hidden></span>' : ''}</a>`;
  getElement('#nav').innerHTML = user
    ? link({ path: 'home', label: 'Home', icon: 'layout' }) +
      groups
        .map((group) => {
          const members = items.filter((item) => item.group === group);
          if (members.length === 1) return link(members[0]);
          return `<details class="dock-group${members.some((item) => item.path === current) ? ' active' : ''}"><summary>${icon(groupIcons[group], { size: 19 })}<span>${escapeHtml(group)}</span></summary><div class="dock-pop">${members.map(link).join('')}</div></details>`;
        })
        .join('')
    : '';
  getElement('#who').innerHTML = user
    ? `<button class="icon-btn notification-bell" type="button" data-unread-link data-open-notifications aria-label="Notifications" aria-haspopup="dialog">
         ${icon('bell')}
         <span data-unread-badge class="badge-count" aria-hidden="true" hidden></span>
       </button>
       <button class="icon-btn refresh-control" type="button" data-act="refresh" aria-label="Refresh page" data-tip="Refresh">${icon('refresh', { size: 18 })}</button>
       <details class="user-menu"><summary aria-label="Account menu for ${escapeHtml(user.full_name)}"><span class="avatar" aria-hidden="true">${escapeHtml(user.full_name.charAt(0).toUpperCase())}</span><span class="nm">${escapeHtml(user.full_name.split(' ')[0])}<small>${escapeHtml(roles[user.role])}</small></span>${icon('chevron-down', { size: 16 })}</summary>
         <div class="user-menu-pop"><p class="user-menu-head"><b>${escapeHtml(user.full_name)}</b><span>${escapeHtml(user.email || '')}</span></p>
           <a href="#/account">${icon('settings', { size: 17 })}My account</a><a href="#/overview">${icon('layout', { size: 17 })}${user.role === 'admin' ? 'Command center' : 'Overview'}</a>
           <button type="button" data-act="logout">${icon('log-out', { size: 17 })}Log out</button></div></details>`
    : '';
  paintUnreadCount();
  const logout = getElement('[data-act="logout"]');
  if (logout) {
    logout.disabled = passwordUpdatePending;
  }
  const refresh = getElement('[data-act="refresh"]');
  if (refresh) {
    refresh.disabled = passwordUpdatePending;
  }
  closeSidebar();
}

// Sidebar: collapsible icon rail on desktop, off-canvas drawer on small screens.
const sidebar = getElement('#workspace-nav');
const scrim = getElement('[data-sidebar-close]');
const narrowScreen = matchMedia('(max-width: 1023px)');
function setCollapsed(collapsed) {
  sidebar.classList.toggle('is-collapsed', collapsed);
  document.body.classList.toggle('nav-collapsed', collapsed);
  const toggle = getElement('[data-sidebar-collapse]');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
  toggle.innerHTML = icon('chevrons-left', { size: 18 });
  try {
    localStorage.setItem('ll_nav', collapsed ? 'collapsed' : 'open');
  } catch {
    /* Storage can be unavailable; the choice then lasts for this visit. */
  }
}
function openSidebar() {
  sidebar.classList.add('is-open');
  scrim.hidden = false;
  getElement('[data-sidebar-open]').setAttribute('aria-expanded', 'true');
  sidebar.querySelector('a, button')?.focus();
}
function closeSidebar() {
  if (!sidebar.classList.contains('is-open')) return;
  sidebar.classList.remove('is-open');
  scrim.hidden = true;
  getElement('[data-sidebar-open]').setAttribute('aria-expanded', 'false');
}
getElement('[data-sidebar-open]').innerHTML = icon('menu');
getElement('[data-open-search]').innerHTML =
  `${icon('search', { size: 17 })}<span>Search</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>`;
setCollapsed(localStorage.getItem('ll_nav') === 'collapsed');
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar.classList.contains('is-open')) {
    closeSidebar();
    getElement('[data-sidebar-open]').focus();
  }
});
narrowScreen.addEventListener('change', closeSidebar);

// Connection status: WebSocket live, REST fallback, or offline.
function paintLiveStatus() {
  const status = getElement('#live-status');
  let state = 'live';
  let label = 'Live';
  let tip = 'Real-time updates connected';
  if (!navigator.onLine) {
    state = 'offline';
    label = 'Offline';
    tip = 'You are offline. Changes will load when you reconnect.';
  } else if (!liveUpdates.connected()) {
    state = 'polling';
    label = 'Syncing';
    tip = 'Live connection unavailable. Checking for updates every minute.';
  }
  if (status.dataset.state === state) return;
  status.dataset.state = state;
  status.dataset.tip = tip;
  status.innerHTML = `<i aria-hidden="true"></i><span>${label}</span><span class="sr-only">. ${tip}</span>`;
}
window.addEventListener('online', paintLiveStatus);
window.addEventListener('offline', paintLiveStatus);
setInterval(paintLiveStatus, 2500);

installCommandPalette({
  getUser: () => user,
  toggleTheme: () => getElement('#theme').click()
});
installFormValidation();

function render() {
  liveUpdates.sync(user?.id ?? null);
  document.dispatchEvent(new Event('lifelink:navigation'));
  let current = route();
  if (['donor', 'donor-medicines'].includes(current) && user?.role !== 'donor') {
    current = user ? 'account' : 'login';
  }
  if (['requests', 'medicines'].includes(current) && !canRequest()) {
    current = user ? 'overview' : 'login';
  }
  if (
    (['admin', 'admin-medicines', 'admin-scanner'].includes(current) ||
      Object.hasOwn(adminSections, current)) &&
    user?.role !== 'admin'
  ) {
    current = user ? 'overview' : 'login';
  }
  if (
    ['account', 'overview', 'map', 'notifications', 'feed'].includes(current) &&
    !user
  ) {
    current = 'login';
  }
  if (user && ['login', 'register'].includes(current)) {
    current = 'overview';
  }
  cleanupPage();
  registrationPicker?.dispose();
  registrationPicker = undefined;
  cleanupPage = () => {};
  paintNav(current);
  const error = startupError
    ? `<p role="alert" class="empty">${escapeHtml(startupError)}</p>`
    : '';
  if (
    [
      'account',
      'overview',
      'map',
      'notifications',
      'feed',
      'donor',
      'donor-medicines',
      'requests',
      'medicines',
      'admin',
      'admin-medicines',
      'admin-scanner'
    ].includes(current) ||
    Object.hasOwn(adminSections, current)
  ) {
    const dashboard = document.createElement('div');
    dashboard.className = 'donor-dashboard';
    getElement('#view').replaceChildren(dashboard);
    const onSessionExpired = () => {
      if (!dashboard.isConnected) {
        return;
      }
      user = null;
      startupError = 'Your session ended. Log in again to continue.';
      go('login');
    };
    if (current === 'account') {
      cleanupPage = mountProfile(
        dashboard,
        escapeHtml,
        onSessionExpired,
        (updated) => {
          if (!user || user.id !== updated.id) {
            return;
          }
          user = updated;
          paintNav(current);
        },
        setPasswordUpdatePending
      );
    } else if (current === 'overview' && user.role === 'admin') {
      dashboard.classList.add('command-page');
      cleanupPage = mountCommandCenter(
        dashboard,
        user,
        types,
        escapeHtml,
        onSessionExpired
      );
    } else if (current === 'overview') {
      cleanupPage = mountOverview(dashboard, user, types, escapeHtml, onSessionExpired);
    } else if (current === 'notifications') {
      dashboard.classList.add('community-page');
      cleanupPage = mountNotifications(
        dashboard,
        user,
        escapeHtml,
        onSessionExpired,
        updateUnreadCount
      );
    } else if (current === 'feed') {
      dashboard.classList.add('community-page');
      cleanupPage = mountFeed(dashboard, escapeHtml, onSessionExpired);
    } else if (current === 'map') {
      cleanupPage = mountRequestMap(dashboard, user, types, escapeHtml, onSessionExpired);
    } else if (current === 'admin-scanner') {
      cleanupPage = mountMedicineScanner(dashboard, escapeHtml, onSessionExpired);
    } else if (Object.hasOwn(adminSections, current)) {
      cleanupPage = mountAdminManagement(
        dashboard,
        user,
        types,
        escapeHtml,
        onSessionExpired,
        adminSections[current]
      );
    } else if (current === 'donor') {
      cleanupPage = mountDonor(dashboard, user, escapeHtml, onSessionExpired);
    } else if (current === 'donor-medicines') {
      cleanupPage = mountMedicineDonations(dashboard, escapeHtml, onSessionExpired);
    } else if (current === 'requests' || current === 'medicines') {
      cleanupPage = mountRequester(
        dashboard,
        user,
        types,
        escapeHtml,
        onSessionExpired,
        current === 'requests' ? 'blood' : 'medicine'
      );
    } else {
      cleanupPage = mountAdmin(
        dashboard,
        types,
        escapeHtml,
        onSessionExpired,
        current === 'admin' ? 'blood' : 'medicine',
        new URLSearchParams(location.hash.split('?')[1] || '').get('queue')
      );
    }
  } else if (['forgot-password', 'reset-password', 'verify-email'].includes(current)) {
    cleanupPage = mountEmailAuth(getElement('#view'), current, (message) => {
      user = null;
      startupError = undefined;
      render();
      const notice = document.createElement('p');
      notice.setAttribute('role', 'status');
      notice.textContent = message;
      getElement('[data-form=login]')?.prepend(notice);
    });
  } else if (current === 'login' || current === 'register') {
    getElement('#view').innerHTML =
      error +
      `<div id="auth" class="auth auth--${current}">${authAside(current)}${current === 'register' ? registerForm() : loginForm()}</div>`;
  } else {
    getElement('#view').innerHTML = error + landing(stats, user);
    const home = getElement('.community-home');
    const stopInteractive = mountHome(home, user, escapeHtml);
    const stopHome = watchUpdates(home, async () => {
      const latest = await api('/feed/stats');
      if (!home.isConnected) return;
      stats = latest;
      refreshHome(home, latest);
    });
    cleanupPage = () => {
      stopHome();
      stopInteractive();
    };
  }
  if (current === 'register')
    configureRegistrationLocation(getElement('[data-form="register"]'));
  // Page transition and scroll-triggered reveals for the new view.
  const view = getElement('#view');
  view.classList.remove('view-enter');
  void view.offsetWidth;
  view.classList.add('view-enter');
  const stopEnhance = enhance(view);
  const stopPage = cleanupPage;
  cleanupPage = () => {
    stopEnhance();
    stopPage();
  };
  if (['login', 'register'].includes(current)) {
    getElement('#auth')?.scrollIntoView({
      block: 'start'
    });
  } else {
    window.scrollTo(0, 0);
  }
  refreshUnreadCount();
}
document.addEventListener('change', (event) => {
  if (!event.target.matches('[name="role"]')) {
    return;
  }
  const isDonor = event.target.form.elements.role.value === 'donor';
  configureRegistrationLocation(event.target.form);
  getElement('#bt').classList.toggle('hidden', !isDonor);
  getElement('#bt select').disabled = !isDonor;
  getElement('#bt select').required = isDonor;
});
document.addEventListener('input', (event) => {
  const form = event.target.closest('form[data-form="register"]');
  if (form && ['password', 'confirm_password'].includes(event.target.name)) {
    form.elements.confirm_password.setCustomValidity('');
  }
  if (form && event.target.name === 'password') {
    // Visual guide only; the server enforces the real password rules.
    const value = event.target.value;
    const score =
      Number(value.length >= 8) +
      Number(value.length >= 12) +
      Number(/[A-Z]/.test(value) && /[a-z]/.test(value)) +
      Number(/[^A-Za-z]/.test(value));
    form
      .querySelector('[data-password-meter]')
      ?.setAttribute('data-score', value ? String(score) : '0');
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) {
    return;
  }
  event.preventDefault();
  if (submitting) {
    return;
  }
  const confirmation = form.elements.confirm_password;
  if (confirmation && form.elements.password.value !== confirmation.value) {
    confirmation.setCustomValidity('Passwords do not match.');
    confirmation.reportValidity();
    return;
  }
  const button = form.querySelector('button[type="submit"], button:not([type])');
  const error = form.querySelector('[data-error]');
  const body = Object.fromEntries(
    [...new FormData(form)].filter(([, value]) => value !== '')
  );
  // Confirmation prevents typing mistakes in this form; the API receives one password.
  delete body.confirm_password;
  if (body.blood_type_id !== undefined) {
    body.blood_type_id = Number(body.blood_type_id);
  }
  if (body.latitude !== undefined) {
    body.latitude = Number(body.latitude);
  }
  if (body.longitude !== undefined) {
    body.longitude = Number(body.longitude);
  }
  submitting = true;
  button.disabled = true;
  error.hidden = true;
  try {
    user = await api('/auth/' + form.dataset.form, {
      method: 'POST',
      body
    });
    startupError = undefined;
    go('overview');
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    submitting = false;
    button.disabled = false;
  }
});
document.addEventListener('click', async (event) => {
  if (handlePasswordToggle(event)) {
    return;
  }
  if (event.target.closest('[data-open-notifications]')) {
    getElement('.user-menu')?.removeAttribute('open');
    notificationCenter.open();
    return;
  }
  if (event.target.closest('[data-sidebar-open]')) {
    openSidebar();
    return;
  }
  if (event.target.closest('[data-sidebar-close]')) {
    closeSidebar();
    return;
  }
  if (event.target.closest('[data-sidebar-collapse]')) {
    setCollapsed(!sidebar.classList.contains('is-collapsed'));
    return;
  }
  const menu = getElement('.user-menu[open]');
  if (menu && !menu.contains(event.target)) {
    menu.removeAttribute('open');
  }
  const sectionLink = event.target.closest('[data-home-target]');
  if (sectionLink) {
    const section = document.getElementById(sectionLink.dataset.homeTarget);
    section?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start'
    });
    return;
  }
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    getElement('#view').focus();
    return;
  }
  const refresh = event.target.closest('[data-act="refresh"]');
  if (refresh) {
    refresh.disabled = true;
    refresh.setAttribute('aria-label', 'Refreshing page');
    refresh.setAttribute('aria-busy', 'true');
    location.reload();
    return;
  }
  const button = event.target.closest('[data-act="logout"]');
  if (!button) {
    return;
  }
  button.disabled = true;
  try {
    await api('/auth/logout', {
      method: 'POST'
    });
    user = null;
    go('home');
  } catch (err) {
    toast(err.message, { tone: 'error' });
    button.disabled = false;
  }
});
const theme = document.documentElement;
const savedTheme = localStorage.getItem('ll_theme');
if (savedTheme === 'dark' || savedTheme === 'light') {
  theme.dataset.theme = savedTheme;
}
function effectiveTheme() {
  return (
    theme.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  );
}
function paintThemeButton() {
  const dark = effectiveTheme() === 'dark';
  const button = getElement('#theme');
  button.innerHTML = icon(dark ? 'sun' : 'moon', { size: 18 });
  button.setAttribute(
    'aria-label',
    dark ? 'Switch to light mode' : 'Switch to dark mode'
  );
}
paintThemeButton();
getElement('#theme').addEventListener('click', () => {
  theme.classList.add('theme-switching');
  theme.dataset.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
  localStorage.setItem('ll_theme', theme.dataset.theme);
  paintThemeButton();
  setTimeout(() => theme.classList.remove('theme-switching'), 400);
  window.dispatchEvent(new Event('lifelink:theme-changed'));
});

async function start() {
  getElement('#view').innerHTML =
    '<div class="boot" role="status"><span class="brand-mark lg" aria-hidden="true"></span><span>Loading LifeLink…</span></div>';
  const [session, publicStats, bloodTypes] = await Promise.allSettled([
    api('/auth/me'),
    api('/feed/stats'),
    api('/blood-types')
  ]);
  if (session.status === 'fulfilled') {
    user = session.value;
  } else if (session.reason.status !== 401) {
    startupError = session.reason.message;
  }
  if (publicStats.status === 'fulfilled') {
    stats = publicStats.value;
  }
  if (bloodTypes.status === 'fulfilled') {
    types = bloodTypes.value;
  }
  window.addEventListener('hashchange', render);
  paintLiveStatus();
  // Swagger and other tabs share the cookie, but each page keeps its own UI state.
  window.addEventListener('focus', refreshBrowserSession);
  window.addEventListener('pageshow', refreshBrowserSession);
  document.addEventListener('visibilitychange', refreshBrowserSession);
  setInterval(refreshBrowserSession, 30000);
  setInterval(() => {
    if (!liveUpdates.connected()) {
      refreshUnreadCount();
      window.dispatchEvent(new Event('lifelink:data-changed'));
    }
  }, 60000);
  if (!location.hash && user) {
    go('overview');
  } else {
    render();
  }
}
start();

// Keep only one dock menu open; close on outside click or Escape.
document.addEventListener('click', (event) => {
  const group = event.target.closest('.dock-group');
  document.querySelectorAll('.dock-group[open]').forEach((menu) => {
    if (menu !== group || event.target.closest('.dock-pop a')) menu.open = false;
  });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape')
    document.querySelectorAll('.dock-group[open]').forEach((menu) => {
      menu.open = false;
      menu.querySelector('summary').focus();
    });
});
