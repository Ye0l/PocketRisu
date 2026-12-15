export interface ScrollAnchor {
    mode: 'bottom' | 'pinned'
    msgIdx: number | null
    msgEl: HTMLElement | null
    blockEl: HTMLElement | null
    blockTextSnippet: string
    offsetFromTop: number
    containerWidth: number
}

const BOTTOM_THRESHOLD_PX = 48
const BLOCK_SELECTOR = 'p, li, blockquote, pre, h1, h2, h3, h4, img, .chattext > div'

function normalizeSnippet(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 36)
}

function isNearBottom(container: HTMLElement): boolean {
    // In PocketRisu's `flex-col-reverse` scroller, scrollTop === 0 is the bottom
    // and scrolling up makes scrollTop negative.
    return Math.abs(container.scrollTop) <= BOTTOM_THRESHOLD_PX
}

function findTopVisibleMessage(container: HTMLElement, chatBody: HTMLElement): HTMLElement | null {
    const cTop = container.getBoundingClientRect().top
    const children = chatBody.children
    // chatBody is flex-col-reverse: DOM order is newest (bottom) -> oldest (top).
    // Walk from oldest (top) to newest (bottom) to find the first message intersecting the viewport top.
    for (let i = children.length - 1; i >= 0; i--) {
        const el = children[i] as HTMLElement
        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) continue
        if (rect.bottom > cTop + 4) {
            return el
        }
    }
    return null
}

function findTopVisibleBlock(container: HTMLElement, msgEl: HTMLElement): HTMLElement | null {
    const cTop = container.getBoundingClientRect().top
    const blocks = msgEl.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)
    for (const block of blocks) {
        const rect = block.getBoundingClientRect()
        if (rect.height <= 0) continue
        if (rect.bottom > cTop + 4) {
            return block
        }
    }
    return null
}

export function captureScrollAnchor(container: HTMLElement, chatBody: HTMLElement): ScrollAnchor {
    const containerWidth = container.clientWidth
    if (isNearBottom(container)) {
        return {
            mode: 'bottom',
            msgIdx: null,
            msgEl: null,
            blockEl: null,
            blockTextSnippet: '',
            offsetFromTop: 0,
            containerWidth,
        }
    }

    const msgEl = findTopVisibleMessage(container, chatBody)
    if (!msgEl) {
        return {
            mode: 'bottom',
            msgIdx: null,
            msgEl: null,
            blockEl: null,
            blockTextSnippet: '',
            offsetFromTop: 0,
            containerWidth,
        }
    }

    const blockEl = findTopVisibleBlock(container, msgEl)
    const target = blockEl ?? msgEl
    const cTop = container.getBoundingClientRect().top
    const rawIdx = msgEl.dataset.msgIdx
    const parsedIdx = rawIdx !== undefined && rawIdx !== '' ? Number(rawIdx) : null

    return {
        mode: 'pinned',
        msgIdx: parsedIdx !== null && Number.isFinite(parsedIdx) ? parsedIdx : null,
        msgEl,
        blockEl,
        blockTextSnippet: blockEl ? normalizeSnippet(blockEl.textContent) : '',
        offsetFromTop: target.getBoundingClientRect().top - cTop,
        containerWidth,
    }
}

function resolveAnchorTarget(chatBody: HTMLElement, anchor: ScrollAnchor): HTMLElement | null {
    if (anchor.blockEl && anchor.blockEl.isConnected) {
        return anchor.blockEl
    }

    const msgEl = (anchor.msgEl && anchor.msgEl.isConnected)
        ? anchor.msgEl
        : (anchor.msgIdx !== null
            ? chatBody.querySelector<HTMLElement>(`.chat-message-container[data-msg-idx="${anchor.msgIdx}"]`)
            : null)

    if (!msgEl) {
        return null
    }

    // Streaming end replaces raw `<span class="whitespace-pre-wrap">` with parsed Markdown blocks.
    // Match the corresponding paragraph by text snippet when possible.
    if (anchor.blockTextSnippet.length >= 6) {
        const blocks = msgEl.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)
        for (const block of blocks) {
            const snippet = normalizeSnippet(block.textContent)
            if (snippet && (snippet.startsWith(anchor.blockTextSnippet.slice(0, 16)) || anchor.blockTextSnippet.startsWith(snippet.slice(0, 16)))) {
                return block
            }
        }
    }

    return msgEl
}

/**
 * Restores the viewport position to keep the captured anchor element at the same
 * visual offset from the container top. Returns the applied scrollTop delta (px).
 */
export function restoreScrollAnchor(
    container: HTMLElement,
    chatBody: HTMLElement,
    anchor: ScrollAnchor | null
): number {
    if (!anchor || anchor.mode !== 'pinned') {
        return 0
    }
    const target = resolveAnchorTarget(chatBody, anchor)
    if (!target) {
        return 0
    }
    const cTop = container.getBoundingClientRect().top
    const currentOffset = target.getBoundingClientRect().top - cTop
    const delta = currentOffset - anchor.offsetFromTop
    if (Math.abs(delta) <= 0.5) {
        return 0
    }
    container.scrollTop += delta
    return delta
}
