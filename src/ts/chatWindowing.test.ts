import { describe, expect, it } from 'vitest'
import { computeChatWindow, sumSizes, topOf } from './chatWindowing'

const fixed = (size: number) => () => size

describe('computeChatWindow', () => {
    it('returns null for an empty list', () => {
        expect(computeChatWindow({
            count: 0, sizeOf: fixed(100), viewStart: 0, viewEnd: 500, overscan: 0, keep: 0, current: null,
        })).toBeNull()
    })

    it('mounts the items overlapping the view plus overscan', () => {
        // Items of 100px; view covers [250, 550) → k 2..5, overscan 100 → k 1..6.
        expect(computeChatWindow({
            count: 100, sizeOf: fixed(100), viewStart: 250, viewEnd: 550, overscan: 100, keep: 100, current: null,
        })).toEqual({ lo: 1, hi: 6 })
    })

    it('starts at the newest item when the view is at the bottom', () => {
        // Composer below the list: view starts below the list's bottom edge.
        expect(computeChatWindow({
            count: 100, sizeOf: fixed(100), viewStart: -200, viewEnd: 300, overscan: 0, keep: 0, current: null,
        })).toEqual({ lo: 0, hi: 2 })
    })

    it('clamps to the oldest item when the view is above the list', () => {
        expect(computeChatWindow({
            count: 5, sizeOf: fixed(100), viewStart: 1000, viewEnd: 1500, overscan: 0, keep: 0, current: null,
        })).toEqual({ lo: 4, hi: 4 })
    })

    it('keeps mounted items inside the keep margin', () => {
        // Desired is k 3..6, but k 1..8 are still within keep → stay mounted.
        expect(computeChatWindow({
            count: 100, sizeOf: fixed(100), viewStart: 300, viewEnd: 700, overscan: 0, keep: 250,
            current: { lo: 1, hi: 8 },
        })).toEqual({ lo: 1, hi: 8 })
    })

    it('drops mounted items outside the keep margin', () => {
        expect(computeChatWindow({
            count: 100, sizeOf: fixed(100), viewStart: 1000, viewEnd: 1400, overscan: 0, keep: 100,
            current: { lo: 5, hi: 12 },
        })).toEqual({ lo: 9, hi: 13 })
    })

    it('replaces the range after a jump far away', () => {
        expect(computeChatWindow({
            count: 100, sizeOf: fixed(100), viewStart: 5000, viewEnd: 5400, overscan: 0, keep: 100,
            current: { lo: 0, hi: 5 },
        })).toEqual({ lo: 50, hi: 53 })
    })

    it('handles a stale current range after messages were removed', () => {
        expect(computeChatWindow({
            count: 10, sizeOf: fixed(100), viewStart: 600, viewEnd: 1000, overscan: 0, keep: 200,
            current: { lo: 7, hi: 30 },
        })).toEqual({ lo: 6, hi: 9 })
    })

    it('uses per-item sizes', () => {
        const sizes = [50, 400, 50, 50, 50]
        expect(computeChatWindow({
            count: sizes.length, sizeOf: (k) => sizes[k], viewStart: 100, viewEnd: 200, overscan: 0, keep: 0, current: null,
        })).toEqual({ lo: 1, hi: 1 })
    })
})

describe('sumSizes / topOf', () => {
    it('sums inclusive ranges', () => {
        const sizes = [10, 20, 30]
        expect(sumSizes((k) => sizes[k], 0, 2)).toBe(60)
        expect(sumSizes((k) => sizes[k], 2, 1)).toBe(0)
        expect(topOf((k) => sizes[k], 1)).toBe(30)
    })
})
