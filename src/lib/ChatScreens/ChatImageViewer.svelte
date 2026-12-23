<script lang="ts">
    import { XIcon } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { language } from 'src/lang';
    import type { OpenedImage } from './chatImages';

    let { image, onClose }: { image: OpenedImage, onClose: () => void } = $props();

    // Small images grow, but not until they are a blur.
    const MAX_UPSCALE = 2

    let root: HTMLDivElement

    onMount(() => {
        const before = document.activeElement as HTMLElement | null
        root.focus({ preventScroll: true })
        return () => before?.focus?.({ preventScroll: true })
    })

    function onkeydown(e: KeyboardEvent) {
        if(e.key === 'Escape'){
            e.preventDefault()
            e.stopPropagation()
            onClose()
        }
    }
</script>

<svelte:window onkeydowncapture={onkeydown} />

<div
    bind:this={root}
    class="fixed inset-0 z-70 bg-black/90 flex items-center justify-center outline-hidden"
    role="dialog"
    aria-modal="true"
    aria-label={image.alt || language.imageViewer}
    tabindex="-1"
>
    <button class="absolute inset-0 w-full h-full flex items-center justify-center p-2 cursor-zoom-out" aria-label={language.imageViewerClose} onclick={onClose}>
        <img
            src={image.src}
            alt={image.alt}
            draggable="false"
            class="w-full h-full object-contain"
            style:max-width="{image.width * MAX_UPSCALE}px"
            style:max-height="{image.height * MAX_UPSCALE}px"
        />
    </button>
    <button class="absolute top-3 right-3 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black" aria-label={language.imageViewerClose} onclick={onClose}>
        <XIcon size={22} />
    </button>
</div>
