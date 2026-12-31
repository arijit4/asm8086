/** Whether the CPU window was left minimized; it opens that way again. */
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";

// Every window of the app shares this storage.
const KEY = "asm8086.cpu-minimized";

/** Run inside the CPU window. Returns a function that stops watching. */
export function watchMinimized() {
  const current = getCurrentWindow();
  let active = true;
  let unlisten: (() => void) | undefined;
  // Minimizing and restoring both arrive as a resize.
  void current
    .onResized(() => {
      void current.isMinimized().then((minimized) => localStorage.setItem(KEY, String(minimized)));
    })
    .then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
  return () => {
    active = false;
    unlisten?.();
  };
}

export const wasMinimized = () => localStorage.getItem(KEY) === "true";

/** Minimizes a CPU window that has just been asked for, once it exists. */
export function minimizeWhenCreated(child: WebviewWindow) {
  void child.once("tauri://created", () => {
    void child.minimize().catch((error: unknown) => console.error("Unable to minimize the CPU window.", error));
  });
}
