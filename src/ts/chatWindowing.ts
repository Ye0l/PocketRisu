// Range calculation for the windowed (virtualized) chat list.
//
// The chat list is bottom-anchored (flex-col-reverse), so positions are
// measured upward from the bottom edge of the list. Items are addressed by
// `k`, where k = 0 is the newest message and k grows toward older ones.
// Item k occupies [S(k), S(k) + size(k)) with S(k) = sum of size(j) for j < k.

export interface WindowRange {
    /** Newest mounted item (inclusive). */
    lo: number
    /** Oldest mounted item (inclusive). */
    hi: number
}

export interface ChatWindowInput {
    count: number
    sizeOf: (k: number) => number
    /** Bottom edge of the visible region, in px above the list's bottom edge. */
    viewStart: number
    /** Top edge of the visible region, in px above the list's bottom edge. */
    viewEnd: number
    /** Extra px on both sides of the view that must be mounted. */
    overscan: number
    /** Mounted items within this many px of the view are kept (>= overscan), to avoid thrash. */
    keep: number
    /** Currently mounted range, if any. */
    current: WindowRange | null
}

function spanFor(count: number, sizeOf: (k: number) => number, low: number, high: number): WindowRange {
    let lo = -1
    let hi = -1
    let start = 0
    for (let k = 0; k < count; k++) {
        const end = start + sizeOf(k)
        if (lo === -1 && end > low) {
            lo = k
        }
        if (start < high) {
            hi = k
        } else {
            break
        }
        start = end
    }
    if (lo === -1) {
        // The view is above every item: keep the oldest one.
        lo = count - 1
    }
    if (hi < lo) {
        // The view is below every item (or between rounding gaps).
        hi = lo
    }
    return { lo, hi }
}

export function computeChatWindow(input: ChatWindowInput): WindowRange | null {
    const { count, sizeOf, viewStart, viewEnd, current } = input
    if (count <= 0) {
        return null
    }
    const overscan = Math.max(0, input.overscan)
    const keep = Math.max(overscan, input.keep)

    const desired = spanFor(count, sizeOf, viewStart - overscan, viewEnd + overscan)
    if (!current) {
        return desired
    }

    const kept = spanFor(count, sizeOf, viewStart - keep, viewEnd + keep)
    const curLo = Math.min(current.lo, count - 1)
    const curHi = Math.min(current.hi, count - 1)
    if (curLo > curHi || curHi < kept.lo || curLo > kept.hi) {
        return desired
    }

    // Grow to the desired range, and shrink only what falls outside the keep range.
    return {
        lo: Math.max(kept.lo, Math.min(curLo, desired.lo)),
        hi: Math.min(kept.hi, Math.max(curHi, desired.hi)),
    }
}

/** Sum of sizes for k in [from, to] (inclusive). Empty when from > to. */
export function sumSizes(sizeOf: (k: number) => number, from: number, to: number): number {
    let total = 0
    for (let k = from; k <= to; k++) {
        total += sizeOf(k)
    }
    return total
}

/** Distance from the list's bottom edge to the top of item k. */
export function topOf(sizeOf: (k: number) => number, k: number): number {
    return sumSizes(sizeOf, 0, k)
}
