/** The Examples menu: topics, each opening its programs to the side. */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight } from "lucide-react";
import type { Example, ExampleGroup } from "../examples";
import { cn } from "../utils";

const ITEM = "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-hover focus-visible:bg-hover";

/** Moves the keyboard up or down a list of menu items, wrapping round. */
function step(event: KeyboardEvent, list: Element | null) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const items = [...(list?.querySelectorAll<HTMLElement>(":scope > div > [role=menuitem], :scope > [role=menuitem]") ?? [])];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const by = event.key === "ArrowDown" ? 1 : -1;
  items[at < 0 ? 0 : (at + by + items.length) % items.length]?.focus();
}

function Submenu({ group, onPick, onBack }: { group: ExampleGroup; onPick: (example: Example) => void; onBack: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  // Long lists scroll rather than run off the bottom of the window.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (menu) menu.style.maxHeight = `${window.innerHeight - menu.getBoundingClientRect().top - 12}px`;
  }, [group]);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={group.title}
      onKeyDown={(event) => {
        step(event, ref.current);
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          onBack();
        }
      }}
      className="absolute left-full top-0 -mt-1 ml-1.5 w-72 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-xl shadow-black/20"
    >
      {group.examples.map((example) => (
        <button key={example.id} type="button" role="menuitem" onClick={() => onPick(example)} className={ITEM}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{example.title}</span>
            <span className="block truncate text-[11px] text-muted">{example.tag}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export default function ExamplesMenu({ groups, onPick }: { groups: ExampleGroup[]; onPick: (example: Example) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  return (
    <div ref={ref} role="menu" onKeyDown={(event) => !event.defaultPrevented && step(event, ref.current)}>
      {groups.map((group) => (
        <div key={group.title} className="relative" onMouseEnter={() => setOpen(group.title)}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === group.title}
            onClick={() => setOpen(group.title)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "Enter") return;
              event.preventDefault();
              const row = event.currentTarget.parentElement;
              setOpen(group.title);
              requestAnimationFrame(() => row?.querySelector<HTMLElement>(":scope > [role=menu] > [role=menuitem]")?.focus());
            }}
            className={cn(ITEM, open === group.title && "bg-hover")}
          >
            <span className="min-w-0 flex-1">{group.title}</span>
            <ChevronRight size={13} className="text-faint" />
          </button>
          {open === group.title && (
            <Submenu
              group={group}
              onPick={onPick}
              onBack={() => {
                ref.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
                setOpen(null);
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
