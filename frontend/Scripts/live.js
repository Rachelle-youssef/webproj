// One native WebSocket per signed-in tab. Reconnect with backoff; REST is the fallback.
export function createLiveUpdates(onChange, onSessionEnded, onDataChanged) {
  let owner,
    socket = null,
    retry = null,
    delay = 1000,
    suspended = false,
    paused = false;
  function disconnect() {
    clearTimeout(retry);
    retry = null;
    const previous = socket;
    socket = null;
    previous?.close();
  }
  function connect() {
    if (
      owner === undefined ||
      socket ||
      suspended ||
      paused ||
      !navigator.onLine ||
      !window.WebSocket
    )
      return;
    const currentOwner = owner;
    const url = new URL(owner ? '/api/live' : '/api/live/public', location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new WebSocket(url);
    socket = current;
    current.onopen = () => {
      delay = 1000;
    };
    current.onmessage = (event) => {
      if (socket !== current || owner !== currentOwner) return;
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'data-changed') {
          onDataChanged?.();
          return;
        }
        if (
          message.type === 'notifications' &&
          Number.isSafeInteger(message.count) &&
          message.count >= 0
        )
          onChange(message);
      } catch {
        /* Ignore a malformed event; REST remains authoritative. */
      }
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      socket = null;
      if (event.code === 4001) {
        owner = undefined;
        onSessionEnded();
      } else if (owner !== undefined && !suspended) {
        retry = setTimeout(connect, delay + Math.random() * 500);
        delay = Math.min(delay * 2, 30000);
      }
    };
    current.onerror = () => {}; // Browser reports transport failure through onclose.
  }
  window.addEventListener('offline', disconnect);
  window.addEventListener('online', () => {
    clearTimeout(retry);
    connect();
  });
  window.addEventListener('pagehide', () => {
    suspended = true;
    disconnect();
  });
  window.addEventListener('pageshow', () => {
    suspended = false;
    connect();
  });
  return {
    sync(userId) {
      if (owner === userId) return;
      disconnect();
      owner = userId;
      delay = 1000;
      connect();
    },
    pause(value) {
      paused = value;
      if (value) disconnect();
      else connect();
    },
    connected: () => Boolean(socket && socket.readyState === window.WebSocket?.OPEN)
  };
}
