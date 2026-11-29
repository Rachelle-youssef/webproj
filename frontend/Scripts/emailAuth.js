import { api } from './api.js';
import { passwordField } from './passwordFields.js';

export function mountEmailAuth(root, route, onReset) {
  const token = new URLSearchParams(location.hash.split('?')[1] || '').get('token') || '';
  const reset = route === 'reset-password',
    verify = route === 'verify-email';
  root.innerHTML = `<div class="auth email-auth"><p class="eyebrow">LifeLink account</p><h2>${verify ? 'Verify your email' : reset ? 'Choose a new password' : 'Forgot your password?'}</h2>
    <p class="auth-intro">${verify ? 'Confirm this address to receive the email notifications you choose.' : reset ? 'This replaces your password and signs out your existing sessions.' : 'Enter your account email. We will send a single-use reset link if an active account matches.'}</p>
    <form class="card" data-email-auth>
      ${verify ? '<p>Press the button below to confirm your email address.</p>' : reset ? passwordField('New password', 'new_password', 'required minlength="8" maxlength="128" autocomplete="new-password"') + passwordField('Confirm new password', 'confirm_password', 'required minlength="8" maxlength="128" autocomplete="new-password"') : '<label>Email<input name="email" type="email" maxlength="254" autocomplete="email" required></label>'}
      <button class="btn" type="submit">${verify ? 'Verify email' : reset ? 'Reset password' : 'Send reset link'}</button>
      <p data-email-auth-message role="status" hidden></p>
      <a class="btn ghost" href="#/login">Back to login</a>
    </form></div>`;
  const form = root.querySelector('form');
  const message = form.querySelector('[data-email-auth-message]');
  const button = form.querySelector('button[type=submit]');
  let disposed = false,
    busy = false;
  if ((verify || reset) && !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    message.textContent = 'This link is missing or invalid. Request a new email.';
    message.hidden = false;
    message.classList.add('donor-error');
    button.disabled = true;
  }
  form.addEventListener('input', () =>
    form.elements.confirm_password?.setCustomValidity('')
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    if (
      reset &&
      form.elements.new_password.value !== form.elements.confirm_password.value
    ) {
      form.elements.confirm_password.setCustomValidity('Passwords do not match.');
      form.elements.confirm_password.reportValidity();
      return;
    }
    busy = true;
    button.disabled = true;
    message.hidden = true;
    try {
      const body = verify
        ? { token }
        : reset
          ? { token, new_password: form.elements.new_password.value }
          : { email: form.elements.email.value.trim() };
      const result = await api(
        '/auth/' +
          (verify ? 'verify-email' : reset ? 'reset-password' : 'forgot-password'),
        { method: 'POST', body }
      );
      if (disposed) return;
      message.textContent = verify
        ? 'Email verified. You can now choose email notifications in My Account.'
        : result.message;
      message.hidden = false;
      message.classList.remove('donor-error');
      if (reset) {
        form.reset();
        history.replaceState(null, '', '#/login');
        onReset(result.message);
        return;
      }
      if (verify) {
        history.replaceState(null, '', '#/verify-email');
        button.hidden = true;
        const account = document.createElement('a');
        account.className = 'btn';
        account.href = '#/account';
        account.textContent = 'Open My Account';
        form.append(account);
      }
    } catch (error) {
      if (!disposed) {
        message.textContent = error.message;
        message.hidden = false;
        message.classList.add('donor-error');
      }
    } finally {
      busy = false;
      if (!disposed && !button.hidden) button.disabled = false;
    }
  });
  return () => {
    disposed = true;
  };
}
