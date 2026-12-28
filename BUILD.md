# Building ccrLauncher

Install a C++17 compiler for the native artwork module. On Windows use Visual Studio Build Tools with Desktop development with C++ and the MSVC Rust toolchain. On macOS use Xcode Command Line Tools. On Linux install a C++ toolchain such as g++.

## Requirements

- Node.js 20+ (Node 22 recommended)
- Rust 1.90+ for the native rust-glass front-end
- A GPU with Vulkan, DirectX 12 or Metal
- Java 21+ for Minecraft 1.21.x, and Java 25+ for Minecraft 26.x (the launcher detects installed
  runtimes and picks one that satisfies the game version)
- CCR keeps Temurin 25, 21, 17, 16 and 8 available automatically and selects the right runtime for each game version.
- Linux, Windows or macOS

## Quick start

Use the launcher scripts to install dependencies, build and start CCR in one step:

- **Linux / macOS:** `./run.sh`
- **Windows:** double-click `run.bat` (or run `run.bat` from a terminal)

The launcher opens as the native rust-glass app (see below). Pass `dev` to
start the React renderer with hot reload instead: `./run.sh dev` or `run.bat dev`.

## Development

```bash
npm install
npm run dev
```

Useful scripts:

| Command | Description |
| --- | --- |
| `npm run dev` | Start Electron with Vite hot reload |
| `npm run typecheck` | Type-check the main and renderer processes |
| `npm run build` | Production build into `out/` |
| `npm run build:rust` | Release-build the native rust-glass front-end |
| `npm run auth:build` | Rebuild the MinecraftAuth Java helper |
| `npm run start` | Preview the production build (opens the native UI when built) |
| `npm run dist` | Build and package the current platform |
| `npm run dist:linux` | Package an AppImage and `.deb` |
| `npm run dist:win` | Package an NSIS installer |
| `npm run dist:mac` | Package a `.dmg` |

## Native Rust front-end (rust-glass)

The launcher *is* a native app drawn by
[rust-glass](https://github.com/MasterKPG/rust-glass) — dithered or glass
surfaces, spring motion, and the crate's own Slider / Toggle /
Segmented / ComboBox / modal widgets. The `rust-ui/vendor/rust-glass/` folder holds
the crate source; the app itself lives in `rust-ui/`. The vendored copy differs from
upstream: it adds flat dithered surfaces, dotted text and images, the animated
patterns in `src/gpu/pattern.wgsl`, and pipelines that are built on first use. Launch logic,
downloads and auth stay in the TypeScript backend, reached over a
token-authenticated local bridge (`src/main/bridge.ts`).

`run.bat` (and `./run.sh`) build both halves and open the native window.
Electron runs without a visible window, launches the Rust app, and quits
when its window closes. `npm start` does the same once the Rust binary
has been built; `npm run dev` still uses the React renderer for backend
development. Requirements: Rust 1.90+ and a GPU with Vulkan, DirectX 12
or Metal.

Force the old React window with `CCR_REACT_UI=1` if the Rust app cannot
start (for example on a machine without a suitable GPU).

Useful Rust-side commands:

| Command | Description |
| --- | --- |
| `npm run build:rust` | Release-build the native front-end |
| `cargo run --release --manifest-path rust-ui/Cargo.toml` | Run the Rust UI (backend must be running) |
| `ccr-launcher-rust --capture <dir>` | Render every page to PNG without a window |
| `ccr-launcher-rust --capture <dir> --demo` | Same, with built-in demo data (no backend needed) |
| `ccr-launcher-rust --bench` | Print the CPU and GPU time of each page and of a background step |

Online login uses the MinecraftAuth Java library's recommended device-code flow and token lifecycle.
It uses the library's default Minecraft Java title-auth configuration; CCR does not ask users to create
an Azure app registration or borrow another launcher's OAuth client ID. The token chain is refreshed by
MinecraftAuth and encrypted with the operating system's secure storage. Java 8 or later is required for
the small authentication helper. The helper dependency is licensed under LGPL-3.0; see
`auth-helper/README.md` and `auth-helper/MinecraftAuth-LICENSE`.

## Project layout

```
src/
  main/                Electron main process
    services/          Mojang, loaders, Modrinth, CurseForge, mods, launcher
    ipc.ts             Typed IPC handlers
    config.ts          JSON config store and paths
  preload/             Context-isolated window.api bridge
  renderer/src/
    pages/             Home, Instances, Mods, Settings
    components/        Modals, drawers, sidebar, cards, toasts
    styles/            Design system and page styles
    store.ts           Zustand state and IPC subscriptions
  shared/types.ts      Shared data model and API contract
rust-ui/                 Native rust-glass front-end (src/main.rs, src/backend.rs)
rust-ui/vendor/rust-glass/            Vendored rust-glass 0.4.0 crate and upstream license files
scripts/build-rust.mjs   Builds the native front-end (picks the MSVC toolchain on Windows)
run-rust.bat             Build backend + Rust UI and launch the native app
```


## Native verification

Run `cargo test --release --manifest-path rust-ui/Cargo.toml` to check the C++ resampler through its safe Rust wrapper.
On Windows use `cargo +stable-x86_64-pc-windows-msvc` in place of `cargo` if GNU is the default.
The build uses the cc crate to compile rust-ui/native/artwork.cpp. The output is linked into the Rust executable.

Use `--demo --capture <dir>` for the main screens, `--demo --compact --collapsed --capture <dir>` for a minimum-size window with the sidebar folded, and `--demo --capture-overlays <dir>` for dialogs (add `--compact` for the minimum size).
The native UI remembers the sidebar state in ccrLauncher/sidebar.txt under the user configuration directory. The look is kept beside it in appearance.json. A damaged or older file falls back to the defaults. Demo mode skips preference writes.

## Window and navigation checks

The Windows build compiles native/frame.cpp alongside artwork.cpp. It keeps native sizing and caption hit testing while src/frame.rs draws the window buttons. Other platforms keep system chrome.
Run `cargo test --release --manifest-path rust-ui/Cargo.toml -- --include-ignored` on a Windows desktop with a GPU to include the isolated window test and the check that every background differs, moves and matches a full redraw.
Run `cargo test --release --manifest-path rust-ui/Cargo.toml -p rust-glass` after changing the vendored crate.
Demo captures include every Settings tab, a sheet of all backgrounds and a few looks far from the default. A full-size expanded demo capture also checks the vertical sidebar drag gesture and keyboard shortcut.

## Performance

Set `RUST_GLASS_TRACE=<file>` to log the time of every frame of a window, starting with the first.
To add a background, append its name to `BACKGROUNDS` in src/theme.rs, add a function and a case to pattern.wgsl and raise `PATTERNS` in gpu/mod.rs. Each pattern gets its own pipeline, because compiling them as one shader adds seconds to the launch.
