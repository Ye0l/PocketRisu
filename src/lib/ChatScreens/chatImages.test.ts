import { describe, expect, it } from 'vitest'
import { imageToOpen } from './chatImages'

function click(html: string, init: MouseEventInit = {}) {
    const root = document.createElement('div')
    root.innerHTML = html
    const img = root.querySelector('img')!
    Object.defineProperty(img, 'complete', { value: true })
    Object.defineProperty(img, 'naturalWidth', { value: 800 })
    Object.defineProperty(img, 'naturalHeight', { value: 600 })
    let result: ReturnType<typeof imageToOpen> = null
    root.addEventListener('click', (e) => { result = imageToOpen(e as MouseEvent) })
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
    return result
}

const inMessage = (html: string) => `<span class="chattext">${html}</span>`

describe('imageToOpen', () => {
    it('opens an image of a message', () => {
        expect(click(inMessage('<div class="card"><img src="/a.png" alt="A"></div>'))).toMatchObject({ alt: 'A', width: 800, height: 600 })
    })

    it('leaves images outside messages alone', () => {
        expect(click('<img src="/a.png">')).toBeNull()
    })

    it('leaves images that already react to a click alone', () => {
        for (const html of [
            '<a href="#"><img src="/a.png"></a>',
            '<button><img src="/a.png"></button>',
            '<label><img src="/a.png"></label>',
            '<details><summary><img src="/a.png"></summary></details>',
            '<div risu-btn="x"><img src="/a.png"></div>',
            '<img risu-trigger="x" src="/a.png">',
            '<div tabindex="0"><img src="/a.png"></div>',
        ]) {
            expect(click(inMessage(html)), html).toBeNull()
        }
        expect(click(`<div tabindex="0">${inMessage('<img src="/a.png">')}</div>`)).not.toBeNull()
    })

    it('leaves the placeholder of a hidden image alone', () => {
        expect(click(inMessage('<img data-risu-hidden-image src="/hidden-image.svg">'))).toBeNull()
    })

    it('ignores clicks with a modifier', () => {
        expect(click(inMessage('<img src="/a.png">'), { ctrlKey: true })).toBeNull()
    })
})
