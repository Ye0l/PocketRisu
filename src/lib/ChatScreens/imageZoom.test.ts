import { beforeEach, describe, expect, it } from 'vitest'
import { createZoomGestures, DOUBLE_TAP_SCALE, limitView, MAX_SCALE, UNZOOMED, zoomAt, type ZoomGestures, type ZoomView } from './imageZoom'

describe('zoomAt', () => {
    it('keeps the point under the finger in place', () => {
        const view = zoomAt({ scale: 1.5, x: 20, y: -10 }, 3, { x: 50, y: 80 })
        // The image point below (50, 80) before and after.
        expect((50 - view.x) / view.scale).toBeCloseTo((50 - 20) / 1.5)
        expect((80 - view.y) / view.scale).toBeCloseTo((80 + 10) / 1.5)
    })
})

describe('limitView', () => {
    const image = { width: 400, height: 300 }
    const frame = { width: 400, height: 800 }

    it('moves only as far as the image is larger than the view', () => {
        expect(limitView({ scale: 2, x: 999, y: 999 }, image, frame)).toEqual({ scale: 2, x: 200, y: 0 })
        expect(limitView({ scale: 1, x: 5, y: 5 }, image, frame)).toEqual(UNZOOMED)
    })
})

describe('createZoomGestures', () => {
    let view: ZoomView
    let jumped: boolean
    let g: ZoomGestures
    const at = (x: number, y: number) => ({ x, y })
    const tap = (time: number, point = at(30, 40)) => { g.down(1, point, time); g.up(1, time + 50) }

    beforeEach(() => {
        view = UNZOOMED
        jumped = false
        g = createZoomGestures(() => view, (next, animate) => { view = next; jumped = animate })
    })

    it('zooms in with a double tap and back with another', () => {
        tap(0)
        expect(g.isTap()).toBe(true)
        expect(view).toEqual(UNZOOMED)
        tap(200)
        expect(g.isTap()).toBe(false)
        expect(view.scale).toBe(DOUBLE_TAP_SCALE)
        expect(jumped).toBe(true)
        tap(1000)
        tap(1200)
        expect(view).toEqual(UNZOOMED)
    })

    it('takes slow taps, far taps and a third tap as single ones', () => {
        tap(0)
        tap(500)
        expect(view).toEqual(UNZOOMED)
        tap(700, at(200, 200))
        expect(view).toEqual(UNZOOMED)
        tap(900, at(200, 200))
        tap(1100, at(200, 200))
        expect(view.scale).toBe(DOUBLE_TAP_SCALE)
        expect(g.isTap()).toBe(true)
    })

    it('zooms with a drag on the second tap and keeps the scale', () => {
        tap(0)
        g.down(1, at(30, 40), 200)
        expect(g.isHoldingZoom()).toBe(true)
        g.move(1, at(30, 44))
        expect(view).toEqual(UNZOOMED)
        g.move(1, at(30, 50))
        g.move(1, at(30, 170))
        expect(view.scale).toBeCloseTo(2)
        // Around the tapped point.
        expect((30 - view.x) / view.scale).toBeCloseTo(30)
        expect((40 - view.y) / view.scale).toBeCloseTo(40)
        g.move(1, at(30, 110))
        expect(view.scale).toBeCloseTo(Math.SQRT2)
        g.move(1, at(30, 2000))
        expect(view.scale).toBe(MAX_SCALE)
        g.move(1, at(30, -2000))
        expect(view.scale).toBe(1)
        g.move(1, at(30, 170))
        g.up(1, 900)
        expect(view.scale).toBeCloseTo(2)
        expect(g.isTap()).toBe(false)
    })

    it('drags the image only while it is zoomed in', () => {
        g.down(1, at(0, 0), 0)
        g.move(1, at(60, 0))
        g.up(1, 100)
        expect(view).toEqual(UNZOOMED)
        expect(g.isTap()).toBe(false)
        view = { scale: 3, x: 0, y: 0 }
        g.down(1, at(0, 0), 1000)
        g.move(1, at(20, 0))
        g.move(1, at(50, 10))
        expect(view).toEqual({ scale: 3, x: 30, y: 10 })
    })

    it('pinches, and goes on with the finger that stays', () => {
        g.down(1, at(-50, 0), 0)
        g.down(2, at(50, 0), 10)
        g.move(2, at(150, 0))
        expect(view.scale).toBeCloseTo(2)
        g.up(2, 100)
        g.move(1, at(-40, 0))
        expect(view.scale).toBeCloseTo(2)
        expect(view.x).toBeCloseTo(50 + 10)
        g.up(1, 200)
        expect(g.isTap()).toBe(false)
    })

    it('forgets a tap that the browser took over', () => {
        g.down(1, at(0, 0), 0)
        g.cancel(1)
        expect(g.isTap()).toBe(false)
        tap(100, at(0, 0))
        expect(view).toEqual(UNZOOMED)
    })
})
