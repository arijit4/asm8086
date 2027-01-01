import { isMac } from "./keys";

/** Keys that drive the simulation, from the editor or any simulator window. */
export type SessionAction = "toggle" | "assemble" | "restart" | "step" | "step-back" | "slower" | "faster" | "end";

function sessionAction(event: KeyboardEvent): SessionAction | null {
  if (event.key === "F5" && event.shiftKey) return "end";
  // AltGr reports Ctrl+Alt, so anything with Alt is left alone.
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  // Plus needs Shift on many layouts, so it is matched with or without.
  if (event.key === "+" || event.key === "=") return "faster";
  if (event.key === "-" || event.key === "_") return "slower";
  if (event.shiftKey) return event.key === "Enter" ? "assemble" : null;
  if (event.code === "Space" || (isMac && event.metaKey && event.key === ".")) return "toggle";
  if (event.key === "0") return "restart";
  const key = event.key.toLowerCase();
  // Command+H is left to the Mac, which hides the app with it.
  if (key === "h") return isMac && !event.ctrlKey ? null : "step-back";
  if (key === "l") return "step";
  return null;
}

/**
 * Captured, so neither the editor nor the console takes the key first.
 * `leave` returns true for a key that should keep its usual meaning.
 */
export function installSessionKeys(run: (action: SessionAction) => void, leave?: (action: SessionAction) => boolean) {
  const onKeyDown = (event: KeyboardEvent) => {
    // On its own F5 would reload the page and lose what hasn't been saved.
    if (event.key === "F5") event.preventDefault();
    const action = sessionAction(event);
    if (!action || leave?.(action)) return;
    event.preventDefault();
    event.stopPropagation();
    // Holding a step or speed key repeats it; the others act once.
    if (event.repeat && (action === "toggle" || action === "assemble" || action === "restart" || action === "end")) return;
    if (!document.querySelector('[role="dialog"][aria-modal="true"]')) run(action);
  };
  document.addEventListener("keydown", onKeyDown, true);
  return () => document.removeEventListener("keydown", onKeyDown, true);
}
