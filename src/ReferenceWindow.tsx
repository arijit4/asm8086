import { useEffect } from "react";
import AsciiPanel from "./components/AsciiPanel";
import CalculatorPanel from "./components/CalculatorPanel";
import ShortcutsPanel from "./components/ShortcutsPanel";
import { dismissSplash } from "./splash";
import type { ReferenceToolName } from "./utils";

/** A tool window that works on its own, without the emulator. */
export default function ReferenceWindow({ name }: { name: ReferenceToolName }) {
  useEffect(() => {
    const theme = new URLSearchParams(window.location.search).get("theme");
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
    dismissSplash();
  }, []);

  return (
    <main className="tool-window-wrap flex h-full w-full flex-col bg-bg text-fg">
      {name === "ASCII" ? <AsciiPanel /> : name === "Calculator" ? <CalculatorPanel /> : <ShortcutsPanel />}
    </main>
  );
}
