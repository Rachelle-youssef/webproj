import { api } from './api.js';
import { icon } from './ui/icons.js';
import { SCREENING_QUESTIONS, assessDonorScreening } from './donorMilestones.js';

// A fresh form belongs to one offer or invitation response; nothing is cached.
export function createRequiredScreening(escapeHtml, onSessionExpired) {
  let active = null;
  function open(actionLabel) {
    if (active) return Promise.resolve(null);
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'screening-dialog';
      dialog.setAttribute('aria-labelledby', 'required-screening-title');
      dialog.innerHTML = `<header class="screening-dialog-head"><div><p class="eyebrow">Required for this donation</p><h2 id="required-screening-title">A quick donor pre-check</h2></div><button class="icon-btn" type="button" data-screening-close aria-label="Close pre-check">${icon('x')}</button></header>
        <p>${escapeHtml(actionLabel)} after answering these questions. Final eligibility is decided by collection staff.</p>
        <p class="screening-notice">Your answers are sent with this action for evaluation. Only the result and time are saved; individual health answers are not stored. Repeat the check for each new offer or invitation acceptance.</p>
        <form data-required-screening><div class="screening-questions">${SCREENING_QUESTIONS.map(
          (q, i) =>
            `<fieldset><legend><span>${i + 1}</span>${escapeHtml(q.label)}</legend><div class="screening-choices">${[
              ['yes', 'Yes'],
              ['no', 'No'],
              ['unsure', 'Not sure']
            ]
              .map(
                ([value, label]) =>
                  `<label><input type="radio" name="${q.name}" value="${value}" required><span>${label}</span></label>`
              )
              .join('')}</div></fieldset>`
        ).join('')}</div>
          <button class="btn" type="submit" data-screening-check>Check my answers</button></form>
        <div class="screening-result" data-screening-result role="status" tabindex="-1" hidden></div>
        <p data-screening-error role="alert" hidden></p>
        <div class="profile-actions"><button class="btn" type="button" data-screening-send hidden>Continue</button><button class="btn ghost" type="button" data-screening-close>Cancel</button></div>
        <p class="screening-source">Based on <a href="https://www.who.int/campaigns/world-blood-donor-day/2020/who-can-give-blood" target="_blank" rel="noopener noreferrer">WHO guidance</a> and the recorded donation interval. This short quiz does not cover every medical condition. Discuss pregnancy, breastfeeding and other concerns with staff. Local selection rules apply.</p>`;
      document.body.append(dialog);
      active = { close: finish };
      const form = dialog.querySelector('form');
      const result = dialog.querySelector('[data-screening-result]');
      const error = dialog.querySelector('[data-screening-error]');
      const check = dialog.querySelector('[data-screening-check]');
      const send = dialog.querySelector('[data-screening-send]');
      let answers = null,
        revision = 0,
        checking = false,
        closed = false;
      function finish(value = null) {
        if (closed) return;
        closed = true;
        active = null;
        dialog.close();
        dialog.remove();
        resolve(value);
      }
      function invalidate() {
        revision++;
        answers = null;
        send.hidden = true;
        result.hidden = true;
        error.hidden = true;
      }
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        finish();
      });
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog || event.target.closest('[data-screening-close]'))
          finish();
      });
      form.addEventListener('input', invalidate);
      send.addEventListener('click', () => {
        if (answers) finish(answers);
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (checking || !form.reportValidity()) return;
        invalidate();
        const version = revision;
        const input = Object.fromEntries(new FormData(form));
        checking = true;
        check.disabled = true;
        try {
          const interval = await api('/blood-donations/eligibility');
          if (closed || version !== revision) return;
          const outcome = assessDonorScreening(input, interval);
          result.dataset.outcome = outcome.status;
          result.innerHTML = `<h3>${escapeHtml(outcome.title)}</h3>${outcome.reasons.length ? `<ul>${outcome.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}</ul>` : '<p>No flag was found in this pre-check. Collection staff must still complete donor screening.</p>'}${outcome.status === 'review' ? '<p>Your offer will be marked for staff review. Staff must clear you before collection can be recorded.</p>' : ''}`;
          result.hidden = false;
          if (outcome.status !== 'wait') {
            answers = input;
            send.textContent =
              outcome.status === 'review' ? 'Continue with staff review' : actionLabel;
            send.hidden = false;
          }
          result.focus({ preventScroll: true });
          result.scrollIntoView({ block: 'nearest' });
        } catch (err) {
          if (closed || version !== revision) return;
          if (err.status === 401) {
            finish();
            onSessionExpired();
            return;
          }
          error.textContent =
            'The waiting period could not be checked. Try again; no offer has been sent.';
          error.hidden = false;
        } finally {
          checking = false;
          if (!closed) check.disabled = false;
        }
      });
      dialog.showModal();
      dialog.querySelector('input').focus();
    });
  }
  return {
    open,
    dispose() {
      active?.close();
    }
  };
}
