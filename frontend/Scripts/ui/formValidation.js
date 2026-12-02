// Accessible inline validation for every LifeLink form.
// The browser's own constraint rules (required, type, min/max, pattern…) still decide
// what is valid; this only replaces the transient browser bubble with a message
// linked to the field (aria-invalid + aria-describedby) and focuses the first problem.
// Server-side validation is unchanged and still runs on every request.
let counter = 0;

function messageFor(field) {
  const v = field.validity;
  if (v.customError) return field.validationMessage;
  if (v.valueMissing) {
    if (field.type === 'checkbox') return 'Please tick this box to continue.';
    if (field.tagName === 'SELECT' || field.type === 'radio') return 'Please choose an option.';
    return 'This field is required.';
  }
  if (v.typeMismatch && field.type === 'email') return 'Enter an email address like name@example.com.';
  if (v.tooShort) return `Use at least ${field.minLength} characters.`;
  if (v.tooLong) return `Use at most ${field.maxLength} characters.`;
  if (v.rangeUnderflow) return `Enter ${field.min} or more.`;
  if (v.rangeOverflow) return `Enter ${field.max} or less.`;
  if (v.stepMismatch) return 'Enter a whole number.';
  if (v.badInput) return 'Enter a valid number.';
  return field.validationMessage || 'Check this value.';
}

function slot(field) {
  const host = field.closest('label, .password-field, fieldset') || field.parentElement;
  let note = host.querySelector(':scope > .field-error');
  if (!note) {
    note = document.createElement('span');
    note.className = 'field-error';
    note.id = 'field-error-' + ++counter;
    note.hidden = true;
    host.append(note);
  }
  return note;
}

function show(field) {
  const note = slot(field);
  note.textContent = messageFor(field);
  note.hidden = false;
  field.setAttribute('aria-invalid', 'true');
  const ids = new Set((field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
  ids.add(note.id);
  field.setAttribute('aria-describedby', [...ids].join(' '));
}

function clear(field) {
  if (field.getAttribute('aria-invalid') !== 'true') return;
  field.removeAttribute('aria-invalid');
  const host = field.closest('label, .password-field, fieldset') || field.parentElement;
  const note = host.querySelector(':scope > .field-error');
  if (note) {
    note.hidden = true;
    const ids = (field.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== note.id);
    if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
    else field.removeAttribute('aria-describedby');
  }
}

const fieldsOf = (form) =>
  [...form.elements].filter((el) => el.willValidate && !el.disabled && el.type !== 'submit' && el.type !== 'button');

export function installFormValidation(root = document) {
  // Opt every form into custom messages; new forms are picked up as pages render.
  const adopt = (scope) => scope.querySelectorAll?.('form:not([novalidate])').forEach((f) => (f.noValidate = true));
  adopt(document);
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => node.nodeType === 1 && (node.matches('form') ? (node.noValidate = true) : adopt(node)));
  }).observe(root === document ? document.body : root, { childList: true, subtree: true });

  // Capture phase: runs before the page's own submit handlers.
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const invalid = fieldsOf(form).filter((field) => !field.checkValidity());
      fieldsOf(form).forEach((field) => (field.checkValidity() ? clear(field) : show(field)));
      if (invalid.length) {
        event.preventDefault();
        event.stopImmediatePropagation();
        invalid[0].focus();
        form.classList.remove('shake');
        void form.offsetWidth;
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) form.classList.add('shake');
      }
    },
    true
  );
  const recheck = (event) => {
    const field = event.target;
    if (!field.form || !field.willValidate) return;
    if (field.getAttribute('aria-invalid') === 'true') {
      if (field.checkValidity()) clear(field);
      else show(field);
    }
  };
  document.addEventListener('input', recheck);
  document.addEventListener('change', recheck);
  document.addEventListener(
    'blur',
    (event) => {
      const field = event.target;
      if (field?.form && field.willValidate && field.value && !field.checkValidity()) show(field);
    },
    true
  );
}
