# asm8086

[![Downloads](https://img.shields.io/github/downloads/arijit4/asm8086/total?logo=github&style=for-the-badge&color=blue)](https://github.com/arijit4/asm8086/releases)
[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

A modern, open-source alternative to **emu8086**: write, run and debug Intel 8086 assembly in one desktop app.

![asm8086 with two files open side by side](img.png)

**[Download the latest release](https://github.com/arijit4/asm8086/releases/latest)** for Windows, as an installer or a portable exe.

> [!NOTE]
> asm8086 is still young. If something is missing or wrong, please [open an issue](https://github.com/arijit4/asm8086/issues/new).

## Features

**Editor**
- Several files in tabs, with split views: drag a tab to any edge of the editor
- Syntax highlighting, context-aware code completion, autoformatting and optional Vim keybindings
- Open a whole folder of `.asm` files at once
- Open and save local files, including DOS (code page 437) text
- Built-in examples, plus light, dark and system themes

**Running and debugging**
- Run without saving, at speeds from 1 instruction per second to full speed
- Pause, step forward and step back
- CPU window with registers and flags; click any value to see it in other bases and as a character
- Console with keyboard input and the full DOS character set
- Memory viewer and an instruction trace with your choice of columns

**Tools**
- ASCII chart (code page 437)
- Calculator that mixes decimal, hex, octal, binary and characters

**App**
- Remembers where you put each window
- Auto-update, which you can turn off in Settings (from version 2.2.0)

## asm8086 compared with emu8086

| Feature                                      | asm8086 | emu8086 |
|----------------------------------------------|:-------:|:-------:|
| Free and open source                         |   ✅    |   ❌    |
| Actively developed, with auto-update         |   ✅    |   ❌    |
| Tabs and split views                         |   ✅    |   ❌    |
| Code completion and autoformatting           |   ✅    |   ❌    |
| Vim keybindings                              |   ✅    |   ❌    |
| Dark theme                                   |   ✅    |   ❌    |
| Instruction trace table                      |   ✅    |   ❌    |
| Run without saving                           |   ✅    |   ❌    |
| Syntax highlighting                          |   ✅    |   ✅    |
| Step forward and back                        |   ✅    |   ✅    |
| Registers, flags and memory viewers          |   ✅    |   ✅    |
| ASCII chart and calculator                   |   ✅    |   ✅    |
| Built-in examples                            |   ✅    |   ✅    |
| Macros                                       |   ❌    |   ✅    |
| Builds `.com` / `.exe` files                 |   ❌    |   ✅    |
| Virtual devices and `IN` / `OUT` ports       |   ❌    |   ✅    |
| Disassembly, stack and ALU views             |   ❌    |   ✅    |

## What the emulator supports

- **Source:** `.MODEL`, `.STACK`, `.DATA`, `.CODE`, `PROC`, `DB`, `DW`, `DD`, `DUP`, `EQU` and `ORG` (in `.DATA` only)
- **DOS `INT 21h`:** `AH` = 01, 02, 06, 08, 09, 0A, 0B, 0C, 25, 2A, 2C, 30, 35, 4C
- **BIOS video `INT 10h`:** `AH` = 00, 02, 03, 06, 07, 0A, 0E (scrolling only clears the screen)
- **BIOS keyboard `INT 16h`:** `AH` = 00, 01
- `INT 20h` ends the program and `INT 3` reports a breakpoint

## Keyboard shortcuts

| Action                 | Shortcut             |
|------------------------|----------------------|
| Run                    | `Ctrl + Enter`       |
| Step one instruction   | `F10`                |
| Format source          | `Ctrl + Alt + L`     |
| Find                   | `Ctrl + F`           |
| Accept a suggestion    | `Tab`                |
| Toggle Vim mode        | `Ctrl + Alt + V`     |
| Open folder            | `Ctrl + Shift + O`   |
| New / open             | `Ctrl + N` / `O`     |
| Save / save as         | `Ctrl + S` / `Ctrl + Shift + S` |
| Close tab / next tab   | `Ctrl + W` / `Ctrl + Tab` |
| Split right            | `Ctrl + \`           |

## Development

The interface is React and TypeScript in `src/`; the assembler and CPU are Rust in `src-tauri/src/emulator/`, joined by [Tauri](https://tauri.app). You need Node.js, Rust 1.90 or newer and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
npm install
npx tauri dev        # run the app
npm test             # emulator tests
```

## Releasing

Updates must be signed. Set up a key once:

1. Run `npx tauri signer generate -w "$HOME/.tauri/asm8086.key"` and choose a password.
2. Paste the contents of `asm8086.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

Keep the private key and password backed up and out of the repository. Without them, installed copies can't be updated.

For each release:

1. Raise `version` in `package.json`.
2. Run `npm run tauri:build` and enter the key password. It builds the signed installers, the portable exe and `latest.json`, then clears the Rust build caches.
3. Create a GitHub release tagged `v<version>` and attach the files it lists from `src-tauri/target/release/bundle/`.

The portable exe can't update itself; it links to the release page.

## License

[MIT](LICENSE)
