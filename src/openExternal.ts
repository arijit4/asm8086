import { isTauri } from "@tauri-apps/api/core";

/** Opens a web page in the user's browser, not inside the app. */
export async function openExternal(url: string) {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
