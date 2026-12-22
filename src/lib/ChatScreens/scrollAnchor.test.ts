import { describe, expect, it } from 'vitest'
import { captureScrollAnchor, restoreScrollAnchor, wasPulledUp } from './scrollAnchor'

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
        Object.defineProperty(container, 'scrollTop', { value: 4380, writable: true })
        Object.defineProperty(container, 'scrollHeight', { value: 5000 })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.mode).toBe('bottom')
        // ... and goes to the very bottom from there
        expect(restoreScrollAnchor(container, chatBody, anchor)).toBe(20)
    })

    it('pins top-most visible paragraph and compensates scrollTop when layout shifts', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: 1000, writable: true })
        Object.defineProperty(container, 'scrollHeight', { value: 5000 })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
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
        expect(container.scrollTop).toBe(1240)

        container.remove()
    })

    it('recovers paragraph by text snippet after streaming DOM replacement', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: 1000, writable: true })
        Object.defineProperty(container, 'scrollHeight', { value: 5000 })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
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
        expect(container.scrollTop).toBe(1160)

        container.remove()
    })

    it('recovers anchored image during streaming re-render instead of jumping to message top', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: 1000, writable: true })
        Object.defineProperty(container, 'scrollHeight', { value: 5000 })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)

        const msg = document.createElement('div')
        msg.className = 'chat-message-container'
        msg.dataset.msgIdx = '10'
        let msgTop = -450
        msg.getBoundingClientRect = () => makeBox(msgTop, 1200)

        const wrapper = document.createElement('div')
        wrapper.className = 'chattext'
        const innerDiv = document.createElement('div')
        innerDiv.getBoundingClientRect = () => makeBox(msgTop, 1180)

        const aboveP = document.createElement('p')
        aboveP.textContent = 'Paragraph above the image'
        aboveP.getBoundingClientRect = () => makeBox(-400, 120)

        const imgP = document.createElement('p')
        imgP.getBoundingClientRect = () => makeBox(-30, 260)
        const img = document.createElement('img')
        img.setAttribute('src', 'asset://runa_neutral.webp')
        img.getBoundingClientRect = () => makeBox(-30, 260)
        imgP.appendChild(img)

        innerDiv.appendChild(aboveP)
        innerDiv.appendChild(imgP)
        wrapper.appendChild(innerDiv)
        msg.appendChild(wrapper)
        chatBody.appendChild(msg)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.mode).toBe('pinned')
        expect(anchor.blockEl).toBe(imgP)
        expect(anchor.blockImgSrc).toBe('asset://runa_neutral.webp')
        expect(anchor.offsetFromTop).toBe(-30)
        expect(anchor.msgOffsetFromTop).toBe(-450)

        // Streaming chunk re-renders inner DOM and the content above gets 24px shorter
        imgP.remove()
        msgTop = -474
        const newImgP = document.createElement('p')
        newImgP.getBoundingClientRect = () => makeBox(-54, 260)
        const newImg = document.createElement('img')
        newImg.setAttribute('src', 'asset://runa_neutral.webp')
        newImg.getBoundingClientRect = () => makeBox(-54, 260)
        newImgP.appendChild(newImg)
        innerDiv.appendChild(newImgP)

        const delta = restoreScrollAnchor(container, chatBody, anchor)
        expect(delta).toBe(-24)
        expect(container.scrollTop).toBe(976)

        container.remove()
    })

    it('uses msgOffsetFromTop when falling back to msgEl after unmatched block removal', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: 1000, writable: true })
        Object.defineProperty(container, 'scrollHeight', { value: 5000 })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)

        const msg = document.createElement('div')
        msg.className = 'chat-message-container'
        msg.dataset.msgIdx = '11'
        let msgTop = -420
        msg.getBoundingClientRect = () => makeBox(msgTop, 1100)

        const img = document.createElement('img')
        img.setAttribute('src', 'blob:temp-1')
        img.getBoundingClientRect = () => makeBox(10, 220)
        msg.appendChild(img)
        chatBody.appendChild(msg)

        const anchor = captureScrollAnchor(container, chatBody)
        expect(anchor.offsetFromTop).toBe(10)
        expect(anchor.msgOffsetFromTop).toBe(-420)

        // Detach image with a completely different replacement so fallback hits msgEl
        img.remove()
        msgTop = -440 // content above got 20px shorter

        const delta = restoreScrollAnchor(container, chatBody, anchor)
        // Must compensate -20px, NOT (-440 - 10) = -450px!
        expect(delta).toBe(-20)
        expect(container.scrollTop).toBe(980)

        container.remove()
    })

    // A chat scrolled to `scrollTop` showing one message whose paragraphs sit at
    // `tops` (screen px); `shift` moves them all, as growth or scrolling would.
    function makeScene(texts: string[], tops: number[], scrollTop: number) {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        const msg = document.createElement('div')
        container.appendChild(chatBody)
        chatBody.appendChild(msg)
        document.body.appendChild(container)
        Object.defineProperty(container, 'scrollTop', { value: scrollTop, writable: true })
        Object.defineProperty(container, 'clientWidth', { value: 400 })
        container.getBoundingClientRect = () => makeBox(0, 600)
        const scene = { container, chatBody, msg, shift: 0, scrollHeight: 5000, render: () => {
            msg.replaceChildren(...texts.map((text, i) => {
                const p = document.createElement('p')
                p.textContent = text
                p.getBoundingClientRect = () => makeBox(tops[i] + scene.shift, 80)
                return p
            }))
        } }
        Object.defineProperty(container, 'scrollHeight', { get: () => scene.scrollHeight })
        Object.defineProperty(container, 'clientHeight', { value: 600 })
        msg.className = 'chat-message-container'
        msg.dataset.msgIdx = '3'
        msg.getBoundingClientRect = () => makeBox(tops[0] + scene.shift, 1000)
        scene.render()
        return scene
    }

    it('undoes only the shift when the user scrolled in the meantime', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], 500)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)

        // The finger scrolls up by 30px while content above grows by 50px.
        scene.container.scrollTop = 470
        scene.shift = 30 + 50
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(50)
        expect(scene.container.scrollTop).toBe(520)

        // Content is where the finger put it: nothing left to correct.
        scene.shift = 30
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        scene.container.remove()
    })

    it('does not take the browser\'s scroll anchoring for the user\'s scrolling', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], 500)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)
        // An image above loads (+220); the browser adds it to scrollTop. View unchanged.
        scene.scrollHeight += 220
        scene.container.scrollTop = 720
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        expect(anchor.userStepAt).toBe(0)

        // Same while the wheel scrolls up by 33px a frame.
        scene.container.scrollTop = 687
        scene.shift = 33
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        scene.scrollHeight += 220
        scene.container.scrollTop = 687 - 33 + 220
        scene.shift = 66
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        expect(anchor.userStep).toBe(-33)
        scene.container.remove()
    })

    it('holds its place while content is replaced', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], 3000)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)

        // Everything is emptied: the browser pulls the view up to the new end.
        scene.scrollHeight = 1600
        scene.container.scrollTop = 1000
        scene.shift = 700
        expect(wasPulledUp(scene.container, anchor)).toBe(true)
        restoreScrollAnchor(scene.container, scene.chatBody, anchor, false)

        // The content is back, the view still further up: return to the paragraph.
        scene.scrollHeight = 5000
        scene.container.scrollTop = 1000
        scene.shift = 2000
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor, false)).toBe(2000)
        expect(scene.container.scrollTop).toBe(3000)
        scene.container.remove()
    })

    it('tells scrolling up from being pulled up', () => {
        const scene = makeScene(['First paragraph of it'], [20], 3000)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)
        scene.container.scrollTop = 2960
        expect(wasPulledUp(scene.container, anchor)).toBe(false)
        scene.container.scrollTop = 1800 // content already grown back
        expect(wasPulledUp(scene.container, anchor)).toBe(true)
        scene.container.remove()
    })

    it('follows new text at the bottom', () => {
        const scene = makeScene(['First paragraph of it'], [20], 4400)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)
        expect(anchor.mode).toBe('bottom')
        scene.scrollHeight += 58
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(58)
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        scene.container.remove()
    })

    it('finds the same one of several paragraphs that start alike', () => {
        const text = 'She looked at the river again.'
        const scene = makeScene([text, text, text], [-200, 20, 120], 500)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)
        expect(anchor.blockTextOccurrence).toBe(1)

        scene.shift = -24
        scene.render() // a streamed update replaces the paragraphs
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(-24)
        scene.container.remove()
    })

    it('counts as the bottom within the given distance', () => {
        const scene = makeScene(['First paragraph of it'], [20], 4380) // 20px short
        expect(captureScrollAnchor(scene.container, scene.chatBody).mode).toBe('bottom')
        expect(captureScrollAnchor(scene.container, scene.chatBody, 1).mode).toBe('pinned')
        scene.container.scrollTop = 4400
        expect(captureScrollAnchor(scene.container, scene.chatBody, 1).mode).toBe('bottom')
        expect(captureScrollAnchor(scene.container, scene.chatBody, -1).mode).toBe('pinned')
        scene.container.remove()
    })
})
