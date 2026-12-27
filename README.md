# ccrLauncher

A modern Minecraft: Java Edition launcher with a native desktop interface. CCR keeps every
world in its own instance, installs Fabric, Quilt, Forge and NeoForge for you, and adds mods from
Modrinth or CurseForge with one click.

![ccrLauncher](logo/white.png)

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
- **A look of your own** — a dithered, dotted interface in blue and jade with 25 animated backgrounds.
  Change the colors, dots, motion, panels and artwork, or start from one of eight themes.

## Start playing

Open the launcher with `run.bat` on Windows or `./run.sh` on Linux and macOS. Choose a profile, select **New instance**, then pick a Minecraft version and loader. Use **Play now** on Home to launch your selected instance.

## Online mode (Microsoft sign-in)

The first time CCR opens, choose **online mode** (a Microsoft account that owns Minecraft Java Edition)
or **offline mode** (any username). You can sign in or out later in **Settings → Launcher → Profile**.

## CurseForge API key

CurseForge requires an API key for third-party launchers. Create a free key at
[console.curseforge.com](https://console.curseforge.com/) and add it in **Settings → Game & Java → CurseForge**.
The key is stored locally in the launcher config. Modrinth works without a key.

## Notes

- Game assets, libraries and versions are shared under the configured Minecraft root; mods, saves and
  configs live under each instance directory.
- Forge and NeoForge installers are executed with the detected Java runtime and may take longer on
  first launch.
- ccrLauncher is not affiliated with Mojang, Microsoft, Modrinth or CurseForge.

## Library shortcuts

Use the sidebar toggle beside the CCR mark or press **Ctrl+B** (**Cmd+B** on macOS) to fold or expand the sidebar. Right-click an instance on Home or Instances to play, manage it or open its folder.

Hold and drag through the sidebar, then release over a page to switch to it. On Windows, use the three buttons beside your profile to minimize, maximize or restore, and close. Drag the page heading to move the window or double-click it to toggle maximization.

In **Settings**, choose **Launcher** for your profile, startup preferences and folders. Choose **Appearance** for themes, animated backgrounds, dots and panels. Choose **Game & Java** for memory, Java runtimes, launch options and CurseForge.
