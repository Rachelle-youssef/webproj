// One shared tooltip for every [data-tip] element (hover and keyboard focus).
// The tooltip repeats visible information; it is never the only source of it.
export function installTooltips() {
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.id = 'll-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);
  let current = null;

  function place(target) {
    const text = target.getAttribute('data-tip');
    if (!text) return;
    // Expanded sidebar items already show their label.
    if (target.closest('.sidebar') && !target.closest('.sidebar.is-collapsed')) return;
    current = target;
    tip.textContent = text;
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const own = tip.getBoundingClientRect();
    const preferRight = target.closest('.sidebar.is-collapsed');
    let left;
    let top;
    if (preferRight) {
      left = box.right + 10;
      top = box.top + box.height / 2 - own.height / 2;
    } else {
      left = box.left + box.width / 2 - own.width / 2;
      top = box.top - own.height - 8;
      if (top < 6) top = box.bottom + 8;
    }
    left = Math.max(8, Math.min(window.innerWidth - own.width - 8, left));
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    tip.classList.add('is-on');
  }
  function hide(target) {
    if (target && target !== current) return;
    current = null;
    tip.classList.remove('is-on');
    tip.hidden = true;
  }
  document.addEventListener('pointerover', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target) place(target);
  });
  document.addEventListener('pointerout', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target && !target.contains(event.relatedTarget)) hide(target);
  });
  document.addEventListener('focusin', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target) place(target);
  });
  document.addEventListener('focusout', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target) hide(target);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hide();
  });
  window.addEventListener('scroll', () => hide(), { passive: true, capture: true });
  document.addEventListener('lifelink:navigation', () => hide());
}
