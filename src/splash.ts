/** Long enough to read as a splash screen rather than a flicker. */
const MIN_VISIBLE_MS = 800;

export function dismissSplash() {
  const splash = document.getElementById("splash");
  if (!splash) return;
  window.setTimeout(() => {
    splash.classList.add("done");
    window.setTimeout(() => splash.remove(), 300);
  }, Math.max(0, MIN_VISIBLE_MS - performance.now()));
}
