# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Advanced Canvas is an Obsidian plugin that enhances the built-in canvas with features like presentations, flowcharts, node/edge styling, portals, collapsible groups, metadata cache integration, and more. All features are individually toggleable via settings.

## Build Commands

- `npm run dev` - Start esbuild in watch mode (outputs to `dist/`)
- `npm run build` - Production build (outputs to `dist/`)
- `npm run lint` - Run ESLint on `.ts` and `.tsx` files

Build outputs `main.js`, `styles.css`, and `manifest.json` into `dist/`. The entry points are `src/main.ts` and `src/styles.scss`. There is no test suite.

## Architecture

### Plugin Entry Point
[main.ts](src/main.ts) - `AdvancedCanvasPlugin` extends Obsidian's `Plugin`. On load, it instantiates all **Patchers** and **Canvas Extensions** from two static arrays (`PATCHERS` and `CANVAS_EXTENSIONS`). Some patchers are conditionally included based on Obsidian API version (`requireApiVersion`).

### Two Extension Mechanisms

**Patchers** ([src/patchers/](src/patchers/)) - Modify Obsidian's internal behavior by monkey-patching prototypes using the `monkey-around` library. The base class [patcher.ts](src/patchers/patcher.ts) provides typed patching utilities (`patch`, `patchPrototype`, `patchThisAndPrototype`, `patchOnce`, `tryPatchWorkspacePrototype`). Patchers hook into Obsidian internals that aren't exposed through the canvas API: metadata cache, backlinks, outgoing links, search, embeds, file manager, properties, and the canvas view itself (`CanvasPatcher` is the core patcher that monkey-patches the canvas view prototype).

**Canvas Extensions** ([src/canvas-extensions/](src/canvas-extensions/)) - Feature modules that extend canvas functionality. Each extends `CanvasExtension` ([canvas-extension.ts](src/canvas-extensions/canvas-extension.ts)), which requires implementing `isEnabled()` (returns `true` or a settings key) and `init()`. Extensions register commands, event listeners, and DOM modifications. They do NOT monkey-patch prototypes; instead they listen to canvas lifecycle events dispatched by `CanvasPatcher`.

### Key Subdirectories

- [src/@types/](src/@types/) - TypeScript declarations for Obsidian internals (Canvas, metadata cache, etc.) that aren't in the public API
- [src/canvas-extensions/advanced-styles/](src/canvas-extensions/advanced-styles/) - Node and edge styling system with CSS-based custom styles and pathfinding algorithms
- [src/canvas-extensions/dataset-exposers/](src/canvas-extensions/dataset-exposers/) - Expose canvas state as HTML `data-*` attributes for CSS targeting
- [src/managers/](src/managers/) - `WindowsManager` (tracks pop-out windows), `CssStylesConfigManager` (manages custom CSS style configs)
- [src/utils/](src/utils/) - Helpers for SVG paths, bounding boxes, icons, migration, modals, etc.
- [src/styles/](src/styles/) - SCSS partials imported by `src/styles.scss`

### Settings System
[settings.ts](src/settings.ts) defines `AdvancedCanvasPluginSettingsValues` with all feature flags and configuration. Each canvas extension's `isEnabled()` references a key from this interface, allowing features to be individually toggled. The settings UI is auto-generated from the `SETTINGS` object — each top-level key becomes a collapsible section with a feature toggle, and `children` define sub-settings.

**Important**: `CanvasExtension.isEnabled()` is checked **once** in the base class constructor — it does not re-evaluate at runtime. Feature toggles therefore require Obsidian reload. If a feature needs runtime toggling (e.g., reacting to a non-toggle setting like `inputDevice`), the extension must listen to `advanced-canvas:settings-changed` and manage setup/cleanup itself. See [docs/adding-features.md](docs/adding-features.md#runtime-settings-hot-switch) for the pattern.

### Multi-Window Support
`workspace.getLeavesOfType('canvas')` and `plugin.getCanvases()` return canvases from **all windows** including pop-outs. Extensions that attach DOM listeners or store per-canvas state must handle multiple canvases — use `Map<Canvas, () => void>` for cleanup functions, and clean up on both `canvas-changed` (re-setup) and `canvas-view-unloaded:before`.

### Canvas Events Pattern
`CanvasPatcher` monkey-patches the canvas view prototype and dispatches custom events that canvas extensions listen to. This is the primary communication mechanism between the patcher layer and the extension layer. Custom workspace events are typed in [CustomWorkspaceEvents.d.ts](src/@types/CustomWorkspaceEvents.d.ts).

### Adding a New Feature (Checklist)
1. Add setting key to `AdvancedCanvasPluginSettingsValues` interface in [settings.ts](src/settings.ts)
2. Add default value to `DEFAULT_SETTINGS_VALUES` in [settings.ts](src/settings.ts)
3. Add UI definition to `SETTINGS` object in [settings.ts](src/settings.ts)
4. Create canvas extension file in [src/canvas-extensions/](src/canvas-extensions/)
5. Import and add to `CANVAS_EXTENSIONS` array in [main.ts](src/main.ts)
6. If SCSS needed: create file in [src/styles/](src/styles/) and `@use` it in [src/styles.scss](src/styles.scss)

## Terminology (from README)

- **Node**: A canvas element (text, file, group, or link node). Use "node" not "card" or "element".
- **Edge**: A connection between nodes. Use "edge" not "arrow" (to avoid confusion with edge arrows).
- **Popup Menu**: Horizontal menu shown when elements are selected.
- **Control Menu**: Vertical menu in top-right corner of canvas.
- **Card Menu**: Bottom horizontal menu for creating new nodes.

## Gotchas

- **macOS/Electron contextmenu timing**: `contextmenu` fires on `mousedown` (right after `pointerdown`) for RMB, not on `mouseup`. Any RMB interaction that needs to distinguish click vs drag must account for this — see [docs/adding-features.md](docs/adding-features.md#contextmenu-suppress--re-trigger-pattern).
- **Pointer capture re-targeting**: while capture is active, `e.target` on all pointer events becomes the capture element, not the element visually under the cursor. Use `document.elementFromPoint(e.clientX, e.clientY)` to find the real target.
- **`e.button` vs `e.buttons`**: `button` is the button that triggered THIS event (0=LMB, 1=MMB, 2=RMB). `buttons` is a bitmask of ALL currently held buttons (1=LMB, 2=RMB, 4=MMB). However, `e.buttons` is **unreliable for RMB** in Electron — it may read 0 even while RMB is physically held, especially after `contextmenu` events. Do not use `e.buttons` to detect RMB state. See [docs/canvas-internals.md](docs/canvas-internals.md#pointer-event-pitfalls-in-electron).

## Additional Documentation

- [docs/canvas-internals.md](docs/canvas-internals.md) — Obsidian Canvas internal API: object structure, viewport, DOM elements, coordinate system
- [docs/adding-features.md](docs/adding-features.md) — Detailed guide for adding new features: extension patterns, event handling, DOM interception
