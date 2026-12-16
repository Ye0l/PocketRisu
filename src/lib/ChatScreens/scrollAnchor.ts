export interface ScrollAnchor {
    mode: 'bottom' | 'pinned'
    msgIdx: number | null
    msgEl: HTMLElement | null
    blockEl: HTMLElement | null
    blockTextSnippet: string
    blockImgSrc: string
    blockImgOccurrence: number
    offsetFromTop: number
    msgOffsetFromTop: number
    containerWidth: number
}

const BOTTOM_THRESHOLD_PX = 48
const LEAF_BLOCK_SELECTOR = 'p, li, blockquote, pre, h1, h2, h3, h4, img'
const BLOCK_SELECTOR = 'p, li, blockquote, pre, h1, h2, h3, h4, img, .chattext > div'

function normalizeSnippet(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 36)
}

function getBlockImage(block: HTMLElement): HTMLImageElement | null {
    if (block.tagName === 'IMG') {
        return block as HTMLImageElement
    }
    return block.querySelector('img')
}

function getImgSrcKey(img: HTMLImageElement | null): string {
    if (!img) return ''
    return img.getAttribute('src') || img.currentSrc || ''
}

function findImgOccurrence(msgEl: HTMLElement, targetImg: HTMLImageElement, srcKey: string): number {
    if (!srcKey) return 0
    let idx = 0
    for (const img of msgEl.querySelectorAll('img')) {
        if (getImgSrcKey(img) === srcKey) {
            if (img === targetImg) return idx
            idx++
        }
    }
    return 0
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
        // Skip wrapper `.chattext > div` elements that contain finer content blocks,
        // otherwise the wrapper shadows the actual visible paragraph or image inside it.
        if (block.tagName === 'DIV' && block.querySelector(LEAF_BLOCK_SELECTOR)) {
            continue
        }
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
            blockImgSrc: '',
            blockImgOccurrence: 0,
            offsetFromTop: 0,
            msgOffsetFromTop: 0,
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
            blockImgSrc: '',
            blockImgOccurrence: 0,
            offsetFromTop: 0,
            msgOffsetFromTop: 0,
            containerWidth,
        }
    }

    const blockEl = findTopVisibleBlock(container, msgEl)
    const target = blockEl ?? msgEl
    const cTop = container.getBoundingClientRect().top
    const rawIdx = msgEl.dataset.msgIdx
    const parsedIdx = rawIdx !== undefined && rawIdx !== '' ? Number(rawIdx) : null
    const blockImg = blockEl ? getBlockImage(blockEl) : null
    const blockImgSrc = getImgSrcKey(blockImg)

    return {
        mode: 'pinned',
        msgIdx: parsedIdx !== null && Number.isFinite(parsedIdx) ? parsedIdx : null,
        msgEl,
        blockEl,
        blockTextSnippet: blockEl ? normalizeSnippet(blockEl.textContent) : '',
        blockImgSrc,
        blockImgOccurrence: blockImg && blockImgSrc ? findImgOccurrence(msgEl, blockImg, blockImgSrc) : 0,
        offsetFromTop: target.getBoundingClientRect().top - cTop,
        msgOffsetFromTop: msgEl.getBoundingClientRect().top - cTop,
        containerWidth,
    }
}

function resolveAnchorTarget(chatBody: HTMLElement, anchor: ScrollAnchor): { el: HTMLElement; expectedOffset: number } | null {
    if (anchor.blockEl && anchor.blockEl.isConnected) {
        return { el: anchor.blockEl, expectedOffset: anchor.offsetFromTop }
    }

    const msgEl = (anchor.msgEl && anchor.msgEl.isConnected)
        ? anchor.msgEl
        : (anchor.msgIdx !== null
            ? chatBody.querySelector<HTMLElement>(`.chat-message-container[data-msg-idx="${anchor.msgIdx}"]`)
            : null)

    if (!msgEl) {
        return null
    }

    // Streaming updates and streaming-end Markdown parsing replace inner DOM nodes.
    // Match an anchored image by src + occurrence first (images have empty textContent).
    if (anchor.blockImgSrc) {
        let seen = 0
        for (const img of msgEl.querySelectorAll('img')) {
            if (getImgSrcKey(img) === anchor.blockImgSrc) {
                if (seen === anchor.blockImgOccurrence) {
                    const matched = (anchor.blockEl?.tagName === 'P' && img.parentElement?.tagName === 'P')
                        ? img.parentElement
                        : img
                    return { el: matched, expectedOffset: anchor.offsetFromTop }
                }
                seen++
            }
        }
    }

    // Match the corresponding text paragraph by snippet when possible.
    if (anchor.blockTextSnippet.length >= 6) {
        const blocks = msgEl.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)
        for (const block of blocks) {
            if (block.tagName === 'DIV' && block.querySelector(LEAF_BLOCK_SELECTOR)) {
                continue
            }
            const snippet = normalizeSnippet(block.textContent)
            if (snippet && (snippet.startsWith(anchor.blockTextSnippet.slice(0, 16)) || anchor.blockTextSnippet.startsWith(snippet.slice(0, 16)))) {
                return { el: block, expectedOffset: anchor.offsetFromTop }
            }
        }
    }

    // When falling back to msgEl itself, always compare against msgOffsetFromTop
    // rather than a detached inner block's offsetFromTop (which would jump to message top).
    return { el: msgEl, expectedOffset: anchor.msgOffsetFromTop }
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
    const resolved = resolveAnchorTarget(chatBody, anchor)
    if (!resolved) {
        return 0
    }
    const cTop = container.getBoundingClientRect().top
    const currentOffset = resolved.el.getBoundingClientRect().top - cTop
    const delta = currentOffset - resolved.expectedOffset
    if (Math.abs(delta) <= 0.5) {
        return 0
    }
    container.scrollTop += delta
    return delta
}
