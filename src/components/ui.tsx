import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import logoUrl from "../assets/logo.svg";
import { cn } from "../utils";

export function Logo({ size = 22 }: { size?: number }) {
  return <img src={logoUrl} width={size} height={size} alt="" draggable={false} className="shrink-0" />;
}

type Variant = "ghost" | "outline" | "primary";

const VARIANTS: Record<Variant, string> = {
  ghost: "text-muted enabled:hover:bg-hover enabled:hover:text-fg",
  outline: "border border-line text-fg enabled:hover:bg-hover",
  primary: "bg-accent text-accent-fg enabled:hover:brightness-110",
};

export function Button({
  variant = "ghost",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40",
        VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}

export function IconButton({
  label,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: Variant }) {
  return <Button aria-label={label} title={label} className={cn("w-7 px-0", className)} {...props} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line px-1.5 py-px font-mono text-[10px] text-muted">{children}</kbd>;
}

export function Modal({
  title,
  onClose,
  children,
  className,
  hideTitle = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** The title still names the dialog for screen readers. */
  hideTitle?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const doc = dialog.ownerDocument;
    const previous = doc.activeElement as HTMLElement | null;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input"));
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? focusable()[0])?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      } else if (event.key === "Tab") {
        const items = focusable();
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(doc.activeElement as HTMLElement);
        items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      }
    };
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      doc.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[1100] grid place-items-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "max-h-full w-full max-w-md overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-2xl shadow-black/30",
          className
        )}
      >
        <div className={cn("flex items-center justify-between gap-4", hideTitle ? "justify-end" : "mb-3")}>
          {!hideTitle && <h2 className="text-sm font-semibold">{title}</h2>}
          <IconButton label="Close" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}
