/**
 * Windows are created hidden. Each one shows itself once it is where it was
 * last left, so it isn't seen opening somewhere else and jumping there.
 */
import { isTauri } from "@tauri-apps/api/core";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { wasMinimized } from "./cpuMinimized";
import { TOOL_WINDOW_SIZE } from "./utils";

export async function revealWindow() {
  if (!isTauri()) return;
  const current = getCurrentWindow();
  const isCpu = current.label === "cpu-tool";
  // Read first: the window's own events update the saved state.
  const minimized = isCpu && wasMinimized();
  try {
    if (isCpu) {
      // A size remembered from a smaller layout is restored past the window's
      // minimum, and would cut the panel off.
      const size = (await current.innerSize()).toLogical(await current.scaleFactor());
      const { height, minHeight } = TOOL_WINDOW_SIZE.CPU;
      if (size.height >= 100 && size.height < minHeight - 1) await current.setSize(new LogicalSize(size.width, height));
      if (minimized) await current.minimize();
    }
  } catch (error) {
    console.error("Unable to prepare the window.", error);
  }
  await current.show();
  // A minimized window shouldn't take the keyboard from the editor.
  if (!minimized) await current.setFocus();
}
