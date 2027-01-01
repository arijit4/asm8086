import { invoke } from "@tauri-apps/api/core";

export type Status = "idle" | "running" | "paused" | "waiting" | "halted" | "error";

export interface AsmError {
  line: number;
  message: string;
}

export type AluPlace =
  | { kind: "register"; name: string }
  | { kind: "memory"; segment: string; base: number; offset: number; address: number }
  | { kind: "immediate" }
  | { kind: "flag"; name: string };

export interface AluValue {
  label: string;
  value: number;
  bits: number;
  /** `null` for a result that is thrown away */
  place: AluPlace | null;
}

export interface AluOp {
  op: string;
  line: number;
  cycle: number;
  inputs: AluValue[];
  outputs: AluValue[];
  flagsBefore: number;
  flagsAfter: number;
}

/** One transfer between the processor and memory. */
export interface BusAccess {
  address: number;
  data: number;
  bits: number;
  write: boolean;
}

export interface Snapshot {
  status: Status;
  regs: number[];
  segs: number[];
  flags: number;
  ipIdx: number;
  ipAddr: number;
  execLine: number | null;
  current: string;
  cycles: number;
  codeBytes: number;
  dataBytes: number;
  dataLabels: Array<{ name: string; offset: number; size: number; type: string }>;
  writes: number[];
  lastWrite: number | null;
  /** segment the variables were assembled into */
  dataSeg: number;
  /** offset in SS just past the stack as the program declared it */
  stackTop: number;
  alu: AluOp | null;
  /** `null` when the latest instruction touched no data in memory */
  bus: BusAccess | null;
  /** the machine code from CS:IP on, up to the six bytes the 8086 prefetches */
  queue: number[];
  screenRev: number;
  errors: AsmError[];
  dirty: boolean;
  waiting: "char" | "line" | null;
  message: string;
  canStepBack: boolean;
  historyDepth: number;
  /** the assembled program reads or writes the console */
  usesConsole: boolean;
  screen: { rows: string[]; sys: boolean[]; row: number; col: number; rev: number };
  traceSession: number;
}

export interface TraceEntry {
  cycle: number;
  line: number | null;
  instruction: string;
  regs: number[];
  segs: number[];
  flags: number;
  ipAddr: number;
}

export interface TraceBatch {
  session: number;
  revision: number;
  initial: TraceEntry;
  cursor: number;
  total: number;
  entries: TraceEntry[];
}

const emptySnapshot = (): Snapshot => ({
  status: "idle",
  regs: Array(8).fill(0),
  segs: Array(4).fill(0),
  flags: 2,
  ipIdx: -1,
  ipAddr: 0x100,
  execLine: null,
  current: "—",
  cycles: 0,
  codeBytes: 0,
  dataBytes: 0,
  dataLabels: [],
  writes: [],
  lastWrite: null,
  dataSeg: 0x0800,
  stackTop: 0x100,
  alu: null,
  bus: null,
  queue: [],
  screenRev: 0,
  errors: [],
  dirty: false,
  waiting: null,
  message: "ready",
  canStepBack: false,
  historyDepth: 0,
  usesConsole: false,
  screen: { rows: [""], sys: [false], row: 0, col: 0, rev: 0 },
  traceSession: 0,
});

/** An include file the editor supplies itself, for a program with nothing saved. */
export interface Bundled {
  name: string;
  code: string;
}

export class Machine {
  status: Status = "idle";
  screen = emptySnapshot().screen;
  source = "";
  assembledSource = "";
  /** where the program is saved; unset in windows that never assemble */
  private path: string | null | undefined;
  private assembledPath: string | null | undefined;
  private bundled: Bundled | null = null;
  private assembledBundled: Bundled | null = null;
  message = "ready";
  private speedValue = 2000;
  private listeners = new Set<() => void>();
  private current = emptySnapshot();
  private timer: ReturnType<typeof setInterval> | null = null;
  private credit = 0;
  private tickPending = false;
  private runRequested = false;
  private queue: Promise<unknown> = Promise.resolve();
  private syncPending = false;

  get speed(): number {
    return this.speedValue;
  }

  set speed(value: number) {
    this.speedValue = value;
    void this.request("emu_set_speed", { speed: value });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  get dirty(): boolean {
    return (
      this.source !== this.assembledSource ||
      this.path !== this.assembledPath ||
      this.bundled?.code !== this.assembledBundled?.code
    );
  }

  /** Leave `path` or `bundled` out to keep the current one; `null` path for a program not saved yet. */
  setSource(source: string, path?: string | null, bundled?: Bundled | null) {
    this.source = source;
    if (path !== undefined) this.path = path;
    if (bundled !== undefined) this.bundled = bundled;
    this.current = { ...this.current, dirty: this.dirty };
    this.emit();
  }

  snapshot(): Snapshot {
    return this.current;
  }

  async refresh() {
    const snapshot = await this.request<Snapshot>("emu_snapshot");
    if (snapshot) this.apply(snapshot);
  }

  /**
   * Another window changed something. The state is read again here, in turn:
   * the other window's copy may be older than what has happened since, and
   * applying it would stop a run that had just started.
   */
  sync() {
    if (this.syncPending) return;
    this.syncPending = true;
    void this.enqueue(async () => {
      this.syncPending = false;
      await this.refresh();
    });
  }

  assemble(source?: string): Promise<boolean> {
    return this.enqueue(() => this.doAssemble(source));
  }

  run() {
    return this.enqueue(() => this.doRun());
  }

  pause() {
    return this.enqueue(() => this.doPause());
  }

  step() {
    return this.enqueue(() => this.doStep());
  }

  stepBack(): Promise<boolean> {
    return this.enqueue(() => this.doStepBack());
  }

  reset() {
    return this.enqueue(async () => {
      await this.doAssemble();
    });
  }

  /**
   * These each look at the status and then change it, so one has to finish
   * before the next starts. Overlapping, a reset and a run could leave the
   * machine marked as running with nothing driving it.
   */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => {});
    return result;
  }

  private async doAssemble(source?: string): Promise<boolean> {
    if (source !== undefined) this.source = source;
    const sourceToAssemble = this.source;
    this.runRequested = false;
    this.stopTimer();
    const path = this.path;
    const bundled = this.bundled;
    if (path !== undefined) await this.request("emu_set_program", { path, bundled });
    const snapshot = await this.request<Snapshot>("emu_assemble", { source: sourceToAssemble });
    if (!snapshot) return false;
    // Applied even if the source has changed since: the backend has started over.
    this.assembledSource = sourceToAssemble;
    this.assembledPath = path;
    this.assembledBundled = bundled;
    this.apply(snapshot);
    return snapshot.status !== "error" && !this.dirty;
  }

  private async doRun() {
    if (this.status === "running") return;
    if (this.status === "halted" || this.status === "error" || this.dirty) {
      if (!(await this.doAssemble())) return;
    }
    if (this.status === "waiting") return;
    this.runRequested = true;
    const snapshot = await this.request<Snapshot>("emu_run");
    if (snapshot) {
      this.apply(snapshot);
    } else {
      this.runRequested = false;
    }
  }

  private async doPause() {
    if (this.status !== "running") return;
    this.runRequested = false;
    this.stopTimer();
    const snapshot = await this.request<Snapshot>("emu_pause");
    if (snapshot) this.apply(snapshot);
  }

  private async doStep() {
    if (this.status === "running" || this.status === "waiting") return;
    if (this.status === "halted" || this.status === "error" || this.dirty) {
      if (!(await this.doAssemble())) return;
    }
    const snapshot = await this.request<Snapshot>("emu_step");
    if (snapshot) this.apply(snapshot);
  }

  private async doStepBack(): Promise<boolean> {
    await this.doPause();
    const snapshot = await this.request<Snapshot>("emu_step_back");
    if (!snapshot) return false;
    this.apply(snapshot);
    return snapshot.canStepBack || snapshot.message.startsWith("stepped back");
  }

  async key(code: number) {
    const snapshot = await this.request<Snapshot>("emu_key", { code });
    if (snapshot) this.apply(snapshot);
  }

  async clearScreen() {
    const snapshot = await this.request<Snapshot>("emu_clear_screen");
    if (snapshot) this.apply(snapshot);
  }

  readMemory(address: number, length: number): Promise<number[]> {
    return invoke<number[]>("emu_memory_read", { address, length });
  }

  readTrace(session: number, revision: number, cursor: number): Promise<TraceBatch> {
    return invoke<TraceBatch>("emu_trace_since", { session, revision, cursor });
  }

  private apply(snapshot: Snapshot) {
    this.current = { ...snapshot, dirty: this.dirty };
    this.status = snapshot.status;
    this.screen = snapshot.screen;
    this.message = snapshot.message;
    if (snapshot.status === "running" && this.runRequested) {
      if (this.timer === null) this.startTimer();
    } else {
      this.stopTimer();
      if (snapshot.status !== "waiting") this.runRequested = false;
    }
    this.emit();
  }

  private async request<T = Snapshot>(command: string, args?: Record<string, unknown>): Promise<T | null> {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      this.runRequested = false;
      this.stopTimer();
      const message = `backend error: ${String(error)}`;
      console.error(message);
      this.status = "error";
      this.message = message;
      this.current = { ...this.current, status: "error", message };
      this.emit();
      return null;
    }
  }

  private startTimer() {
    this.stopTimer();
    this.credit = 0;
    this.timer = setInterval(() => void this.tick(), 16);
  }

  private stopTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick() {
    if (this.status !== "running" || this.tickPending) return;
    this.credit += this.speedValue / 60;
    const quota = Math.floor(this.credit);
    if (quota < 1) return;
    this.credit -= quota;
    this.tickPending = true;
    const snapshot = await this.request<Snapshot>("emu_tick", { quota });
    this.tickPending = false;
    if (snapshot) this.apply(snapshot);
  }
}
