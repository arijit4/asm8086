import { useEffect, useRef } from "react";
import { Eraser, MousePointerClick } from "lucide-react";
import { copyText, showContextMenu } from "../contextMenu";
import { cp437Byte } from "../cp437";
import type { Machine, Snapshot } from "../emulator/machine";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export default function ConsolePanel({ machine, snap }: { machine: Machine; snap: Snapshot }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const preRef = useRef<HTMLDivElement | null>(null);
  const lastRev = useRef(-1);
  const lastStatus = useRef("");

  /* imperative CRT painter — survives fast output bursts */
  useEffect(() => {
    const paint = () => {
      const pre = preRef.current;
      const wrap = wrapRef.current;
      if (!pre || !wrap) return;
      const s = machine.screen;
      if (s.rev === lastRev.current && machine.status === lastStatus.current) return;
      lastRev.current = s.rev;
      lastStatus.current = machine.status;
      const showCursor = machine.status === "waiting";
      let html = "";
      for (let i = 0; i < s.rows.length; i++) {
        const line = s.rows[i];
        const cls = s.sys[i] ? "crt-line sys" : "crt-line";
        if (showCursor && i === s.row) {
          const before = esc(line.slice(0, s.col));
          const cur = line[s.col] ? esc(line[s.col]) : "&nbsp;";
          const after = esc(line.slice(s.col + 1));
          html += `<div class="${cls}">${before}<span class="crt-cursor">${cur}</span>${after}</div>`;
        } else {
          html += `<div class="${cls}">${line ? esc(line) : "&nbsp;"}</div>`;
        }
      }
      pre.innerHTML = html;
      wrap.scrollTop = wrap.scrollHeight;
    };
    paint();
    const unsub = machine.subscribe(paint);
    const id = setInterval(paint, 250); // periodic safety refresh (cursor/status)
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [machine]);

  /* focus capture when program asks for input */
  useEffect(() => {
    if (snap.status === "waiting") {
      const t = setTimeout(() => wrapRef.current?.focus(), 30);
      return () => clearTimeout(t);
    }
  }, [snap.status, snap.waiting, snap.screenRev]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (machine.status !== "waiting") return;
    const code = e.key === "Enter" ? 13 : e.key === "Backspace" ? 8 : null;
    if (code !== null) {
      e.preventDefault();
      machine.key(code);
    }
  };

  // Printable characters come from `keypress`, which also delivers AltGr and Alt+numpad input.
  const onKeyPress = (e: React.KeyboardEvent) => {
    if (machine.status !== "waiting" || e.charCode < 32) return;
    const code = cp437Byte(String.fromCharCode(e.charCode));
    if (code !== null) {
      e.preventDefault();
      machine.key(code);
    }
  };

  return (
    <section
      onContextMenu={(event) => {
        const selection = window.getSelection()?.toString() ?? "";
        showContextMenu(event, [
          { text: "Copy", enabled: !!selection, action: () => copyText(selection) },
          { text: "Copy all output", action: () => copyText(machine.screen.rows.join("\n")) },
          "separator",
          { text: "Clear screen", action: () => machine.clearScreen() },
        ]);
      }}
      className="flex h-full w-full min-h-0 flex-col overflow-hidden"
    >
      <header className="flex items-center justify-end gap-2 border-b border-line px-2 py-1">
        <div className="flex items-center gap-2">
          {snap.status === "waiting" && (
            <span className="flex items-center gap-1.5 rounded-full border border-info/40 bg-info/15 px-2 py-0.5 text-[11px] font-bold tracking-widest text-info">
              <MousePointerClick size={10} />
              {snap.waiting === "line" ? "TYPE A LINE + ENTER" : "PRESS ANY KEY"}
            </span>
          )}
          <button
            onClick={() => void machine.clearScreen()}
            aria-label="Clear screen"
            title="Clear screen"
            className="grid h-7 w-7 place-items-center rounded-md border border-line bg-bg text-muted transition-colors hover:border-line hover:text-fg"
          >
            <Eraser size={11} />
          </button>
        </div>
      </header>

      <div
        ref={wrapRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onKeyPress={onKeyPress}
        className="crt relative min-h-0 flex-1 cursor-text overflow-auto px-3 py-2 outline-none"
      >
        <div ref={preRef} className="font-mono text-[13px] text-fg" />
      </div>
    </section>
  );
}
