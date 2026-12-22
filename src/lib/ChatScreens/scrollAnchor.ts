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
    /** Scroll position the offsets were taken at, so scrolling since then is not mistaken for a shift. */
    scrollTop: number
    scrollHeight: number
    /** The user's latest scroll step (px) and when it was seen. */
    userStep: number
    userStepAt: number
    /** Which of the blocks starting with `blockTextSnippet` the anchor is. */
    blockTextOccurrence: number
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

/** Blocks of a message that carry the given text, in document order. */
function findTextBlocks(msgEl: HTMLElement, anchorSnippet: string): HTMLElement[] {
    const matches: HTMLElement[] = []
    for (const block of msgEl.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) {
        if (block.tagName === 'DIV' && block.querySelector(LEAF_BLOCK_SELECTOR)) {
            continue
        }
        const snippet = normalizeSnippet(block.textContent)
        if (snippet && (snippet.startsWith(anchorSnippet.slice(0, 16)) || anchorSnippet.startsWith(snippet.slice(0, 16)))) {
            matches.push(block)
        }
    }
    return matches
}

function isNearBottom(container: HTMLElement, threshold: number): boolean {
    // In PocketRisu's `flex-col-reverse` scroller, scrollTop === 0 is the bottom
    // and scrolling up makes scrollTop negative.
    return Math.abs(container.scrollTop) <= threshold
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

/**
 * `touching`: a finger is on the chat. The view then follows new text only at
 * the very bottom; anywhere else what is under the finger must stay there.
 */
export function captureScrollAnchor(container: HTMLElement, chatBody: HTMLElement, touching = false): ScrollAnchor {
    const containerWidth = container.clientWidth
    const scrollTop = container.scrollTop
    const scrollHeight = container.scrollHeight
    if (isNearBottom(container, touching ? 1 : BOTTOM_THRESHOLD_PX)) {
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
            scrollTop,
            scrollHeight,
            userStep: 0,
            userStepAt: 0,
            blockTextOccurrence: 0,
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
            scrollTop,
            scrollHeight,
            userStep: 0,
            userStepAt: 0,
            blockTextOccurrence: 0,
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
    const blockTextSnippet = blockEl ? normalizeSnippet(blockEl.textContent) : ''

    return {
        mode: 'pinned',
        msgIdx: parsedIdx !== null && Number.isFinite(parsedIdx) ? parsedIdx : null,
        msgEl,
        blockEl,
        blockTextSnippet,
        blockImgSrc,
        blockImgOccurrence: blockImg && blockImgSrc ? findImgOccurrence(msgEl, blockImg, blockImgSrc) : 0,
        offsetFromTop: target.getBoundingClientRect().top - cTop,
        msgOffsetFromTop: msgEl.getBoundingClientRect().top - cTop,
        scrollTop,
        scrollHeight,
        userStep: 0,
        userStepAt: 0,
        blockTextOccurrence: blockEl && blockTextSnippet
            ? Math.max(0, findTextBlocks(msgEl, blockTextSnippet).indexOf(blockEl))
            : 0,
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
        const blocks = findTextBlocks(msgEl, anchor.blockTextSnippet)
        const block = blocks[anchor.blockTextOccurrence] ?? blocks[blocks.length - 1]
        if (block) {
            return { el: block, expectedOffset: anchor.offsetFromTop }
        }
    }

    // When falling back to msgEl itself, always compare against msgOffsetFromTop
    // rather than a detached inner block's offsetFromTop (which would jump to message top).
    return { el: msgEl, expectedOffset: anchor.msgOffsetFromTop }
}

const USER_STEP_TTL_MS = 100

/**
 * How far the user scrolled since the anchor was taken. scrollTop counts from
 * the bottom here, and content growth normally leaves it alone. But when the
 * growth lands while the compositor is scrolling (a finger or a fling), Chrome
 * can keep the distance from the top instead: scrollTop then jumps by the
 * growth, with the view already in place. That jump is not the user's, and
 * is told apart by which reading fits the scroll step just before it.
 */
function userScrollSince(container: HTMLElement, anchor: ScrollAnchor): number {
    const step = container.scrollTop - anchor.scrollTop
    const growth = container.scrollHeight - anchor.scrollHeight
    if (step === 0 || growth === 0) {
        return step
    }
    const recent = performance.now() - anchor.userStepAt < USER_STEP_TTL_MS ? anchor.userStep : 0
    const stepIfTopKept = step + growth
    return Math.abs(stepIfTopKept - recent) < Math.abs(step - recent) ? stepIfTopKept : step
}

/**
 * Restores the viewport position to keep the captured anchor element at the same
 * visual offset from the container top, apart from scrolling done since it was
 * captured. Returns the applied scrollTop delta (px) and rebases the anchor on it.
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
    const userStep = userScrollSince(container, anchor)
    const before = container.scrollTop
    const delta = currentOffset - (resolved.expectedOffset - userStep)
    // Rebase on the current scroll position, where the user's part is settled.
    anchor.offsetFromTop -= userStep
    anchor.msgOffsetFromTop -= userStep
    anchor.scrollTop = before
    anchor.scrollHeight = container.scrollHeight
    if (userStep !== 0) {
        anchor.userStep = userStep
        anchor.userStepAt = performance.now()
    }
    if (Math.abs(delta) <= 0.5) {
        return 0
    }
    container.scrollTop = before + delta
    // The browser may clamp or round the write: go by what was applied.
    const applied = container.scrollTop - before
    anchor.scrollTop += applied
    return applied
}
