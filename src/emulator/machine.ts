import { invoke } from "@tauri-apps/api/core";

export type Status = "idle" | "running" | "paused" | "waiting" | "halted" | "error";

export interface AsmError {
  line: number;
  message: string;
}

export interface AluValue {
  label: string;
  value: number;
  bits: number;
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
  dataLabels: Array<{ name: string; offset: number }>;
  writes: number[];
  lastWrite: number | null;
  /** segment the variables were assembled into */
  dataSeg: number;
  /** offset in SS just past the stack as the program declared it */
  stackTop: number;
  alu: AluOp | null;
  screenRev: number;
  errors: AsmError[];
  dirty: boolean;
  waiting: "char" | "line" | null;
  message: string;
  canStepBack: boolean;
  historyDepth: number;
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
  screenRev: 0,
  errors: [],
  dirty: false,
  waiting: null,
  message: "ready",
  canStepBack: false,
  historyDepth: 0,
  screen: { rows: [""], sys: [false], row: 0, col: 0, rev: 0 },
  traceSession: 0,
});

export class Machine {
  status: Status = "idle";
  screen = emptySnapshot().screen;
  source = "";
  assembledSource = "";
  message = "ready";
  private speedValue = 2000;
  private listeners = new Set<() => void>();
  private current = emptySnapshot();
  private timer: ReturnType<typeof setInterval> | null = null;
  private credit = 0;
  private tickPending = false;
  private runRequested = false;
  private assemblySequence = 0;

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
    return this.source !== this.assembledSource;
  }

  setSource(source: string) {
    this.source = source;
    this.assemblySequence += 1;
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

  receiveSnapshot(snapshot: Snapshot) {
    this.apply(snapshot);
  }

  async assemble(source?: string): Promise<boolean> {
    if (source !== undefined) this.source = source;
    const sourceToAssemble = this.source;
    const sequence = ++this.assemblySequence;
    this.runRequested = false;
    this.stopTimer();
    const snapshot = await this.request<Snapshot>("emu_assemble", { source: sourceToAssemble });
    if (!snapshot || sequence !== this.assemblySequence) return false;
    this.assembledSource = sourceToAssemble;
    this.apply(snapshot);
    return snapshot.status !== "error";
  }

  async run() {
    if (this.status === "running") return;
    if (this.status === "halted" || this.status === "error" || this.dirty) {
      if (!(await this.assemble())) return;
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

  async pause() {
    if (this.status !== "running") return;
    this.runRequested = false;
    this.stopTimer();
    const snapshot = await this.request<Snapshot>("emu_pause");
    if (snapshot) this.apply(snapshot);
  }

  async step() {
    if (this.status === "running" || this.status === "waiting") return;
    if (this.status === "halted" || this.status === "error" || this.dirty) {
      if (!(await this.assemble())) return;
    }
    const snapshot = await this.request<Snapshot>("emu_step");
    if (snapshot) this.apply(snapshot);
  }

  async stepBack(): Promise<boolean> {
    if (this.status === "running") await this.pause();
    const snapshot = await this.request<Snapshot>("emu_step_back");
    if (!snapshot) return false;
    this.apply(snapshot);
    return snapshot.canStepBack || snapshot.message.startsWith("stepped back");
  }

  async reset() {
    await this.assemble();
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
