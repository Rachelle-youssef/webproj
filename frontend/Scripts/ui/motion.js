// Small motion toolkit (the jobs GSAP/ScrollTrigger would do here, without a CDN):
// scroll reveals, animated counters, and pointer tilt. Every helper respects
// "prefers-reduced-motion" and pauses work that is off-screen.
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => motionQuery.matches;

const formatNumber = (value) => Math.round(value).toLocaleString();
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Animate an element's text from its current number (or 0) to `target`. */
export function countUp(element, target, { duration = 1100, format = formatNumber } = {}) {
  const end = Number(target);
  if (!Number.isFinite(end)) {
    element.textContent = String(target);
    return;
  }
  const previous = Number(element.dataset.countValue);
  const start = Number.isFinite(previous) ? previous : 0;
  element.dataset.countValue = String(end);
  if (reducedMotion() || start === end) {
    element.textContent = format(end);
    return;
  }
  cancelAnimationFrame(Number(element.dataset.countFrame));
  const began = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - began) / duration);
    element.textContent = format(start + (end - start) * easeOutExpo(progress));
    if (progress < 1) element.dataset.countFrame = String(requestAnimationFrame(step));
  };
  element.dataset.countFrame = String(requestAnimationFrame(step));
}

/** Count up every [data-count] inside root once it scrolls into view. */
export function animateCounters(root) {
  const targets = [...root.querySelectorAll('[data-count]')];
  if (!targets.length) return () => {};
  if (!('IntersectionObserver' in window)) {
    targets.forEach((el) => countUp(el, el.dataset.count));
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        countUp(entry.target, entry.target.dataset.count);
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.4 }
  );
  targets.forEach((el) => observer.observe(el));
  return () => observer.disconnect();
}

/** Fade/slide [data-reveal] elements in as they enter the viewport. */
export function reveal(root) {
  const items = [...root.querySelectorAll('[data-reveal]:not(.is-in)')];
  if (reducedMotion() || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('is-in'));
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
  );
  items.forEach((el) => observer.observe(el));
  return () => observer.disconnect();
}

/** Pointer-driven tilt: writes --tx/--ty (-1…1) on the element for CSS to use. */
export function tilt(element) {
  if (reducedMotion() || matchMedia('(pointer: coarse)').matches) return () => {};
  let frame = 0;
  function move(event) {
    const box = element.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 2 - 1;
    const y = ((event.clientY - box.top) / box.height) * 2 - 1;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      element.style.setProperty('--tx', Math.max(-1, Math.min(1, x)).toFixed(3));
      element.style.setProperty('--ty', Math.max(-1, Math.min(1, y)).toFixed(3));
    });
  }
  function leave() {
    cancelAnimationFrame(frame);
    element.style.setProperty('--tx', '0');
    element.style.setProperty('--ty', '0');
  }
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerleave', leave);
  return () => {
    cancelAnimationFrame(frame);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerleave', leave);
  };
}

/** Pause CSS animations inside `element` while it is off-screen (saves battery). */
export function pauseOffscreen(element) {
  if (!('IntersectionObserver' in window)) return () => {};
  const observer = new IntersectionObserver(([entry]) => {
    element.classList.toggle('is-offscreen', !entry.isIntersecting);
  });
  observer.observe(element);
  return () => observer.disconnect();
}

/** Run all of the page-level enhancements for freshly rendered content. */
export function enhance(root) {
  const stops = [reveal(root), animateCounters(root)];
  return () => stops.forEach((stop) => stop());
}
