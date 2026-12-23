const MIN_DISTANCE_PX = 60
const MAX_DURATION_MS = 800

/** Something under the finger uses horizontal drags itself. */
function ownsHorizontalDrag(target: EventTarget | null, root: HTMLElement): boolean {
    for (let el = target instanceof Element ? target : null; el && el !== root; el = el.parentElement) {
        if (el.matches('input, textarea, select, [contenteditable="true"], video, audio, iframe, [draggable="true"]')) {
            return true
        }
        if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
            return true
        }
    }
    return false
}

/** Svelte action: calls back with 1 for a swipe to the next page, -1 for the previous. */
export function pageSwipe(node: HTMLElement, onSwipe: ((direction: 1 | -1) => void) | null) {
    let stop: (() => void) | null = null

    const onStart = (e: TouchEvent) => {
        stop?.()
        if (!onSwipe || e.touches.length !== 1 || !e.target || ownsHorizontalDrag(e.target, node)) {
            return
        }
        const { clientX, clientY } = e.touches[0]
        const startedAt = performance.now()
        // On the touched element itself: a streaming reply may replace it
        // mid-touch, and its events then no longer reach the scroller.
        const target = e.target
        const onEnd = (ev: Event) => {
            stop?.()
            const touch = (ev as TouchEvent).changedTouches[0]
            const dx = touch.clientX - clientX
            const dy = touch.clientY - clientY
            if (
                performance.now() - startedAt <= MAX_DURATION_MS
                && Math.abs(dx) >= MIN_DISTANCE_PX
                && Math.abs(dx) > Math.abs(dy) * 2
                && !window.getSelection()?.toString()
            ) {
                onSwipe?.(dx < 0 ? 1 : -1)
            }
        }
        const onCancel = () => stop?.()
        target.addEventListener('touchend', onEnd, { passive: true })
        target.addEventListener('touchcancel', onCancel, { passive: true })
        stop = () => {
            target.removeEventListener('touchend', onEnd)
            target.removeEventListener('touchcancel', onCancel)
            stop = null
        }
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    return {
        update(next: typeof onSwipe) {
            onSwipe = next
        },
        destroy() {
            stop?.()
            node.removeEventListener('touchstart', onStart)
        },
    }
}
