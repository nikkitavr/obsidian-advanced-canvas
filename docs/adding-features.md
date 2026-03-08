# Adding Features to Advanced Canvas

Detailed guide for adding new features, based on patterns established in the codebase.

## Choosing: Patcher vs Canvas Extension

| Criterion | Patcher | Canvas Extension |
|-----------|---------|------------------|
| Monkey-patches prototypes | Yes | No |
| Listens to custom events | No (dispatches them) | Yes |
| Modifies Obsidian internals | Yes | No |
| Has `isEnabled()` toggle | No | Yes |
| Use when | You need to intercept internal Obsidian methods not exposed as events | You want to add behavior on top of the existing canvas |

**Rule of thumb**: If you can do it by listening to `advanced-canvas:*` events or by attaching DOM listeners — use a Canvas Extension. Use a Patcher only when you must intercept a method call on Canvas/CanvasView/CanvasNode prototype.

## Canvas Extension Patterns

### Minimal extension
```typescript
import { Canvas } from "src/@types/Canvas"
import CanvasExtension from "./canvas-extension"

export default class MyExtension extends CanvasExtension {
  isEnabled() { return 'myFeatureEnabled' as const }

  init() {
    this.plugin.registerEvent(this.plugin.app.workspace.on(
      'advanced-canvas:canvas-changed',
      (canvas: Canvas) => this.onCanvasChanged(canvas)
    ))
  }

  private onCanvasChanged(canvas: Canvas) {
    // canvas is ready to use
  }
}
```

### Key lifecycle events
- `advanced-canvas:canvas-changed` — a canvas view loaded/reloaded. Use to set up per-canvas state.
- `advanced-canvas:canvas-view-unloaded:before` — canvas view is about to unload. Use to clean up.
- `advanced-canvas:viewport-changed:before/after` — viewport changed (pan/zoom). Can modify `canvas.tx`/`canvas.ty`/`canvas.tZoom` in `:before` to alter the result.
- `advanced-canvas:selection-changed` — selection changed.
- `advanced-canvas:popup-menu-created` — popup menu rendered. Add custom buttons here.
- `advanced-canvas:node-created`, `advanced-canvas:edge-created` — node/edge created.
- `advanced-canvas:double-click` — double-click on canvas. Has `preventDefault` parameter.

Full list: see `src/@types/CustomWorkspaceEvents.d.ts`.

### Reference extensions by pattern

| Pattern | Example | Key technique |
|---------|---------|---------------|
| Simple UI toggle | `focus-mode-canvas-extension.ts` | Add control menu button, set dataset attribute |
| Viewport interception | `better-readonly-canvas-extension.ts` | Listen to `viewport-changed:before`, modify `canvas.tx`/`canvas.ty`/`canvas.tZoom` |
| Node/edge data modification | `better-default-settings-canvas-extension.ts` | Listen to `node-created`/`edge-created`, call `setData()` |
| DOM event interception | `inverse-controls-canvas-extension.ts` | Attach listeners on `canvas.wrapperEl` with `{ capture: true }` |
| Control menu buttons | `better-readonly-canvas-extension.ts` | Use `CanvasHelper.addControlMenuButton()` / `createControlMenuButton()` |
| Commands | `commands-canvas-extension.ts` | Use `this.plugin.addCommand()` in `init()` |

## Settings System

### Three places to update in `settings.ts`

1. **Interface** `AdvancedCanvasPluginSettingsValues` — add typed key
2. **Defaults** `DEFAULT_SETTINGS_VALUES` — add default value
3. **UI** `SETTINGS` object — add section definition

### SETTINGS structure
```typescript
SETTINGS = {
  myFeatureEnabled: {                    // key matches the settings interface key
    label: 'My Feature',                 // section heading text
    description: 'Description here.',    // shown below heading
    infoSection: 'readme-anchor',        // optional: links to README section
    disableToggle: true,                 // optional: if true, no toggle (always shown)
    children: {                          // sub-settings within this section
      mySubSetting: {
        label: 'Sub setting',
        description: 'Description',
        type: 'boolean' | 'text' | 'number' | 'dropdown' | 'dimension' | 'button' | 'styles'
        // type-specific fields (e.g., options for dropdown, parse for number/text)
      }
    }
  }
}
```

### Settings access
```typescript
this.plugin.settings.getSetting('myFeatureEnabled')  // typed getter
await this.plugin.settings.setSetting({ myFeatureEnabled: true })  // typed setter, triggers save + event
```

Settings changes broadcast `advanced-canvas:settings-changed` workspace event.

## DOM Event Interception Pattern

When you need to modify native canvas behavior (mouse, wheel, keyboard) that isn't exposed through `CanvasPatcher` events:

### Setup
```typescript
private onCanvasChanged(canvas: Canvas) {
  this.cleanup()
  const wrapperEl = canvas.wrapperEl

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    e.stopPropagation()
    // custom behavior
  }

  wrapperEl.addEventListener('wheel', onWheel, { capture: true })

  this.cleanupFn = () => {
    wrapperEl.removeEventListener('wheel', onWheel, { capture: true })
  }
}
```

### Key principles
- Use `{ capture: true }` to intercept events **before** Obsidian's own handlers
- Call `e.preventDefault()` + `e.stopPropagation()` to block default behavior
- Store cleanup functions in a `Map<Canvas, () => void>` for multi-canvas support (pop-out windows)
- Clean up on both `canvas-changed` (re-setup) and `canvas-view-unloaded:before`

### Click vs drag detection
For distinguishing click from drag on the same button (e.g., RMB: context menu on click, panning on drag):
- On `pointerdown`: record start position, set "button down" flag
- On `pointermove`: if displacement > threshold (e.g., 5px), set "dragging" flag
- On `pointerup`: save "was dragging" flag for the `contextmenu` handler
- On `contextmenu`: if was dragging → `preventDefault()`, otherwise let through
- Use `setPointerCapture()` / `releasePointerCapture()` for reliable drag tracking

## Adding Control Menu Buttons

```typescript
import CanvasHelper from "src/utils/canvas-helper"

// In canvas-changed handler:
const container = canvas.quickSettingsButton?.parentElement
if (!container) return

CanvasHelper.addControlMenuButton(container,
  CanvasHelper.createControlMenuButton({
    id: 'my-button',
    label: 'My Button',
    icon: 'icon-name',  // Lucide icon name
    callback: () => { /* action */ }
  })
)
```

## Adding Styles

1. Create `src/styles/_my-feature.scss`
2. Add `@use "styles/my-feature";` to `src/styles.scss`
3. Target canvas elements with `.canvas-wrapper` as the root selector
4. For transient states: use classes on `canvas.wrapperEl` (e.g., `.is-rmb-panning`)
5. For persistent states: use dataset attributes (e.g., `canvas.wrapperEl.dataset.myState = 'true'`)
