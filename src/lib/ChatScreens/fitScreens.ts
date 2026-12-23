// Cuts the content of a page into screens that need no scrolling. The content
// keeps its normal layout; only the places to cut are chosen, so any HTML a
// character's scripts produce works.

/** Something that should not be cut in half: a line of text, an image. */
export type Box = { top: number; bottom: number }

/**
 * Where each screen starts, for content from `from` to `to` on screens of
 * `height`. A box taller than a screen is cut where the screen ends.
 */
export function computeScreens(boxes: readonly Box[], from: number, to: number, height: number): number[] {
    const sorted = boxes
        .filter((box) => box.bottom > box.top && box.bottom - box.top <= height)
        .sort((a, b) => a.top - b.top)
    const starts = [from]
    let start = from
    let first = 0
    while (to - start > height + 0.5) {
        const limit = start + height
        while (first < sorted.length && sorted[first].top < start - height) {
            first++
        }
        let cut = limit
        for (let moved = true; moved;) {
            moved = false
            for (let i = first; i < sorted.length && sorted[i].top < cut; i++) {
                if (sorted[i].top > start && sorted[i].bottom > cut + 0.5) {
                    cut = sorted[i].top
                    moved = true
                    break
                }
            }
        }
        start = cut
        starts.push(start)
    }
    return starts
}

/** The screen a position is on. */
export function screenAt(starts: readonly number[], y: number): number {
    let index = 0
    while (index + 1 < starts.length && starts[index + 1] <= y + 2) {
        index++
    }
    return index
}

// Text boxes include room for accents and descenders, which overlap between
// tightly set lines and would leave no place to cut.
const TEXT_TRIM = 0.1
// Empty space at the end is not worth a screen of its own.
const TRAILING_BLANK_PX = 80
const EDGE_MIN_PX = 6
const EDGE_MAX_PX = 40
const REPLACED = 'img, video, canvas, svg, iframe, audio, input, button, select, tr, .katex'

/** The boxes in `content`, relative to its top, and where its content ends. */
export function measureContent(content: HTMLElement): { boxes: Box[]; end: number } {
    const contentRect = content.getBoundingClientRect()
    const origin = contentRect.top
    const boxes: Box[] = []
    const add = (rect: DOMRect, trim = 0) => {
        if (rect.height > 0 && rect.width > 0) {
            boxes.push({
                top: rect.top - origin + rect.height * trim,
                bottom: rect.bottom - origin - rect.height * trim,
            })
        }
    }

    const range = document.createRange()
    const walk = (parent: Element) => {
        for (let node = parent.firstChild; node; node = node.nextSibling) {
            if (node instanceof Text) {
                if (node.data.trim()) {
                    range.selectNodeContents(node)
                    for (const rect of range.getClientRects()) {
                        add(rect, TEXT_TRIM)
                    }
                }
            }
            else if (node instanceof Element) {
                if (node.matches(REPLACED) || !node.firstChild) {
                    // An image growing under the pointer would be moved to the
                    // next screen, shrink there, and come back.
                    if (!(node instanceof HTMLImageElement && node.matches(':hover'))) {
                        add(node.getBoundingClientRect())
                    }
                    if (!node.matches('tr')) {
                        continue
                    }
                }
                else if (
                    node instanceof HTMLElement
                    && node.scrollHeight > node.clientHeight + 1
                    && node.clientHeight > 0
                    && getComputedStyle(node).overflowY !== 'visible'
                ) {
                    // Scrolls or hides its own content.
                    add(node.getBoundingClientRect())
                    continue
                }
                const before = boxes.length
                walk(node)
                if (boxes.length > before) {
                    // The edge of a card stays with the line next to it.
                    const rect = node.getBoundingClientRect()
                    const top = rect.top - origin
                    const bottom = rect.bottom - origin
                    const firstBox = boxes[before]
                    const lastBox = boxes[boxes.length - 1]
                    if (firstBox.top - top > EDGE_MIN_PX && firstBox.top - top < EDGE_MAX_PX) {
                        boxes.push({ top, bottom: firstBox.bottom })
                    }
                    if (bottom - lastBox.bottom > EDGE_MIN_PX && bottom - lastBox.bottom < EDGE_MAX_PX) {
                        boxes.push({ top: lastBox.top, bottom })
                    }
                }
            }
        }
    }
    walk(content)

    // Keep a message's name together with its first line.
    for (const message of content.querySelectorAll('.risu-chat')) {
        const top = message.getBoundingClientRect().top - origin
        const text = message.querySelector('.chattext')
        if (!text) {
            continue
        }
        const textTop = text.getBoundingClientRect().top - origin
        const line = boxes.find((box) => box.top >= textTop - 1)
        if (line) {
            boxes.push({ top, bottom: line.bottom })
        }
    }

    const last = boxes.reduce((max, box) => Math.max(max, box.bottom), 0)
    const end = contentRect.height
    return { boxes, end: end - last < TRAILING_BLANK_PX && last > 0 ? Math.min(end, last) : end }
}
