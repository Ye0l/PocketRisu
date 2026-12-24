import { get } from 'svelte/store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { limitSideBarWidth, MIN_SIDEBAR_WIDTH, saveSideBarWidth, sideBarWidth } from './sideBarWidth'

afterEach(() => localStorage.clear())

describe('limitSideBarWidth', () => {
    it('leaves room for the chat next to a docked sidebar', () => {
        expect(limitSideBarWidth(500.4, 80, 1440, true)).toBe(500)
        expect(limitSideBarWidth(5000, 80, 1440, true)).toBe(1000)
        expect(limitSideBarWidth(10, 80, 1440, true)).toBe(MIN_SIDEBAR_WIDTH)
    })

    it('leaves the closing area next to an overlaid one', () => {
        expect(limitSideBarWidth(5000, 80, 412, false)).toBe(300)
        expect(limitSideBarWidth(5000, 0, 412, false)).toBe(380)
        expect(limitSideBarWidth(5000, 80, 300, false)).toBe(MIN_SIDEBAR_WIDTH)
    })
})

describe('saveSideBarWidth', () => {
    it('is read back on the next start, until it is reset', async () => {
        saveSideBarWidth(333)
        expect(get(sideBarWidth)).toBe(333)
        vi.resetModules()
        expect(get((await import('./sideBarWidth')).sideBarWidth)).toBe(333)
        saveSideBarWidth(null)
        vi.resetModules()
        expect(get((await import('./sideBarWidth')).sideBarWidth)).toBeNull()
    })
})
