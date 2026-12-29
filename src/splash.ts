/** The minimum is long enough to read as a splash screen rather than a flicker. */
export function dismissSplash(minVisibleMs = 800) {
  const splash = document.getElementById("splash");
  if (!splash) return;
  window.setTimeout(() => {
    splash.classList.add("done");
    window.setTimeout(() => splash.remove(), 300);
  }, Math.max(0, minVisibleMs - performance.now()));
}
