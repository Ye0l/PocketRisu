// Scroll stability for the progressive chat, whose scroller counts scrollTop from
// the top (`.top-origin` in styles.css). A streaming reply grows below the view
// and needs nothing; growth above it is handled by the browser's own scroll
// anchoring, which also carries running scroll animations along. This covers
// what that leaves: following new text at the bottom, the very top of the
// chat, and browsers without scroll anchoring.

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

function bottomScrollTop(container: HTMLElement): number {
    return Math.max(0, container.scrollHeight - container.clientHeight)
}

function isNearBottom(container: HTMLElement, threshold: number): boolean {
    return bottomScrollTop(container) - container.scrollTop <= threshold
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
 * `bottomThreshold`: how close to the bottom (px) the view counts as following
 * new text. Negative: never, the user is about to leave the bottom.
 */
export function captureScrollAnchor(container: HTMLElement, chatBody: HTMLElement, bottomThreshold = BOTTOM_THRESHOLD_PX): ScrollAnchor {
    const containerWidth = container.clientWidth
    const scrollTop = container.scrollTop
    const scrollHeight = container.scrollHeight
    if (isNearBottom(container, bottomThreshold)) {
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
            mode: 'pinned',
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
 * How far the user scrolled since the anchor was taken. When content above the
 * view grew, the browser's scroll anchoring moves scrollTop by the growth to
 * keep the view in place. That is not the user's, and is told apart by which
 * reading fits the scroll step just before it.
 */
function userScrollSince(container: HTMLElement, anchor: ScrollAnchor): number {
    const step = container.scrollTop - anchor.scrollTop
    const growth = container.scrollHeight - anchor.scrollHeight
    if (step === 0 || growth === 0) {
        return step
    }
    const recent = performance.now() - anchor.userStepAt < USER_STEP_TTL_MS ? anchor.userStep : 0
    const stepIfAnchored = step - growth
    return Math.abs(stepIfAnchored - recent) < Math.abs(step - recent) ? stepIfAnchored : step
}

const PULL_MIN_PX = 300

/**
 * Whether scrollTop dropped because content got shorter rather than by
 * scrolling: the view sits at the end of shorter content, or it went much
 * further up in one step than the scrolling before it.
 */
export function wasPulledUp(container: HTMLElement, anchor: ScrollAnchor): boolean {
    const step = container.scrollTop - anchor.scrollTop
    if (step >= -1) {
        return false
    }
    if (container.scrollHeight < anchor.scrollHeight - 1 && isNearBottom(container, 1)) {
        return true
    }
    const recent = performance.now() - anchor.userStepAt < USER_STEP_TTL_MS ? Math.abs(anchor.userStep) : 0
    return -step > Math.max(PULL_MIN_PX, recent * 4)
}

/**
 * Moves a pinned anchor along with the user's scrolling since it was taken.
 * `byUser` false: any change of scrollTop came from the content (the browser
 * pulls it up when content gets shorter), so the anchor keeps its place.
 */
export function settleUserScroll(container: HTMLElement, anchor: ScrollAnchor, byUser = true): void {
    if (container.scrollTop === anchor.scrollTop) {
        // Any growth stays on record, to recognize the browser's reaction to it.
        return
    }
    const userStep = byUser ? userScrollSince(container, anchor) : 0
    anchor.offsetFromTop -= userStep
    anchor.msgOffsetFromTop -= userStep
    anchor.scrollTop = container.scrollTop
    anchor.scrollHeight = container.scrollHeight
    if (Math.abs(userStep) > 1.5) {
        anchor.userStep = userStep
        anchor.userStepAt = performance.now()
    }
}

/**
 * At the bottom, follows it; otherwise restores the viewport position to keep the captured anchor element at the same
 * visual offset from the container top, apart from scrolling done since it was
 * captured. Returns the applied scrollTop delta (px) and rebases the anchor on it.
 */
export function restoreScrollAnchor(
    container: HTMLElement,
    chatBody: HTMLElement,
    anchor: ScrollAnchor | null,
    byUser = true
): number {
    if (!anchor) {
        return 0
    }
    if (anchor.mode === 'bottom') {
        const from = container.scrollTop
        if (bottomScrollTop(container) - from > 0.5) {
            container.scrollTop = bottomScrollTop(container)
        }
        anchor.scrollTop = container.scrollTop
        anchor.scrollHeight = container.scrollHeight
        return container.scrollTop - from
    }
    settleUserScroll(container, anchor, byUser)
    const resolved = resolveAnchorTarget(chatBody, anchor)
    if (!resolved) {
        return 0
    }
    const cTop = container.getBoundingClientRect().top
    const currentOffset = resolved.el.getBoundingClientRect().top - cTop
    const before = container.scrollTop
    const delta = currentOffset - resolved.expectedOffset
    if (Math.abs(delta) <= 0.5) {
        return 0
    }
    container.scrollTop = before + delta
    // The browser may clamp or round the write: go by what was applied.
    const applied = container.scrollTop - before
    anchor.scrollTop += applied
    return applied
}

/** The scrollTop at which a pinned anchor is where it was captured, or null if it is gone. */
export function anchorPosition(container: HTMLElement, chatBody: HTMLElement, anchor: ScrollAnchor): number | null {
    const resolved = resolveAnchorTarget(chatBody, anchor)
    if (!resolved) {
        return null
    }
    return container.scrollTop + resolved.el.getBoundingClientRect().top - container.getBoundingClientRect().top - resolved.expectedOffset
}
