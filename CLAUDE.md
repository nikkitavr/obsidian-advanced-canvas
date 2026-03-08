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
[settings.ts](src/settings.ts) defines `AdvancedCanvasPluginSettingsValues` with all feature flags and configuration. Each canvas extension's `isEnabled()` references a key from this interface, allowing features to be individually toggled. The settings UI is auto-generated from the `SETTINGS` object — each top-level key becomes a collapsible section with a feature toggle, and `children` define sub-settings. Feature toggles require Obsidian reload to take effect (checked once in `CanvasExtension` constructor).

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

## Additional Documentation

- [docs/canvas-internals.md](docs/canvas-internals.md) — Obsidian Canvas internal API: object structure, viewport, DOM elements, coordinate system
- [docs/adding-features.md](docs/adding-features.md) — Detailed guide for adding new features: extension patterns, event handling, DOM interception
