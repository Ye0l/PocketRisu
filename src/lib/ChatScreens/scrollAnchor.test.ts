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

    it('recovers anchored image during streaming re-render instead of jumping to message top', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: -600, writable: true })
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

        // Streaming chunk re-renders inner DOM and grows bottom by 24px (shifting top up by -24px)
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
        expect(container.scrollTop).toBe(-624)

        container.remove()
    })

    it('uses msgOffsetFromTop when falling back to msgEl after unmatched block removal', () => {
        const container = document.createElement('div')
        const chatBody = document.createElement('div')
        container.appendChild(chatBody)
        document.body.appendChild(container)

        Object.defineProperty(container, 'scrollTop', { value: -500, writable: true })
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
        msgTop = -440 // streaming grew bottom by 20px

        const delta = restoreScrollAnchor(container, chatBody, anchor)
        // Must compensate -20px, NOT (-440 - 10) = -450px!
        expect(delta).toBe(-20)
        expect(container.scrollTop).toBe(-520)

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
        const scene = { container, chatBody, msg, shift: 0, render: () => {
            msg.replaceChildren(...texts.map((text, i) => {
                const p = document.createElement('p')
                p.textContent = text
                p.getBoundingClientRect = () => makeBox(tops[i] + scene.shift, 80)
                return p
            }))
        } }
        msg.className = 'chat-message-container'
        msg.dataset.msgIdx = '3'
        msg.getBoundingClientRect = () => makeBox(tops[0] + scene.shift, 1000)
        scene.render()
        return scene
    }

    it('undoes only the growth when the user scrolled in the meantime', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], -500)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody, true)

        // The finger scrolls up by 30px (content +30) while the reply grows by 50px (content -50).
        scene.container.scrollTop = -530
        scene.shift = 30 - 50
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(-50)
        expect(scene.container.scrollTop).toBe(-580)

        // Content is back where the finger put it: nothing left to correct.
        scene.shift = 30
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        scene.container.remove()
    })

    it('does not correct twice when the browser already kept the view in place', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], -500)
        let scrollHeight = 5000
        Object.defineProperty(scene.container, 'scrollHeight', { get: () => scrollHeight })
        const anchor = captureScrollAnchor(scene.container, scene.chatBody, true)

        // Finger moves 2px; the reply grows 58px and scrollTop moved along with it.
        scrollHeight += 58
        scene.container.scrollTop = -560
        scene.shift = 2
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)

        // The usual case right after: scrollTop only has the finger's 2px.
        scrollHeight += 58
        scene.container.scrollTop = -562
        scene.shift = 4 - 58
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(-58)
        scene.container.remove()
    })

    it('takes a fast fling as the user\'s scrolling even when it matches the growth', () => {
        const scene = makeScene(['First paragraph of it', 'Second paragraph of it'], [20, 120], -500)
        let scrollHeight = 5000
        Object.defineProperty(scene.container, 'scrollHeight', { get: () => scrollHeight })
        const anchor = captureScrollAnchor(scene.container, scene.chatBody)
        scene.container.scrollTop = -560
        scene.shift = 60
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(0)
        scrollHeight += 58
        scene.container.scrollTop = -620
        scene.shift = 120 - 58
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(-58)
        scene.container.remove()
    })

    it('finds the same one of several paragraphs that start alike', () => {
        const text = 'She looked at the river again.'
        const scene = makeScene([text, text, text], [-200, 20, 120], -500)
        const anchor = captureScrollAnchor(scene.container, scene.chatBody, true)
        expect(anchor.blockTextOccurrence).toBe(1)

        scene.shift = -24
        scene.render() // a streamed update replaces the paragraphs
        expect(restoreScrollAnchor(scene.container, scene.chatBody, anchor)).toBe(-24)
        scene.container.remove()
    })

    it('follows new text near the bottom, but under a finger only at the very bottom', () => {
        const scene = makeScene(['First paragraph of it'], [20], -20)
        expect(captureScrollAnchor(scene.container, scene.chatBody).mode).toBe('bottom')
        expect(captureScrollAnchor(scene.container, scene.chatBody, true).mode).toBe('pinned')
        scene.container.scrollTop = 0
        expect(captureScrollAnchor(scene.container, scene.chatBody, true).mode).toBe('bottom')
        scene.container.remove()
    })
})
