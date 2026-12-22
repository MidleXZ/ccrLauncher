# ccrLauncher development

Read [DESIGN.md](DESIGN.md) for visual rules and [BUILD.md](BUILD.md) for setup and verification.
Keep README.md focused on players. Write documentation and interface copy in English.

The default desktop UI lives in rust-ui. Use Rust for interaction, layout, state and GPU drawing.
Keep native C++ image operations in rust-ui/native with a checked Rust wrapper.
Preserve the existing TypeScript bridge, account handling and launcher services.
Use shared controls and the rust-glass icon set. Keep destructive actions distinct and confirmed.

Build the release binary, exercise demo captures at desktop and minimum sizes and inspect changed screens.
Run the native artwork tests whenever the C++ boundary changes. Run npm run typecheck for TypeScript changes.
