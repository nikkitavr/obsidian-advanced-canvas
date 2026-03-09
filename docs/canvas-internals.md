# Obsidian Canvas Internals

Knowledge about Obsidian's internal Canvas API, gathered from reverse-engineering the compiled code and the plugin's type declarations in `src/@types/Canvas.d.ts`.

## Canvas Object Hierarchy

```
CanvasView (extends ItemView)
  └── canvas: Canvas
        ├── wrapperEl: HTMLElement       — main DOM container
        ├── canvasEl: HTMLElement         — canvas drawing area (contains SVG edges, node elements)
        ├── menu: CanvasPopupMenu         — popup menu on selection
        ├── cardMenuEl: HTMLElement       — bottom card menu for creating nodes
        ├── canvasControlsEl: HTMLElement — top-right control menu
        ├── quickSettingsButton: HTMLElement
        ├── nodeInteractionLayer          — handles node interaction events
        ├── nodes: Map<string, CanvasNode>
        ├── edges: Map<string, CanvasEdge>
        └── history: CanvasHistory
```

## Viewport & Coordinate System

- `canvas.tx`, `canvas.ty` — center of viewport in **canvas coordinates**
- `canvas.tZoom` — zoom level as `log2(zoom)`, so actual zoom factor = `Math.pow(2, tZoom)`
- `canvas.x`, `canvas.y`, `canvas.zoom` — "target" values (what the viewport is animating toward)
- `canvas.canvasRect` — `DOMRect` of the canvas element in screen space

### Zoom range
- Default: `tZoom` clamped to `[-4, 0]` (i.e. zoom factor 0.0625 to 1.0)
- During screenshotting/presenting (`canvas.screenshotting === true`): unclamped

### Coordinate conversion
- `canvas.posFromEvt(event: MouseEvent): Position` — mouse event to canvas coordinates
- `canvas.posFromClient(clientPos: Position): Position` — client coordinates to canvas coordinates

### Viewport manipulation
- `canvas.setViewport(tx, ty, tZoom)` — set all three transform values atomically
- `canvas.markViewportChanged()` — notify the system that viewport has changed (triggers render + events)
- `canvas.zoomToBbox(bbox)` / `canvas.zoomToFit()` / `canvas.zoomToSelection()` — high-level zoom helpers

### Screen-to-canvas math
To convert screen pixel deltas to canvas coordinate deltas:
```
canvasDelta = screenDelta / Math.pow(2, canvas.tZoom)
```

To zoom toward cursor position (keeping point under cursor fixed):
```typescript
const zoom = Math.pow(2, canvas.tZoom)
const newZoom = Math.pow(2, newTZoom)
const offsetX = mouseScreenX - rect.width / 2
const offsetY = mouseScreenY - rect.height / 2
const newTx = canvas.tx + offsetX / zoom - offsetX / newZoom
const newTy = canvas.ty + offsetY / zoom - offsetY / newZoom
```

## Canvas State Properties

| Property | Type | Description |
|----------|------|-------------|
| `isDragging` | boolean | Whether user is dragging (LMB) |
| `readonly` | boolean | Readonly mode |
| `screenshotting` | boolean | True during export/presentation (disables zoom clamp) |
| `pointer` | Position | Current pointer position in canvas coords |
| `selection` | Set\<CanvasElement\> | Currently selected elements |
| `viewportChanged` | boolean | Whether viewport is in the process of changing |
| `zIndexCounter` | number | Auto-incrementing z-index for node layering |

## DOM Event Handling

Obsidian's Canvas handles mouse/wheel/pointer events internally via compiled event handlers on the canvas DOM elements. These handlers are **not exposed** through any public API and are **not patched** by `CanvasPatcher`.

### What CanvasPatcher patches (as of current version)
Only high-level Canvas methods are patched (see `src/patchers/canvas-patcher.ts`):
- `markViewportChanged`, `markMoved`, `onDoubleClick`, `setDragging`
- CRUD: `createTextNode`, `createFileNode`, `createGroupNode`, `createLinkNode`, `addNode`, `addEdge`, `removeNode`, `removeEdge`
- Data: `getData`, `importData`, `setReadonly`, `handleCopy`, `handlePaste`, `getSelectionData`
- Navigation: `zoomToBbox`, `undo`, `redo`
- And some on `CanvasView`: `setViewData`, `setEphemeralState`, `close`

### Intercepting native DOM events
To modify native canvas interaction behavior (mouse, wheel, pointer), attach event listeners directly to `canvas.wrapperEl` or `canvas.canvasEl` using `{ capture: true }` to run before Obsidian's own handlers. Use `e.preventDefault()` + `e.stopPropagation()` to block default handling.

### Mouse button constants
- `e.button === 0` — LMB (left)
- `e.button === 1` — MMB (middle/wheel click)
- `e.button === 2` — RMB (right)

### Wheel event notes
- Standard wheel: `deltaY` for vertical scroll, `deltaX` for horizontal
- Trackpad pinch-to-zoom on macOS: sent as `wheel` events with `e.ctrlKey = true`
- `e.deltaMode`: usually `DOM_DELTA_PIXEL` (0) in modern browsers

### Pointer capture
Use `element.setPointerCapture(e.pointerId)` to continue receiving `pointermove`/`pointerup` even when cursor leaves the element. Essential for drag operations.

**Re-targeting**: while capture is active, `e.target` on all pointer events becomes the capture element — not the element visually under the cursor. If you need the real target (e.g., to dispatch a synthetic event at the correct element), use `document.elementFromPoint(e.clientX, e.clientY)`.

**Capture loss**: pointer capture can be silently lost when:
- A context menu appears (native or Obsidian's HTML menu)
- The window loses focus (Cmd+Tab, click in another app)
- The element is removed from DOM

The `lostpointercapture` event fires when this happens, but in practice it's simpler to handle these cases directly via `contextmenu` and `blur` event handlers.

### Pointer event pitfalls in Electron

**`e.button` vs `e.buttons`**: these are different properties.
- `e.button` — the button that triggered THIS specific event (0=LMB, 1=MMB, 2=RMB). Only meaningful on `pointerdown`/`pointerup`/`click`/`contextmenu`. On `pointermove`, it's always 0.
- `e.buttons` — bitmask of ALL buttons currently held (1=LMB, 2=RMB, 4=MMB). Available on any pointer/mouse event.

**`e.buttons` is unreliable for RMB in Electron/macOS**: after a `contextmenu` event fires (which happens on `mousedown` for RMB on macOS — see below), subsequent `pointermove` events may report `e.buttons = 0` even while the right button is physically held. Do not use `e.buttons & 2` as a guard in `pointermove` handlers — it will break legitimate RMB drags.

**`contextmenu` event timing on macOS/Electron**: unlike the web standard (where `contextmenu` fires on `mouseup`), macOS Electron fires `contextmenu` on `mousedown` — immediately after `pointerdown`. This means:
- During RMB interaction, `contextmenu` fires **before** any `pointermove`, so you can't distinguish click from drag at that point
- If you allow the default `contextmenu` behavior, the resulting menu may interfere with pointer capture and subsequent events
- The robust solution is the "suppress + re-trigger" pattern: always suppress `contextmenu`, then manually dispatch it from `pointerup` if it was a click. See `inverse-controls-canvas-extension.ts` for the implementation.

## Canvas Node & Edge

### CanvasNode
- `node.nodeEl` — root DOM element
- `node.contentEl` — content area
- `node.x`, `node.y`, `node.width`, `node.height` — position/size in canvas coords
- `node.getData()` / `node.setData(data, addHistory?)` — get/set node data
- `node.getBBox()` — bounding box
- `node.isEditing` — whether node is in edit mode
- `node.file` — (file nodes only) linked TFile

### CanvasEdge
- `edge.from` / `edge.to` — `{ node, side, end }` connection endpoints
- `edge.path.display` / `edge.path.interaction` — SVG path elements
- `edge.labelElement` — edge label wrapper
- `edge.getCenter()` — center point of edge path
