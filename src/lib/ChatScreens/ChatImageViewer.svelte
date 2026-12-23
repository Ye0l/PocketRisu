<script lang="ts">
    import { XIcon } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { language } from 'src/lang';
    import type { OpenedImage } from './chatImages';
    import { createZoomGestures, DOUBLE_TAP_MS, limitView, UNZOOMED, type ZoomView } from './imageZoom';

    let { image, onClose }: { image: OpenedImage, onClose: () => void } = $props();

    // Small images grow, but not until they are a blur.
    const MAX_UPSCALE = 2

    let root: HTMLDivElement
    let img: HTMLImageElement
    let view = $state<ZoomView>(UNZOOMED)
    let animate = $state(false)
    let closeTimer: ReturnType<typeof setTimeout> | undefined

    onMount(() => {
        const before = document.activeElement as HTMLElement | null
        root.focus({ preventScroll: true })
        return () => {
            clearTimeout(closeTimer)
            before?.focus?.({ preventScroll: true })
        }
    })

    /** The size of the picture itself at scale 1, without the empty sides of its box. */
    function fittedSize() {
        const ratio = Math.min(img.offsetWidth / image.width, img.offsetHeight / image.height)
        return { width: image.width * ratio, height: image.height * ratio }
    }

    function setView(next: ZoomView, jump: boolean) {
        animate = jump
        view = limitView(next, fittedSize(), { width: root.clientWidth, height: root.clientHeight })
    }

    const gestures = createZoomGestures(() => view, setView)

    function toPoint(e: PointerEvent) {
        return { x: e.clientX - root.clientWidth / 2, y: e.clientY - root.clientHeight / 2 }
    }

    function onpointerdown(e: PointerEvent & { currentTarget: HTMLElement }) {
        if(e.button !== 0){
            return
        }
        clearTimeout(closeTimer)
        e.currentTarget.setPointerCapture(e.pointerId)
        gestures.down(e.pointerId, toPoint(e), e.timeStamp)
    }

    function onclick(e: MouseEvent) {
        // From the keyboard or a screen reader, not a pointer.
        if(e.detail === 0){
            onClose()
            return
        }
        // While zoomed in, a tap is too easily a drag that did not go anywhere.
        if(!gestures.isTap() || view.scale > 1){
            return
        }
        clearTimeout(closeTimer)
        closeTimer = setTimeout(onClose, DOUBLE_TAP_MS)
    }

    function oncontextmenu(e: MouseEvent) {
        if(gestures.isHoldingZoom()){
            e.preventDefault()
        }
    }

    function onkeydown(e: KeyboardEvent) {
        if(e.key === 'Escape'){
            e.preventDefault()
            e.stopPropagation()
            onClose()
        }
    }
</script>

<svelte:window onkeydowncapture={onkeydown} onresize={() => setView(view, false)} />

<div
    bind:this={root}
    class="fixed inset-0 z-70 bg-black/90 flex items-center justify-center outline-hidden overflow-hidden"
    role="dialog"
    aria-modal="true"
    aria-label={image.alt || language.imageViewer}
    tabindex="-1"
>
    <button
        class="absolute inset-0 w-full h-full flex items-center justify-center p-2 touch-none select-none {view.scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-out'}"
        aria-label={language.imageViewerClose}
        {onpointerdown}
        onpointermove={(e) => gestures.move(e.pointerId, toPoint(e))}
        onpointerup={(e) => gestures.up(e.pointerId, e.timeStamp)}
        onpointercancel={(e) => gestures.cancel(e.pointerId)}
        {onclick}
        {oncontextmenu}
    >
        <img
            bind:this={img}
            src={image.src}
            alt={image.alt}
            draggable="false"
            class="w-full h-full object-contain {animate ? 'transition-transform duration-200 motion-reduce:transition-none' : ''}"
            style:transform="translate({view.x}px, {view.y}px) scale({view.scale})"
            style:max-width="{image.width * MAX_UPSCALE}px"
            style:max-height="{image.height * MAX_UPSCALE}px"
        />
    </button>
    <button class="absolute top-3 right-3 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black" aria-label={language.imageViewerClose} onclick={onClose}>
        <XIcon size={22} />
    </button>
</div>
