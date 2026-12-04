# CCR Launcher

A modern Minecraft: Java Edition launcher built with Electron, React and TypeScript. CCR keeps every
world in its own instance, installs Fabric, Quilt, Forge and NeoForge for you, and adds mods from
Modrinth or CurseForge with one click.

![CCR Launcher](logo/white.png)

## Features

- **Isolated instances** — each instance has its own mods, saves, configs and memory settings.
  Create, pin, duplicate or delete them from the Instances page.
- **Loader support** — vanilla, Fabric, Quilt, Forge and NeoForge. Loader files are resolved from the
  official meta APIs (Forge/NeoForge use their installer).
- **One-click mods** — browse Modrinth without an account, or connect a free CurseForge API key to
  search both libraries. Required dependencies are installed automatically.
- **Guided setup** — the New instance wizard walks through game, tuning, an optional OneClient mod pack
  (18 Polyfrost client mods for Fabric) and a review step before creating the instance.
- **Installed mod manager** — enable, disable, reinstall or remove mods, and import local `.jar`
  files into an instance.
- **Ambient media** — the launcher plays Music/background.mp3 with smooth fades, pauses it while a game
  runs, and detects other media on Linux MPRIS (ignoring TikTok). Button clicks and launches use their
  own short sounds.
- **Launch controls** — global JVM arguments and an optional wrapper command apply to every instance,
  with per-instance arguments added afterward.
- **Auto Java setup** — if no JDK is installed, CCR downloads Temurin 25/21/17/16/8 and selects the
  right runtime for each Minecraft version.
- **Launch pipeline** — Java detection, memory controls, live download progress, game console and
  play-time tracking.
- **Microsoft profile** — online accounts show their current Minecraft skin in the launcher; offline
  profiles keep the generated pixel avatar.
- **Polished dark UI** — glass panels, animated activity drawer, accent themes and version artwork.

## Requirements

- Node.js 20+ (Node 22 recommended)
- Java 21+ for Minecraft 1.21.x, and Java 25+ for Minecraft 26.x (the launcher detects installed
  runtimes and picks one that satisfies the game version)
- CCR keeps Temurin 25, 21, 17, 16 and 8 available automatically and selects the right runtime for each game version.
- Linux, Windows or macOS

## Quick start

Use the launcher scripts to install dependencies, build and start CCR in one step:

- **Linux / macOS:** `./run.sh`
- **Windows:** double-click `run.bat` (or run `run.bat` from a terminal)

Pass `dev` to start with hot reload instead: `./run.sh dev` or `run.bat dev`.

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
| `npm run auth:build` | Rebuild the MinecraftAuth Java helper |
| `npm run start` | Preview the production build |
| `npm run dist` | Build and package the current platform |
| `npm run dist:linux` | Package an AppImage and `.deb` |
| `npm run dist:win` | Package an NSIS installer |
| `npm run dist:mac` | Package a `.dmg` |

## Online mode (Microsoft sign-in)

The first time CCR opens, choose **online mode** (a Microsoft account that owns Minecraft Java Edition)
or **offline mode** (any username). You can sign in or out later in **Settings → Profile**.

Online login uses the MinecraftAuth Java library's recommended device-code flow and token lifecycle.
It uses the library's default Minecraft Java title-auth configuration; CCR does not ask users to create
an Azure app registration or borrow another launcher's OAuth client ID. The token chain is refreshed by
MinecraftAuth and encrypted with the operating system's secure storage. Java 8 or later is required for
the small authentication helper. The helper dependency is licensed under LGPL-3.0; see
`auth-helper/README.md` and `auth-helper/MinecraftAuth-LICENSE`.

## CurseForge API key

CurseForge requires an API key for third-party launchers. Create a free key at
[console.curseforge.com](https://console.curseforge.com/) and add it in **Settings → CurseForge**.
The key is stored locally in the launcher config. Modrinth works without a key.

## Profiles

CCR currently uses local offline profiles — enter any display name in Settings and the launcher
derives a stable offline UUID. No Microsoft sign-in is required.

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
```

## Notes

- Game assets, libraries and versions are shared under the configured Minecraft root; mods, saves and
  configs live under each instance directory.
- Forge and NeoForge installers are executed with the detected Java runtime and may take longer on
  first launch.
- CCR Launcher is not affiliated with Mojang, Microsoft, Modrinth or CurseForge.
# ccrLauncher
