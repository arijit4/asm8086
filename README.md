# asm8086

[![Downloads](https://img.shields.io/github/downloads/arijit4/asm8086/total?logo=github&style=for-the-badge&color=blue)](https://github.com/arijit4/asm8086/releases)
[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

A modern, open-source alternative to **emu8086**: write, run and debug Intel 8086 assembly in one desktop app.

![asm8086 with two files open side by side](img.png)

**[Download the latest release](https://github.com/arijit4/asm8086/releases/latest)** for Windows, as an installer or a portable exe, or for [macOS](#installing-on-macos).

> [!IMPORTANT]
> **Windows may flag the app because it is not code-signed. It is completely safe.**
> If you see "Windows protected your PC", click **More info**, then **Run anyway**. The full source code is here if you want to check it or build it yourself.

> [!NOTE]
> asm8086 is still young. If something is missing or wrong, please [open an issue](https://github.com/arijit4/asm8086/issues/new).

## Installing on macOS

> [!IMPORTANT]
> **macOS may block the app because it is not notarized by Apple.** Notarization needs a paid Apple Developer account. The full source code is here if you want to check it first.

1. From the [latest release](https://github.com/arijit4/asm8086/releases/latest), download the `.dmg` file. It works on both Apple silicon and Intel Macs. If a release has no `.dmg`, it has no macOS build.
2. Open the `.dmg` and drag **asm8086** into **Applications**.
3. Open asm8086 from **Applications**. When macOS says it can't verify the app, close the message (don't move the app to the Trash).
4. Open **System Settings → Privacy & Security**, scroll to **Security** and click **Open Anyway** next to asm8086.
5. Confirm with **Open Anyway** and enter your password. You only need to do this once.

On macOS 14 (Sonoma) or older, you can instead right-click the app, choose **Open**, then **Open** again.

If macOS says the app is **damaged**, or there is no **Open Anyway** button, run this in Terminal and open the app again:

```sh
xattr -dr com.apple.quarantine /Applications/asm8086.app
```

The shortcuts in this file use `Ctrl`. On a Mac, many of them also work with `Cmd`.

## Features

**Editor**
- Several files in tabs
- Open files as in VS Code: preview tabs, Go to file (`Ctrl + P`), recent files, and reopening closed tabs
- Split views: drag a tab to any edge of the editor, or split right or down
- Syntax highlighting
- Code completion that offers only what fits the instruction and operand
- Completion of your own labels, procedures, variables, constants and macros
- A short description beside each suggestion
- Autoformatting
- Errors listed under the editor; click one to go to its line
- Adjustable text size, and code completion can be turned off
- Find and replace
- Regular expressions, with groups as `$1` or `\1` in the replacement
- Optional Vim keybindings
- File tree for an opened folder, showing its `.asm` and `.inc` files
- Nested folders that open and close, with one button to collapse them all
- Drop files onto the window to open them in their own tabs
- Open and save local files
- DOS (code page 437) text files
- Native right-click menus
- Over 30 built-in examples, grouped by topic
- Light, dark and system themes

**Running and debugging**
- Run without saving
- Speeds from 1 instruction per second to full speed
- Pause
- Step forward
- Step back
- CPU window with registers and flags
- Console, memory, trace, stack and ALU windows, opened from the CPU window
- Click any register to see it in other bases and as a character
- Console with keyboard input, copying of the output and optional emulator notes
- Full DOS character set
- Macros with parameters and `LOCAL` labels
- Memory viewer: go to a variable name or address, mark variables, click a byte to have it explained, and jump to the last change
- Instruction trace with your choice of columns, in any order
- Stack view with `SP` and `BP` marked
- ALU view that walks through the last operation on an 8086 block diagram

**Tools**
- ASCII chart (code page 437)
- ASCII search by character, decimal, hex or control name
- Calculator that mixes decimal, hex, octal, binary and characters
- Keyboard shortcuts window you can keep beside the editor

**App**
- Remembers where you put each window
- Auto-update (from version 2.2.0)
- Setting to turn auto-update off
- Guided tour of the main features, offered the first time you open the app

## asm8086 compared with emu8086

| Feature                                      | asm8086 | emu8086 |
|----------------------------------------------|:-------:|:-------:|
| Free                                         |   ✅    |   ❌    |
| Open source                                  |   ✅    |   ❌    |
| Actively developed                           |   ✅    |   ❌    |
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

## What the emulator supports

- **Source:** `.MODEL`, `.STACK`, `.DATA`, `.CODE`, `PROC`, `DB`, `DW`, `DD`, `DUP`, `EQU`, `$` (the current data offset, and `JMP $`), `ORG` and `MACRO` / `ENDM` with `LOCAL`; `.com`-style programs that start with `ORG 100h` need no segments
- **DOS `INT 21h`:** `AH` = 01, 02, 06, 08, 09, 0A, 0B, 0C, 25, 2A, 2C, 30, 35, 4C
- **BIOS video `INT 10h`:** `AH` = 00, 02, 03, 06, 07, 0A, 0E (scrolling only clears the screen)
- **BIOS keyboard `INT 16h`:** `AH` = 00, 01
- `INT 20h` ends the program and `INT 3` reports a breakpoint

## Keyboard shortcuts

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

### macOS builds

No Mac is needed: [.github/workflows/macos.yml](.github/workflows/macos.yml) builds on GitHub's macOS machines.

- **For releases:** publishing a release starts the build and attaches the `.dmg` to it. Create the release as a draft, attach the Windows files and `latest.json`, then publish.
- **To try a build:** open **Actions → macOS → Run workflow** on GitHub. The finished run has an `asm8086-macos` download with the `.dmg` and a screenshot of the running app.
- **For in-app updates on macOS:** under **Settings → Secrets and variables → Actions**, add `TAURI_SIGNING_PRIVATE_KEY` (the contents of `asm8086.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## License

[MIT](LICENSE)
