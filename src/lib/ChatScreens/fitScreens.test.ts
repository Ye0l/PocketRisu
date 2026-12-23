import { describe, expect, it } from 'vitest'
import { computeScreens, screenAt } from './fitScreens'

const lines = (count: number, size = 20, from = 0) =>
    Array.from({ length: count }, (_, i) => ({ top: from + i * size + 2, bottom: from + i * size + 18 }))

describe('computeScreens', () => {
    it('keeps content that fits on one screen', () => {
        expect(computeScreens(lines(5), 0, 100, 100)).toEqual([0])
    })

    it('never cuts a line in half', () => {
        const boxes = lines(20)
        const starts = computeScreens(boxes, 0, 400, 90)
        expect(starts.length).toBeGreaterThan(4)
        for (const start of starts) {
            expect(boxes.some((box) => box.top < start && box.bottom > start)).toBe(false)
        }
        starts.forEach((start, i) => {
            const end = starts[i + 1] ?? 400
            expect(end - start).toBeLessThanOrEqual(90)
        })
    })

    it('moves an image that does not fit to the next screen', () => {
        expect(computeScreens([...lines(3), { top: 60, bottom: 140 }], 0, 140, 100)).toEqual([0, 60])
    })

    it('finds a place free on every side when boxes stand next to each other', () => {
        const boxes = [{ top: 70, bottom: 95 }, { top: 60, bottom: 72 }, { top: 90, bottom: 110 }]
        expect(computeScreens(boxes, 0, 150, 100)).toEqual([0, 60])
    })

    it('cuts what is taller than a screen and always moves on', () => {
        expect(computeScreens([{ top: 0, bottom: 250 }], 0, 250, 100)).toEqual([0, 100, 200])
        expect(computeScreens([{ top: 0, bottom: 60 }, { top: 0, bottom: 101 }, { top: 0.5, bottom: 100.4 }], 0, 150, 100).length).toBeLessThan(4)
    })
})

describe('screenAt', () => {
    it('finds the screen of a position', () => {
        // Within 2px of a cut counts as past it: positions are rounded.
        expect([0, 50, 99, 100, 250].map((y) => screenAt([0, 100, 200], y))).toEqual([0, 0, 1, 1, 2])
    })
})
