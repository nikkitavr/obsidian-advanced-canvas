import { Canvas, CanvasView } from "src/@types/Canvas"
import CanvasExtension from "./canvas-extension"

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
  }

  private onCanvasChanged(canvas: Canvas) {
    this.cleanupCanvas(canvas)
    const cleanup = this.setupEventListeners(canvas)
    this.canvasCleanups.set(canvas, cleanup)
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

    // RMB panning state
    let isRmbDown = false
    let isRmbPanning = false
    let didRmbPan = false
    let rmbStartX = 0
    let rmbStartY = 0
    let lastPointerX = 0
    let lastPointerY = 0
    let capturedPointerId: number | null = null
    const DRAG_THRESHOLD = 5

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

      if (capturedPointerId !== null) {
        wrapperEl.releasePointerCapture(capturedPointerId)
        capturedPointerId = null
      }

      didRmbPan = isRmbPanning

      if (isRmbPanning) {
        wrapperEl.style.cursor = ''
      }

      isRmbDown = false
      isRmbPanning = false
    }

    const onContextMenu = (e: MouseEvent) => {
      if (didRmbPan) {
        e.preventDefault()
        e.stopPropagation()
        didRmbPan = false
      }
    }

    const onWheel = (e: WheelEvent) => {
      // metaKey (Cmd on macOS) or Space = scroll modifier
      // ctrlKey is NOT treated as modifier to preserve trackpad pinch-to-zoom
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
        const zoomDelta = -e.deltaY * 0.001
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

    // Register all listeners
    wrapperEl.addEventListener('pointerdown', onPointerDown, { capture: true })
    wrapperEl.addEventListener('pointermove', onPointerMove, { capture: true })
    wrapperEl.addEventListener('pointerup', onPointerUp, { capture: true })
    wrapperEl.addEventListener('contextmenu', onContextMenu, { capture: true })
    wrapperEl.addEventListener('wheel', onWheel, { capture: true })
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)

    return () => {
      wrapperEl.removeEventListener('pointerdown', onPointerDown, { capture: true })
      wrapperEl.removeEventListener('pointermove', onPointerMove, { capture: true })
      wrapperEl.removeEventListener('pointerup', onPointerUp, { capture: true })
      wrapperEl.removeEventListener('contextmenu', onContextMenu, { capture: true })
      wrapperEl.removeEventListener('wheel', onWheel, { capture: true })
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)

      // Reset cursor if panning was in progress
      wrapperEl.style.cursor = ''
    }
  }
}
