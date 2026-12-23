<script lang="ts">
    // Shows the open page one screen at a time, without scrolling. The content
    // is laid out in full and moved behind a window; a screen ends where no
    // line or image is cut (fitScreens.ts), and the rest is clipped.
    import { onMount, untrack, type Snippet } from 'svelte';
    import { computeScreens, measureContent, screenAt } from './fitScreens';
    import { anchorPosition, captureScrollAnchor, type ScrollAnchor } from './scrollAnchor';

    let { chatKey, pageIndex, contentKey, takeOpenAt, writing, paused, onScreen, children }: {
        chatKey: string
        pageIndex: number
        /** Changes when the page gets other messages, not when their text grows. */
        contentKey: string
        /** Which end a page that was just turned to opens at. */
        takeOpenAt: () => 'start' | 'end'
        /** A reply is being written. */
        writing: boolean
        paused: boolean
        onScreen: (index: number, count: number) => void
        children: Snippet
    } = $props();

    const PAD = 12
    const MIN_HEIGHT = 60

    let view: HTMLDivElement
    let content: HTMLDivElement
    let starts = [PAD]
    let end = 0
    let index = 0
    // What the reader is at. It only changes when they turn the screen, so it
    // survives the keyboard opening or an image above it loading.
    let place: 'start' | 'end' | { anchor: ScrollAnchor | null, y: number } = 'start'
    let shownTop = 0
    let editing = $state(false)
    let pointerDown = false
    let pageHeight = $state(0)

    function placeIndex() {
        if(place === 'start'){
            return 0
        }
        if(place === 'end'){
            return starts.length - 1
        }
        const list = content.querySelector<HTMLElement>('.chat-message-list')
        const top = place.anchor && list ? anchorPosition(view, list, place.anchor) : null
        return screenAt(starts, top === null ? place.y : top + PAD)
    }

    function show(next: number) {
        index = Math.min(Math.max(next, 0), starts.length - 1)
        const start = starts[index]
        const height = view.clientHeight
        const stop = starts[index + 1] ?? end
        view.scrollTop = start - PAD
        shownTop = view.scrollTop
        // Measured from where the view ended up: scrollTop gets rounded.
        const above = index === 0 ? 0 : Math.max(0, start - shownTop)
        const below = index === starts.length - 1 ? 0 : Math.max(0, height - (stop - shownTop))
        view.style.clipPath = `inset(${above}px 0 ${below}px 0)`
        onScreen(index, starts.length)
    }

    function remember() {
        if(index === 0){
            place = 'start'
            return
        }
        const list = content.querySelector<HTMLElement>('.chat-message-list')
        place = { anchor: list ? captureScrollAnchor(view, list, -1) : null, y: starts[index] }
    }

    function layout() {
        if(!view || !content){
            return
        }
        editing = !paused && !!content.querySelector('textarea')
        if(paused || editing){
            view.style.clipPath = ''
            return
        }
        pageHeight = Math.max(MIN_HEIGHT, view.clientHeight - PAD * 2)
        const measured = measureContent(content)
        end = measured.end
        starts = computeScreens(measured.boxes, PAD, Math.max(end, PAD), pageHeight)
        show(placeIndex())
        if(place === 'end' && writing){
            // Do not run ahead with the text.
            remember()
        }
    }

    /** Turns the screen. False: there is none in that direction on this page. */
    export function step(direction: 1 | -1): boolean {
        if(editing){
            return true
        }
        const next = index + direction
        if(next < 0 || next >= starts.length){
            return false
        }
        show(next)
        remember()
        return true
    }

    export function reveal(el: HTMLElement) {
        show(screenAt(starts, el.getBoundingClientRect().top - content.getBoundingClientRect().top))
        remember()
    }

    let seen = { chatKey: '', pageIndex: -1, contentKey: '' }
    $effect(() => {
        const next = { chatKey, pageIndex, contentKey }
        if(paused){
            return
        }
        untrack(() => {
            const turned = next.chatKey !== seen.chatKey || next.pageIndex !== seen.pageIndex
            if(next.chatKey !== seen.chatKey || (seen.pageIndex < 0 && next.pageIndex >= 0)){
                takeOpenAt()
                place = 'end'
            }
            else if(turned || next.contentKey !== seen.contentKey){
                place = takeOpenAt()
            }
            seen = next
            layout()
        })
    })

    onMount(() => {
        // Runs before the frame is painted, so a cut line is never seen.
        const resized = new ResizeObserver(layout)
        resized.observe(view)
        resized.observe(content)
        // Opening an editor may leave the height as it was.
        const changed = new MutationObserver(() => {
            if(!!content.querySelector('textarea') !== editing){
                layout()
            }
        })
        changed.observe(content, { childList: true, subtree: true })
        const onUp = () => { pointerDown = false }
        window.addEventListener('pointerup', onUp, true)
        window.addEventListener('pointercancel', onUp, true)
        return () => {
            resized.disconnect()
            changed.disconnect()
            window.removeEventListener('pointerup', onUp, true)
            window.removeEventListener('pointercancel', onUp, true)
        }
    })

    // The browser still moves the view itself, for find in page or a focused
    // element: show the screen that is on. Selecting text must not turn it.
    function onscroll() {
        if(paused || editing || Math.abs(view.scrollTop - shownTop) <= 1){
            return
        }
        if(pointerDown){
            view.scrollTop = shownTop
            return
        }
        const down = view.scrollTop > shownTop
        show(screenAt(starts, down ? view.scrollTop + view.clientHeight - PAD - 4 : view.scrollTop + PAD))
        remember()
    }
</script>

<div
    bind:this={view}
    class="chat-fit"
    class:editing={editing || paused}
    style:--chat-fit-height="{Math.floor(pageHeight) - 1}px"
    {onscroll}
    onpointerdowncapture={() => { pointerDown = true }}
>
    <div bind:this={content} class="chat-fit-content">
        {@render children()}
    </div>
</div>

<style>
    .chat-fit {
        flex: 1 1 0;
        min-height: 0;
        width: 100%;
        overflow: hidden;
        overflow-anchor: none;
    }
    .chat-fit.editing {
        overflow-y: auto;
    }
    /* Room to bring the last screen to the top. */
    .chat-fit:not(.editing)::after {
        content: '';
        display: block;
        height: 100%;
    }
    .chat-fit-content {
        display: flex;
        flex-direction: column-reverse;
        padding-top: 12px;
    }
    /* A picture taller than the screen would be cut. A size set by the
       character's own styles wins. */
    :global(:where(.chat-fit .chattext img)) {
        max-height: var(--chat-fit-height);
        object-fit: contain;
    }
</style>
