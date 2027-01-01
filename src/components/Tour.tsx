/** Draws one step of the guided tour: a dimmed window, a highlighted part and a card. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { TOUR_STEPS, type TourStep } from "../tour";
import { cn } from "../utils";
import { Button, Kbd, Logo } from "./ui";
import { keyLabel } from "../keys";

/** Shows another step, or ends the tour. */
type Go = (index: number | null) => void;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CARD_WIDTH = 320;
const GAP = 12;
/** Keeps the outline clear of the window's rounded corners. */
const EDGE = 5;
const RADIUS = 8;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Everything sharing the target's name, as one box within the window. */
function boxOf(target: string | undefined): Box | null {
  const rects = target
    ? [...document.querySelectorAll(`[data-tour="${target}"]`)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height)
    : [];
  if (!rects.length) return null;
  const left = clamp(Math.min(...rects.map((r) => r.left)) - 4, EDGE, innerWidth - EDGE);
  const top = clamp(Math.min(...rects.map((r) => r.top)) - 4, EDGE, innerHeight - EDGE);
  const right = clamp(Math.max(...rects.map((r) => r.right)) + 4, EDGE, innerWidth - EDGE);
  const bottom = clamp(Math.max(...rects.map((r) => r.bottom)) + 4, EDGE, innerHeight - EDGE);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Beside the highlighted part where there is room, else in the bottom corner over it. */
function placeCard(box: Box | null, width: number, height: number, low = false): { left: number; top: number } {
  const maxLeft = Math.max(GAP, innerWidth - width - GAP);
  const maxTop = Math.max(GAP, innerHeight - height - GAP);
  if (!box) return { left: maxLeft / 2 + GAP / 2, top: maxTop / 2 + GAP / 2 };
  const left = clamp(box.x + box.w / 2 - width / 2, GAP, maxLeft);
  const top = clamp(box.y + box.h / 2 - height / 2, GAP, maxTop);
  if (low) return { left: maxLeft, top: maxTop };
  if (box.y + box.h + GAP <= maxTop) return { left, top: box.y + box.h + GAP };
  if (box.y - GAP - height >= GAP) return { left, top: box.y - GAP - height };
  if (box.x + box.w + GAP <= maxLeft) return { left: box.x + box.w + GAP, top };
  if (box.x - GAP - width >= GAP) return { left: box.x - GAP - width, top };
  return { left: maxLeft - GAP, top: maxTop - GAP };
}

/** The whole window with a rounded hole in it; clicks go through the hole. */
function dimmedShape(box: Box) {
  const { x, y, w, h } = box;
  const r = Math.min(RADIUS, w / 2, h / 2);
  const corner = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z M${x + r} ${y}h${w - 2 * r}${corner(r, r)}v${h - 2 * r}${corner(-r, r)}h${2 * r - w}${corner(-r, -r)}v${2 * r - h}${corner(r, -r)}Z")`;
}

function Text({ children }: { children: string }) {
  return (
    <>
      {children.split("`").map((part, i) => (i % 2 ? <code key={i} className="font-mono text-[11px] font-semibold text-fg">{part}</code> : part))}
    </>
  );
}

export default function Tour({ steps, index, onGo }: { steps: TourStep[]; index: number; onGo: Go }) {
  const step = steps[index];
  const first = index === 0;
  const last = index === steps.length - 1;
  const cardRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const goRef = useRef(onGo);
  goRef.current = onGo;

  // Follows the highlighted part as the window resizes or its contents change.
  useLayoutEffect(() => {
    document.querySelector(`[data-tour="${step.target}"]`)?.scrollIntoView({ block: "nearest" });
    let shown = "";
    const measure = () => {
      const card = cardRef.current;
      if (!card) return;
      const next = boxOf(step.target);
      const spot = placeCard(next, card.offsetWidth, card.offsetHeight, step.low);
      const key = JSON.stringify([next, spot, innerWidth, innerHeight]);
      if (key === shown) return;
      shown = key;
      setBox(next);
      setPlace(spot);
    };
    measure();
    const timer = window.setInterval(measure, 200);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", measure);
    };
  }, [step]);

  const placed = place !== null;
  useEffect(() => {
    // Until it is placed the card is hidden, and can't take the keyboard.
    // The console needs it for the program.
    if (placed && !step.run) cardRef.current?.focus();
  }, [step, placed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (document.querySelector('[aria-modal="true"]:not([data-tour-card])')) return;
      const target = event.target as Element;
      // A box being typed in keeps its arrows, and a button or the console its Enter.
      const typing = !!target.closest?.("input, textarea, [contenteditable='true']");
      const forCard = target === cardRef.current || target === document.body;
      const forward = (event.key === "ArrowRight" && !typing) || (event.key === "Enter" && forCard);
      const back = event.key === "ArrowLeft" && !typing && !first;
      if (event.key !== "Escape" && !forward && !back) return;
      event.preventDefault();
      event.stopPropagation();
      // Holding a key down shouldn't race through the steps.
      if (event.repeat) return;
      if (back) goRef.current(index - 1);
      else goRef.current(event.key === "Escape" || last ? null : index + 1);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [index, first, last]);

  const onCardKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "Tab" && !step.tryIt) {
      // What is dimmed can't be used, so Tab stays on the card.
      event.preventDefault();
      const buttons = [...event.currentTarget.querySelectorAll("button")];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? (event.shiftKey ? buttons.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[1050] text-fg" style={{ pointerEvents: "none" }}>
      <div className={cn("absolute inset-0", step.low ? "bg-black/30" : "bg-black/50")} style={{ pointerEvents: "auto", clipPath: box ? dimmedShape(box) : undefined }} />
      {/* The console draws a border of its own while it has the keyboard. */}
      {box && !step.run && (
        <div
          className="absolute rounded-lg border-2 border-accent"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h, pointerEvents: step.tryIt ? "none" : "auto" }}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal={!step.tryIt}
        aria-label={`Tour: ${step.title}`}
        data-tour-card
        tabIndex={-1}
        onKeyDown={onCardKeyDown}
        className="absolute max-h-[calc(100%-24px)] max-w-[calc(100%-24px)] overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-2xl shadow-black/30"
        style={{ width: CARD_WIDTH, outline: "none", pointerEvents: "auto", visibility: place ? "visible" : "hidden", ...place }}
      >
        {first ? (
          <Logo size={40} />
        ) : (
          <p className="flex justify-between text-[11px] text-muted">
            <span className="font-medium text-accent">{step.part}</span>
            <span className="tabular-nums">{index} of {steps.length - 1}</span>
          </p>
        )}
        <h2 className={first ? "mt-3 text-base font-semibold" : "mt-1 text-sm font-semibold"}>{step.title}</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          <Text>{step.text}</Text>
        </p>
        {step.keys && (
          <dl className="mt-3 space-y-1 text-xs">
            {step.keys.map(([action, keys]) => (
              <div key={action} className="flex items-center justify-between">
                <dt className="text-muted">{action}</dt>
                <dd><Kbd>{keyLabel(keys)}</Kbd></dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex items-center gap-2">
          {!last && (
            <Button className="-ml-2.5" onClick={() => onGo(null)}>
              {first ? "Not now" : "End tour"}
            </Button>
          )}
          <span className="ml-auto" />
          {!first && <Button variant="outline" onClick={() => onGo(index - 1)}>Back</Button>}
          <Button variant="primary" onClick={() => onGo(last ? null : index + 1)}>
            {first ? "Start the tour" : last ? "Finish" : "Next"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** In the main window while a step is shown in another one, which may be covered or closed. */
export function TourElsewhere({ step, onShow, onEnd }: { step: TourStep; onShow: () => void; onEnd: () => void }) {
  return (
    <div role="status" className="fixed bottom-10 left-1/2 z-[1050] flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-lg border border-line bg-surface py-1.5 pl-3 pr-1.5 text-xs shadow-xl shadow-black/25">
      <span className="mr-2">The tour is in the {step.window} window</span>
      <Button onClick={onEnd}>End tour</Button>
      <Button variant="primary" onClick={onShow}>Show it</Button>
    </div>
  );
}

/** For a simulator window: shows the steps that belong to it. */
export function ToolWindowTour({ name, revealed }: { name: TourStep["window"]; revealed: Promise<void> }) {
  const [index, setIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<number | null>("tour-step", (event) => setIndex(event.payload)).then((stop) => {
      if (!active) return stop();
      unlisten = stop;
      // This window may have been opened for the current step.
      return emitTo("main", "tour-hello");
    }).catch((error: unknown) => console.error("Unable to follow the tour.", error));
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const mine = index !== null && TOUR_STEPS[index]?.window === name;
  useEffect(() => {
    if (!mine) return;
    // The CPU window opens minimized if it was left so; wait for that, then undo it.
    const current = getCurrentWindow();
    void revealed.then(() => current.unminimize()).then(() => current.setFocus())
      .catch((error: unknown) => console.error("Unable to bring the window forward.", error));
  }, [mine, revealed]);

  if (!mine) return null;
  return (
    <Tour
      steps={TOUR_STEPS}
      index={index}
      onGo={(next) => {
        void emitTo("main", "tour-go", next).catch((error: unknown) => console.error("Unable to continue the tour.", error));
      }}
    />
  );
}
