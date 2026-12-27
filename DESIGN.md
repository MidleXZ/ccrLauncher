# Design language

- Feel — Put the selected Minecraft instance and its launch controls first.
- Surface — Group related controls with a shared surface and spacing. Use readable captions outside thumbnails.
- Shape — Keep controls consistent across navigation, the library and dialogs.
- Colour — Prioritize artwork, the current selection and primary actions. Reserve destructive red for removal.
- Type — Use rust-glass system sans with 14 px body, 20 px sections and 28 px page titles.
- Texture — Draw depth with ordered dither and dots in place of blur, soft shadows and gradients.
- Motion — Use the toolkit's 220 ms damped transitions for hover and sidebar changes. Only the background moves on its own.
- Signature — Keep the CCR mark and the Minecraft scene cropped below the release lettering.
- Avoid repeated headings, duplicate profile controls and decorative labels.

Use 4, 8, 12, 16, 24 and 32 px spacing. Keep click targets at least 32 px tall.
Use the same instance actions in Home and Instances. Keep the active install destination visible during discovery.


## Native theme

Use a compact, partially filled icon treatment and one corner radius, 6 px by default.
Use ink #060F16, blue #4D9BFF for navigation and selection, and jade #1FD6A0 for launch and progress.
Take colors, radius and surfaces from the functions in src/main.rs that read the current look, never from constants. The user can change all of them in Settings > Appearance.
Use #FF646C for destructive actions in every theme.
Set white text at full, 72% and 56% strength on dark surfaces. Put a plate of ink behind text that would sit on the moving background. Keep artwork out of the text area where possible.
Pick a `Tone` for a button: Play for launching, Primary for the main action of a view, Accent for a secondary one, Quiet for the rest and Danger for removal.
Fade dither away from labels. Show artwork dithered and reveal the original on hover.

## Backgrounds and motion

There are 25 backgrounds, listed in src/theme.rs and drawn by gpu/pattern.wgsl in the vendored crate. Each returns a brightness and a place between the two theme colors, so every background works with every theme and dot style.
Keep the top of the window calm behind the page heading.
Hold the background still while a game runs, while the window is minimized or, unless the user asks otherwise, in the background. Reduce motion stops all of it.
A moving background must not run any UI code. Panels stay flat so a frame needs one pass; Glass is an option, not the default.

Keep the sidebar icons in place as its labels fade. Use a lifted glass lens during dragging and commit the nearest page on release. Use the same animation in both widths. Reserve the top-right controls for Windows window actions.
Keep the Settings category selector above the scroll area. Group launcher and game preferences separately and stack cards below 940 px of available content width.
