import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { ASCII_CONTROLS, cp437Char } from "../cp437";
import { hex } from "../utils";

export type ValueBits = 1 | 8 | 16;

function asciiByte(value: number): { text: string; printable: boolean } {
  if (value >= 32 && value <= 126) {
    const character = String.fromCharCode(value);
    return {
      text: `'${character === "'" ? "\\'" : character === "\\" ? "\\\\" : character}'`,
      printable: true,
    };
  }
  if (value >= 128 && value < 255) return { text: `'${cp437Char(value)}'`, printable: true };
  const control = ASCII_CONTROLS[value];
  return { text: control ?? `0x${hex(value, 2)}`, printable: false };
}

function formatBinary(value: number, bits: ValueBits): string {
  const binary = value.toString(2).padStart(bits, "0");
  return binary.match(/.{1,8}/g)?.join(" ") ?? binary;
}

export const formatValue = (value: number, bits: ValueBits) =>
  bits === 1 ? String(value) : `${hex(value, bits === 8 ? 2 : 4)}h`;

/** Every reading of a register, byte or flag value. */
export default function ValueDialog({
  label,
  value,
  bits,
  details,
  onClose,
}: {
  label: string;
  value: number;
  bits: ValueBits;
  details?: ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  // Two's complement: the top bit of a byte or word is the sign.
  const signed = value >= 2 ** (bits - 1) ? value - 2 ** bits : value;

  return (
    <div className="fixed inset-0 z-50 flex overflow-y-auto bg-bg p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="m-auto w-full max-w-md rounded-lg border border-line bg-surface p-4 shadow-2xl"
      >
        <header className="mb-3 flex items-start gap-3">
          <div className="mr-auto min-w-0">
            <h2 id={titleId} className="font-mono text-[12px] font-bold text-fg">
              {label} value
            </h2>
            {details}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close value details"
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted hover:bg-hover hover:text-fg"
          >
            <X size={13} />
          </button>
        </header>

        <dl className="divide-y divide-line rounded border border-line font-mono text-[11px]">
          <Row name="Hex">{formatValue(value, bits)}</Row>
          <Row name="Decimal">{value}</Row>
          {bits > 1 && <Row name="Signed">{signed}</Row>}
          {bits > 1 && <Row name="Octal">{value.toString(8)}o</Row>}
          <Row name="Binary">{formatBinary(value, bits)}b</Row>
          {bits === 16 ? (
            <Row name="ASCII">
              <AsciiValue label="Low byte" value={value & 0xff} />
              <AsciiValue label="High byte" value={(value >> 8) & 0xff} />
            </Row>
          ) : (
            <Row name="ASCII">
              <AsciiValue value={value} />
            </Row>
          )}
        </dl>
      </div>
    </div>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-1.5">
      <dt className="w-16 shrink-0 text-[10px] uppercase tracking-wider text-faint">{name}</dt>
      <dd className="min-w-0 space-y-1 break-all text-fg">{children}</dd>
    </div>
  );
}

function AsciiValue({ label, value }: { label?: string; value: number }) {
  const character = asciiByte(value);
  return (
    <div className="flex items-center gap-2">
      {label && <span className="text-muted">{label}:</span>}
      <span>{character.text}</span>
      {!character.printable && (
        <span className="rounded-full border border-warn/40 bg-warn/15 px-1.5 text-[10px] uppercase tracking-wide text-warn">
          Non-printable
        </span>
      )}
    </div>
  );
}
