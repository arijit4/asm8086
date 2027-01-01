# asm8086

[![Downloads](https://img.shields.io/github/downloads/arijit4/asm8086/total?logo=github&style=for-the-badge&color=blue)](https://github.com/arijit4/asm8086/releases)
[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

An open-source alternative to **emu8086**: write, run and debug 8086 assembly.

![asm8086 with two files open side by side](img.png)

**[Download](https://github.com/arijit4/asm8086/releases/latest)** for Windows (installer or portable exe) or [macOS](#installing-on-macos). Found a problem? [Open an issue](https://github.com/arijit4/asm8086/issues/new).

> [!IMPORTANT]
> **Windows may flag the app because it is not code-signed. It is completely safe.** Click **More info**, then **Run anyway**.

## Installing on macOS

The app is not notarized by Apple, so macOS may block it.

1. Download the `.dmg` from the [latest release](https://github.com/arijit4/asm8086/releases/latest) (Apple silicon and Intel) and drag **asm8086** into **Applications**.
2. Open it. When macOS says it can't verify the app, close the message.
3. In **System Settings → Privacy & Security**, click **Open Anyway**.

If macOS says the app is **damaged**, run:

```sh
xattr -dr com.apple.quarantine /Applications/asm8086.app
```

## Features

### Editor

- Tabs and split views
- Preview tabs, Go to file, recent files and reopening closed tabs
- Folder tree
- Drag and drop files
- DOS (code page 437) text files
- Syntax highlighting
- Autoformatting
- Context-aware code completion
- Clickable error list
- Find and replace with regular expressions
- Vim keybindings
- Light, dark and system themes

### Running and debugging

- Run without saving
- Adjustable speed, pause, step forward and step back
- CPU window with registers and flags
- Console that opens when a program needs it
- Memory viewer
- Instruction trace
- Stack view
- ALU view on an 8086 block diagram

### Extras

- Built-in examples
- ASCII chart
- Calculator
- Guided tour
- Remembered window positions
- Auto-update, which can be turned off (not in the portable build: download new versions from the [releases page](https://github.com/arijit4/asm8086/releases/latest))

## Writing programs

### Layouts

- `.MODEL`, `.STACK`, `.DATA`, `.CODE`
- `SEGMENT`, `ENDS`, `ASSUME` and `END start`
- `.com` programs with `ORG 100h`

With `SEGMENT`, don't mix variables into the code segment if there are data segments. Several code segments are treated as one.

### Syntax

`PROC`, `DB`, `DW`, `DD`, `DUP`, `EQU`, `ORG`, `$`, and `MACRO` / `ENDM` with `LOCAL`.

### Include files

- `INCLUDE 'asm8086.inc'` or `'emu8086.inc'` (built in):
  - `PRINT`, `PRINTN`, `PUTC`, `GOTOXY`, `CURSOROFF`, `CURSORON`
  - With their `DEFINE_` lines: `SCAN_NUM`, `PRINT_NUM`, `PRINT_NUM_UNS`, `PRINT_STRING`, `GET_STRING`, `CLEAR_SCREEN`, `PTHIS`
- `INCLUDE 'name.inc'` reads your own `.inc` or `.asm` file from the program's folder. Save the program first.

### DOS and BIOS services

| Interrupt                 | Supported                                          |
|---------------------------|----------------------------------------------------|
| DOS `INT 21h`, `AH`       | 01, 02, 06, 08, 09, 0A, 0B, 0C, 25, 2A, 2C, 30, 35, 4C |
| BIOS video `INT 10h`, `AH` | 00, 02, 03, 06, 07, 0A, 0E (scrolling only clears the screen) |
| BIOS keyboard `INT 16h`, `AH` | 00, 01                                         |
| `INT 20h`                 | Ends the program                                   |
| `INT 3`                   | Reports a breakpoint                               |

## Keyboard shortcuts

On a Mac, many also work with `Cmd`.

| Action                 | Shortcut           |
|------------------------|--------------------|
| Run                    | `Ctrl + Enter`     |
| Assemble without running | `Ctrl + Shift + Enter` |
| Step one instruction   | `Ctrl + L`         |
| Step back              | `Ctrl + H`         |
| Pause or resume        | `Ctrl + Space`     |
| Reset and run          | `Ctrl + 0`         |
| Run faster             | `Ctrl + Plus`      |
| Run slower             | `Ctrl + Minus`     |
| End the session        | `Shift + F5`       |
| Format source          | `Ctrl + Alt + L`   |
| Find                   | `Ctrl + F`         |
| Accept a suggestion    | `Tab`              |
| Show suggestions       | `Ctrl + Space`     |
| Toggle Vim mode        | `Ctrl + Alt + V`   |
| Open folder            | `Ctrl + Shift + O` |
| Show or hide file tree | `Ctrl + B`         |
| New file               | `Ctrl + N`         |
| Open file              | `Ctrl + O`         |
| Go to file             | `Ctrl + P`         |
| Reopen closed file     | `Ctrl + Shift + T` |
| Save                   | `Ctrl + S`         |
| Save as                | `Ctrl + Shift + S` |
| Close tab              | `Ctrl + W`         |
| Next tab               | `Ctrl + Tab`       |
| Split right            | `Ctrl + \`         |

## Compared with emu8086

| Feature                                      | asm8086 | emu8086 |
|----------------------------------------------|:-------:|:-------:|
| Free                                         |   ✅    |   ❌    |
| Open source                                  |   ✅    |   ❌    |
| Auto-update                                  |   ✅    |   ❌    |
| Tabs                                         |   ✅    |   ❌    |
| Split views                                  |   ✅    |   ❌    |
| Code completion                              |   ✅    |   ❌    |
| Autoformatting                               |   ✅    |   ❌    |
| Vim keybindings                              |   ✅    |   ❌    |
| Dark theme                                   |   ✅    |   ❌    |
| Instruction trace table                      |   ✅    |   ❌    |
| Run without saving                           |   ✅    |   ❌    |
| Syntax highlighting                          |   ✅    |   ✅    |
| Step forward                                 |   ✅    |   ✅    |
| Step back                                    |   ✅    |   ✅    |
| Register and flag viewer                     |   ✅    |   ✅    |
| Memory viewer                                |   ✅    |   ✅    |
| ASCII chart                                  |   ✅    |   ✅    |
| Calculator                                   |   ✅    |   ✅    |
| Built-in examples                            |   ✅    |   ✅    |
| Macros                                       |   ✅    |   ✅    |
| Builds `.com` files                          |   ❌    |   ✅    |
| Builds `.exe` files                          |   ❌    |   ✅    |
| Virtual devices                              |   ❌    |   ✅    |
| `IN` / `OUT` ports                           |   ❌    |   ✅    |
| Disassembly view                             |   ❌    |   ✅    |
| Stack view                                   |   ✅    |   ✅    |
| ALU view                                     |   ✅    |   ✅    |

## Building from source

Needs Node.js, Rust 1.90+ and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
npm install
npx tauri dev        # run the app
npm test             # emulator tests
```

## Releasing

Set up a signing key once, and keep it and its password backed up and out of the repository:

1. `npx tauri signer generate -w "$HOME/.tauri/asm8086.key"`
2. Paste `asm8086.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

For each release:

1. Raise `version` in `package.json`.
2. Run `npm run tauri:build`.
3. Draft a GitHub release tagged `v<version>` with the files it lists, including `latest.json`, then publish.

Publishing builds the macOS `.dmg` ([workflow](.github/workflows/macos.yml)) and attaches it. For macOS in-app updates, add the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` Actions secrets.

## License

[MIT](LICENSE)
