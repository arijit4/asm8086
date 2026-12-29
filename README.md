## asm8086

![Download Counter](https://img.shields.io/github/downloads/arijit4/asm8086/total?logo=github&style=for-the-badge&color=blue)
![Build Passes](https://img.shields.io/badge/build-passing-brightgreen?logo=github&style=for-the-badge)
[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

-------

This project is being developed as an alternative to the __*emu8086*__
which have been discontinued long long time ago. The goal of this project
is to provide a modern and user-friendly environment for developing and testing
assembly language programs for the Intel 8086 microprocessor.
![img.png](img.png)
> [!WARNING]
> This project is still in early stages of development.
> Some features may not work as expected and some features may be missing.
> Please report any issues you encounter or feature request you have
> [here](https://github.com/arijit4/asm8086/issues/new).

Features supported out-of-the-box:

| Feature                                        | asm8086 | emu8086 |
|------------------------------------------------|---------|---------|
| Integrated memory and CPU visualization        | ✅      | ✅      |
| Complex assembly code simulation               | ✅      | ✅      |
| Variable emulation speed                       | ✅      | ⚠️      |
| Working with local files                       | ✅      | ✅      |
| Run without saving to disk                     | ✅      | ❌      |
| `STEP FORWORD`, `STEP BACK`, `PAUSE`, `RESUME` | ✅      | ✅      |
| Syntax highlighting                            | ✅      | ⚠️      |
| VIM keybindings                                | ✅      | ❌      |
| Dark theme                                     | ✅      | ❌      |
| Built-in examples to learn from                | ✅      | ✅      |
| Code autoformatting `Ctrl + Alt + L`           | ✅      | ❌      |
| Meaningful error messages                      | ✅      | ❌      |
| Code auto-completion                           | ✅      | ❌      |
| Trace registers and flags                      | ✅      | ❌      |

## Emulator backend

The emulator core is implemented in Rust under `src-tauri/src/emulator/`: assembly and operand parsing, CPU execution, and machine state are separate modules. The React UI communicates with the core through Tauri commands; `src/editor/asm8086.ts` contains only editor highlighting and completion metadata.

## Building

Run `npm run tauri:build` to build the app and then remove Rust build caches. The generated installers in `src-tauri/target/release/bundle/` are preserved.

## Releasing updates

Installed copies update themselves from the latest GitHub release. Updates must be signed, so set up a key once:

1. Run `npx tauri signer generate -w "$HOME/.tauri/asm8086.key"` and choose a password.
2. Paste the contents of `asm8086.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

Keep the private key and its password backed up and out of the repository. Without them, installed copies can't be updated.

For each release, raise `version` in `package.json`, then run this and type your key password:

```powershell
.\scripts\release.ps1
```

Create the GitHub release with the tag `v<version>` and attach the `-setup.exe`, the `.msi` and `latest.json` from `src-tauri/target/release/bundle/`. The portable exe does not update itself; it links to the release page.
