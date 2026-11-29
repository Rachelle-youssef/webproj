// Reload data regions, never the whole page. Coalesce events and wait for active edits.
export function watchUpdates(root, refresh, blocked = () => false) {
  let disposed = false,
    running = false,
    pending = false,
    timer;
  function schedule() {
    if (disposed) return;
    pending = true;
    clearTimeout(timer);
    timer = setTimeout(run, 200);
  }
  async function run() {
    if (disposed || !root.isConnected || !pending) return;
    if (running || blocked()) {
      timer = setTimeout(run, 750);
      return;
    }
    pending = false;
    running = true;
    try {
      if ((await refresh()) === false) pending = true;
    } catch {
      pending = true;
    } finally {
      // Existing page handlers display errors; retry transient failures.
      running = false;
      if (!disposed && pending) timer = setTimeout(run, 1000);
    }
  }
  window.addEventListener('lifelink:data-changed', schedule);
  window.addEventListener('focus', schedule);
  return () => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener('lifelink:data-changed', schedule);
    window.removeEventListener('focus', schedule);
  };
}

// A list containing an unfinished form or an expanded admin action waits until it is closed/saved.
export function hasDraft(region) {
  if (!region) return false;
  if (region.querySelector('details[open], [data-matches]:not([hidden])')) return true;
  return [...region.querySelectorAll('input, textarea, select')].some((field) => {
    if (field.disabled || field.type === 'hidden' || field.type === 'file') return false;
    if (field === document.activeElement) return true;
    if (field.type === 'checkbox' || field.type === 'radio')
      return field.checked !== field.defaultChecked;
    if (field.tagName === 'SELECT') {
      const initial =
        [...field.options].find((option) => option.defaultSelected) || field.options[0];
      return field.value !== (initial?.value || '');
    }
    return field.value !== field.defaultValue;
  });
}
