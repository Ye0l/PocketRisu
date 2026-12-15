import { describe, expect, it } from 'vitest'
import { captureScrollAnchor, restoreScrollAnchor } from './scrollAnchor'

function makeBox(top: number, height: number, width = 400): DOMRect {
    return {
        top,
        bottom: top + height,
        left: 0,
        right: width,
        width,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
    } as DOMRect
}

describe('scrollAnchor', () => {
    it('captures bottom mode when scrollTop is within threshold', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        Object.defineProperty(container, 'scrollTop', { value: -20, writable: true })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.mode).toBe('bottom')
        expect(restoreScrollAnchor(container, chatBody, anchor)).toBe(0)
    })

    it('pins top-most visible paragraph and compensates scrollTop when layout shifts', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: -500, writable: true })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(100, 600)

        // flex-col-reverse DOM order: index 0 is newest (bottom), index 1 is older (top)
        const newestMsg = document.createElement('div')
        newestMsg.className = 'chat-message-container'
        newestMsg.dataset.msgIdx = '2'
        newestMsg.getBoundingClientRect = () => makeBox(420, 300)

        const olderMsg = document.createElement('div')
        olderMsg.className = 'chat-message-container'
        olderMsg.dataset.msgIdx = '1'
        let olderTop = 40
        olderMsg.getBoundingClientRect = () => makeBox(olderTop, 360)

        const p1 = document.createElement('p')
        p1.textContent = 'First paragraph scrolled above top'
        p1.getBoundingClientRect = () => makeBox(olderTop, 40)

        const p2 = document.createElement('p')
        p2.textContent = 'Second paragraph currently at viewport top'
        let p2Top = 120
        p2.getBoundingClientRect = () => makeBox(p2Top, 80)

        olderMsg.appendChild(p1)
        olderMsg.appendChild(p2)
        chatBody.appendChild(newestMsg)
        chatBody.appendChild(olderMsg)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.mode).toBe('pinned')
        expect(anchor.msgIdx).toBe(1)
        expect(anchor.blockEl).toBe(p2)
        expect(anchor.offsetFromTop).toBe(20) // 120 - 100

        // Simulate an image loading below/above shifting p2 down by +240px
        p2Top = 360
        const delta = restoreScrollAnchor(container, chatBody, anchor)
        expect(delta).toBe(240)
        expect(container.scrollTop).toBe(-260) // -500 + 240

        container.remove()
    })

    it('recovers paragraph by text snippet after streaming DOM replacement', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: -300, writable: true })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)

        const msg = document.createElement('div')
        msg.className = 'chat-message-container'
        msg.dataset.msgIdx = '5'
        msg.getBoundingClientRect = () => makeBox(-100, 900)

        const rawBlock = document.createElement('p')
        rawBlock.textContent = '유라기가 창밖 네온을 바라보며 조용히 말했다.'
        rawBlock.getBoundingClientRect = () => makeBox(35, 60)
        msg.appendChild(rawBlock)
        chatBody.appendChild(msg)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.mode).toBe('pinned')
        expect(anchor.offsetFromTop).toBe(35)

        // Replace rawBlock with newly parsed Markdown DOM (image inserted above + new <p>)
        rawBlock.remove()
        const img = document.createElement('img')
        img.getBoundingClientRect = () => makeBox(-100, 260)
        const parsedP = document.createElement('p')
        parsedP.textContent = '유라기가 창밖 네온을 바라보며 조용히 말했다.'
        parsedP.getBoundingClientRect = () => makeBox(195, 60) // shifted by +160px
        msg.appendChild(img)
        msg.appendChild(parsedP)

        const delta = restoreScrollAnchor(container, chatBody, anchor)
        expect(delta).toBe(160)
        expect(container.scrollTop).toBe(-140) // -300 + 160

        container.remove()
    })
})
