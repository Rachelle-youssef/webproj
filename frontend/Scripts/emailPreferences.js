import { api } from './api.js';
import { watchUpdates } from './liveRefresh.js';

export function mountEmailPreferences(container, onSessionExpired) {
  const section = document.createElement('section');
  section.className = 'profile-section email-settings';
  section.innerHTML = `<div class="profile-section-heading"><h2>Email and notifications</h2><p>Choose which important updates also reach your inbox.</p></div>
    <div class="card"><div class="email-verification"><div><b data-email-verification>Checking email status…</b><p class="mute" data-email-delivery></p></div>
      <button class="btn ghost sm" type="button" data-email-resend hidden>Send verification email</button></div>
      <form data-email-settings>
        <label class="email-check"><input type="checkbox" name="notifications" disabled><span><b>Request and donation updates</b><small>Invitations, cancellations, approvals, acceptance and collection or dispensing updates.</small></span></label>
        <label class="email-check" data-email-urgent hidden><input type="checkbox" name="urgent_alerts" disabled><span><b>Urgent SOS blood requests</b><small>Email me when LifeLink sends a compatible SOS donor alert.</small></span></label>
        <p class="mute" data-email-hint>Verify your address before enabling email notifications.</p>
        <button class="btn" type="submit" data-email-save disabled>Save email preferences</button>
      </form><p data-email-feedback role="status" hidden></p>
    </div>`;
  container.append(section);
  const form = section.querySelector('form');
  const feedback = section.querySelector('[data-email-feedback]');
  const resend = section.querySelector('[data-email-resend]');
  let disposed = false,
    busy = false;
  let savedSettings;
  function report(message, error = false) {
    feedback.textContent = message;
    feedback.hidden = false;
    feedback.classList.toggle('donor-error', error);
  }
  function render(settings) {
    savedSettings = settings;
    section.querySelector('[data-email-verification]').textContent = settings.verified
      ? 'Email verified'
      : 'Email not verified';
    section.querySelector('[data-email-delivery]').textContent =
      settings.delivery_mode === 'preview'
        ? 'Local email preview is enabled. No email is sent to a real inbox; see the installation guide.'
        : settings.delivery_mode === 'off'
          ? 'Email delivery is currently disabled.'
          : 'Important updates can also be delivered by email.';
    resend.hidden = settings.verified;
    resend.disabled = settings.delivery_mode === 'off';
    form.elements.notifications.checked = settings.notifications;
    form.elements.urgent_alerts.checked = settings.urgent_alerts;
    section.querySelector('[data-email-urgent]').hidden = !settings.urgent_available;
    form.elements.notifications.disabled = !settings.verified;
    form.elements.urgent_alerts.disabled =
      !settings.verified || !settings.urgent_available;
    section.querySelector('[data-email-save]').disabled = !settings.verified;
    section.querySelector('[data-email-hint]').textContent = settings.verified
      ? 'Your in-app inbox stays available even when email notifications are off. Enabling email starts with new updates.'
      : 'Verify your address before enabling email notifications. You can still use LifeLink and your in-app inbox.';
  }
  async function load() {
    try {
      const settings = await api('/auth/email-preferences');
      if (!disposed) render(settings);
    } catch (error) {
      if (!disposed)
        error.status === 401 ? onSessionExpired() : report(error.message, true);
    }
  }
  resend.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    resend.disabled = true;
    try {
      const result = await api('/auth/email-verification', { method: 'POST' });
      if (!disposed) report(result.message);
    } catch (error) {
      if (!disposed)
        error.status === 401 ? onSessionExpired() : report(error.message, true);
    } finally {
      busy = false;
      if (!disposed) resend.disabled = false;
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    section.querySelector('[data-email-save]').disabled = true;
    try {
      const settings = await api('/auth/email-preferences', {
        method: 'PATCH',
        body: {
          notifications: form.elements.notifications.checked,
          urgent_alerts: form.elements.urgent_alerts.checked
        }
      });
      if (!disposed) {
        render(settings);
        report('Email preferences saved.');
      }
    } catch (error) {
      if (!disposed)
        error.status === 401 ? onSessionExpired() : report(error.message, true);
    } finally {
      busy = false;
      if (!disposed) section.querySelector('[data-email-save]').disabled = false;
    }
  });
  load();
  const stopLive = watchUpdates(
    section,
    load,
    () =>
      busy ||
      !savedSettings ||
      form.elements.notifications.checked !== Boolean(savedSettings.notifications) ||
      form.elements.urgent_alerts.checked !== Boolean(savedSettings.urgent_alerts)
  );
  return () => {
    stopLive();
    disposed = true;
    section.remove();
  };
}
