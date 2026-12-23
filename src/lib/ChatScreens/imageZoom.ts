/** Zoom and pan of the image viewer. Points are measured from the center of the view. */

export interface Point { x: number, y: number }
export interface Size { width: number, height: number }
/** `x` and `y` move the image's center, in screen pixels. */
export interface ZoomView extends Point { scale: number }

export const MAX_SCALE = 6
export const DOUBLE_TAP_SCALE = 2.5
/** Between the taps of a double tap, in ms. A single tap is only certain after it. */
export const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_DISTANCE = 40
/** A finger that moves less than this is still tapping. */
const SLOP = 8
/** Drag distance that doubles the scale after a double tap. */
const DRAG_PER_DOUBLING = 120

export const UNZOOMED: ZoomView = { scale: 1, x: 0, y: 0 }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Keeps the image over the view: it moves only as far as it is larger. */
export function limitView(view: ZoomView, image: Size, frame: Size): ZoomView {
    const scale = clamp(view.scale, 1, MAX_SCALE)
    const maxX = Math.max(0, (image.width * scale - frame.width) / 2)
    const maxY = Math.max(0, (image.height * scale - frame.height) / 2)
    return { scale, x: clamp(view.x, -maxX, maxX), y: clamp(view.y, -maxY, maxY) }
}

/** Scales so that what is at `from` ends up at `to`. */
export function zoomAt(view: ZoomView, scale: number, from: Point, to: Point = from): ZoomView {
    const next = clamp(scale, 1, MAX_SCALE)
    const ratio = next / view.scale
    return { scale: next, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio }
}

type Mode =
    | 'idle'
    | 'tap'       // one finger down, not moved
    | 'doubleTap' // down for the second time, not moved
    | 'dragZoom'  // second tap held and dragged up or down
    | 'pan'
    | 'pinch'
    | 'ignore'    // a drag with nothing to move

export interface ZoomGestures {
    down(id: number, point: Point, time: number): void
    move(id: number, point: Point): void
    up(id: number, time: number): void
    cancel(id: number): void
    /** Whether the gesture that just ended, or is going on, was one plain tap. */
    isTap(): boolean
    /** Whether a second tap is held, which must not become a long press. */
    isHoldingZoom(): boolean
}

/**
 * Turns pointers into views: double tap, double tap with a drag on the second
 * tap, pinch, and pan. `animate` is set for a jump, not for following a finger.
 */
export function createZoomGestures(
    getView: () => ZoomView,
    setView: (view: ZoomView, animate: boolean) => void,
): ZoomGestures {
    const pointers = new Map<number, Point>()
    let mode: Mode = 'idle'
    let ended: Mode = 'idle'
    let lastTap: { point: Point, time: number } | null = null
    // Where the current gesture started, and the view at that time.
    let start: Point = { x: 0, y: 0 }
    let startView = UNZOOMED
    let startSpan = 1
    // The point a drag after a double tap zooms at.
    let tapped: Point = start

    function begin(next: Mode, point: Point) {
        mode = next
        start = point
        startView = getView()
    }

    function beginPinch() {
        const [a, b] = [...pointers.values()]
        begin('pinch', middle(a, b))
        startSpan = Math.max(1, distance(a, b))
    }

    /** After a finger was lifted or lost. */
    function continueWithRest() {
        if (pointers.size >= 2) {
            beginPinch()
        } else if (pointers.size === 1) {
            // The finger that stays after a pinch moves the image.
            begin(getView().scale > 1 ? 'pan' : 'ignore', [...pointers.values()][0])
        } else {
            ended = mode
            mode = 'idle'
        }
    }

    return {
        down(id, point, time) {
            pointers.set(id, point)
            if (pointers.size > 1) {
                lastTap = null
                beginPinch()
                return
            }
            const second = lastTap && time - lastTap.time <= DOUBLE_TAP_MS && distance(lastTap.point, point) <= DOUBLE_TAP_DISTANCE
            lastTap = null
            begin(second ? 'doubleTap' : 'tap', point)
        },
        move(id, point) {
            if (!pointers.has(id)) {
                return
            }
            pointers.set(id, point)
            if (mode === 'pinch') {
                const [a, b] = [...pointers.values()]
                setView(zoomAt(startView, startView.scale * distance(a, b) / startSpan, start, middle(a, b)), false)
                return
            }
            if (mode === 'tap' && distance(start, point) > SLOP) {
                begin(getView().scale > 1 ? 'pan' : 'ignore', point)
            } else if (mode === 'doubleTap' && distance(start, point) > SLOP) {
                // The scale starts to change here, but around the tapped point.
                tapped = start
                begin('dragZoom', point)
            }
            if (mode === 'pan') {
                setView({ scale: startView.scale, x: startView.x + point.x - start.x, y: startView.y + point.y - start.y }, false)
            } else if (mode === 'dragZoom') {
                setView(zoomAt(startView, startView.scale * 2 ** ((point.y - start.y) / DRAG_PER_DOUBLING), tapped), false)
            }
        },
        up(id, time) {
            const point = pointers.get(id)
            if (!point) {
                return
            }
            pointers.delete(id)
            if (mode === 'tap') {
                lastTap = { point, time }
            } else if (mode === 'doubleTap') {
                const view = getView()
                setView(view.scale > 1 ? UNZOOMED : zoomAt(view, DOUBLE_TAP_SCALE, start), true)
            }
            continueWithRest()
        },
        cancel(id) {
            if (pointers.delete(id)) {
                mode = 'ignore'
                lastTap = null
                continueWithRest()
            }
        },
        isTap: () => (mode === 'idle' ? ended : mode) === 'tap',
        isHoldingZoom: () => mode === 'doubleTap' || mode === 'dragZoom',
    }
}
