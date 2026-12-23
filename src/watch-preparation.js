// The authoritative checks still run on every request and immediately after
// writes. Coalesce the browser's paired visibility/focus events into one read.
export function watchPreparation(check, reconnect = () => {}) {
  let timer;
  const schedule = delay => {
    clearTimeout(timer);
    if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
    timer = setTimeout(() => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      check();
      schedule(30000);
    }, delay);
  };
  const resume = () => schedule(80);
  const online = () => { reconnect(); resume(); };
  const pause = () => clearTimeout(timer);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('focus', resume);
  window.addEventListener('online', online);
  window.addEventListener('offline', pause);
  schedule(30000);
  return () => {
    pause();
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('focus', resume);
    window.removeEventListener('online', online);
    window.removeEventListener('offline', pause);
  };
}
