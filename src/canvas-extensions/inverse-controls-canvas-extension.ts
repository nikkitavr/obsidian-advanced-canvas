import { Canvas, CanvasView } from "src/@types/Canvas"
import CanvasExtension from "./canvas-extension"

const WHEEL_ZOOM_SENSITIVITY = 0.001
const DRAG_THRESHOLD = 5

export default class InverseControlsCanvasExtension extends CanvasExtension {
  isEnabled() { return 'inverseControlsFeatureEnabled' as const }

  private canvasCleanups: Map<Canvas, () => void> = new Map()

  init() {
    this.plugin.registerEvent(this.plugin.app.workspace.on(
      'advanced-canvas:canvas-changed',
      (canvas: Canvas) => this.onCanvasChanged(canvas)
    ))

    this.plugin.registerEvent(this.plugin.app.workspace.on(
      'advanced-canvas:canvas-view-unloaded:before',
      (view: CanvasView) => this.cleanupCanvas(view.canvas)
    ))

    this.plugin.registerEvent(this.plugin.app.workspace.on(
      'advanced-canvas:settings-changed',
      () => this.onSettingsChanged()
    ))
  }

  private isActive(): boolean {
    return this.plugin.settings.getSetting('inputDevice') !== 'trackpad'
  }

  private onCanvasChanged(canvas: Canvas) {
    this.cleanupCanvas(canvas)
    if (!this.isActive()) return
    const cleanup = this.setupEventListeners(canvas)
    this.canvasCleanups.set(canvas, cleanup)
  }

  private onSettingsChanged() {
    if (this.isActive()) {
      for (const canvas of this.plugin.getCanvases()) {
        if (!this.canvasCleanups.has(canvas)) {
          const cleanup = this.setupEventListeners(canvas)
          this.canvasCleanups.set(canvas, cleanup)
        }
      }
    } else {
      for (const canvas of [...this.canvasCleanups.keys()]) {
        this.cleanupCanvas(canvas)
      }
    }
  }

  private cleanupCanvas(canvas: Canvas) {
    const cleanup = this.canvasCleanups.get(canvas)
    if (cleanup) {
      cleanup()
      this.canvasCleanups.delete(canvas)
    }
  }

  private setupEventListeners(canvas: Canvas): () => void {
    const wrapperEl = canvas.wrapperEl
    const doc = wrapperEl.ownerDocument
    const win = doc.defaultView

    // RMB panning state
    let isRmbDown = false
    let isRmbPanning = false
    let allowNextContextMenu = false
    let rmbStartX = 0
    let rmbStartY = 0
    let lastPointerX = 0
    let lastPointerY = 0
    let capturedPointerId: number | null = null

    // Space key state for wheel modifier
    let isSpaceDown = false

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 2) return

      isRmbDown = true
      isRmbPanning = false
      rmbStartX = e.clientX
      rmbStartY = e.clientY
      lastPointerX = e.clientX
      lastPointerY = e.clientY
      capturedPointerId = e.pointerId

      wrapperEl.setPointerCapture(e.pointerId)
    }

    const resetRmbState = () => {
      if (capturedPointerId !== null) {
        try { wrapperEl.releasePointerCapture(capturedPointerId) } catch {}
        capturedPointerId = null
      }
      if (isRmbPanning) wrapperEl.style.cursor = ''
      isRmbDown = false
      isRmbPanning = false
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!isRmbDown) return

      const dx = e.clientX - rmbStartX
      const dy = e.clientY - rmbStartY

      if (!isRmbPanning) {
        if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
          isRmbPanning = true
          wrapperEl.style.cursor = 'grabbing'
        } else {
          return
        }
      }

      const moveDeltaX = e.clientX - lastPointerX
      const moveDeltaY = e.clientY - lastPointerY
      lastPointerX = e.clientX
      lastPointerY = e.clientY

      const zoom = Math.pow(2, canvas.tZoom)
      canvas.tx -= moveDeltaX / zoom
      canvas.ty -= moveDeltaY / zoom
      canvas.markViewportChanged()

      e.preventDefault()
      e.stopPropagation()
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 2 || !isRmbDown) return
      const wasPanning = isRmbPanning
      resetRmbState()

      if (!wasPanning) {
        // Was a click — re-trigger contextmenu on the actual element under cursor
        const realTarget = doc.elementFromPoint(e.clientX, e.clientY) || wrapperEl
        allowNextContextMenu = true
        realTarget.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: e.clientX,
          clientY: e.clientY,
          screenX: e.screenX,
          screenY: e.screenY,
          button: 2,
          buttons: 0,
        }))
      }
    }

    // Always suppress native contextmenu — we re-trigger it manually on RMB click
    const onContextMenu = (e: MouseEvent) => {
      if (allowNextContextMenu) {
        allowNextContextMenu = false
        return
      }
      e.preventDefault()
      e.stopPropagation()
    }

    const onWheel = (e: WheelEvent) => {
      // Trackpad pinch-to-zoom arrives as wheel with ctrlKey=true — let Obsidian handle natively
      if (e.ctrlKey) return

      // metaKey (Cmd on macOS) or Space = scroll modifier
      const hasModifier = e.metaKey || isSpaceDown

      e.preventDefault()
      e.stopPropagation()

      const currentZoom = Math.pow(2, canvas.tZoom)

      if (hasModifier) {
        // With modifier: vertical/horizontal scroll
        canvas.tx += e.deltaX / currentZoom
        canvas.ty += e.deltaY / currentZoom
        canvas.markViewportChanged()
      } else {
        // Without modifier: zoom toward cursor
        const zoomDelta = -e.deltaY * WHEEL_ZOOM_SENSITIVITY
        let newTZoom = canvas.tZoom + zoomDelta

        // Clamp zoom (unless screenshotting/presenting)
        if (!canvas.screenshotting) {
          newTZoom = Math.max(-4, Math.min(0, newTZoom))
        }

        if (newTZoom === canvas.tZoom) return

        // Zoom toward cursor position
        const rect = canvas.canvasRect
        const offsetX = e.clientX - rect.left - rect.width / 2
        const offsetY = e.clientY - rect.top - rect.height / 2

        const newZoom = Math.pow(2, newTZoom)
        const newTx = canvas.tx + offsetX / currentZoom - offsetX / newZoom
        const newTy = canvas.ty + offsetY / currentZoom - offsetY / newZoom

        canvas.setViewport(newTx, newTy, newTZoom)
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') isSpaceDown = true
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') isSpaceDown = false
    }

    const onWindowBlur = () => {
      isSpaceDown = false
      resetRmbState()
    }

    // Register all listeners
    wrapperEl.addEventListener('pointerdown', onPointerDown, { capture: true })
    wrapperEl.addEventListener('pointermove', onPointerMove, { capture: true })
    wrapperEl.addEventListener('pointerup', onPointerUp, { capture: true })
    wrapperEl.addEventListener('contextmenu', onContextMenu, { capture: true })
    wrapperEl.addEventListener('wheel', onWheel, { capture: true })
    doc.addEventListener('keydown', onKeyDown)
    doc.addEventListener('keyup', onKeyUp)
    win?.addEventListener('blur', onWindowBlur)

    return () => {
      wrapperEl.removeEventListener('pointerdown', onPointerDown, { capture: true })
      wrapperEl.removeEventListener('pointermove', onPointerMove, { capture: true })
      wrapperEl.removeEventListener('pointerup', onPointerUp, { capture: true })
      wrapperEl.removeEventListener('contextmenu', onContextMenu, { capture: true })
      wrapperEl.removeEventListener('wheel', onWheel, { capture: true })
      doc.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('keyup', onKeyUp)
      win?.removeEventListener('blur', onWindowBlur)

      // Reset cursor if panning was in progress
      wrapperEl.style.cursor = ''
    }
  }
}
