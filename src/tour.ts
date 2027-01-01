/**
 * The guided tour: what it says, where, and how far the practice program has to
 * have run for each step to have something to show. The main window decides which
 * step is current; the window a step belongs to draws it (see components/Tour).
 */
import type { CpuToolName } from "./utils";
import { PAUSE_KEYS } from "./keys";

export interface TourStep {
  /** Heading for a run of steps. */
  part: string;
  window: "main" | "CPU" | CpuToolName;
  /** `data-tour` name of what to point at; several elements may share one. */
  target?: string;
  title: string;
  /** Text in `backticks` is set as code. */
  text: string;
  keys?: Array<[action: string, keys: string]>;
  /** The highlighted part can be used during the step. */
  tryIt?: boolean;
  /** Keeps the card at the bottom, because what the step changes is right below the target. */
  low?: boolean;
  /** Instructions the practice program should have run. */
  ran?: number;
  /** Further along is fine too, so stepping by hand isn't undone. */
  orMore?: boolean;
  /** Runs the program until it asks for a key. */
  run?: boolean;
  /** Brings up the practice program. */
  practice?: boolean;
  /** Only in the desktop app. */
  desktop?: boolean;
}

export const TOUR_SEEN_KEY = "asm8086.tour-seen";
export const TOUR_TITLE = "Tour";

/** The numbers in the steps below (instructions run, 25 + 17) follow this program. */
export const TOUR_PROGRAM = `; Practice program for the tour. Change anything you like.
.model small
.stack 100h

.data
    prompt db 'Press a key: $'
    total  dw 0

.code
main proc
    mov ax, @data ; make the variables reachable
    mov ds, ax

    mov bx, 25
    push bx       ; keep a copy on the stack
    add bx, 17    ; 25 + 17
    mov total, bx ; store the answer in memory

    lea dx, prompt ; print the message
    mov ah, 9
    int 21h

    mov ah, 1 ; wait for a key
    int 21h

    mov ah, 4ch ; end the program
    int 21h
main endp
end main
`;

export const TOUR_STEPS: TourStep[] = [
  {
    part: "Welcome",
    window: "main",
    title: "Welcome to asm8086",
    text: "Take a short tour: write a program, run it one line at a time and look inside the processor. You can stop whenever you like.",
    keys: [["Next step", "→ or Enter"], ["Previous step", "←"], ["End the tour", "Esc"]],
  },
  {
    part: "Write",
    window: "main",
    target: "editor",
    practice: true,
    title: "Write your program here",
    text: "This is a small practice program. Suggestions appear as you type, and `Tab` accepts one. Right-click for more, such as tidying up the layout.",
    keys: [["Format", "Mod+Alt+L"], ["Find and replace", "Mod+F"]],
  },
  {
    part: "Write",
    window: "main",
    target: "files",
    title: "Files and examples",
    text: "Create, open and save files from `File`. `Examples` has ready-made programs to learn from. You can also drop files onto the window.",
    keys: [["Open", "Mod+O"], ["Save", "Mod+S"]],
  },
  {
    part: "Write",
    window: "main",
    target: "tree",
    desktop: true,
    title: "Work with a whole folder",
    text: "This shows the file tree. Open a folder and its assembly files are listed here, subfolders included.",
    keys: [["Open folder", "Mod+Shift+O"], ["Show or hide", "Mod+B"]],
  },
  {
    part: "Write",
    window: "main",
    target: "tabs",
    title: "Tabs and split views",
    text: "Each file has its own tab. Drag a tab to any edge of the editor, or use the buttons on the right, to see files side by side.",
    keys: [["Next tab", "Ctrl+Tab"], ["Split right", "Mod+\\"]],
  },
  {
    part: "Run",
    window: "main",
    target: "run",
    title: "Assemble or run",
    text: "`Assemble` checks the program and gets it ready to step through. `Run` starts it straight away. Mistakes are listed under the editor; click one to go to its line.",
    keys: [["Assemble", "Mod+Shift+Enter"], ["Run", "Mod+Enter"]],
  },
  {
    part: "Run",
    window: "CPU",
    target: "step-controls",
    tryIt: true,
    low: true,
    title: "Go one instruction at a time",
    text: "Try it: press the middle button a few times and watch the values below. The left button steps back, and the right one starts over.",
    keys: [["Step", "Mod+L"], ["Step back", "Ctrl+H"], ["Run or pause", PAUSE_KEYS]],
  },
  {
    part: "Run",
    window: "CPU",
    target: "speed",
    tryIt: true,
    title: "Choose the speed",
    text: "This is how many instructions `Run` gets through each second. Pick a low number to follow along, or `Max` to get to the result.",
    keys: [["Faster", "Mod+Plus"], ["Slower", "Mod+Minus"]],
  },
  {
    part: "Look inside",
    window: "CPU",
    target: "registers",
    ran: 3,
    orMore: true,
    title: "Registers",
    text: "The processor's working values, with the segment and pointer registers underneath. Whatever the last instruction changed is highlighted. Click any value to see it in decimal, binary and as a character.",
  },
  {
    part: "Look inside",
    window: "CPU",
    target: "flags",
    ran: 3,
    orMore: true,
    title: "Flags",
    text: "Single bits that describe the last result. `ZF` is 1 when it was zero and `CF` when it carried. Conditional jumps such as `JZ` read them.",
  },
  {
    part: "Look inside",
    window: "CPU",
    target: "tools",
    title: "More views of the same program",
    text: "Each button opens a window that follows the program as it runs. The next steps open them one by one.",
  },
  {
    part: "Look inside",
    window: "Stack",
    target: "stack",
    ran: 4,
    title: "Stack",
    text: "`push bx` has just put 25 here, which is `0019` in hex. `SP` marks the top of the stack: the next value `POP` would take.",
  },
  {
    part: "Look inside",
    window: "ALU",
    target: "alu",
    ran: 5,
    title: "ALU",
    text: "The path that `add bx, 17` took through the 8086. Below the diagram each stage is explained, and clicking one lights up only that part.",
  },
  {
    part: "Look inside",
    window: "Memory",
    target: "memory-go",
    ran: 6,
    tryIt: true,
    low: true,
    title: "Find your way around memory",
    text: "Go to your data or the stack by name. Try typing `total` in the box and pressing `Enter`. Click any byte to have it explained.",
  },
  {
    part: "Look inside",
    window: "Memory",
    target: "memory-marks",
    ran: 6,
    tryIt: true,
    low: true,
    title: "See what changed",
    text: "`mov total, bx` has just stored the answer. `Last change` takes you to it, and `Show variables` marks where each variable is.",
  },
  {
    part: "Look inside",
    window: "Trace",
    target: "trace",
    ran: 6,
    title: "Trace",
    text: "A record of every instruction so far, with the registers after each one. Changed values stand out. `Columns` chooses what is shown.",
  },
  {
    part: "Look inside",
    window: "Console",
    target: "console",
    run: true,
    tryIt: true,
    title: "Console",
    text: "Your program prints here, and this is where you type. The practice program asks for a key: press any one to let it finish.",
  },
  {
    part: "Extras",
    window: "main",
    target: "extras",
    title: "ASCII chart and calculator",
    text: "Look up any character's code, or work in decimal, hex, octal and binary at once. Both stay open beside the editor.",
  },
  {
    part: "Extras",
    window: "main",
    target: "settings",
    title: "Make it yours",
    text: "Light or dark theme, text size, Vim keys, code completion and updates are in here.",
  },
  {
    part: "Extras",
    window: "main",
    target: "shortcuts",
    title: "Keyboard shortcuts",
    text: "Every shortcut, in a window you can keep open while you learn them.",
  },
  {
    part: "Extras",
    window: "main",
    target: "about",
    title: "That's the tour",
    text: "To see it again, click here and choose `Take the tour`. The practice program is still open in its tab, so carry on from there.",
  },
];
